"""SQLite paper-trading store. PAPER ONLY: no wallets, no keys, no on-chain transactions."""
from __future__ import annotations

import copy
import json
import os
import random
import sqlite3
import threading
import time

from .pricing import pool_empty

DB_PATH = os.environ.get("DB_PATH", os.path.join(os.path.dirname(__file__), "..", "data", "paper.db"))
START_SOL = float(os.environ.get("START_SOL", "10"))
FEE_PCT = 1.0            # simulated DEX/bot fee
PRIORITY_FEE_SOL = 0.0005  # simulated priority + network fee per trade
REFILL_SOL = 1.0           # Get SOL adds exactly +1 paper SOL per tap
MAX_BALANCE = 100.0        # paper balance cap for Get SOL

DEFAULT_SETTINGS = {
    "quick_amount": 0.5,
    "preset": "P1",
    "presets": {
        "P1": {"amount": 0.5, "slippage": 15},
        "P2": {"amount": 1.0, "slippage": 20},
        "P3": {"amount": 2.0, "slippage": 30},
    },
    "filters": {"min_mc": 0, "max_mc": 0, "min_holders": 0, "max_age_min": 0, "socials": False},
    # Per Pulse column. min_fees is SOL and is estimated as 1% of volume (the feed has no fee data).
    "col_filters": {
        "new": {"min_vol": 70, "min_mc": 0, "max_mc": 50000, "min_fees": 0},
        "stretch": {"min_vol": 70, "min_mc": 6000, "max_mc": 0, "min_fees": 0.5},
        "migrated": {"min_vol": 0, "min_mc": 0, "max_mc": 0, "min_fees": 0},
    },
    "agent": {
        "enabled": False, "tab": "new", "amount": 0.2, "min_mc": 4000, "max_mc": 40000,
        "min_holders": 10, "max_age_min": 15, "require_socials": True, "max_top10": 60,
        "tp_pct": 50, "sl_pct": 25, "max_open": 5,
    },
}


WRONG_X = 50.0            # a price this many times the buy price needs proof before it may pay out
WRONG_SUSPECT_X = 3.0     # ...and an unconfirmed ("suspect") price may not book more than this
ENTRY_MC_MIN = 1000.0     # a buy at a market cap under this never happened: the buy price itself was wrong


def price_problem(tok: dict, mult: float) -> str | None:
    """Why the quote `tok`, `mult` x the buy price, must not become paper profit; None when it may. Wrong prices (unit
    errors, a jump no second source confirms) once booked +1091 SOL on a 0.1 SOL trade. A real 50x still passes: its
    market cap grew from a believable one and the pool has liquidity."""
    if tok.get("suspect") and mult > WRONG_SUSPECT_X:
        return f"price looks wrong: {mult:,.0f}x your buy and no second source confirms it"
    if mult <= WRONG_X:
        return None
    mc, liq = tok.get("mc_usd") or 0, tok.get("liq_usd") or 0
    if mc / mult >= ENTRY_MC_MIN and liq >= 0.002 * mc:
        return None
    return f"price looks wrong: {mult:,.0f}x your buy does not fit its market cap and liquidity"


class TradeError(Exception):
    def __init__(self, msg, impact_pct=None):
        super().__init__(msg)
        self.impact_pct = impact_pct


