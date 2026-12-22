"""🔨 Dev Score: two separate 0-100 numbers for a coin's creator, from their own newest Solana transactions. Reads only.

CONDUCT = does this dev dump on buyers (only what the dev did). POWER = did they ever build something big (what the coins became).
Rules adapted from GMGN's public "Dev Score" skill (MIT, github.com/GMGNAI/gmgn-skills). What the free data can't give is said, not guessed:
the window is the newest PAGES x 100 transactions, selling from other wallets is not seen, and a coin's past peak is not known, so
POWER uses today's market cap (or the last one the desk saw) and is a minimum. Pump.fun launches only."""
from __future__ import annotations

import logging
import math
import time

from . import copycat, devhistory
from .smart import parse_trades

log = logging.getLogger("ddp.devscore")
PAGES = 2                 # 10 Helius credits each, from the same daily budget as Top traders
CACHE_S = 3600
DUMP_X, DUMP_S = 1.5, 30  # took out 1.5x what they put in AND first sale within 30s of launch
SEV_X, SEV_S = 4.0, 120   # severity is full at 4x, and zero when the first sale came 120s or more after launch
ALIVE_LIQ = 1000
_cache: dict[str, tuple[float, dict | None]] = {}


def reset() -> None:
    _cache.clear()


def launches(txs: list[dict], wallet: str, sol_usd: float = 0.0) -> dict[str, dict]:
    """Coins this wallet created inside the window: mint -> {ts, bought, sold, first_sell_s}. Older coins are left out, because
    their buys may be outside the window and would look like free money."""
    out: dict[str, dict] = {}
    for tx in sorted(txs or [], key=lambda x: float(x.get("blockTime") or 0)):
        meta, ts = tx.get("meta") or {}, float(tx.get("blockTime") or 0)
        if meta.get("err"):
            continue
        logs = meta.get("logMessages") or []
        msg = (tx.get("transaction") or {}).get("message") or {}
        payer = next(iter(msg.get("accountKeys") or []), None)
        payer = payer.get("pubkey") if isinstance(payer, dict) else payer
        if payer == wallet and any(x in ("Program log: Instruction: Create", "Program log: Instruction: CreateV2") for x in logs) \
                and any("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P" in x for x in logs):
            old = {b.get("mint") for b in meta.get("preTokenBalances") or []}
            new = {b.get("mint") for b in meta.get("postTokenBalances") or []} - old
            if len(new) == 1:
                out.setdefault(new.pop(), {"ts": ts, "bought": 0.0, "sold": 0.0, "first_sell_s": None})
        for t in parse_trades(tx, wallet, sol_usd):
            c = out.get(t["mint"])
            if c is None or not t.get("sol_amount"):
                continue
            if t["side"] == "buy":
                c["bought"] += t["sol_amount"]
            else:
                c["sold"] += t["sol_amount"]
                if c["first_sell_s"] is None:
                    c["first_sell_s"] = max(0.0, ts - c["ts"])
    return out


def _clamp(x: float) -> float:
    return max(0.0, min(1.0, x))


def score(coins: dict[str, dict], market: dict[str, dict] | None, truncated: bool, now: float | None = None) -> dict | None:
    """coins: launches(). market: mint -> {"mc", "liq", "grad"} or None when prices did not answer. None = no launch to judge."""
    now = time.time() if now is None else now
    n = len(coins)
    if not n:
        return None
    traded, sev, dumps = [], [], 0
    for c in coins.values():
        if not c["bought"] and not c["sold"]:
            continue
        traded.append(c)
        if not c["sold"]:
            sev.append(0.0)
            continue
        x = c["sold"] / c["bought"] if c["bought"] else 99.0
        sev.append(_clamp((x - 1) / (SEV_X - 1)) * _clamp((SEV_S - c["first_sell_s"]) / SEV_S))
        dumps += x >= DUMP_X and c["first_sell_s"] <= DUMP_S
    k = len(traded)
    grads = sum(1 for r in (market or {}).values() if r["grad"])
    stuck = n - grads
    raw = 100 - (55 * sum(sev) / k if k else 0) - (45 * _clamp(math.log10(max(20, stuck) / 20) / math.log10(25)) if market is not None else 0)
    days = (now - min(c["ts"] for c in coins.values())) / 86400
    w = min(1.0, k / 5) * (1.0 if truncated else min(1.0, days / 30))
    conduct = 60 + (raw - 60) * w if raw > 60 else max(0.0, raw)
    rate = dumps / k if k else 0.0
    cap = 100
    if (k < 5 and dumps >= 2) or (k >= 5 and rate > .75):
        tier, conduct, cap = "dumper", min(conduct, 45), 49
    elif k < 5:
        tier, conduct, cap = "unproven", min(conduct, 65), 74
    elif not dumps:
        tier = "clean"
    elif rate <= .30:
        tier = "sometimes"
    else:
        tier, conduct, cap = "often", max(0.0, conduct - 20), 74
    power = None
    big = 0
    peak = 0.0
    if market is not None:
        mcs = [r["mc"] or 0 for r in market.values()]
        peak, big = max(mcs, default=0.0), sum(1 for m in mcs if m >= 1_000_000)
        alive = sum(1 for r in market.values() if (r["liq"] or 0) >= ALIVE_LIQ)
        best_alive = any((r["mc"] or 0) == peak and (r["liq"] or 0) >= ALIVE_LIQ for r in market.values()) and peak > 0
        power = _clamp((math.log10(max(peak, 1)) - 5) / 4) * 60 + (min(25, 11 + 5 * math.log2(big)) if big else 0) + (10 if best_alive else 0) \
            + 10 * (.5 * alive / n + .3 * grads / n + .1) * min(1.0, n / 5)
        power = min(100.0, power)
    total = min(cap, conduct + (max(0.0, min(1.0, big / 3) * (power - 50) / 50 * 15) if power is not None else 0))
    verdict = "bad" if tier == "dumper" or total < 50 else "ok" if total >= 75 else "meh"
    first = [c["first_sell_s"] for c in traded if c["first_sell_s"] is not None]
    return {"conduct": round(conduct), "power": None if power is None else round(power), "total": round(total), "tier": tier, "verdict": verdict,
            "n": n, "traded": k, "dumps": dumps, "grads": grads if market is not None else None, "peak": peak or None,
            "fastest_s": min(first) if first else None, "truncated": truncated}


