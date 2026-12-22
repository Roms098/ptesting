"""🕯 Names the pattern of a coin's candles and scores it 0-100. Pure arithmetic on real candles; it tells what already happened.

Rules adapted from GMGN's public "Chart Pattern Reading" skill (MIT license, github.com/GMGNAI/gmgn-skills)."""
from __future__ import annotations

MIN_CANDLES = 8
GOOD = ("uptrend", "bullish consolidation")
BAD = ("breakdown", "slow bleed", "distribution at highs", "bounce off the lows", "bearish consolidation")
SELL = ("breakdown", "slow bleed", "distribution at highs")      # bad enough to leave a coin we hold


def _mean(x) -> float:
    return sum(x) / len(x)


def read(candles: list) -> dict | None:
    """candles: [ts, open, high, low, close, volume]. {"pattern", "score", "why", "slope", "drawdown", "n"} or None (too few)."""
    cs = sorted((c for c in candles or [] if len(c) >= 6 and all(isinstance(x, (int, float)) and x > 0 for x in c[1:5])), key=lambda c: c[0])
    n = len(cs)
    if n < MIN_CANDLES:
        return None
    c, v = [x[4] for x in cs], [x[5] or 0 for x in cs]
    hi, lo = max(x[2] for x in cs), min(x[3] for x in cs)
    a9, a21 = _mean(c[-9:]), _mean(c[-21:])
    trend = "up" if a9 > a21 else "down" if a9 < a21 else "flat"
    slope = (_mean(c[-5:]) / _mean(c[-24:-19]) - 1) if n >= 24 else c[-1] / c[0] - 1
    swing = _mean([(x[2] - x[3]) / x[4] for x in cs[-14:]])
    down, up = (hi - c[-1]) / hi, c[-1] / lo - 1
    before = v[-21:-1]
    vr = v[-1] / _mean(before) if sum(before) else None
    pattern = next(name for name, hit in (
        ("vertical run-up", slope > .25 and down < .12), ("uptrend", slope > .08 and down < .25), ("breakdown", down > .55 and slope < -.10),
        ("bounce off the lows", down > .55 and slope > .02), ("distribution at highs", down > .35 and abs(slope) < .08), ("slow bleed", slope < -.20),
        ("basing at the lows", abs(slope) < .05 and swing < .05 and up < .20), ("wide chop", abs(slope) < .08 and swing > .08),
        ("bullish consolidation", trend == "up"), ("bearish consolidation", trend == "down"), ("sideways", True)) if hit)
    pts = [({"up": 12, "down": -12}.get(trend, 0), f"short average {'above' if trend == 'up' else 'below'} the long one"),
           (15 if slope > .15 else 6 if slope > .02 else -15 if slope < -.15 else -6 if slope < -.02 else 0, f"last 20 candles {slope * 100:+.0f}%"),
           (-15 if down > .60 else -6 if down > .30 else 8 if down < .05 else 0, "right at its high" if down < .05 else f"{down * 100:.0f}% under its high")]
    if vr is not None:
        green = cs[-1][4] >= cs[-1][1]
        pts.append((8 if vr > 3 and green else -10 if vr > 3 else -5 if vr < .3 else 0, f"last candle's volume {vr:.1f}x normal"))
    if n > 40 and max(c[-20:]) > max(c[-40:-20]) * 1.02 and _mean(v[-20:]) < _mean(v[-40:-20]) * .7:
        pts.append((-10, "new high on shrinking volume"))
    return {"pattern": pattern, "score": max(0, min(100, 50 + sum(p for p, _ in pts))), "why": [w for p, w in pts if p], "slope": slope, "drawdown": down, "n": n}
