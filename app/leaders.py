"""🏆 Top traders (PAPER desk). Public wallet addresses only; no keys, no runtime calls to any leaderboard site.

Candidates = tracked smart wallets + wallets found trading coins that ran (2x+ alerts, big movers).
PnL comes from Helius parsed history (getTransactionsForAddress: 10 credits per 100 txs) via the shared Helius
object, so the daily cap and 429 cool-down are shared. Own budget: LEADERS_DAILY_CREDITS (default 4000 ≈ 400 calls/day).
The Helius key is never logged.
"""
from __future__ import annotations

import asyncio
import logging
import math
import os
import time
from datetime import datetime, timedelta, timezone

from .smart import parse_trades, short_addr, check_address

log = logging.getLogger("leaders")

TZ = timezone(timedelta(hours=8))           # Asia/Manila
PERIODS = {"24h": 86400, "7d": 7 * 86400, "14d": 14 * 86400, "30d": 30 * 86400, "all": None}
POOL_MAX = int(os.environ.get("LEADERS_POOL_MAX", "400"))
DAILY_CREDITS = int(os.environ.get("LEADERS_DAILY_CREDITS", "4000"))
CALL_GAP_S = 8
TRACKED_REFRESH_S = 4 * 3600
FOUND_TOP_REFRESH_S = 24 * 3600
FOUND_REFRESH_S = 72 * 3600
RECOMPUTE_S = 600
DISCOVER_S = 600
MINTS_PER_CYCLE = 6
KEEP = 300                                   # ranked rows kept per period
MAX_PAGES = {"first": 1, "incr": 2}
BACKOFF_429_S = 600
NO_PROGRAMS = {
    "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P", "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8",
    "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1", "11111111111111111111111111111111",
    "TSLvdd1pWpHVjahSpsvCXUbgwsL3JAcvokwaKt1eokM", "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4",
}


# ----------------------------------------------------------------- pure maths
def fifo_closes(swaps: list[dict]) -> list[dict]:
    """FIFO realized PnL (SOL). swaps: {ts, side, mint, sol, tokens}. Sells without a known basis are skipped."""
    lots: dict[str, list[list[float]]] = {}
    out = []
    for t in sorted(swaps, key=lambda x: x["ts"]):
        sol, tok = t.get("sol"), t.get("tokens")
        if not sol or not tok or sol <= 0 or tok <= 0:
            continue
        L = lots.setdefault(t["mint"], [])
        if t["side"] == "buy":
            L.append([t["ts"], tok, sol])
            continue
        need, cost, got, holdw = tok, 0.0, 0.0, 0.0
        while need > 1e-12 and L:
            lot = L[0]
            take = min(need, lot[1])
            c = lot[2] * take / lot[1]
            cost += c
            got += take
            holdw += (t["ts"] - lot[0]) * take
            lot[1] -= take
            lot[2] -= c
            need -= take
            if lot[1] <= 1e-12:
                L.pop(0)
        if got <= 0:
            continue
        proceeds = sol * got / tok
        out.append({"ts": t["ts"], "mint": t["mint"], "pnl_sol": proceeds - cost, "cost_sol": cost,
                    "proceeds_sol": proceeds, "hold_s": holdw / got})
    return out


LUCKY_SHARE = 0.75      # one coin made this much of all gains = luck, not skill (rule from GMGN's Wallet Analysis skill, MIT)


def period_stats(closes: list[dict], swaps: list[dict], now: float, secs: float | None, sol_usd: float) -> dict:
    lo = 0 if secs is None else now - secs
    cs = [c for c in closes if c["ts"] >= lo]
    n_sw = sum(1 for s in swaps if s["ts"] >= lo)
    pnl = sum(c["pnl_sol"] for c in cs)
    cost = sum(c["cost_sol"] for c in cs)
    wins = sum(1 for c in cs if c["pnl_sol"] > 0)
    best = max(cs, key=lambda c: c["pnl_sol"], default=None)
    gains: dict[str, float] = {}          # per coin: one coin sold in pieces is still one win
    for c in cs:
        gains[c["mint"]] = gains.get(c["mint"], 0.0) + c["pnl_sol"]
    won = [g for g in gains.values() if g > 0]
    lucky = len(won) >= 3 and len(gains) >= 8 and max(won) >= LUCKY_SHARE * sum(won)
    return {"pnl_usd": round(pnl * sol_usd, 2), "pnl_sol": round(pnl, 4),
            "ret_pct": round(pnl / cost * 100, 1) if cost > 0 else None,
            "win_rate": round(wins / len(cs) * 100) if cs else None, "closed": len(cs), "trades": n_sw, "lucky": lucky,
            "avg_hold_s": round(sum(c["hold_s"] for c in cs) / len(cs)) if cs else None,
            "top_win": ({"mint": best["mint"], "pnl_usd": round(best["pnl_sol"] * sol_usd, 2)} if best and best["pnl_sol"] > 0 else None)}