def _merge(base: dict, upd: dict) -> dict:
    out = copy.deepcopy(base)
    for k, v in (upd or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _merge(out[k], v)
        elif k in out or not base:
            out[k] = v
    return out


class Store:
    def __init__(self, path: str = DB_PATH):
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.lock = threading.RLock()
        self.trade_hooks: list = []          # callables(uid, source, result) fired after every paper trade; must never raise
        with self.lock:
            self.db.executescript("""
            PRAGMA journal_mode=WAL;
            CREATE TABLE IF NOT EXISTS users(
              id INTEGER PRIMARY KEY, username TEXT, balance_sol REAL NOT NULL,
              settings TEXT NOT NULL DEFAULT '{}', created_at REAL NOT NULL);
            CREATE TABLE IF NOT EXISTS positions(
              user_id INTEGER, mint TEXT, symbol TEXT, name TEXT, image TEXT,
              tokens REAL NOT NULL, cost_sol REAL NOT NULL, realized_sol REAL NOT NULL DEFAULT 0,
              opened_at REAL, source TEXT DEFAULT 'manual', PRIMARY KEY(user_id, mint));
            CREATE TABLE IF NOT EXISTS trades(
              id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, mint TEXT, symbol TEXT, side TEXT,
              sol REAL, tokens REAL, price_sol REAL, price_usd REAL, fee_sol REAL, impact_pct REAL,
              pnl_sol REAL, ts REAL, source TEXT);
            CREATE TABLE IF NOT EXISTS notes(
              id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, text TEXT, ts REAL);
            CREATE TABLE IF NOT EXISTS agent_seen(user_id INTEGER, mint TEXT, PRIMARY KEY(user_id, mint));
            CREATE TABLE IF NOT EXISTS lab_autosync(user_id INTEGER PRIMARY KEY, trader TEXT, last_pid INTEGER);
            """)
            cols = {r[1] for r in self.db.execute("PRAGMA table_info(trades)")}
            if "reason" not in cols:
                self.db.execute("ALTER TABLE trades ADD COLUMN reason TEXT")
            for c, typ in (("price_age", "REAL"), ("price_src", "TEXT"), ("suspect", "INTEGER")):
                if c not in cols:   # which quote a trade filled on: age (s), source, and whether it was flagged
                    self.db.execute(f"ALTER TABLE trades ADD COLUMN {c} {typ}")
            self.voided = self._void_old_fakes()
            self.db.commit()

    def _void_old_fakes(self) -> list[tuple[int, str, float]]:
        """Runs once per desk: take back profit that sells booked at a wrong price before price_problem() existed. The
        original rows stay in trades_voided. -> [(user, symbol, fake profit in SOL)]"""
        if self.db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='trades_voided'").fetchone():
            return []
        self.db.execute("CREATE TABLE trades_voided AS SELECT * FROM trades WHERE 0")
        rows = self.db.execute("SELECT id, user_id, mint, symbol, sol, pnl_sol FROM trades WHERE side='sell' AND pnl_sol>0 "
                               "AND sol > (sol-pnl_sol) * CASE WHEN suspect=1 THEN ? ELSE ? END",
                               (WRONG_SUSPECT_X, WRONG_X)).fetchall()
        for r in rows:
            self.db.execute("INSERT INTO trades_voided SELECT * FROM trades WHERE id=?", (r["id"],))
            self.db.execute("UPDATE trades SET sol=sol-pnl_sol, pnl_sol=NULL, reason='price_error' WHERE id=?", (r["id"],))
            self.db.execute("UPDATE users SET balance_sol=MAX(0, balance_sol-?) WHERE id=?", (r["pnl_sol"], r["user_id"]))
            self.db.execute("UPDATE positions SET realized_sol=MAX(0, realized_sol-?) WHERE user_id=? AND mint=?",
                            (r["pnl_sol"], r["user_id"], r["mint"]))
        return [(r["user_id"], r["symbol"] or "?", r["pnl_sol"]) for r in rows]

    # ----------------------------------------------------------- users
    def user(self, uid: int, username: str | None = None) -> dict:
        with self.lock:
            r = self.db.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
            if not r:
                self.db.execute("INSERT INTO users(id, username, balance_sol, settings, created_at) VALUES(?,?,?,?,?)",
                                (uid, username, START_SOL, json.dumps(DEFAULT_SETTINGS), time.time()))
                self.db.commit()
                r = self.db.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
            elif username and r["username"] != username:
                self.db.execute("UPDATE users SET username=? WHERE id=?", (username, uid))
                self.db.commit()
            d = dict(r)
            d["settings"] = _merge(DEFAULT_SETTINGS, json.loads(d["settings"] or "{}"))
            return d

    def save_settings(self, uid: int, patch: dict) -> dict:
        with self.lock:
            u = self.user(uid)
            s = _merge(u["settings"], patch)
            # sanitize numbers
            s["quick_amount"] = max(0.001, min(100.0, float(s["quick_amount"])))
            for p in s["presets"].values():
                p["amount"] = max(0.001, min(100.0, float(p["amount"])))
                p["slippage"] = max(0.1, min(100.0, float(p["slippage"])))
            if s["preset"] not in s["presets"]:
                s["preset"] = "P1"
            self.db.execute("UPDATE users SET settings=? WHERE id=?", (json.dumps(s), uid))
            self.db.commit()
            return s

    def refill(self, uid: int, amount: float = REFILL_SOL) -> float:
        with self.lock:
            u = self.user(uid)
            nb = min(MAX_BALANCE, u["balance_sol"] + max(0.0, min(amount, 100.0)))
            self.db.execute("UPDATE users SET balance_sol=? WHERE id=?", (nb, uid))
            self.db.commit()
            return nb

    def reset(self, uid: int):
        with self.lock:
            self.user(uid)
            for t in ("positions", "trades", "agent_seen"):
                self.db.execute(f"DELETE FROM {t} WHERE user_id=?", (uid,))
            self.db.execute("UPDATE users SET balance_sol=? WHERE id=?", (START_SOL, uid))
            self.db.commit()

    def agent_users(self) -> list[dict]:
        with self.lock:
            rows = self.db.execute("SELECT id FROM users").fetchall()
        out = []
        for r in rows:
            u = self.user(r["id"])
            if u["settings"]["agent"].get("enabled"):
                out.append(u)
        return out

    # -------------------------------------------------------- trading
    @staticmethod
    def simulate_impact(trade_usd: float, liq_usd: float | None) -> float:
        """Constant-product style price impact (percent) plus a little random jitter."""
        if not liq_usd or liq_usd <= 0:
            base = 0.5
        else:
            side = liq_usd / 2
            base = 100 * trade_usd / (side + trade_usd)
        return round(max(0.0, base + random.uniform(0, 0.4)), 3)

    @staticmethod
    def _quote_meta(tok: dict) -> tuple:
        ts = tok.get("price_ts")
        return (round(time.time() - ts, 1) if ts else None, tok.get("price_src"), 1 if tok.get("suspect") else 0)

    @staticmethod
    def estimate_net_pct(tokens: float, cost_sol: float, price_sol: float, liq_usd, sol_usd: float) -> float | None:
        """Net % if the whole position were sold now on this quote: price impact (no jitter), 1% fee and the priority
        fee included. This is the number TP/SL decide on, so the exit log matches the realized PnL."""
        if not tokens or not cost_sol or not price_sol or price_sol <= 0:
            return None
        gross_est = tokens * price_sol
        if not liq_usd or liq_usd <= 0:
            impact = 0.5
        else:
            usd = gross_est * (sol_usd or 0)
            impact = 100 * usd / (liq_usd / 2 + usd) if usd > 0 else 0.0
        gross = gross_est * (1 - impact / 100)
        proceeds = max(0.0, gross - gross * FEE_PCT / 100 - PRIORITY_FEE_SOL)
        return (proceeds / cost_sol - 1) * 100

    def _fire(self, uid: int, source: str, res: dict) -> None:
        for h in self.trade_hooks:
            try:
                h(uid, source, res)
            except Exception:  # noqa: BLE001
                pass

    def buy(self, uid: int, tok: dict, sol: float, slippage: float, sol_usd: float, source: str = "manual",
            reason: str | None = None) -> dict:
        res = self._buy(uid, tok, sol, slippage, sol_usd, source, reason)
        self._fire(uid, source, res)
        return res

    def _buy(self, uid: int, tok: dict, sol: float, slippage: float, sol_usd: float, source: str = "manual",
             reason: str | None = None) -> dict:
        if sol <= 0:
            raise TradeError("Amount must be > 0")
        price_sol = tok.get("price_sol") or 0
        if price_sol <= 0:
            raise TradeError("No live price for this token")
        supply = (tok.get("mc_usd") or 0) / tok["price_usd"] if tok.get("price_usd") else 0
        if supply and not 1e4 <= supply <= 1e14:          # same limits as the Lab: price and market cap contradict each other
            raise TradeError("The price looks wrong right now (it does not fit the market cap). Nothing was bought")
        if pool_empty(tok):
            raise TradeError("The pool is empty, so this coin can't be sold again. Nothing was bought")
        with self.lock:
            u = self.user(uid)
            fee = sol * FEE_PCT / 100 + PRIORITY_FEE_SOL
            if sol + PRIORITY_FEE_SOL > u["balance_sol"] + 1e-12:
                raise TradeError(f"Insufficient paper balance ({u['balance_sol']:.4f} SOL)")
            impact = self.simulate_impact(sol * sol_usd, tok.get("liq_usd"))
            if impact > slippage:
                raise TradeError(f"Slippage exceeded: simulated impact {impact:.2f}% > {slippage}% tolerance")
            fill = price_sol * (1 + impact / 100)
            spend = sol - sol * FEE_PCT / 100
            tokens = spend / fill
            total_debit = sol + PRIORITY_FEE_SOL
            self.db.execute("UPDATE users SET balance_sol=balance_sol-? WHERE id=?", (total_debit, uid))
            pos = self.db.execute("SELECT * FROM positions WHERE user_id=? AND mint=?", (uid, tok["mint"])).fetchone()
            if pos:
                self.db.execute("UPDATE positions SET tokens=tokens+?, cost_sol=cost_sol+?, image=COALESCE(image, ?) "
                                "WHERE user_id=? AND mint=?", (tokens, total_debit, tok.get("image"), uid, tok["mint"]))
            else:
                self.db.execute("INSERT INTO positions(user_id,mint,symbol,name,image,tokens,cost_sol,opened_at,source) "
                                "VALUES(?,?,?,?,?,?,?,?,?)", (uid, tok["mint"], tok.get("symbol"), tok.get("name"),
                                                              tok.get("image"), tokens, total_debit, time.time(), source))
            self.db.execute("INSERT INTO trades(user_id,mint,symbol,side,sol,tokens,price_sol,price_usd,fee_sol,impact_pct,pnl_sol,ts,source,reason,"
                            "price_age,price_src,suspect) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                            (uid, tok["mint"], tok.get("symbol"), "buy", total_debit, tokens, fill, fill * sol_usd, fee,
                             impact, None, time.time(), source, reason, *self._quote_meta(tok)))
            self.db.commit()
            return {"side": "buy", "symbol": tok.get("symbol"), "mint": tok["mint"], "sol": total_debit,
                    "tokens": tokens, "fill_price_sol": fill, "fill_price_usd": fill * sol_usd, "fee_sol": fee,
                    "impact_pct": impact, "balance_sol": self.user(uid)["balance_sol"]}

    def sell(self, uid: int, tok: dict, pct: float, slippage: float, sol_usd: float, source: str = "manual",
             force: bool = False, reason: str | None = None) -> dict:
        res = self._sell(uid, tok, pct, slippage, sol_usd, source, force, reason)
        self._fire(uid, source, res)
        return res

    def _sell(self, uid: int, tok: dict, pct: float, slippage: float, sol_usd: float, source: str = "manual",
              force: bool = False, reason: str | None = None) -> dict:
        pct = max(0.0, min(100.0, pct))
        if pct <= 0:
            raise TradeError("Percent must be > 0")
        price_sol = tok.get("price_sol") or 0
        if price_sol <= 0 and not force:
            raise TradeError("No live price for this token")
        with self.lock:
            pos = self.db.execute("SELECT * FROM positions WHERE user_id=? AND mint=?", (uid, tok["mint"])).fetchone()
            if not pos or pos["tokens"] <= 0:
                raise TradeError("No open paper position for this token")
            qty = pos["tokens"] * pct / 100
            wrong = price_problem(tok, pos["tokens"] * price_sol / pos["cost_sol"]) if pos["cost_sol"] > 0 else None
            if wrong and not force:
                raise TradeError(f"The {wrong}. Nothing was sold")
            empty = pool_empty(tok)
            if empty and not force:                       # the Agent then asks the second source and writes the coin off
                raise TradeError("The pool is empty, so nobody can buy this coin. Nothing was sold", impact_pct=100.0)
            if price_sol <= 0 or wrong or empty:          # a write-off never pays out on a wrong price or an empty pool
                impact, fill, gross, fee, proceeds = 100.0, 0.0, 0.0, 0.0, 0.0
            else:
                gross_est = qty * price_sol
                impact = self.simulate_impact(gross_est * sol_usd, tok.get("liq_usd"))
                if impact > slippage and not force:
                    raise TradeError(
                        f"Slippage exceeded: simulated impact {impact:.2f}% > {slippage}% tolerance",
                        impact_pct=impact,
                    )
                fill = max(0.0, price_sol * (1 - impact / 100))
                gross = qty * fill
                fee = gross * FEE_PCT / 100 + PRIORITY_FEE_SOL
                proceeds = max(0.0, gross - fee)
            cost_part = pos["cost_sol"] * pct / 100
            pnl = proceeds - cost_part
            self.db.execute("UPDATE users SET balance_sol=balance_sol+? WHERE id=?", (proceeds, uid))
            if pct >= 99.999:
                self.db.execute("DELETE FROM positions WHERE user_id=? AND mint=?", (uid, tok["mint"]))
            else:
                self.db.execute("UPDATE positions SET tokens=tokens-?, cost_sol=cost_sol-?, realized_sol=realized_sol+? "
                                "WHERE user_id=? AND mint=?", (qty, cost_part, pnl, uid, tok["mint"]))
            self.db.execute("INSERT INTO trades(user_id,mint,symbol,side,sol,tokens,price_sol,price_usd,fee_sol,impact_pct,pnl_sol,ts,source,reason,"
                            "price_age,price_src,suspect) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                            (uid, tok["mint"], pos["symbol"], "sell", proceeds, qty, fill, fill * sol_usd, fee, impact,
                             pnl, time.time(), source, reason, *self._quote_meta(tok)))
            self.db.commit()
            return {"side": "sell", "symbol": pos["symbol"], "mint": tok["mint"], "sol": proceeds, "tokens": qty,
                    "cost_sol": cost_part, "pnl_pct": (pnl / cost_part * 100) if cost_part else None,
                    "fill_price_sol": fill, "fill_price_usd": fill * sol_usd, "fee_sol": fee, "impact_pct": impact,
                    "pnl_sol": pnl, "reason": reason, "balance_sol": self.user(uid)["balance_sol"]}

    def void_position(self, uid: int, mint: str) -> float:
        """Close a position whose BUY price was wrong: the cost goes back to the balance, no profit or loss is booked."""
        with self.lock:
            pos = self.position(uid, mint)
            if not pos:
                return 0.0
            cost = pos["cost_sol"]
            self.db.execute("UPDATE users SET balance_sol=balance_sol+? WHERE id=?", (cost, uid))
            self.db.execute("DELETE FROM positions WHERE user_id=? AND mint=?", (uid, mint))
            self.db.execute("INSERT INTO trades(user_id,mint,symbol,side,sol,tokens,fee_sol,impact_pct,ts,source,reason) "
                            "VALUES(?,?,?,'sell',?,?,0,0,?,?,'price_error')",
                            (uid, mint, pos["symbol"], cost, pos["tokens"], time.time(), pos["source"]))
            self.db.commit()
            return cost

    DRAINED_LIQ_USD = 250.0      # a pool reserve under this (USD) is drained: nothing can be sold into it

    def write_off(self, uid: int, tok: dict, sol_usd: float, source: str = "manual", drained: bool = False) -> dict:
        """Close a position after a rug / drained pool, ignoring slippage. A drained pool pays NOTHING: the last quote
        (price, and a liquidity figure the feed often drops or zeroes after a rug) is stale, so crediting it would book
        a profit that a live account could never realize. Not drained (e.g. no quote at all): credit the simulated output."""
        tok = dict(tok or {})
        if not tok.get("mint"):
            raise TradeError("Missing mint")
        liq = tok.get("liq_usd")
        if drained or tok.get("dead_pool") or (liq is not None and liq < self.DRAINED_LIQ_USD):
            tok["price_sol"] = tok["price_usd"] = 0         # _sell books force + price 0 as 100% impact, proceeds 0
        return self.sell(uid, tok, 100, slippage=1000, sol_usd=sol_usd, source=source, force=True, reason="RUG")

    def positions(self, uid: int) -> list[dict]:
        with self.lock:
            return [dict(r) for r in self.db.execute(
                "SELECT * FROM positions WHERE user_id=? ORDER BY opened_at DESC", (uid,))]

    def position(self, uid: int, mint: str) -> dict | None:
        with self.lock:
            r = self.db.execute("SELECT * FROM positions WHERE user_id=? AND mint=?", (uid, mint)).fetchone()
            return dict(r) if r else None

    def trades(self, uid: int, limit: int = 100) -> list[dict]:
        with self.lock:
            return [dict(r) for r in self.db.execute(
                "SELECT * FROM trades WHERE user_id=? ORDER BY id DESC LIMIT ?", (uid, limit))]

    def sell_counts(self, uid: int) -> dict:
        """All-time closed (sell) trades for the portfolio: count, wins, losses."""
        with self.lock:
            r = self.db.execute("SELECT COUNT(*) n, SUM(CASE WHEN pnl_sol>0 THEN 1 ELSE 0 END) w FROM trades "
                                "WHERE user_id=? AND side='sell' AND pnl_sol IS NOT NULL", (uid,)).fetchone()
        n, w = int(r["n"] or 0), int(r["w"] or 0)
        return {"closed": n, "wins": w, "losses": n - w}

    def held_mints(self) -> list[str]:
        with self.lock:
            return [r[0] for r in self.db.execute("SELECT DISTINCT mint FROM positions")]

    def realized(self, uid: int) -> float:
        with self.lock:
            r = self.db.execute("SELECT COALESCE(SUM(pnl_sol),0) s FROM trades WHERE user_id=? AND side='sell'", (uid,)).fetchone()
            return r["s"]

    # ---------------------------------------------------------- agent
    def agent_seen(self, uid: int, mint: str) -> bool:
        with self.lock:
            r = self.db.execute("SELECT 1 FROM agent_seen WHERE user_id=? AND mint=?", (uid, mint)).fetchone()
            if r:
                return True
            self.db.execute("INSERT INTO agent_seen(user_id, mint) VALUES(?,?)", (uid, mint))
            self.db.commit()
            return False

    # ---------------------------------------------------------- notes
    def notes(self, uid: int) -> list[dict]:
        with self.lock:
            return [dict(r) for r in self.db.execute("SELECT * FROM notes WHERE user_id=? ORDER BY id DESC LIMIT 200", (uid,))]

    def add_note(self, uid: int, text: str) -> dict:
        with self.lock:
            cur = self.db.execute("INSERT INTO notes(user_id, text, ts) VALUES(?,?,?)", (uid, text[:2000], time.time()))
            self.db.commit()
            return {"id": cur.lastrowid, "text": text[:2000], "ts": time.time()}

    def del_note(self, uid: int, nid: int):
        with self.lock:
            self.db.execute("DELETE FROM notes WHERE user_id=? AND id=?", (uid, nid))
            self.db.commit()

    # ------------------------------------------------------------ lab autosync (PAPER only)
    def get_lab_autosync(self, uid: int) -> dict | None:
        with self.lock:
            row = self.db.execute(
                "SELECT user_id, trader, last_pid FROM lab_autosync WHERE user_id=?",
                (uid,),
            ).fetchone()
            if not row or not row["trader"]:
                return None
            return dict(row)

    def set_lab_autosync(self, uid: int, trader: str | None, last_pid: int | None = None) -> dict:
        with self.lock:
            if not trader:
                self.db.execute("DELETE FROM lab_autosync WHERE user_id=?", (uid,))
                self.db.commit()
                return {"user_id": uid, "trader": None, "last_pid": None}
            self.db.execute(
                "INSERT INTO lab_autosync(user_id, trader, last_pid) VALUES(?,?,?) "
                "ON CONFLICT(user_id) DO UPDATE SET trader=excluded.trader, last_pid=excluded.last_pid",
                (uid, trader, last_pid),
            )
            self.db.commit()
            return {"user_id": uid, "trader": trader, "last_pid": last_pid}

    def list_lab_autosync(self) -> list[dict]:
        with self.lock:
            rows = self.db.execute(
                "SELECT user_id, trader, last_pid FROM lab_autosync WHERE trader IS NOT NULL"
            ).fetchall()
            return [dict(r) for r in rows]

    def update_lab_autosync_pid(self, uid: int, last_pid: int) -> None:
        with self.lock:
            self.db.execute("UPDATE lab_autosync SET last_pid=? WHERE user_id=?", (last_pid, uid))
            self.db.commit()
