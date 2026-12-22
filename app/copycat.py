"""🪪 Which coin is the real one among same-name copies? Solana only, free DexScreener search, reads only.

Rules adapted from GMGN's public "Buy by Token Name (Copycat & Risk Check)" skill (MIT license, github.com/GMGNAI/gmgn-skills):
exact name or ticker only; liquidity, 24h volume and market cap must back each other up (one alone is easy to fake); an older
coin counts for more; and when nothing clearly leads, say so instead of guessing. DexScreener gives no holder count, so that
factor is left out."""
from __future__ import annotations

import math
import time

DS_SEARCH = "https://api.dexscreener.com/latest/dex/search"
LEAD_X = 5.0            # the real one must score this many times the next one
DEPTH_MIN = 30_000      # one side of the pool, USD   } the only same-name coin that passes both
VOL_MIN = 50_000        # 24h volume, USD             } is taken as the real one
CACHE_S = 600
AGE_BONUS = 3.1         # a coin of a year or more scores up to 4.1x


def norm(s) -> str:
    return "".join(ch for ch in str(s or "").lower() if ch.isalnum())


def _n(v) -> float | None:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) and f > 0 else None


def from_pairs(j) -> list[dict]:
    """DexScreener search answer -> one row per Solana coin (its biggest pool, volume of all pools, first pool's date)."""
    out: dict[str, dict] = {}
    for p in (j or {}).get("pairs") or []:
        b = (p or {}).get("baseToken") or {}
        m = b.get("address")
        if p.get("chainId") != "solana" or not m:
            continue
        r = out.setdefault(m, {"mint": m, "symbol": b.get("symbol"), "name": b.get("name"), "liq": None, "vol": None, "mc": None, "created_ms": None})
        liq, vol, made = _n((p.get("liquidity") or {}).get("usd")), _n((p.get("volume") or {}).get("h24")), _n(p.get("pairCreatedAt"))
        if r["mc"] is None or (liq or 0) > (r["liq"] or 0):
            r["mc"] = _n(p.get("marketCap")) or _n(p.get("fdv")) or r["mc"]
        r["liq"] = max(liq or 0, r["liq"] or 0) or None
        r["vol"] = (vol or 0) + (r["vol"] or 0) or None
        r["created_ms"] = min(x for x in (made, r["created_ms"]) if x) if made or r["created_ms"] else None
    return list(out.values())


def from_token(t: dict) -> dict:
    return {"mint": t.get("mint"), "symbol": t.get("symbol"), "name": t.get("name"), "liq": _n(t.get("liq_usd")),
            "vol": _n(t.get("vol_h24")) or _n(t.get("vol_usd")), "mc": _n(t.get("mc_usd")), "created_ms": _n(t.get("created_ms"))}


def score(r: dict, now: float | None = None) -> float:
    """Geometric mean of pool depth, 24h volume and a capped market cap, times the age bonus. 0 = too little data to back it up."""
    now = time.time() if now is None else now
    depth, vol = (r["liq"] or 0) / 2, r["vol"] or 0
    if not depth or not vol:
        return 0.0
    parts = [depth, vol] + ([min(r["mc"], max(depth, vol) * 50)] if r["mc"] else [])
    days = max(0.0, now - r["created_ms"] / 1000) / 86400 if r["created_ms"] else 0.0
    return math.prod(parts) ** (1 / len(parts)) * (1 + AGE_BONUS * min(1.0, math.log1p(days) / math.log1p(365)))


def resolve(q: str, rows: list[dict], now: float | None = None) -> dict:
    """Name or ticker -> {"pick": row or None, "why", "rows": exact matches, best first}."""
    k = norm(q)
    hits = [r for r in rows if k and k in (norm(r["symbol"]), norm(r["name"]))]
    hits.sort(key=lambda r: (norm(r["symbol"]) == k, score(r, now)), reverse=True)
    if not hits:
        return {"pick": None, "why": "none", "rows": []}
    if len(hits) == 1:
        return {"pick": hits[0], "why": "the only coin with this name I found", "rows": hits}
    solid = [r for r in hits if (r["liq"] or 0) / 2 >= DEPTH_MIN and (r["vol"] or 0) >= VOL_MIN]
    if len(solid) == 1:
        return {"pick": solid[0], "why": "the only one with real money in the pool and real trading", "rows": hits}
    best = sorted(hits, key=lambda r: -score(r, now))
    a, b = score(best[0], now), score(best[1], now)
    if a and a >= LEAD_X * b:
        return {"pick": best[0], "why": "far ahead of the others" + (f" ({a / b:.0f}x)" if b else ""), "rows": best}
    return {"pick": None, "why": "unclear", "rows": best}


def check(t: dict, rows: list[dict], now: float | None = None) -> dict:
    """Is this coin a copy? {"state": "copy" | "ticker" | "ok", "n": other coins with the same name and ticker, "of": the bigger coin}.
    copy = same name AND ticker as a coin that scores 5x more. ticker = only the ticker is the same: a note, not a verdict."""
    sym, name = norm(t.get("symbol")), norm(t.get("name"))
    others = [r for r in rows if r["mint"] != t.get("mint") and sym and norm(r["symbol"]) == sym]
    same = [r for r in others if name and norm(r["name"]) == name]
    own = max([score(from_token(t), now)] + [score(r, now) for r in rows if r["mint"] == t.get("mint")])
    for state, group in (("copy", same), ("ticker", others)):
        top = max(group, key=lambda r: score(r, now), default=None)
        if top and score(top, now) >= max(LEAD_X * own, 1.0) and (top["liq"] or 0) / 2 >= 5000:
            return {"state": state, "n": len(same), "of": top}
    return {"state": "ok", "n": len(same), "of": None}


class Finder:
    """DexScreener search with a 10 minute memory. rows() is None when the search did not answer (never read as "no copies")."""

    def __init__(self, feed):
        self.feed, self._cache = feed, {}

    async def rows(self, q: str) -> list[dict] | None:
        k, now = norm(q), time.time()
        get = getattr(self.feed, "_get_json", None)
        if not k or get is None:
            return None
        hit = self._cache.get(k)
        if hit and now - hit[0] < CACHE_S:
            return hit[1]
        j = await get("DexScreener search", DS_SEARCH, {"q": q})
        if not isinstance(j, dict) or not isinstance(j.get("pairs"), list):
            return None
        if len(self._cache) > 500:
            self._cache.clear()
        self._cache[k] = (now, from_pairs(j))
        return self._cache[k][1]
