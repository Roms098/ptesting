"""Free sniper estimate for the 📘 GMGN Guide preset (PAPER desk).

For each of a coin's biggest token accounts, one Helius getSignaturesForAddress call finds when the account FIRST received the coin.
That works at any coin age, unlike the trade feed, which only holds the newest swaps. Accounts filled within WINDOW_S of launch
count as snipers; 3+ filled in the same block at launch are shown as same-block buyers (never a block: it can be chance).
It is an estimate: only the top holders are read, and a wallet that was sent the coin at launch counts too."""
from __future__ import annotations

import asyncio
import time

WINDOW_S = 30        # same launch window as the coin page's Sniper tag
TOP_N = 20
SIG_LIMIT = 1000     # a full page means the oldest transaction is out of reach
EARLY_S = 60         # a holder this much older than the coin's launch time = that launch time is wrong
MIN_READ = 0.75      # share of the accounts that must be read before the number is used
BUNDLE_N = 3
PACE_S = 0.25
CACHE_MAX = 5000
_first: dict[str, tuple] = {}     # token account -> (blockTime, slot), or (None, None) when too busy to tell; never changes


def reset() -> None:
    _first.clear()


def accounts(rep: dict | None, pools: set) -> list[dict]:
    """The biggest holders' token accounts from RugCheck's report, without pools and the creator (the dev is its own check)."""
    rep = rep or {}
    out = []
    for h in rep.get("topHolders") or []:
        if not isinstance(h, dict) or not h.get("address") or not isinstance(h.get("pct"), (int, float)):
            continue
        if h["address"] in pools or h.get("owner") in pools or (rep.get("creator") and h.get("owner") == rep["creator"]):
            continue
        out.append({"address": h["address"], "pct": float(h["pct"])})
    return sorted(out, key=lambda a: -a["pct"])[:TOP_N]


async def look(accs: list[dict], helius) -> None:
    """Read the accounts not read yet. Stops when Helius is out of budget; what was read is kept for the next try."""
    misses = 0
    for a in accs:
        if a["address"] in _first:
            continue
        res = await helius._rpc("getSignaturesForAddress", [a["address"], {"limit": SIG_LIMIT}], lane="snipers")
        if not isinstance(res, list):
            misses += 1
            if misses >= 3:
                return
            continue
        rows = [r for r in res if isinstance(r, dict) and r.get("blockTime") and not r.get("err")]
        if len(res) >= SIG_LIMIT:
            first = (None, None)
        elif rows:
            r = min(rows, key=lambda r: r["blockTime"])
            first = (r["blockTime"], r.get("slot"))
        else:
            continue
        while len(_first) >= CACHE_MAX:
            _first.pop(next(iter(_first)))
        _first[a["address"]] = first
        await asyncio.sleep(PACE_S)


def summarize(accs: list[dict], launch_s: float | None) -> dict | None:
    """{snipers %, same_block %, read, total}, or None when the launch time is unclear or too few accounts were read."""
    got = [(a["pct"], *_first[a["address"]]) for a in accs if _first.get(a["address"], (None,))[0]]
    if not got or not launch_s or len(got) < MIN_READ * len(accs) or min(ts for _, ts, _ in got) < launch_s - EARLY_S:
        return None
    early = [(pct, slot) for pct, ts, slot in got if ts <= launch_s + WINDOW_S]
    blocks: dict = {}
    for pct, slot in early:
        if slot:
            blocks.setdefault(slot, []).append(pct)
    return {"snipers": round(sum(p for p, _ in early), 1), "read": len(got), "total": len(accs),
            "same_block": round(sum(sum(b) for b in blocks.values() if len(b) >= BUNDLE_N), 1), "at": time.time()}
