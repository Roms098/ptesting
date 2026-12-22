"""Smart-wallet tracking (PAPER desk). Public Solana addresses only; never accepts private keys or seeds.

Polls tracked wallets through the existing Helius RPC (HELIUS_API_KEY). Without a key the tracker is off.
Each RPC call counts against the shared Helius daily credit cap. The key is never logged.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import random
import time

log = logging.getLogger("smart")

MAX_WALLETS = 40
SEED_QUALITY = {"high": 75.0, "medium": 55.0, "low-medium": 42.0, "low": 30.0}   # starting quality (leaders.is_good needs >= 40)
SEED_PATH = os.path.join(os.path.dirname(__file__), "seed_smart_wallets.json")
CYCLE_S = 18            # each wallet roughly every 15-20s
MAX_RPC_PER_MIN = 60    # tracker's own ceiling on top of the Helius daily cap
BACKOFF_429_S = 120
B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
SOL = "So11111111111111111111111111111111111111112"
QUOTE_MINTS = {
    SOL,
    "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",  # USDC
    "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",  # USDT
}
def short_addr(a: str) -> str:
    a = a or ""
    return a[:4] + "…" + a[-4:] if len(a) > 8 else a


DEFAULTS = {"min_wallets": 2, "window_min": 30, "bonus": 10, "quality_gate": 1, "solo_top10": 1, "auto_rotate": 0}


def b58decode(s: str) -> bytes | None:
    n = 0
    for ch in s:
        i = B58.find(ch)
        if i < 0:
            return None
        n = n * 58 + i
    raw = n.to_bytes((n.bit_length() + 7) // 8, "big") if n else b""
    pad = len(s) - len(s.lstrip("1"))
    return b"\x00" * pad + raw


def check_address(addr: str) -> str | None:
    """Return an error, or None if this is a plausible public Solana address."""
    a = (addr or "").strip()
    if not a:
        return "Paste a wallet address."
    if any(c.isspace() for c in a) or a.startswith("[") or "," in a or len(a) > 44:
        return "That looks like a private key or seed phrase. Only paste a public wallet address."
    if len(a) < 32:
        return "Solana addresses are 32–44 characters."
    raw = b58decode(a)
    if raw is None:
        return "Not a base58 Solana address."
    if len(raw) != 32:
        return "That isn't a 32-byte public address (private keys are rejected)."
    return None


def _amt(b) -> float:
    ui = (b or {}).get("uiTokenAmount") or {}
    try:
        if ui.get("uiAmount") is not None:
            return float(ui["uiAmount"])
        return float(ui.get("amount") or 0) / (10 ** int(ui.get("decimals") or 0))
    except (TypeError, ValueError):
        return 0.0


def _quote_sol(pre: dict, post: dict, tx: dict, wallet: str, sol_usd: float = 0.0) -> float:
    """Signed SOL-equivalent quote delta for the wallet (negative = spent). USDC/USDT converted when sol_usd is known."""
    delta = 0.0
    keys = ((tx.get("transaction") or {}).get("message") or {}).get("accountKeys") or []
    meta = tx.get("meta") or {}
    for i, k in enumerate(keys):
        pk = k.get("pubkey") if isinstance(k, dict) else k
        if pk == wallet:
            pb, qb = meta.get("preBalances") or [], meta.get("postBalances") or []
            if i < len(pb) and i < len(qb):
                delta += (qb[i] - pb[i]) / 1_000_000_000
            break
    delta += post.get(SOL, 0.0) - pre.get(SOL, 0.0)
    if sol_usd and sol_usd > 0:
        for m in QUOTE_MINTS:
            if m == SOL:
                continue
            delta += (post.get(m, 0.0) - pre.get(m, 0.0)) / sol_usd
    return delta


def parse_trades(tx: dict | None, wallet: str, sol_usd: float = 0.0) -> list[dict]:
    """Buys and sells: non-quote token up + quote down, or token down + quote up. sol_amount is abs quote delta."""
    if not tx or not isinstance(tx, dict):
        return []
    meta = tx.get("meta") or {}
    if meta.get("err"):
        return []

    def by_mint(rows):
        out: dict[str, float] = {}
        for b in rows or []:
            if b.get("owner") == wallet and b.get("mint"):
                out[b["mint"]] = out.get(b["mint"], 0.0) + _amt(b)
        return out

    pre, post = by_mint(meta.get("preTokenBalances")), by_mint(meta.get("postTokenBalances"))
    quote = _quote_sol(pre, post, tx, wallet, sol_usd)
    buys, sells = [], []
    for m in set(pre) | set(post):
        if m in QUOTE_MINTS:
            continue
        d = post.get(m, 0.0) - pre.get(m, 0.0)
        if d > 1e-12:
            buys.append((m, d))
        elif d < -1e-12:
            sells.append((m, -d))
    out = []
    if quote < -0.001 and buys:
        sol = abs(quote) if len(buys) == 1 else None
        for m, amt in buys:
            out.append({"side": "buy", "mint": m, "token_amount": amt, "sol_amount": sol})
    if quote > 0.001 and sells:
        sol = quote if len(sells) == 1 else None
        for m, amt in sells:
            out.append({"side": "sell", "mint": m, "token_amount": amt, "sol_amount": sol})
    return out


def parse_buys(tx: dict | None, wallet: str) -> list[str]:
    """Mints the wallet bought in this tx (compat wrapper)."""
    return [t["mint"] for t in parse_trades(tx, wallet) if t["side"] == "buy"]


def sell_pnl(prior_buys: list[tuple[float, float]], sol_out: float | None, tokens_out: float | None) -> float | None:
    """PnL% from average SOL-in vs this sell's SOL-out, by token proportion. None if we lack a basis."""
    if not prior_buys or not sol_out or not tokens_out or sol_out <= 0 or tokens_out <= 0:
        return None
    sol_in = sum(s for s, t in prior_buys if s and t and s > 0 and t > 0)
    tok_in = sum(t for s, t in prior_buys if s and t and s > 0 and t > 0)
    if sol_in <= 0 or tok_in <= 0:
        return None
    cost = (sol_in / tok_in) * tokens_out
    if cost <= 0:
        return None
    return (sol_out - cost) / cost * 100.0


