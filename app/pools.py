"""💧 Liquidity Pool Analysis: every Solana pool of one coin from DexScreener (free, reads only). Idea from GMGN's public skill (MIT):
total liquidity, exchange name, both reserves, supply and creation time."""
from __future__ import annotations

import time

from .copycat import _n

URL = "https://api.dexscreener.com/token-pairs/v1/solana/{mint}"
BAD_USD, THIN_USD = 5_000, 10_000          # the desk's own limits (copycheck): under $5K won 0 of 11 recorded trades
LOCK_MIN = 50
DEX = {"pumpswap": "PumpSwap", "pumpfun": "Pump.fun", "raydium": "Raydium", "orca": "Orca", "meteora": "Meteora", "meteoradbc": "Meteora launch curve", "launchlab": "Raydium LaunchLab"}


def parse(j, mint: str) -> list[dict]:
    out = []
    mine = [p for p in j or [] if (p.get("baseToken") or {}).get("address") == mint and _n(p.get("priceUsd"))]
    ref = _n(max(mine, key=lambda p: _n((p.get("volume") or {}).get("h24")) or 0)["priceUsd"]) if mine else None     # price in the busiest pool
    for p in j or []:
        b, q, liq = p.get("baseToken") or {}, p.get("quoteToken") or {}, p.get("liquidity") or {}
        if p.get("chainId") != "solana" or mint not in (b.get("address"), q.get("address")):
            continue
        own = b.get("address") == mint
        price, cap = _n(p.get("priceUsd")), _n(p.get("fdv")) or _n(p.get("marketCap"))
        usd = _n(liq.get("usd"))
        if usd and own and price and ref and price > 3 * ref:       # a dead pool with a broken price: its dollar figures are too high by the same factor
            usd, cap, price = usd * ref / price, None, None
        out.append({"dex": DEX.get(p.get("dexId"), str(p.get("dexId") or "?").capitalize()), "usd": usd, "coin": _n(liq.get("base" if own else "quote")),
                    "other": _n(liq.get("quote" if own else "base")), "other_sym": (q if own else b).get("symbol") or "?", "created_ms": _n(p.get("pairCreatedAt")),
                    "supply": cap / price if own and cap and price else None})
    return sorted(out, key=lambda r: -(r["usd"] or 0))


async def look(feed, mint: str) -> list[dict] | None:
    """All pools, biggest first. None = DexScreener did not answer."""
    j = await feed._get_json("DexScreener pools", URL.format(mint=mint))
    return parse(j, mint) if isinstance(j, list) else None


async def caps(feed, mints: list[str]) -> dict[str, dict]:
    """mint -> {"mc", "supply", "liq", "chg", "symbol"} from each coin's busiest pool, for up to 30 coins. Empty when DexScreener did not answer."""
    j = await feed._get_json("DexScreener caps", f"https://api.dexscreener.com/tokens/v1/solana/{','.join(mints[:30])}") if mints else None
    out, vol = {}, {}
    for p in j if isinstance(j, list) else []:
        b, price, mc = p.get("baseToken") or {}, _n(p.get("priceUsd")), _n(p.get("marketCap")) or _n(p.get("fdv"))
        v = _n((p.get("volume") or {}).get("h24")) or 0
        if price and mc and v >= vol.get(b.get("address"), 0):
            vol[b.get("address")] = v
            out[b.get("address")] = {"mc": mc, "supply": mc / price, "liq": _n((p.get("liquidity") or {}).get("usd")),
                                     "chg": {k: float(x) for k, x in (p.get("priceChange") or {}).items() if isinstance(x, (int, float))}, "symbol": (b.get("symbol") or "").lstrip("$") or None}
    return out


def _k(v: float) -> str:
    if v >= 1e12:
        return f"{v / 1e12:.1f}T"
    return f"{v / 1e9:.2f}B" if v >= 1e9 else f"{v / 1e6:.1f}M" if v >= 1e6 else f"{v / 1e3:.1f}K" if v >= 1e3 else f"{v:.1f}"


def judge(rows: list[dict] | None, lock_pct: float | None, now: float | None = None) -> tuple[str, str]:
    """(state, plain words)"""
    now = time.time() if now is None else now
    if rows is None:
        return "unknown", "The pool data did not answer."
    real = [r for r in rows if r["usd"]]
    if not real:
        return "unknown", "No open pool with known liquidity yet. It may still be on its launch curve."
    total, top = sum(r["usd"] for r in real), real[0]
    s = f"${_k(total)} liquidity in {len(real)}{"+" if len(rows) >= 30 else ""} pool{'s' if len(real) != 1 else ''}. Biggest: {top['dex']}"
    if top["coin"] and top["other"]:
        s += f", {_k(top['coin'])} coins and {_k(top['other'])} {top['other_sym']}"
    if top["created_ms"]:
        h = max(0.0, now - top["created_ms"] / 1000) / 3600
        s += f", opened {h * 60:.0f}m ago" if h < 2 else f", opened {h:.0f}h ago" if h < 48 else f", opened {h / 24:.0f}d ago"
    s += "."
    if top["supply"]:
        s += f" Supply {_k(top['supply'])}."
    if top["other"] and top["other_sym"] in ("SOL", "WSOL"):
        move = ((1 + 1 / top["other"]) ** 2 - 1) * 100
        s += " A 1 SOL buy moves the price " + (f"about {move:.1f}%." if move >= .1 else "less than 0.1%.")
    s += " Lock not known." if lock_pct is None else f" {lock_pct:.0f}% locked or burned."
    if total < BAD_USD:
        return "bad", s + " Too thin to sell safely."
    if lock_pct is not None and lock_pct < LOCK_MIN:
        return "bad", s + " The owner can pull it out."
    return ("meh", s + (" Thin pool." if total < THIN_USD else "")) if total < THIN_USD or lock_pct is None else ("ok", s)
