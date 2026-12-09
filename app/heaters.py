"""🔥 Heaters: tokens whose short-window trading is heating up, ranked by our own score.

Clean-room: uses only data the desk already has (DexScreener 5m/1h windows, sparkline ticks,
smart-wallet flags). No external heaters service is called.
Score 0-100 = volume acceleration (5m vs the 1h per-5m pace) + buy pressure (5m buys share)
+ price momentum (5m change, recent sparkline) + smart-wallet buys.
"""
from __future__ import annotations

import time

HEAT_MIN_VOL_M5 = 500.0     # ignore dust
HEAT_MIN_ACCEL = 1.5        # 5m volume must be >= 1.5x the 1h average 5m bucket
HEAT_KEEP_S = 600           # remember when a token started heating (for "Newest" sort)


def _f(v):
    try:
        return None if v is None else float(v)
    except (TypeError, ValueError):
        return None


def _spark_momentum(t: dict, now: float, window_s: float = 120) -> float | None:
    pts = [p for p in (t.get("spark") or []) if p and len(p) >= 2 and now - p[0] <= window_s]
    if len(pts) < 2 or not pts[0][1]:
        return None
    return (pts[-1][1] / pts[0][1] - 1) * 100


def heat(t: dict, now: float | None = None) -> dict | None:
    """Return {score, accel, buy_pct, mom} if the token is heating, else None."""
    now = time.time() if now is None else now
    if t.get("source") == "sample":
        return None
    v5, v1 = _f(t.get("vol_m5")), _f(t.get("vol_h1"))
    if v5 is None or v5 < HEAT_MIN_VOL_M5 or not v1:
        return None
    accel = v5 / (v1 / 12.0)
    if accel < HEAT_MIN_ACCEL:
        return None
    chg = _f(t.get("chg_m5"))
    if chg is not None and chg < 0:
        return None  # heating means volume up while price is not falling
    b, s = _f(t.get("buys_m5")) or 0.0, _f(t.get("sells_m5")) or 0.0
    buy_pct = 100.0 * b / (b + s) if (b + s) else None
    spark = _spark_momentum(t, now)
    # components 0..1
    c_vol = min(1.0, (accel - 1.0) / 4.0)                    # 5x pace = full
    c_buy = 0.5 if buy_pct is None else max(0.0, min(1.0, (buy_pct - 40) / 40))
    mom = max([x for x in (chg, spark) if x is not None] or [0.0])
    c_mom = max(0.0, min(1.0, mom / 30.0))
    c_smart = 1.0 if (t.get("smart") or t.get("smart_n")) else 0.0
    score = 100 * (0.45 * c_vol + 0.25 * c_buy + 0.20 * c_mom + 0.10 * c_smart)
    return {"score": int(round(score)), "accel": round(accel, 2),
            "buy_pct": None if buy_pct is None else round(buy_pct), "mom": round(mom, 1)}


def rank_heaters(tokens: dict, since: dict | None = None, now: float | None = None, limit: int = 60) -> list[str]:
    """Hottest first. `since` (mint -> first-seen-heating ts) is updated in place when given."""
    now = time.time() if now is None else now
    hits = []
    for m, t in tokens.items():
        h = heat(t, now)
        if not h:
            t.pop("heat", None)
            continue
        if since is not None:
            since.setdefault(m, now)
            h["since"] = since[m]
        t["heat"] = h
        hits.append((m, h["score"], h["accel"]))
    if since is not None:
        live = {m for m, _, _ in hits}
        for m in [m for m in since if m not in live]:
            if now - since[m] > HEAT_KEEP_S:
                since.pop(m, None)
    hits.sort(key=lambda x: (-x[1], -x[2]))
    return [m for m, _, _ in hits[:limit]]