def signal_counts(buys: list[tuple[str, str, float]], min_wallets: int, window_s: float, now: float | None = None) -> dict[str, int]:
    """{mint: distinct wallets} for mints bought by >= min_wallets tracked wallets within the window."""
    now = time.time() if now is None else now
    seen: dict[str, set] = {}
    for wallet, mint, ts in buys:
        if now - ts <= window_s:
            seen.setdefault(mint, set()).add(wallet)
    return {m: len(w) for m, w in seen.items() if len(w) >= max(1, min_wallets)}


def find_clusters(trades: list[dict], min_wallets: int, window_s: float) -> list[dict]:
    """Coins that min_wallets different wallets bought within window_s, newest signal first. trades: {wallet, side, mint, ts, sol_amount, token_amount}.
    ts/price are from the buy that completed the group; sold = how many of its buyers sold any after that."""
    by: dict[str, list[dict]] = {}
    for r in sorted(trades, key=lambda r: r["ts"]):
        by.setdefault(r["mint"], []).append(r)
    out, need = [], max(2, min_wallets)
    for mint, rows in by.items():
        buys = [r for r in rows if r["side"] == "buy"]
        hit = next((b for i, b in enumerate(buys) if len({x["wallet"] for x in buys[:i + 1] if b["ts"] - x["ts"] <= window_s}) >= need), None)
        if hit is None:
            continue
        who = {b["wallet"] for b in buys}
        px = [r["sol_amount"] / r["token_amount"] for r in buys if r["ts"] <= hit["ts"] and r["sol_amount"] and r["token_amount"]]
        out.append({"mint": mint, "ts": hit["ts"], "wallets": len(who), "price_sol": px[-1] if px else None,
                    "sold": len({r["wallet"] for r in rows if r["side"] == "sell" and r["ts"] >= hit["ts"] and r["wallet"] in who})})
    return sorted(out, key=lambda x: -x["ts"])


