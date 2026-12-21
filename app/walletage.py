"""Wallet age from Helius (PAPER desk): one getSignaturesForAddress call per wallet (newest LIMIT txs), cached.
Fewer than LIMIT txs = the oldest one is the wallet's first, so the age is exact; otherwise it is a lower bound.
Fewer than FRESH_TX txs = a brand-new wallet. Used by the token page (holder ages, "New" tag) and the rug checks."""
from __future__ import annotations

import time

LIMIT = 100          # txs read per wallet (one call either way)
FRESH_TX = 10        # fewer lifetime txs than this = brand-new wallet
TTL_S = 3600         # a wallet is re-read at most once an hour
_cache: dict[str, dict] = {}     # owner -> {"at", "n", "oldest"}


def reset() -> None:
    _cache.clear()


def info(owner: str | None, now: float | None = None) -> dict | None:
    """{"n", "age_s", "exact", "fresh"} for a wallet we have read, else None."""
    c = _cache.get(owner or "")
    if not c:
        return None
    now = time.time() if now is None else now
    age = (now - c["oldest"]) if c["oldest"] else None
    return {"n": c["n"], "age_s": age, "exact": c["n"] < LIMIT, "fresh": c["n"] < FRESH_TX}


def needs(owner: str | None, now: float) -> bool:
    c = _cache.get(owner or "")
    return bool(owner) and (not c or now - c["at"] >= TTL_S)


async def look(owners: list[str], helius, max_calls: int, now: float | None = None) -> int:
    """Read up to max_calls wallets that are not cached yet. Returns the number of Helius calls made."""
    now = time.time() if now is None else now
    if helius is None or not getattr(helius, "enabled", False):
        return 0
    calls, seen = 0, set()
    for o in owners:
        if calls >= max_calls:
            break
        if o in seen or not needs(o, now):
            continue
        seen.add(o)
        res = await helius._rpc("getSignaturesForAddress", [o, {"limit": LIMIT}])
        calls += 1
        if res is None:              # Helius refused / out of budget: stop, try later
            break
        times = [r.get("blockTime") for r in res if isinstance(r, dict) and r.get("blockTime")]
        _cache[o] = {"at": now, "n": len(res), "oldest": min(times) if times else None}
    return calls


def fresh_count(owners: list[str], now: float | None = None) -> tuple[int, int]:
    """(brand-new wallets, wallets read) among these owners."""
    got = [info(o, now) for o in owners]
    got = [g for g in got if g]
    return sum(1 for g in got if g["fresh"]), len(got)


def age_label(a: dict | None) -> str:
    """'2h' / '5d' / '≥40d' (lower bound for busy wallets) / '—'."""
    if not a or a.get("age_s") is None:
        return "—"
    s = a["age_s"]
    txt = f"{s / 60:.0f}m" if s < 3600 else f"{s / 3600:.0f}h" if s < 86400 * 2 else f"{s / 86400:.0f}d"
    return txt if a["exact"] else "≥" + txt
