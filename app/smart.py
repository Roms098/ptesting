"""Smart-wallet tracking (PAPER desk). Public Solana addresses only; never accepts private keys or seeds.

Polls tracked wallets through the existing Helius RPC (HELIUS_API_KEY). Without a key the tracker is off.
Each RPC call counts against the shared Helius daily credit cap. The key is never logged.
"""
from __future__ import annotations

import asyncio
import logging
import random
import time

log = logging.getLogger("smart")

MAX_WALLETS = 20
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


DEFAULTS = {"min_wallets": 2, "window_min": 30, "bonus": 10}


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


def parse_buys(tx: dict | None, wallet: str) -> list[str]:
    """Mints the wallet bought in this tx: its non-quote token balance rises while SOL/WSOL/USDC/USDT falls."""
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
    spent = False
    keys = ((tx.get("transaction") or {}).get("message") or {}).get("accountKeys") or []
    for i, k in enumerate(keys):
        pk = k.get("pubkey") if isinstance(k, dict) else k
        if pk == wallet:
            pb, qb = meta.get("preBalances") or [], meta.get("postBalances") or []
            if i < len(pb) and i < len(qb) and qb[i] < pb[i] - 1_000_000:  # > 0.001 SOL beyond fees
                spent = True
            break
    for m in QUOTE_MINTS:
        if post.get(m, 0.0) < pre.get(m, 0.0) - 1e-9:
            spent = True
    if not spent:
        return []
    return [m for m in set(pre) | set(post)
            if m not in QUOTE_MINTS and post.get(m, 0.0) > pre.get(m, 0.0) + 1e-12]


def signal_counts(buys: list[tuple[str, str, float]], min_wallets: int, window_s: float, now: float | None = None) -> dict[str, int]:
    """{mint: distinct wallets} for mints bought by >= min_wallets tracked wallets within the window."""
    now = time.time() if now is None else now
    seen: dict[str, set] = {}
    for wallet, mint, ts in buys:
        if now - ts <= window_s:
            seen.setdefault(mint, set()).add(wallet)
    return {m: len(w) for m, w in seen.items() if len(w) >= max(1, min_wallets)}


class SmartTracker:
    def __init__(self, store, feed, engine=None):
        self.store, self.feed, self.engine = store, feed, engine
        self.helius = getattr(feed, "helius", None)
        self._last_sig: dict[str, str | None] = {}
        self._calls: list[float] = []
        self._backoff_until = 0.0
        self._announced: dict[str, int] = {}
        self._task = None
        self.counts: dict[str, int] = {}
        with store.lock:
            store.db.executescript("""
            CREATE TABLE IF NOT EXISTS smart_wallets(address TEXT PRIMARY KEY, label TEXT, added_at REAL);
            CREATE TABLE IF NOT EXISTS smart_buys(wallet TEXT, mint TEXT, ts REAL, sig TEXT,
              PRIMARY KEY(wallet, mint, sig));
            CREATE TABLE IF NOT EXISTS smart_cfg(k TEXT PRIMARY KEY, v REAL);
            """)
            store.db.commit()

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
        lim = {"min_wallets": (1, 20), "window_min": (1, 1440), "bonus": (0, 50)}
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
                "SELECT address, label, added_at FROM smart_wallets ORDER BY added_at")]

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
            self.store.db.commit()
        self._last_sig.pop(address, None)
        self.recompute()

    def record_buy(self, wallet: str, mint: str, ts: float, sig: str = ""):
        with self.store.lock:
            self.store.db.execute("INSERT OR IGNORE INTO smart_buys(wallet, mint, ts, sig) VALUES(?,?,?,?)",
                                  (wallet, mint, ts, sig))
            self.store.db.execute("DELETE FROM smart_buys WHERE ts < ?", (time.time() - 86400,))
            self.store.db.commit()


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

    def status(self) -> dict:
        return {"enabled": self.enabled, "note": None if self.enabled else "Helius key needed",
                "wallets": self.wallets(), "signals": [
                    {"mint": m, "count": n, "symbol": (self.feed.tokens.get(m) or {}).get("symbol")}
                    for m, n in sorted(self.counts.items(), key=lambda kv: -kv[1])],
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
        window = self.cfg()["window_min"] * 60
        fresh = []
        for s in sigs:
            if s.get("signature") == last:
                break
            if s.get("err") is None and (not s.get("blockTime") or time.time() - s["blockTime"] <= window):
                fresh.append(s)
        self._last_sig[wallet] = sigs[0].get("signature")
        found = 0
        for s in reversed(fresh[:6]):
            tx = await self._rpc("getTransaction", [s["signature"], {"encoding": "jsonParsed",
                                                                     "maxSupportedTransactionVersion": 0}])
            for m in parse_buys(tx, wallet):
                self.record_buy(wallet, m, float(s.get("blockTime") or time.time()), s["signature"])
                found += 1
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