def is_bot(swaps: list[dict], closes: list[dict]) -> bool:
    if len(swaps) >= 50:
        span_h = max(0.25, (max(s["ts"] for s in swaps) - min(s["ts"] for s in swaps)) / 3600)
        if len(swaps) / span_h > 120:
            return True
    if len(closes) >= 20:
        h = sorted(c["hold_s"] for c in closes)
        if h[len(h) // 2] < 10:
            return True
    return False


def style_tag(swaps: list[dict], closes: list[dict], age_fn=None) -> str:
    """Sniper / Scalper / Conviction / Swing."""
    if age_fn:
        ages = [a for a in (age_fn(s["mint"], s["ts"]) for s in swaps if s["side"] == "buy") if a is not None]
        if len(ages) >= 5 and sum(1 for a in ages if a <= 300) / len(ages) >= 0.4:
            return "Sniper"
    holds = sorted(c["hold_s"] for c in closes)
    med = holds[len(holds) // 2] if holds else None
    if med is not None and med < 900 and len(swaps) >= 30:
        return "Scalper"
    if med is not None and med >= 6 * 3600 and len(closes) <= 12:
        return "Conviction"
    if med is not None and med < 900:
        return "Scalper"
    return "Swing"


def rank_change(prev: int | None, cur: int) -> dict:
    if prev is None:
        return {"dir": "new", "n": 0}
    if prev > cur:
        return {"dir": "up", "n": prev - cur}
    if prev < cur:
        return {"dir": "down", "n": cur - prev}
    return {"dir": "same", "n": 0}


def quality(st7: dict | None, last_ts: float | None, bot: bool, now: float, trades_total: int = 0) -> dict | None:
    """Score a wallet 0-100 from its 7D stats. None = no data yet (unscored)."""
    if st7 is None or (not st7["closed"] and not trades_total):
        return None
    flags = []
    if bot:
        flags.append("bot")
    if st7["pnl_usd"] < 0 or (st7["closed"] == 0 and trades_total):
        flags.append("losing" if st7["pnl_usd"] < 0 else "no wins")
    wr = st7["win_rate"]
    if wr is not None and st7["closed"] >= 5 and wr < 40:
        flags.append("win<40%")
    if st7.get("lucky"):
        flags.append("one lucky win")
    if last_ts is None or now - last_ts > 3 * 86400:
        flags.append("inactive")
    score = 0
    score += 30 if st7["pnl_usd"] > 0 else 0
    score += int(30 * (wr or 0) / 100)
    score += min(15, st7["closed"] * 3)
    score += 15 if (last_ts and now - last_ts <= 3 * 86400) else 0
    score += 10 if not bot else 0
    score = max(0, min(100, score)) if not bot else min(score, 30)
    return {"score": score, "flags": flags, "weak": bool(flags)}


# ----------------------------------------------------------------- engine
class Leaders:
    def __init__(self, store, feed, smart, alerts=None, coin=None):
        self.store, self.feed, self.smart, self.alerts, self.coin = store, feed, smart, alerts, coin
        self.helius = getattr(feed, "helius", None)
        self.view: dict = {"periods": {}, "stats": {}, "ts": 0}
        self._backoff_until = 0.0
        self._last_call = 0.0
        self._gtfa_ok = True
        self._last_recompute = 0.0
        self._last_discover = 0.0
        self._rot_day = ""
        self._task = None
        with store.lock:
            store.db.executescript("""
            CREATE TABLE IF NOT EXISTS leaders_wallets(address TEXT PRIMARY KEY, source TEXT, found_mint TEXT,
              first_seen REAL, last_fetch REAL DEFAULT 0, last_ts REAL DEFAULT 0, dropped INTEGER DEFAULT 0);
            CREATE TABLE IF NOT EXISTS leaders_swaps(address TEXT, sig TEXT, ts REAL, side TEXT, mint TEXT, sol REAL, tokens REAL,
              PRIMARY KEY(address, sig, mint, side));
            CREATE TABLE IF NOT EXISTS leaders_mints(mint TEXT PRIMARY KEY, ts REAL, status TEXT);
            CREATE TABLE IF NOT EXISTS leaders_rank(day TEXT, period TEXT, address TEXT, rank INTEGER, pnl_usd REAL, ret_pct REAL,
              PRIMARY KEY(day, period, address));
            CREATE TABLE IF NOT EXISTS leaders_meta(k TEXT PRIMARY KEY, v TEXT);
            """)
            store.db.commit()

    # ---- budget
    @property
    def enabled(self) -> bool:
        return bool(self.helius and getattr(self.helius, "enabled", False))

    def _meta(self, k, default=None):
        with self.store.lock:
            r = self.store.db.execute("SELECT v FROM leaders_meta WHERE k=?", (k,)).fetchone()
        return r["v"] if r else default

    def _set_meta(self, k, v):
        with self.store.lock:
            self.store.db.execute("INSERT OR REPLACE INTO leaders_meta(k, v) VALUES(?,?)", (k, str(v)))
            self.store.db.commit()

    def credits_used(self, now: float | None = None) -> int:
        day = datetime.fromtimestamp(now or time.time(), TZ).strftime("%Y-%m-%d")
        return int(self._meta("credits", "0")) if self._meta("credits_day") == day else 0

    def _spend(self, n: int):
        day = datetime.now(TZ).strftime("%Y-%m-%d")
        used = self.credits_used() + n
        self._set_meta("credits_day", day)
        self._set_meta("credits", used)
        try:
            self.helius._charge(n)
        except Exception:  # noqa: BLE001
            pass

    def budget_left(self) -> int:
        return max(0, DAILY_CREDITS - self.credits_used())

    # ---- pool
    def _tracked(self) -> list[str]:
        return [w["address"] for w in self.smart.wallets()]

    def add_candidate(self, addr: str, source: str = "found", mint: str | None = None) -> bool:
        if check_address(addr) or addr in NO_PROGRAMS:
            return False
        with self.store.lock:
            if self.store.db.execute("SELECT 1 FROM leaders_wallets WHERE address=?", (addr,)).fetchone():
                return False
            n = self.store.db.execute("SELECT COUNT(*) c FROM leaders_wallets WHERE dropped=0").fetchone()["c"]
            if n >= POOL_MAX:
                return False
            self.store.db.execute("INSERT INTO leaders_wallets(address, source, found_mint, first_seen) VALUES(?,?,?,?)",
                                  (addr, source, mint, time.time()))
            self.store.db.commit()
        return True

    def sync_tracked(self):
        tr = set(self._tracked())
        with self.store.lock:
            for a in tr:
                self.store.db.execute("INSERT OR IGNORE INTO leaders_wallets(address, source, first_seen) VALUES(?,?,?)",
                                      (a, "smart", time.time()))
                self.store.db.execute("UPDATE leaders_wallets SET source='smart', dropped=0 WHERE address=?", (a,))
            self.store.db.execute("UPDATE leaders_wallets SET source='found' WHERE source='smart' AND address NOT IN (%s)"
                                  % ",".join("?" * len(tr)) if tr else "UPDATE leaders_wallets SET source='found' WHERE source='smart'",
                                  tuple(tr))
            self.store.db.commit()

    def pool_counts(self) -> dict:
        with self.store.lock:
            r = self.store.db.execute("SELECT COUNT(*) c, SUM(source='smart') s FROM leaders_wallets WHERE dropped=0").fetchone()
        return {"total": r["c"] or 0, "tracked": int(r["s"] or 0), "max": POOL_MAX}

    # ---- helius fetch
    async def _post(self, method: str, params, cost: int):
        h = self.helius
        if not self.enabled or not h.client or time.time() < self._backoff_until:
            return None, "off"
        if self.budget_left() < cost or not h.can_spend(cost):
            return None, "budget"
        gap = CALL_GAP_S - (time.time() - self._last_call)
        if gap > 0:
            await asyncio.sleep(gap)
        self._last_call = time.time()
        try:
            r = await h.client.post(h._url, json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params}, timeout=30)
        except Exception:  # noqa: BLE001
            return None, "net"
        if r.status_code == 429:
            self._backoff_until = time.time() + BACKOFF_429_S
            log.warning("leaders: helius 429, backing off %ss", BACKOFF_429_S)
            return None, "429"
        if r.status_code != 200:
            return None, f"http{r.status_code}"
        try:
            j = r.json()
        except ValueError:
            return None, "json"
        if j.get("error"):
            return None, "err:" + str((j["error"] or {}).get("code"))
        return j.get("result"), "ok"

    async def fetch_wallet(self, addr: str, since_ts: float, first: bool) -> tuple[list[dict], float] | None:
        """New swaps for one wallet. Returns (swaps, newest_ts) or None on failure."""
        sol_usd = float(getattr(self.feed, "sol_usd", 0) or 0)
        swaps: list[dict] = []
        newest = since_ts
        token = None
        pages = MAX_PAGES["first" if first else "incr"]
        if self._gtfa_ok:
            for _ in range(pages):
                opts = {"transactionDetails": "full", "encoding": "jsonParsed", "maxSupportedTransactionVersion": 0,
                        "limit": 100, "sortOrder": "desc", "filters": {"status": "succeeded", "tokenAccounts": "balanceChanged"}}
                if since_ts:
                    opts["filters"]["blockTime"] = {"gte": int(since_ts) + 1}
                if token:
                    opts["paginationToken"] = token
                res, why = await self._post("getTransactionsForAddress", [addr, opts], 10)
                if res is None:
                    if why.startswith("err:"):
                        self._gtfa_ok = False
                        log.warning("leaders: getTransactionsForAddress unavailable (%s); limited fallback for tracked wallets", why)
                        break
                    return None if not swaps else (swaps, newest)
                data = res.get("data") if isinstance(res, dict) else res
                data = data or []
                self._spend(10 * max(1, math.ceil(len(data) / 100)))
                for tx in data:
                    bt = float(tx.get("blockTime") or 0)
                    sig = ((tx.get("transaction") or {}).get("signatures") or [""])[0]
                    newest = max(newest, bt)
                    for t in parse_trades(tx, addr, sol_usd):
                        if t.get("sol_amount"):
                            swaps.append({"sig": sig, "ts": bt, "side": t["side"], "mint": t["mint"],
                                          "sol": t["sol_amount"], "tokens": t["token_amount"]})
                token = res.get("paginationToken") if isinstance(res, dict) else None
                if not token or len(data) < 100:
                    break
            else:
                return swaps, newest
            if self._gtfa_ok:
                return swaps, newest
        # fallback: tracked wallets only, 25 txs (~26 credits)
        if addr not in set(self._tracked()):
            return None
        sigs, _ = await self._post("getSignaturesForAddress", [addr, {"limit": 25}], 1)
        if not sigs:
            return None
        self._spend(1)
        for s in sigs:
            if s.get("err") is not None or float(s.get("blockTime") or 0) <= since_ts:
                continue
            tx, _ = await self._post("getTransaction", [s["signature"], {"encoding": "jsonParsed", "maxSupportedTransactionVersion": 0}], 1)
            self._spend(1)
            bt = float(s.get("blockTime") or 0)
            newest = max(newest, bt)
            for t in parse_trades(tx, addr, sol_usd):
                if t.get("sol_amount"):
                    swaps.append({"sig": s["signature"], "ts": bt, "side": t["side"], "mint": t["mint"],
                                  "sol": t["sol_amount"], "tokens": t["token_amount"]})
        return swaps, newest

    def store_swaps(self, addr: str, swaps: list[dict], newest: float):
        with self.store.lock:
            self.store.db.executemany(
                "INSERT OR IGNORE INTO leaders_swaps(address, sig, ts, side, mint, sol, tokens) VALUES(?,?,?,?,?,?,?)",
                [(addr, s["sig"], s["ts"], s["side"], s["mint"], s["sol"], s["tokens"]) for s in swaps])
            self.store.db.execute("UPDATE leaders_wallets SET last_fetch=?, last_ts=MAX(last_ts, ?) WHERE address=?",
                                  (time.time(), newest, addr))
            self.store.db.execute("DELETE FROM leaders_swaps WHERE ts < ?", (time.time() - 45 * 86400,))
            self.store.db.commit()

    def next_due(self, now: float | None = None) -> dict | None:
        """Stalest wallet first: tracked every 4h, ranked found every 24h, the rest every 72h; never-fetched first."""
        now = time.time() if now is None else now
        top = {r["address"] for r in (self.view["periods"].get("7d") or [])[:150]}
        with self.store.lock:
            rows = [dict(r) for r in self.store.db.execute("SELECT * FROM leaders_wallets WHERE dropped=0")]
        best, best_key = None, None
        for r in rows:
            age = now - (r["last_fetch"] or 0)
            if not r["last_fetch"]:
                key = (0 if r["source"] == "smart" else 1, -age)
            else:
                lim = TRACKED_REFRESH_S if r["source"] == "smart" else FOUND_TOP_REFRESH_S if r["address"] in top else FOUND_REFRESH_S
                if age < lim:
                    continue
                key = (2, -(age / lim))
            if best_key is None or key < best_key:
                best, best_key = r, key
        return best

    # ---- compute
    def _age_fn(self):
        toks = self.feed.tokens

        def f(mint, ts):
            c = (toks.get(mint) or {}).get("created_ms")
            return ts - c / 1000 if c else None
        return f

    def recompute(self, now: float | None = None) -> dict:
        now = time.time() if now is None else now
        sol_usd = float(getattr(self.feed, "sol_usd", 0) or 0) or 150.0
        with self.store.lock:
            ws = [dict(r) for r in self.store.db.execute("SELECT * FROM leaders_wallets WHERE dropped=0")]
            by: dict[str, list[dict]] = {}
            for r in self.store.db.execute("SELECT address, sig, ts, side, mint, sol, tokens FROM leaders_swaps"):
                by.setdefault(r["address"], []).append(dict(r))
        age_fn = self._age_fn()
        stats, ranked = {}, {p: [] for p in PERIODS}
        tracked = set(self._tracked())
        for w in ws:
            sw = by.get(w["address"]) or []
            if not sw and not w["last_fetch"]:
                continue
            cl = fifo_closes(sw)
            bot = is_bot(sw, cl)
            per = {p: period_stats(cl, sw, now, s, sol_usd) for p, s in PERIODS.items()}
            last = max((s["ts"] for s in sw), default=None)
            q = quality(per["7d"], last, bot, now, len(sw)) if sw else None
            tag = style_tag(sw, cl, age_fn) if sw else None
            stats[w["address"]] = {"per": per, "bot": bot, "tag": tag, "last_ts": last, "q": q, "tracked": w["address"] in tracked,
                                   "source": w["source"], "swaps": len(sw)}
            if bot:
                continue
            for p in PERIODS:
                if per[p]["closed"] and per[p]["pnl_usd"] > 0:
                    ranked[p].append((per[p]["pnl_usd"], w["address"]))
        periods = {}
        for p, rs in ranked.items():
            rs.sort(reverse=True)
            periods[p] = [{"address": a, "rank": i + 1} for i, (_, a) in enumerate(rs[:KEEP])]
        day = datetime.fromtimestamp(now, TZ).strftime("%Y-%m-%d")
        prev = self._prev_ranks(day)
        for p, rows in periods.items():
            for r in rows:
                r["chg"] = rank_change(prev.get(p, {}).get(r["address"]), r["rank"])
        self._snapshot(day, periods, stats)
        self.view = {"periods": periods, "stats": stats, "ts": int(now), "day": day}
        self._last_recompute = now
        return self.view

    def _prev_ranks(self, day: str) -> dict:
        with self.store.lock:
            d = self.store.db.execute("SELECT MAX(day) d FROM leaders_rank WHERE day<?", (day,)).fetchone()["d"]
            if not d:
                return {}
            out: dict = {}
            for r in self.store.db.execute("SELECT period, address, rank FROM leaders_rank WHERE day=?", (d,)):
                out.setdefault(r["period"], {})[r["address"]] = r["rank"]
        return out

    def _snapshot(self, day: str, periods: dict, stats: dict):
        """Today's snapshot is overwritten on every recompute, so the last one before local midnight is the baseline."""
        with self.store.lock:
            self.store.db.execute("DELETE FROM leaders_rank WHERE day=?", (day,))
            self.store.db.executemany(
                "INSERT INTO leaders_rank(day, period, address, rank, pnl_usd, ret_pct) VALUES(?,?,?,?,?,?)",
                [(day, p, r["address"], r["rank"], stats[r["address"]]["per"][p]["pnl_usd"], stats[r["address"]]["per"][p]["ret_pct"])
                 for p, rows in periods.items() for r in rows])
            self.store.db.execute("DELETE FROM leaders_rank WHERE day < ?", ((datetime.strptime(day, "%Y-%m-%d") - timedelta(days=14)).strftime("%Y-%m-%d"),))
            self.store.db.commit()

    # ---- views
    def _sym(self, mint: str) -> str:
        return (self.feed.tokens.get(mint) or {}).get("symbol") or short_addr(mint)

    def row(self, addr: str, rank: int | None, chg: dict | None, period: str) -> dict:
        s = self.view["stats"].get(addr) or {}
        p = (s.get("per") or {}).get(period) or {}
        tw = p.get("top_win")
        return {"rank": rank, "chg": chg or {"dir": "same", "n": 0}, "address": addr, "short": short_addr(addr),
                "tag": s.get("tag"), "pnl_usd": p.get("pnl_usd"), "ret_pct": p.get("ret_pct"), "win_rate": p.get("win_rate"),
                "trades": p.get("trades"), "closed": p.get("closed"), "avg_hold_s": p.get("avg_hold_s"),
                "top_win": ({**tw, "symbol": self._sym(tw["mint"])} if tw else None),
                "tracked": bool(s.get("tracked")), "source": s.get("source"), "last_ts": s.get("last_ts")}

    def board(self, period: str = "24h", offset: int = 0, limit: int = 25) -> dict:
        period = period if period in PERIODS else "24h"
        rows = self.view["periods"].get(period) or []
        out = [self.row(r["address"], r["rank"], r["chg"], period) for r in rows[offset:offset + limit]]
        return {"period": period, "rows": out, "total": len(rows), "offset": offset, "ts": self.view.get("ts"),
                "enabled": self.enabled, "pool": self.pool_counts(), "credits": self.credits_status(),
                "sol_usd": getattr(self.feed, "sol_usd", None)}

    def credits_status(self) -> dict:
        return {"used_today": self.credits_used(), "daily": DAILY_CREDITS, "per_hour": round(DAILY_CREDITS / 24),
                "calls_per_hour": round(DAILY_CREDITS / 24 / 10, 1), "gtfa": self._gtfa_ok, "backoff": self._backoff_until > time.time()}

    def detail(self, addr: str) -> dict | None:
        s = self.view["stats"].get(addr)
        if not s:
            return None
        with self.store.lock:
            sw = [dict(r) for r in self.store.db.execute(
                "SELECT ts, side, mint, sol, tokens FROM leaders_swaps WHERE address=? ORDER BY ts DESC LIMIT 12", (addr,))]
        sol_usd = float(getattr(self.feed, "sol_usd", 0) or 0)
        return {"address": addr, "tag": s["tag"], "per": s["per"], "tracked": s["tracked"], "bot": s["bot"],
                "recent": [{"ts": x["ts"], "side": x["side"], "symbol": self._sym(x["mint"]), "mint": x["mint"],
                            "sol": round(x["sol"], 3), "usd": round(x["sol"] * sol_usd, 2)} for x in sw]}

    def smart_info(self, addr: str) -> dict | None:
        """Per tracked wallet: score, flags, 24H/7D PnL, win rate, last trade. None if not scored yet."""
        s = self.view["stats"].get(addr)
        if not s or not s["swaps"]:
            return None
        q = s["q"] or {"score": None, "flags": [], "weak": False}
        rk = next((r["rank"] for r in self.view["periods"].get("7d", []) if r["address"] == addr), None)
        return {"score": q["score"], "flags": q["flags"], "weak": q["weak"], "tag": s["tag"], "rank": rk,
                "pnl24_usd": s["per"]["24h"]["pnl_usd"], "pnl7_usd": s["per"]["7d"]["pnl_usd"],
                "win_rate": s["per"]["7d"]["win_rate"], "trades7": s["per"]["7d"]["trades"], "last_ts": s["last_ts"]}

    def is_good(self, addr: str) -> bool:
        """Counts toward the smart signal? Unscored wallets count (no data yet); scored ones need score >= 40 and not weak."""
        s = self.view["stats"].get(addr)
        if not s or not s["q"]:
            # not measured yet: a seeded wallet uses its starting weight (high/medium count, low does not)
            sq = self.smart.seed_quality(addr) if self.smart is not None and hasattr(self.smart, "seed_quality") else None
            return True if sq is None else sq >= 40
        return not s["q"]["weak"] and (s["q"]["score"] or 0) >= 40

    def is_top(self, addr: str, n: int = 10) -> bool:
        return any(r["address"] == addr and r["rank"] <= n for r in self.view["periods"].get("7d", []))

    def smart_summary(self, addrs: list[str]) -> dict:
        infos = [self.smart_info(a) for a in addrs]
        wr = [i["win_rate"] for i in infos if i and i["win_rate"] is not None]
        return {"avg_win": round(sum(wr) / len(wr)) if wr else None,
                "pnl24_usd": round(sum(i["pnl24_usd"] for i in infos if i), 2) if any(infos) else None,
                "weak": sum(1 for i in infos if i and i["weak"])}

    def replace_weak(self) -> dict:
        """Swap flagged tracked wallets for the best unflagged 7D earners. Keeps the 20 cap."""
        weak = [w for w in self.smart.wallets() if (self.smart_info(w["address"]) or {}).get("weak")]
        tracked = set(self._tracked())
        cands = []
        for r in self.view["periods"].get("7d", []):
            a = r["address"]
            s = self.view["stats"].get(a) or {}
            q, p7 = s.get("q"), (s.get("per") or {}).get("7d") or {}
            if a in tracked or not q or q["weak"] or s.get("bot") or (q["score"] or 0) < 50 or (p7.get("closed") or 0) < 3:
                continue
            cands.append((a, r["rank"]))
        swapped = []
        for w in weak:
            if not cands:
                break
            a, rk = cands.pop(0)
            self.smart.remove_wallet(w["address"])
            self.smart.add_wallet(a, f"🏆#{rk}")
            swapped.append({"out": w["address"], "in": a, "rank": rk})
        self.sync_tracked()
        self.recompute()
        return {"weak": len(weak), "swapped": len(swapped), "swaps": swapped}

    def add_to_smart(self, addr: str) -> dict:
        s = self.view["stats"].get(addr) or {}
        rk = next((r["rank"] for r in self.view["periods"].get("7d", []) if r["address"] == addr), None)
        self.smart.add_wallet(addr, f"🏆#{rk}" if rk else "")  # raises ValueError at the cap / bad address
        self.sync_tracked()
        return {"ok": True}

    def mine(self, uid: int) -> dict:
        """The desk agent's own realized PnL (source='agent') and where it would rank on the board."""
        sol_usd = float(getattr(self.feed, "sol_usd", 0) or 0) or 150.0
        now = time.time()
        with self.store.lock:
            rows = [dict(r) for r in self.store.db.execute(
                "SELECT ts, sol, pnl_sol FROM trades WHERE user_id=? AND source='agent' AND side='sell' AND pnl_sol IS NOT NULL", (uid,))]
        out = {}
        for p, secs in PERIODS.items():
            rs = [r for r in rows if secs is None or r["ts"] >= now - secs]
            pnl = sum(r["pnl_sol"] for r in rs) * sol_usd
            cost = sum(max(1e-9, r["sol"] - r["pnl_sol"]) for r in rs)
            board = self.view["periods"].get(p) or []
            above = sum(1 for r in board if (self.view["stats"][r["address"]]["per"][p]["pnl_usd"] or 0) > pnl)
            out[p] = {"pnl_usd": round(pnl, 2), "ret_pct": round(sum(r["pnl_sol"] for r in rs) / cost * 100, 1) if rs else None,
                      "closed": len(rs), "win_rate": round(sum(1 for r in rs if r["pnl_sol"] > 0) / len(rs) * 100) if rs else None,
                      "rank": (above + 1) if rs and pnl > 0 else None, "of": len(board) + (1 if rs and pnl > 0 else 0)}
        days = []
        for i in range(6, -1, -1):
            d0 = datetime.now(TZ).replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=i)
            a, b = d0.timestamp(), d0.timestamp() + 86400
            days.append({"day": d0.strftime("%a"), "pnl_usd": round(sum(r["pnl_sol"] for r in rows if a <= r["ts"] < b) * sol_usd, 2)})
        return {"periods": out, "days": days}

    # ---- discovery
    def runner_mints(self) -> list[str]:
        seen, out = set(), []
        with self.store.lock:
            ms = [r["mint"] for r in self.store.db.execute(
                "SELECT mint FROM alerts WHERE hit2x=1 ORDER BY alert_ts DESC LIMIT 300")]
            done = {r["mint"] for r in self.store.db.execute("SELECT mint FROM leaders_mints")}
        for m in ms + [m for m, t in list(self.feed.tokens.items())
                       if max(t.get("chg_h1") or 0, t.get("chg_h6") or 0, t.get("chg_h24") or 0) >= 100]:
            if m not in seen and m not in done:
                seen.add(m)
                out.append(m)
        return out

    @staticmethod
    def pick_sellers(trades: list[dict]) -> list[str]:
        """Wallets that sold a runner at a profit-looking size: sells >= buys and >= $150, or >= $500 sold."""
        agg: dict[str, list[float]] = {}
        for t in trades:
            w = t.get("wallet")
            if not w:
                continue
            a = agg.setdefault(w, [0.0, 0.0])
            a[0 if t["side"] == "buy" else 1] += t.get("usd") or 0
        ok = [(a[1], w) for w, a in agg.items() if (a[1] >= 150 and a[1] >= a[0]) or a[1] >= 500]
        ok.sort(reverse=True)
        return [w for _, w in ok]

    async def discover(self, limit: int = MINTS_PER_CYCLE) -> int:
        if not self.coin:
            return 0
        from .coin import parse_trades as gt_trades
        added = 0
        for m in self.runner_mints()[:limit]:
            pool = self.coin.pool(m)
            status = "nopool"
            if pool:
                d = await self.coin.gt(f"/pools/{pool}/trades")
                rows = gt_trades((d or {}).get("data") or [], None) if d else []
                status = "ok" if rows else "empty"
                pools = {str((t.get("pool") or "")) for t in self.feed.tokens.values()}
                for w in self.pick_sellers(rows)[:15]:
                    if w not in pools and self.add_candidate(w, "found", m):
                        added += 1
            with self.store.lock:
                self.store.db.execute("INSERT OR REPLACE INTO leaders_mints(mint, ts, status) VALUES(?,?,?)", (m, time.time(), status))
                self.store.db.commit()
        return added

    # ---- loop
    async def tick(self):
        now = time.time()
        self.sync_tracked()
        w = self.next_due(now) if self.enabled else None
        if w and self.budget_left() >= 10:
            res = await self.fetch_wallet(w["address"], w["last_ts"] or 0, not w["last_fetch"])
            if res is not None:
                self.store_swaps(w["address"], *res)
                if w["source"] != "smart" and not res[0] and not w["last_ts"]:
                    with self.store.lock:   # empty history: not a trader worth a slot
                        self.store.db.execute("UPDATE leaders_wallets SET dropped=1 WHERE address=?", (w["address"],))
                        self.store.db.commit()
            else:
                with self.store.lock:   # failed fetch: retry in ~1h, not immediately
                    self.store.db.execute("UPDATE leaders_wallets SET last_fetch=? WHERE address=?", (now - 3 * 3600, w["address"]))
                    self.store.db.commit()
        if now - self._last_discover >= DISCOVER_S:
            self._last_discover = now
            try:
                await self.discover()
            except Exception:  # noqa: BLE001
                log.exception("leaders discover")
        if now - self._last_recompute >= RECOMPUTE_S:
            self.recompute(now)
            day = datetime.fromtimestamp(now, TZ).strftime("%Y-%m-%d")
            if self.smart.cfg().get("auto_rotate") and self._rot_day != day and self.view["stats"]:
                self._rot_day = day
                r = self.replace_weak()
                log.info("leaders: auto-rotate swapped %s wallets", r["swapped"])

    async def run(self):
        await asyncio.sleep(5)
        try:
            self.recompute()
        except Exception:  # noqa: BLE001
            log.exception("leaders first recompute")
        while True:
            try:
                await self.tick()
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001
                log.exception("leaders tick")
            await asyncio.sleep(CALL_GAP_S)

    def start(self):
        if not self._task:
            self._task = asyncio.create_task(self.run(), name="leaders")

    async def stop(self):
        if self._task:
            self._task.cancel()
            self._task = None