def find_exits(trades: list[dict], min_wallets: int, window_s: float) -> list[dict]:
    """Coins the wallets sold: group exits first, then newest. group = the most different wallets that sold within one window_s (0 when under
    min_wallets), sol = SOL they took out, stay = wallets seen buying that have not sold any."""
    by: dict[str, list[dict]] = {}
    for r in sorted(trades, key=lambda r: r["ts"]):
        by.setdefault(r["mint"], []).append(r)
    out, need = [], max(2, min_wallets)
    for mint, rows in by.items():
        sells = [r for r in rows if r["side"] == "sell"]
        if not sells:
            continue
        most = max(len({x["wallet"] for x in sells[:i + 1] if s["ts"] - x["ts"] <= window_s}) for i, s in enumerate(sells))
        who = {s["wallet"] for s in sells}
        out.append({"mint": mint, "ts": sells[-1]["ts"], "wallets": len(who), "group": most if most >= need else 0,
                    "sol": sum(s["sol_amount"] or 0 for s in sells), "stay": len({r["wallet"] for r in rows if r["side"] == "buy"} - who)})
    return sorted(out, key=lambda x: (not x["group"], -x["ts"]))


class SmartTracker:
    def __init__(self, store, feed, engine=None):
        self.store, self.feed, self.engine = store, feed, engine
        self.helius = getattr(feed, "helius", None)
        self._last_sig: dict[str, str | None] = {}
        self._calls: list[float] = []
        self._backoff_until = 0.0
        self._announced: dict[str, int] = {}
        self._hold_alert: dict[tuple, float] = {}
        self._task = None
        self.counts: dict[str, int] = {}
        self.leaders = None   # set by main; scores wallets for the quality-weighted signal
        with store.lock:
            store.db.executescript("""
            CREATE TABLE IF NOT EXISTS smart_wallets(address TEXT PRIMARY KEY, label TEXT, added_at REAL);
            CREATE TABLE IF NOT EXISTS smart_buys(wallet TEXT, mint TEXT, ts REAL, sig TEXT,
              PRIMARY KEY(wallet, mint, sig));
            CREATE TABLE IF NOT EXISTS smart_trades(
              wallet TEXT, side TEXT, mint TEXT, sol_amount REAL, token_amount REAL,
              ts REAL, sig TEXT, pnl_pct REAL,
              PRIMARY KEY(wallet, mint, sig, side));
            CREATE TABLE IF NOT EXISTS smart_cfg(k TEXT PRIMARY KEY, v REAL);
            CREATE TABLE IF NOT EXISTS smart_seed_seen(address TEXT PRIMARY KEY, ts REAL);
            """)
            have = {r[1] for r in store.db.execute("PRAGMA table_info(smart_wallets)")}
            if "source" not in have:
                store.db.execute("ALTER TABLE smart_wallets ADD COLUMN source TEXT")
            if "seed_q" not in have:   # starting quality 0-100 from a seed's public stats (measured quality overrides)
                store.db.execute("ALTER TABLE smart_wallets ADD COLUMN seed_q REAL")
            store.db.commit()
        try:
            self.seed_wallets()
        except Exception:  # noqa: BLE001
            log.exception("smart wallet seed")

    def seed_wallets(self, path: str | None = None) -> list[str]:
        """Merge app/seed_smart_wallets.json into Smart wallets: each seed is added ONCE, only if missing. Seeds are
        remembered in smart_seed_seen, so a wallet the user removed is never re-added. Public addresses only."""
        path = path or SEED_PATH
        if not os.path.exists(path):
            return []
        with open(path, encoding="utf-8") as fh:
            seeds = (json.load(fh) or {}).get("wallets") or []
        added = []
        now = time.time()
        with self.store.lock:
            for w in seeds:
                a = str(w.get("address") or "").strip()
                err = check_address(a)      # base58 that decodes to a 32-byte public key, nothing else
                if err:
                    log.warning("Smart wallet seed skipped (%s): %s", str(w.get("label") or "?")[:32], err)
                    continue
                if self.store.db.execute("SELECT 1 FROM smart_seed_seen WHERE address=?", (a,)).fetchone():
                    continue
                if self.store.db.execute("SELECT 1 FROM smart_wallets WHERE address=?", (a,)).fetchone():
                    self.store.db.execute("INSERT OR IGNORE INTO smart_seed_seen(address, ts) VALUES(?,?)", (a, now))
                    continue
                n = self.store.db.execute("SELECT COUNT(*) c FROM smart_wallets").fetchone()["c"]
                if n >= MAX_WALLETS:   # list full: not marked as seen, so it is added once a slot frees up
                    log.warning("Smart wallet seed not added (list full, %d max): %s", MAX_WALLETS, str(w.get("label") or "?")[:32])
                    continue
                self.store.db.execute("INSERT OR IGNORE INTO smart_seed_seen(address, ts) VALUES(?,?)", (a, now))
                self.store.db.execute("INSERT INTO smart_wallets(address, label, added_at, source, seed_q) VALUES(?,?,?,?,?)",
                                      (a, str(w.get("label") or "")[:32], now, str(w.get("source") or "seed")[:64],
                                       SEED_QUALITY.get(str(w.get("quality") or "").lower())))
                added.append(a)
            self.store.db.commit()
        if added:
            log.info("Seeded %d smart wallet(s)", len(added))
        return added

    # ---------------------------------------------------------- config / storage
    @property
    def enabled(self) -> bool:
        return bool(self.helius and getattr(self.helius, "enabled", False))

    def cfg(self) -> dict:
        out = dict(DEFAULTS)
        with self.store.lock:
            for r in self.store.db.execute("SELECT k, v FROM smart_cfg"):
                if r["k"] in out:
                    out[r["k"]] = int(r["v"])
        return out

    def save_cfg(self, patch: dict) -> dict:
        lim = {"min_wallets": (1, 20), "window_min": (1, 1440), "bonus": (0, 50), "quality_gate": (0, 1), "solo_top10": (0, 1), "auto_rotate": (0, 1)}
        with self.store.lock:
            for k, (lo, hi) in lim.items():
                if k in patch:
                    try:
                        v = int(float(patch[k]))
                    except (TypeError, ValueError):
                        continue
                    self.store.db.execute("INSERT OR REPLACE INTO smart_cfg(k, v) VALUES(?,?)", (k, max(lo, min(hi, v))))
            self.store.db.commit()
        self.recompute()
        return self.cfg()

    def wallets(self) -> list[dict]:
        with self.store.lock:
            return [dict(r) for r in self.store.db.execute(
                "SELECT address, label, added_at, source, seed_q FROM smart_wallets ORDER BY added_at")]

    def seed_quality(self, address: str) -> float | None:
        with self.store.lock:
            r = self.store.db.execute("SELECT seed_q FROM smart_wallets WHERE address=?", (address,)).fetchone()
        return r["seed_q"] if r and r["seed_q"] is not None else None

    def add_wallet(self, address: str, label: str = "") -> dict:
        err = check_address(address)
        if err:
            raise ValueError(err)
        a = address.strip()
        with self.store.lock:
            n = self.store.db.execute("SELECT COUNT(*) c FROM smart_wallets").fetchone()["c"]
            exists = self.store.db.execute("SELECT 1 FROM smart_wallets WHERE address=?", (a,)).fetchone()
            if not exists and n >= MAX_WALLETS:
                raise ValueError(f"Up to {MAX_WALLETS} wallets.")
            self.store.db.execute("INSERT OR REPLACE INTO smart_wallets(address, label, added_at) VALUES(?,?,?)",
                                  (a, (label or "").strip()[:32], time.time()))
            self.store.db.commit()
        return {"address": a, "label": (label or "").strip()[:32]}

    def remove_wallet(self, address: str) -> None:
        with self.store.lock:
            self.store.db.execute("DELETE FROM smart_wallets WHERE address=?", (address,))
            self.store.db.execute("DELETE FROM smart_buys WHERE wallet=?", (address,))
            self.store.db.execute("DELETE FROM smart_trades WHERE wallet=?", (address,))
            self.store.db.commit()
        self._last_sig.pop(address, None)
        self.recompute()

    def record_buy(self, wallet: str, mint: str, ts: float, sig: str = ""):
        with self.store.lock:
            self.store.db.execute("INSERT OR IGNORE INTO smart_buys(wallet, mint, ts, sig) VALUES(?,?,?,?)",
                                  (wallet, mint, ts, sig))
            self.store.db.execute("DELETE FROM smart_buys WHERE ts < ?", (time.time() - 86400,))
            self.store.db.commit()

    def _trim_trades(self):
        self.store.db.execute("DELETE FROM smart_trades WHERE ts < ?", (time.time() - 86400,))
        n = self.store.db.execute("SELECT COUNT(*) c FROM smart_trades").fetchone()["c"]
        if n > 500:
            self.store.db.execute(
                "DELETE FROM smart_trades WHERE rowid NOT IN (SELECT rowid FROM smart_trades ORDER BY ts DESC LIMIT 500)")

    def record_trade(self, wallet: str, side: str, mint: str, ts: float, sig: str = "",
                     sol_amount: float | None = None, token_amount: float | None = None) -> float | None:
        pnl = None
        with self.store.lock:
            if side == "sell":
                prior = [(r["sol_amount"], r["token_amount"]) for r in self.store.db.execute(
                    "SELECT sol_amount, token_amount FROM smart_trades "
                    "WHERE wallet=? AND mint=? AND side='buy' AND ts<=? AND sol_amount IS NOT NULL AND token_amount IS NOT NULL",
                    (wallet, mint, ts))]
                pnl = sell_pnl(prior, sol_amount, token_amount)
            self.store.db.execute(
                "INSERT OR IGNORE INTO smart_trades(wallet, side, mint, sol_amount, token_amount, ts, sig, pnl_pct) "
                "VALUES(?,?,?,?,?,?,?,?)",
                (wallet, side, mint, sol_amount, token_amount, ts, sig, pnl))
            if side == "buy":
                self.store.db.execute("INSERT OR IGNORE INTO smart_buys(wallet, mint, ts, sig) VALUES(?,?,?,?)",
                                      (wallet, mint, ts, sig))
                self.store.db.execute("DELETE FROM smart_buys WHERE ts < ?", (time.time() - 86400,))
            self._trim_trades()
            self.store.db.commit()
        return pnl


    def recent_buys(self, hours: float = 24, now: float | None = None) -> list[dict]:
        """Every mint any tracked wallet bought in the last `hours`, newest last-buy first (even 1 wallet)."""
        now = time.time() if now is None else now
        labels = {w["address"]: (w.get("label") or "").strip() for w in self.wallets()}
        with self.store.lock:
            rows = self.store.db.execute(
                "SELECT b.wallet, b.mint, b.ts FROM smart_buys b JOIN smart_wallets w ON w.address=b.wallet "
                "WHERE b.ts >= ?", (now - hours * 3600,)).fetchall()
        by: dict[str, dict] = {}
        for r in rows:
            d = by.setdefault(r["mint"], {"wallets": {}, "last_ts": 0.0})
            d["wallets"][r["wallet"]] = max(d["wallets"].get(r["wallet"], 0.0), float(r["ts"]))
            d["last_ts"] = max(d["last_ts"], float(r["ts"]))
        out = []
        for mint, d in by.items():
            names = [labels.get(w) or short_addr(w) for w, _ in sorted(d["wallets"].items(), key=lambda kv: -kv[1])]
            out.append({"mint": mint, "count": len(d["wallets"]), "wallets": names, "last_ts": d["last_ts"]})
        out.sort(key=lambda x: -x["last_ts"])
        seen = {x["mint"] for x in out}
        for m, t in list(self.feed.tokens.items()):
            if m not in seen and t.get("smart_n"):
                t.pop("smart_n", None)
                t.pop("smart_wallets", None)
                t.pop("smart_last_ts", None)
        need = []
        for x in out:
            t = self.feed.tokens.setdefault(x["mint"], {"mint": x["mint"], "source": "smart", "seen": now})
            t["smart_n"] = x["count"]
            t["smart_wallets"] = x["wallets"]
            t["smart_last_ts"] = x["last_ts"]
            t["pinned"] = True
            t["seen"] = now
            if not t.get("symbol"):
                need.append(x["mint"])
        self._need_enrich = need
        return out

    def _day_trades(self) -> list[dict]:
        with self.store.lock:
            return [dict(r) for r in self.store.db.execute(
                "SELECT s.wallet, s.side, s.mint, s.ts, s.sol_amount, s.token_amount FROM smart_trades s JOIN smart_wallets w ON w.address=s.wallet "
                "WHERE s.ts >= ?", (time.time() - 86400,))]

    def clusters(self) -> list[dict]:
        """Group buys by the tracked wallets in the last 24 hours, with the desk's own signal settings."""
        c = self.cfg()
        return find_clusters(self._day_trades(), c["min_wallets"], c["window_min"] * 60)

    def exits(self) -> list[dict]:
        """Coins the tracked wallets sold in the last 24 hours, group exits first."""
        c = self.cfg()
        return find_exits(self._day_trades(), c["min_wallets"], c["window_min"] * 60)

    def recent_sells(self, mint: str, since_ts: float, wallets: list[str] | None = None) -> list[dict]:
        """Sells of mint by currently tracked smart wallets strictly AFTER since_ts, newest first.
        [{wallet, label, ts}]. Wallets removed from the tracked list are ignored."""
        labels = {w["address"]: (w.get("label") or "").strip() for w in self.wallets()}
        with self.store.lock:
            rows = self.store.db.execute(
                "SELECT s.wallet, s.ts FROM smart_trades s JOIN smart_wallets w ON w.address=s.wallet "
                "WHERE s.mint=? AND s.side='sell' AND s.ts > ? ORDER BY s.ts DESC", (mint, float(since_ts))).fetchall()
        out = []
        for r in rows:
            if wallets is not None and r["wallet"] not in wallets:
                continue
            out.append({"wallet": r["wallet"], "label": labels.get(r["wallet"]) or short_addr(r["wallet"]), "ts": float(r["ts"])})
        return out

    def holding_counts(self, now: float | None = None, hours: float = 24) -> dict[str, int]:
        """mint -> how many tracked wallets bought it in the last `hours` and have not sold any since their last buy."""
        now = time.time() if now is None else now
        with self.store.lock:
            rows = self.store.db.execute(
                "SELECT b.mint, COUNT(*) n FROM (SELECT wallet, mint, MAX(ts) ts FROM smart_buys WHERE ts >= ? GROUP BY wallet, mint) b "
                "JOIN smart_wallets w ON w.address=b.wallet WHERE NOT EXISTS (SELECT 1 FROM smart_trades s WHERE s.wallet=b.wallet "
                "AND s.mint=b.mint AND s.side='sell' AND s.ts >= b.ts) GROUP BY b.mint", (now - hours * 3600,)).fetchall()
        return {r["mint"]: r["n"] for r in rows}

    def buys_by(self, wallets: list[str], since_ts: float) -> list[str]:
        """Mints the given wallets bought at or after since_ts, newest buy first. No side effects on the feed."""
        if not wallets:
            return []
        marks = ",".join("?" * len(wallets))
        with self.store.lock:
            rows = self.store.db.execute(
                f"SELECT mint, MAX(ts) t FROM smart_buys WHERE ts >= ? AND wallet IN ({marks}) GROUP BY mint ORDER BY t DESC",
                (float(since_ts), *wallets)).fetchall()
        return [r["mint"] for r in rows]

    def latest_sell_for(self, mint: str, since_ts: float, wallets: list[str] | None = None) -> dict | None:
        """Newest tracked-wallet sell of mint after since_ts, or None."""
        sells = self.recent_sells(mint, since_ts, wallets)
        return sells[0] if sells else None

    def window_mints(self, now: float | None = None) -> list[str]:
        """Mints with at least one tracked buy inside the configured window, newest first."""
        now = time.time() if now is None else now
        win = self.cfg()["window_min"] * 60
        return [x["mint"] for x in self.recent_buys(hours=max(24, self.cfg()["window_min"] / 60), now=now)
                if now - x["last_ts"] <= win]

    # ---------------------------------------------------------- signal
    def recompute(self, now: float | None = None) -> dict[str, int]:
        c = self.cfg()
        with self.store.lock:
            rows = [(r["wallet"], r["mint"], r["ts"]) for r in self.store.db.execute(
                "SELECT b.wallet, b.mint, b.ts FROM smart_buys b JOIN smart_wallets w ON w.address=b.wallet")]
        ld = self.leaders
        if ld and c.get("quality_gate"):
            good = [r for r in rows if ld.is_good(r[0])]
            counts = signal_counts(good, c["min_wallets"], c["window_min"] * 60, now)
            if c.get("solo_top10"):   # a top-10 earner buying alone is enough
                tnow = time.time() if now is None else now
                for w, m, ts in rows:
                    if tnow - ts <= c["window_min"] * 60 and ld.is_top(w, 10) and ld.is_good(w):
                        counts[m] = max(counts.get(m, 0), c["min_wallets"])
        else:
            counts = signal_counts(rows, c["min_wallets"], c["window_min"] * 60, now)
        for m, t in list(self.feed.tokens.items()):
            if t.get("smart") and m not in counts:
                t.pop("smart", None)
        new = [m for m in counts if m not in self.feed.tokens]
        for m, n in counts.items():
            t = self.feed.tokens.setdefault(m, {"mint": m, "source": "smart", "seen": time.time()})
            t["smart"] = n
            t["pinned"] = True
            if n > self._announced.get(m, 0):
                self._announced[m] = n
                self._log_signal(m, n)
        self.counts = counts
        return {"counts": counts, "new": new}

    def _log_signal(self, mint: str, n: int):
        if not self.engine:
            return
        sym = (self.feed.tokens.get(mint) or {}).get("symbol") or mint[:6]
        with self.store.lock:
            uids = [r[0] for r in self.store.db.execute("SELECT id FROM users")]
        for uid in uids:
            self.engine.log(uid, "scan", f"Smart money: {sym} bought by {n} tracked wallets")

    def activity(self, limit: int = 300) -> list[dict]:
        labels = {w["address"]: (w.get("label") or "").strip() for w in self.wallets()}
        with self.store.lock:
            rows = self.store.db.execute(
                "SELECT wallet, side, mint, sol_amount, token_amount, ts, sig, pnl_pct "
                "FROM smart_trades ORDER BY ts DESC, rowid DESC LIMIT ?", (limit,)).fetchall()
        out = []
        for r in rows:
            t = self.feed.tokens.get(r["mint"]) or {}
            out.append({
                "wallet": r["wallet"], "label": labels.get(r["wallet"]) or short_addr(r["wallet"]),
                "side": r["side"], "mint": r["mint"],
                "symbol": t.get("symbol") or short_addr(r["mint"]),
                "sol_amount": r["sol_amount"], "token_amount": r["token_amount"],
                "ts": r["ts"], "pnl_pct": r["pnl_pct"], "image": t.get("image"),
                "usd": round(r["sol_amount"] * float(getattr(self.feed, "sol_usd", 0) or 0), 2) if r["sol_amount"] else None,
                "mc": t.get("mc_usd"),
            })
        return out

    def _alert_hold_sale(self, wallet: str, mint: str):
        if not self.engine:
            return
        key = (wallet, mint)
        now = time.time()
        if now - self._hold_alert.get(key, 0) < 600:
            return
        labels = {w["address"]: (w.get("label") or "").strip() for w in self.wallets()}
        who = labels.get(wallet) or short_addr(wallet)
        sym = (self.feed.tokens.get(mint) or {}).get("symbol") or short_addr(mint)
        with self.store.lock:
            uids = [r[0] for r in self.store.db.execute("SELECT id FROM users")]
        hit = False
        for uid in uids:
            if any(p["mint"] == mint and p.get("source") == "agent" for p in self.store.positions(uid)):
                self.engine.log(uid, "scan", f"⚠️ Smart wallet {who} sold {sym} you hold")
                hit = True
        if hit:
            self._hold_alert[key] = now

    def status(self) -> dict:
        ws = self.wallets()
        ld = self.leaders
        if ld:
            for w in ws:
                w["info"] = ld.smart_info(w["address"])
        return {"enabled": self.enabled, "note": None if self.enabled else "Helius key needed",
                "wallets": ws, "summary": ld.smart_summary([w["address"] for w in ws]) if ld else None, "signals": [
                    {"mint": m, "count": n, "symbol": (self.feed.tokens.get(m) or {}).get("symbol")}
                    for m, n in sorted(self.counts.items(), key=lambda kv: -kv[1])],
                "activity": self.activity(),
                "cfg": self.cfg(), "max": MAX_WALLETS, "backoff": self._backoff_until > time.time()}

    # ---------------------------------------------------------- RPC
    async def _rpc(self, method: str, params):
        h = self.helius
        if not self.enabled or not h.client:
            return None
        now = time.time()
        if now < self._backoff_until or not h.can_spend(1):
            return None
        self._calls = [t for t in self._calls if now - t < 60]
        if len(self._calls) >= MAX_RPC_PER_MIN:
            return None
        self._calls.append(now)
        try:
            r = await h.client.post(h._url, json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params})
            if r.status_code == 429:
                self._backoff_until = time.time() + BACKOFF_429_S
                log.warning("smart wallets: helius 429, backing off %ss", BACKOFF_429_S)
                return None
            if r.status_code != 200:
                return None
            j = r.json()
            if j.get("error"):
                return None
            h._charge(1)
            return j.get("result")
        except Exception:  # noqa: BLE001
            return None

    async def poll_wallet(self, wallet: str) -> int:
        """Fetch new signatures for one wallet and record token buys. Returns buys found."""
        first = wallet not in self._last_sig
        params: dict = {"limit": 5 if first else 10}
        sigs = await self._rpc("getSignaturesForAddress", [wallet, params])
        if not sigs:
            if first:
                self._last_sig[wallet] = None
            return 0
        last = self._last_sig.get(wallet)
        fresh = []
        for s in sigs:
            if s.get("signature") == last:
                break
            if s.get("err") is None and (not s.get("blockTime") or time.time() - s["blockTime"] <= 86400):
                fresh.append(s)
        self._last_sig[wallet] = sigs[0].get("signature")
        found = 0
        sol_usd = float(getattr(self.feed, "sol_usd", 0) or 0)
        for s in reversed(fresh[:6]):
            tx = await self._rpc("getTransaction", [s["signature"], {"encoding": "jsonParsed",
                                                                     "maxSupportedTransactionVersion": 0}])
            for tr in parse_trades(tx, wallet, sol_usd):
                self.record_trade(wallet, tr["side"], tr["mint"], float(s.get("blockTime") or time.time()),
                                  s["signature"], tr.get("sol_amount"), tr.get("token_amount"))
                found += 1
                if tr["side"] == "sell":
                    self._alert_hold_sale(wallet, tr["mint"])
                if tr["mint"] not in self.feed.tokens:
                    self.feed.tokens[tr["mint"]] = {"mint": tr["mint"], "source": "smart", "seen": time.time(), "pinned": True}
                    self._need_enrich = list(dict.fromkeys(getattr(self, "_need_enrich", []) + [tr["mint"]]))
            await asyncio.sleep(0.3)
        return found

    async def run(self):
        while True:
            try:
                ws = [w["address"] for w in self.wallets()] if self.enabled else []
                if not ws:
                    self.recompute(); self.recent_buys()
                    await asyncio.sleep(CYCLE_S)
                    continue
                gap = CYCLE_S / len(ws)
                for w in ws:
                    await self.poll_wallet(w)
                    await asyncio.sleep(gap + random.uniform(0, 0.5))
                res = self.recompute()
                self.recent_buys()
                need = list(dict.fromkeys((res.get("new") or []) + getattr(self, "_need_enrich", [])))
                if need and hasattr(self.feed, "_dexscreener_enrich"):
                    try:
                        await self.feed._dexscreener_enrich(need[:30])
                    except Exception:  # noqa: BLE001
                        pass
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001
                log.exception("smart tracker tick failed")
                await asyncio.sleep(CYCLE_S)

    def start(self):
        if not self._task:
            self._task = asyncio.create_task(self.run(), name="smart")

    async def stop(self):
        if self._task:
            self._task.cancel()
            self._task = None
