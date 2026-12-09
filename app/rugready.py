"""Rug-ready exits (per-preset `rug_ready`): most coins rug eventually, so take profit early.

  free_ride  at +FREE_PCT net (25 on a cautious no-socials entry) sell just enough of what is left to recover the initial
             SOL cost including fees, once per position. Remainder is a free ride.
  trail      remainder: sell all if price falls TRAIL_PCT from the post-entry peak (RISKY_TRAIL_PCT while the rug badge is risky)
  fade       while in profit: 5m volume collapsed vs the prior 5m window, or buys flipped to sells, or lower highs
  stale      STALE_S with no meaningful move (price range within STALE_BAND_PCT)

Pure functions over the per-position samples kept on the live token (t["rp"]). No network. All thresholds env-overridable.
"""
from __future__ import annotations

import os
import time


def _env(name, default):
    try:
        return float(os.environ.get(name, default))
    except (TypeError, ValueError):
        return float(default)


FREE_PCT = _env("RUG_READY_FREE_PCT", 40)              # net % that triggers the free ride
FREE_BUFFER = _env("RUG_READY_FREE_BUFFER", 1.03)      # sell 3% more than break-even so the second sell's fee is covered
FREE_MIN_SELL_PCT = _env("RUG_READY_FREE_MIN_SELL_PCT", 5)
TRAIL_PCT = _env("RUG_READY_TRAIL_PCT", 20)
RISKY_TRAIL_PCT = _env("RUG_READY_RISKY_TRAIL_PCT", 10)
FADE_MIN_PROFIT = _env("RUG_READY_FADE_MIN_PROFIT", 3)  # net % you must be up before a fade exit fires
FADE_MIN_HOLD_S = _env("RUG_READY_FADE_MIN_HOLD_S", 60)
FADE_VOL_RATIO = _env("RUG_READY_FADE_VOL_RATIO", 0.30)  # 5m volume under this share of the prior 5m window
FADE_MIN_PRIOR_USD = _env("RUG_READY_FADE_MIN_PRIOR_USD", 500)
FADE_MIN_TX = _env("RUG_READY_FADE_MIN_TX", 10)
FADE_SELL_SHARE = _env("RUG_READY_FADE_SELL_SHARE", 55)  # sells >= this % of 5m trades = flipped to sells
LH_SPAN_S = _env("RUG_READY_LH_SPAN_S", 180)           # compare the last LH_SPAN_S high with the LH_SPAN_S before it
LH_DROP_PCT = _env("RUG_READY_LH_DROP_PCT", 1.5)       # the new high must be at least this % lower
LH_BELOW_PCT = _env("RUG_READY_LH_BELOW_PCT", 2.0)     # and price must be this % under the recent high
STALE_S = _env("RUG_READY_STALE_S", 600)
STALE_BAND_PCT = _env("RUG_READY_STALE_BAND_PCT", 6)   # high/low range inside STALE_S under this % = no meaningful move
PX_EVERY_S = 10
VOL_EVERY_S = 30
KEEP_S = 1200


def thresholds() -> dict:
    g = globals()
    return {k: g[k] for k in ("FREE_PCT", "TRAIL_PCT", "RISKY_TRAIL_PCT", "FADE_MIN_PROFIT", "FADE_VOL_RATIO", "FADE_SELL_SHARE",
                              "LH_SPAN_S", "LH_DROP_PCT", "STALE_S", "STALE_BAND_PCT")}


def _f(v):
    try:
        x = float(v)
        return x if x == x else None
    except (TypeError, ValueError):
        return None


def track_pos(t: dict, now: float | None = None) -> dict:
    """Price / 5m-volume samples of a HELD coin on the live token dict (copies of the token share them)."""
    now = time.time() if now is None else now
    rp = t.get("rp")
    if rp is None:
        rp = t["rp"] = {"px": [], "vol": []}
    px, v5 = _f(t.get("price_usd")), _f(t.get("vol_m5"))
    if px and (not rp["px"] or now - rp["px"][-1][0] >= PX_EVERY_S):
        rp["px"].append([now, px])
    if v5 is not None and (not rp["vol"] or now - rp["vol"][-1][0] >= VOL_EVERY_S):
        rp["vol"].append([now, v5])
    for k in ("px", "vol"):
        while rp[k] and now - rp[k][0][0] > KEEP_S:
            rp[k].pop(0)
    return rp


