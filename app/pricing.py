"""One trusted price / market cap per coin.

Pure functions (no network) shared by the feed, the alert tracker and the agent:
  * pick_pair: choose the DexScreener pair to price a coin from (SOL/USD-quoted, real liquidity, never the
    pre-migration bonding curve of a graduated coin, never a pair where the coin is the quote token).
  * resolve: cross-check DexScreener against GeckoTerminal. If they disagree by more than DISAGREE_X the price is
    "suspect" (no stop loss / take profit / rug / alert-drop may fire on it) and the better-liquidity source is used.
    Both sources showing a drained pool = a dead pool (that is a real rug, not a suspect price).
  * mc_from: market cap = price x supply when the real supply is known (fixes non-1B coins such as TEPCROW).
"""
from __future__ import annotations

import os
import time

SOL_MINT = "So11111111111111111111111111111111111111112"
USD_MINTS = {"EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"}
MIN_LIQ = float(os.environ.get("PRICE_MIN_LIQ", "250"))      # USD; a pool under this is drained / not tradable
DISAGREE_X = float(os.environ.get("PRICE_DISAGREE_X", "3"))  # sources further apart than this = suspect
JUMP_X = float(os.environ.get("PRICE_JUMP_X", "3"))          # one update moving more than this = suspect until confirmed
GT_FRESH_S = float(os.environ.get("PRICE_GT_FRESH_S", "180"))

# Launchpad bonding curves: priced by DexScreener with no liquidity; dead once the coin has migrated.
CURVE_DEXES = {"pumpfun", "pump-fun", "meteoradbc", "meteora-dbc", "launchlab", "raydium-launchlab", "raydiumlaunchlab",
               "moonshot", "boop", "boopfun", "letsbonk", "bonk", "believe", "heaven", "jupstudio", "bags"}


def _f(v):
    try:
        x = float(v)
        return x if x == x else None
    except (TypeError, ValueError):
        return None


def is_curve(dex) -> bool:
    d = (dex or "").lower().strip()
    return d in CURVE_DEXES or d.replace("-", "").replace("_", "") in CURVE_DEXES


def on_curve(t: dict) -> bool:
    """Still trading on a launchpad bonding curve (pump.fun, Meteora DBC, LaunchLab, LetsBonk, ...)."""
    if t.get("complete") or t.get("amm_seen"):
        return False
    if t.get("curve_dex"):
        return True
    d = t.get("dex") or ""
    if d:
        return is_curve(d)
    return str(t.get("mint") or "").endswith("pump")


def pool_empty(t: dict) -> bool:
    """The coin's pool is drained: nothing can be sold into it, whatever the last price says. A coin on its launch curve has no
    pool yet, and missing liquidity is unknown, so neither counts as empty."""
    if on_curve(t):
        return False
    liq = _f(t.get("liq_usd"))
    return bool(t.get("dead_pool")) or (liq is not None and liq < MIN_LIQ and (liq > 0 or bool(t.get("complete") or t.get("amm_seen") or t.get("dex"))))


def pair_liq(p: dict):
    return _f((p.get("liquidity") or {}).get("usd"))


def pick_pair(pairs: list[dict], mint: str, graduated: bool = False) -> tuple[dict | None, str]:
    """-> (pair, state). state: 'live' (real pool), 'curve' (live bonding curve), 'dead' (only drained pools),
    'stale_curve' (graduated coin whose only visible pair is the old curve), 'none'."""
    mine = [p for p in pairs or [] if (p.get("baseToken") or {}).get("address") == mint
            and (not p.get("chainId") or p.get("chainId") == "solana") and (_f(p.get("priceUsd")) or 0) > 0]
    if not mine:
        return None, "none"
    good_quote = [p for p in mine if (p.get("quoteToken") or {}).get("address") in ({SOL_MINT} | USD_MINTS)
                  or (p.get("quoteToken") or {}).get("symbol") in ("SOL", "WSOL", "USDC", "USDT")]
    mine = good_quote or mine
    amm = [p for p in mine if not is_curve(p.get("dexId"))]
    curve = [p for p in mine if is_curve(p.get("dexId"))]
    live = [p for p in amm if (pair_liq(p) or 0) >= MIN_LIQ]
    if live:
        sol = [p for p in live if (p.get("quoteToken") or {}).get("symbol") in ("SOL", "WSOL")
               or (p.get("quoteToken") or {}).get("address") == SOL_MINT]
        return max(sol or live, key=lambda p: pair_liq(p) or 0), "live"
    if amm:   # migrated, but every pool is drained: the coin is dead (newest pool is the real one)
        return max(amm, key=lambda p: (p.get("pairCreatedAt") or 0, pair_liq(p) or 0)), "dead"
    if curve and not graduated:
        return max(curve, key=lambda p: p.get("pairCreatedAt") or 0), "curve"
    return (max(curve, key=lambda p: p.get("pairCreatedAt") or 0) if curve else None), "stale_curve"