CALL = {"dumper": "Do not buy: this dev sells into the buyers right at launch.", "often": "Never buy at launch: this dev often dumps early.",
        "unproven": "Too few own launches to trust this dev. Small size only.", "sometimes": "Dumped sometimes. Small size, not right at launch.",
        "clean": "No launch dump found."}


def words(r: dict) -> str:
    """Plain summary, the call first."""
    call = CALL[r["tier"]]
    if r["verdict"] == "bad" and r["tier"] not in ("dumper", "often"):
        call = "Avoid: low score."
    elif r["tier"] == "clean" and r["verdict"] == "meh":
        call += " Small size only."
    s = f"{call} Dev score {r['total']}/100: conduct {r['conduct']}" + ("" if r["power"] is None else f", power {r['power']} or more") + ". "
    s += f"{r['n']} launch{'es' if r['n'] != 1 else ''} found, traded {r['traded']} of them, dumped {r['dumps']}."
    if r["fastest_s"] is not None:
        f = r["fastest_s"]
        s += f" Fastest first sale: {f:.0f}s after launch." if f < 120 else f" Fastest first sale: {f / 60:.0f}m after launch." if f < 7200 else f" Fastest first sale: {f / 3600:.0f}h after launch."
    return s + (" Older history was not read." if r["truncated"] else "") + " Sales from other wallets are not seen."


async def _txs(leaders, wallet: str) -> tuple[list[dict], bool] | None:
    out, token = [], None
    for _ in range(PAGES):
        opts = {"transactionDetails": "full", "encoding": "jsonParsed", "maxSupportedTransactionVersion": 0, "limit": 100, "sortOrder": "desc",
                "filters": {"status": "succeeded", "tokenAccounts": "balanceChanged"}}
        if token:
            opts["paginationToken"] = token
        res, _why = await leaders._post("getTransactionsForAddress", [wallet, opts], 10)
        if res is None:
            return (out, True) if out else None
        data = (res.get("data") if isinstance(res, dict) else res) or []
        leaders._spend(10)
        out += data
        token = res.get("paginationToken") if isinstance(res, dict) else None
        if not token or len(data) < 100:
            return out, False
    return out, True


async def _market(feed, mints: list[str]) -> dict[str, dict] | None:
    """Today's market cap and liquidity from DexScreener, 30 coins a call. None when it did not answer."""
    out = {m: {"mc": None, "liq": None, "grad": bool((devhistory._coins.get(m) or {}).get("complete"))} for m in mints}
    sol = float(getattr(feed, "sol_usd", 0) or 0)
    for m in mints:
        seen = (devhistory._coins.get(m) or {}).get("mc_sol")
        if seen and sol:
            out[m]["mc"] = seen * sol
    for i in range(0, len(mints), 30):
        j = await feed._get_json("DexScreener dev coins", f"https://api.dexscreener.com/tokens/v1/solana/{','.join(mints[i:i + 30])}")
        if not isinstance(j, list):
            return None
        for r in copycat.from_pairs({"pairs": j}):
            if r["mint"] in out:
                o = out[r["mint"]]
                o["mc"], o["liq"] = max(r["mc"] or 0, o["mc"] or 0) or None, r["liq"]
        for p in j:
            m = (p.get("baseToken") or {}).get("address")
            if m in out and p.get("dexId") not in (None, "pumpfun"):
                out[m]["grad"] = True
    return out


async def run(leaders, feed, wallet: str) -> dict | None:
    """The dev's score, {"tier": "none"} when no launch was found in the window, or None when the history could not be read."""
    now = time.time()
    hit = _cache.get(wallet)
    if hit and now - hit[0] < CACHE_S:
        return hit[1]
    got = await _txs(leaders, wallet) if leaders is not None else None
    if got is None:
        return None
    coins = launches(got[0], wallet, float(getattr(feed, "sol_usd", 0) or 0))
    mk = await _market(feed, list(coins)) if coins else {}
    r = score(coins, mk, got[1], now) or {"tier": "none", "read": len(got[0])}
    if len(_cache) > 300:
        _cache.clear()
    if mk is not None:
        _cache[wallet] = (now, r)
    return r


async def creator_of(t: dict, report) -> str | None:
    """The coin's dev wallet: from the desk feed, else from the RugCheck report."""
    if t.get("creator"):
        return t["creator"]
    rep = await report(t.get("mint")) if report else None
    return (rep or {}).get("creator") or None