def free_ride_fraction(cost_rem: float, realized: float, net_pct: float, buffer: float = None) -> float | None:
    """Fraction (0-1) of the REMAINING position to sell so the proceeds so far cover the initial cost.
    realized = PnL already banked by partial sells; cost_rem = cost basis still open. Proceeds so far cover the initial
    cost when realized >= cost_rem, and selling fraction f of a position worth N = cost_rem*(1+net) adds f*(N-cost_rem)
    realized while shrinking the basis to (1-f)*cost_rem  =>  f = (cost_rem - realized) / N."""
    buffer = FREE_BUFFER if buffer is None else buffer
    if cost_rem <= 0:
        return None
    if realized >= cost_rem:
        return 0.0                                   # already recovered (e.g. by the TP ladder)
    n = cost_rem * (1 + net_pct / 100.0)
    if n <= 0:
        return None
    f = (cost_rem - realized) / n * buffer
    return None if f >= 1.0 else max(0.0, f)


def _range(samples: list, now: float, span: float):
    xs = [v for ts, v in samples if now - ts <= span]
    return (max(xs), min(xs), len(xs)) if xs else (None, None, 0)


def fade_reason(t: dict, now: float | None = None) -> str | None:
    """Momentum fade: volume collapse vs the prior window / buys flipped to sells / lower highs."""
    now = time.time() if now is None else now
    rp = t.get("rp") or {"px": [], "vol": []}
    v5 = _f(t.get("vol_m5"))
    prior = None
    for ts, v in rp["vol"]:                  # the non-overlapping window: a sample taken ~5 min ago
        if 240 <= now - ts <= 400:
            prior = v
    if prior is None and _f(t.get("vol_h1")) and v5 is not None:
        prior = (_f(t["vol_h1"]) - v5) / 11.0    # fallback: average of the other eleven 5m windows in the hour
    if v5 is not None and prior and prior >= FADE_MIN_PRIOR_USD and v5 < FADE_VOL_RATIO * prior:
        return f"5m volume collapsed to ${v5:,.0f} from ${prior:,.0f} in the prior window"
    b, s = _f(t.get("buys_m5")), _f(t.get("sells_m5"))
    if b is not None and s is not None and b + s >= FADE_MIN_TX and 100.0 * s / (b + s) >= FADE_SELL_SHARE:
        return f"buys flipped to sells ({b:.0f} buys vs {s:.0f} sells in 5m)"
    px = rp["px"]
    if px and now - px[0][0] >= 2 * LH_SPAN_S - 20:
        hi_recent, _, n1 = _range(px, now, LH_SPAN_S)
        older = [v for ts, v in px if LH_SPAN_S < now - ts <= 2 * LH_SPAN_S]
        cur = px[-1][1]
        if older and n1 >= 3 and len(older) >= 3:
            hi_prior = max(older)
            if hi_recent < hi_prior * (1 - LH_DROP_PCT / 100.0) and cur <= hi_recent * (1 - LH_BELOW_PCT / 100.0):
                return f"lower highs: {hi_recent / hi_prior * 100 - 100:+.1f}% vs the prior peak and price below it"
    return None


def stale_reason(t: dict, opened_at: float, now: float | None = None) -> str | None:
    now = time.time() if now is None else now
    rp = t.get("rp") or {"px": []}
    if now - opened_at < STALE_S or not rp["px"] or now - rp["px"][0][0] < STALE_S - 30:
        return None                          # not held long enough / not enough price history yet (never guess)
    hi, lo, n = _range(rp["px"], now, STALE_S)
    if n >= 10 and lo and (hi / lo - 1) * 100 < STALE_BAND_PCT:
        return f"no meaningful move in {STALE_S / 60:.0f} min (range {(hi / lo - 1) * 100:.1f}%)"
    return None


def trail_pct(level: str) -> float:
    return RISKY_TRAIL_PCT if level in ("risky", "rug") else TRAIL_PCT
