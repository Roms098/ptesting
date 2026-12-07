"""Markets list: DexScreener-backed Solana majors + desk feed. Cached, gentle rates. No fake numbers."""
from __future__ import annotations

import time

from .feeds import norm_dex, public_token

# Well-known Solana mints, fetched in one DexScreener /tokens/v1 batch.
MAJORS = {
    "SOL": "So11111111111111111111111111111111111111112",
    "JUP": "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    "RAY": "4k3Dyjzvzp8e7VSjUgcqvNMrTKhDgEjGmT1hAYYK2EJo",
    "ORCA": "orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1k9MzL",
    "BONK": "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    "WIF": "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
    "JTO": "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL",
    "PYTH": "HZ1JovNiVvGR0N8RjjWRLbZcGc6NFaht2RQHm5hQsQT",
    "JITOSOL": "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn",
    "MSOL": "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So",
    "POPCAT": "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr",
    "TRUMP": "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN",
}
CACHE_S = 45
_cache: dict = {"at": 0, "data": None}


def _upsert_pair(feed, p: dict) -> dict | None:
    base = p.get("baseToken") or {}
    mint = base.get("address")
    if not mint:
        return None
    t = feed.tokens.get(mint) or {"mint": mint, "source": "live"}
    feed._apply_ds(t, p)
    t.setdefault("symbol", base.get("symbol"))
    t.setdefault("name", base.get("name"))
    t["source"] = "live"
    t["seen"] = time.time()
    feed.tokens[mint] = t
    return t


async def refresh_majors(feed) -> None:
    pairs = await feed.ds_tokens(list(MAJORS.values()))
    best: dict[str, dict] = {}
    for p in pairs:
        m = (p.get("baseToken") or {}).get("address")
        if not m:
            continue
        liq = (p.get("liquidity") or {}).get("usd") or 0
        if m not in best or liq > ((best[m].get("liquidity") or {}).get("usd") or 0):
            best[m] = p
    for p in best.values():
        t = _upsert_pair(feed, p)
        if t:
            t["pinned"] = True
            t["major"] = True
            if not t.get("dex"):
                t["dex"] = norm_dex(p.get("dexId"))


def _pool(feed) -> list[dict]:
    seen, out = set(), []
    for lst in ("trending", "migrated", "stretch", "new"):
        for m in feed.lists.get(lst, []):
            if m in seen or m not in feed.tokens:
                continue
            t = feed.tokens[m]
            if t.get("source") == "sample":
                continue
            seen.add(m)
            out.append(t)
    for m, t in feed.tokens.items():
        if m in seen or t.get("source") == "sample":
            continue
        if t.get("major") or t.get("pinned"):
            seen.add(m)
            out.append(t)
    return out


async def payload(feed) -> dict:
    now = time.time()
    if _cache["data"] and now - _cache["at"] < CACHE_S:
        return _cache["data"]
    try:
        await refresh_majors(feed)
    except Exception:  # noqa: BLE001
        pass
    toks = [public_token(t) | {"major": bool(t.get("major")), "dex": t.get("dex") or ""} for t in _pool(feed)]
    majors = [t for t in toks if t.get("mint") in set(MAJORS.values()) or t.get("major")]
    data = {
        "tokens": toks,
        "majors": majors,
        "source": feed.status.get("source"),
        "sol_usd": feed.sol_usd,
        "now_ms": int(now * 1000),
        "cached_s": CACHE_S,
    }
    _cache["at"], _cache["data"] = now, data
    return data