def implied_supply(price, mc):
    price, mc = _f(price), _f(mc)
    return mc / price if price and mc and price > 0 else None


def mc_from(price, supply, fallback=None):
    price, supply = _f(price), _f(supply)
    if price and supply and supply > 0:
        return price * supply
    return _f(fallback)


def resolve(ds: dict | None, gt: dict | None, now: float | None = None, jump_ts: float | None = None,
            supply: float | None = None) -> dict | None:
    """ds: {price, liq, mc, ts, dead, curve}; gt: {price, reserve, ts, stale}. -> {price, mc, liq, src, ts,
    suspect, why, dead}. None when nothing is known."""
    now = time.time() if now is None else now
    ds = ds if ds and _f(ds.get("price")) else None
    gt = gt if gt and _f(gt.get("price")) and not gt.get("stale") and now - (gt.get("ts") or 0) <= GT_FRESH_S else None
    if not ds and not gt:
        return None
    out = {"suspect": False, "why": None, "dead": False}
    if ds and gt:
        dp, gp = ds["price"], gt["price"]
        ds_dead = bool(ds.get("dead")) or (not ds.get("curve") and ds.get("liq") is not None and ds["liq"] < MIN_LIQ)
        gt_dead = gt.get("reserve") is not None and gt["reserve"] < MIN_LIQ
        ratio = max(dp, gp) / min(dp, gp)
        if ds_dead and gt_dead:
            src = "ds" if dp <= gp else "gt"
            out.update(dead=True, why="both sources show a drained pool")
        elif ratio > DISAGREE_X:
            dl = 0.0 if ds_dead else (ds.get("liq") or 0.0)
            gl = 0.0 if gt_dead else (gt.get("reserve") or 0.0)
            src = "ds" if dl >= gl else "gt"
            out.update(suspect=True, why=f"DexScreener and GeckoTerminal differ {ratio:.1f}x; using the deeper pool ({src})")
        else:
            src = "ds" if (ds.get("ts") or 0) >= (gt.get("ts") or 0) - 30 else "gt"
            if jump_ts and (gt.get("ts") or 0) < jump_ts:
                out.update(suspect=True, why="price jumped; waiting for a second source")
    elif ds:
        src = "ds"
        out["dead"] = bool(ds.get("dead"))
        if jump_ts:
            out.update(suspect=True, why="price jumped; waiting for a second source")
    else:
        src = "gt"
        out["dead"] = gt.get("reserve") is not None and gt["reserve"] < MIN_LIQ
    q = ds if src == "ds" else gt
    price = q["price"]
    liq = (ds.get("liq") if src == "ds" else gt.get("reserve"))
    mc = mc_from(price, supply, ds.get("mc") if (ds and src == "ds") else (gt or {}).get("fdv"))
    if mc is None and ds and ds.get("mc") and ds.get("price"):
        mc = ds["mc"] * price / ds["price"]
    out.update(price=price, mc=mc, liq=liq, src=src, ts=q.get("ts") or now)
    return out


def is_jump(old_price, new_price, old_ts, now, window_s: float = 180) -> bool:
    o, n = _f(old_price), _f(new_price)
    if not o or not n or not old_ts or now - old_ts > window_s:
        return False
    return max(o, n) / min(o, n) > JUMP_X
