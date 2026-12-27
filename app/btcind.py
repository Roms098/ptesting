"""Three chart indicators for the ₿ BTC tab, each with the trades it would have made. Paper only, not part of the score.

Our own versions of the ideas in three popular TradingView scripts, written from their public descriptions, not from
their code, so signals will differ: "Sniper Entry/Exit V.02" (KhanSaab), "Precision Sniper" and "Self-Aware Trend
System" (WillyAlgoTrader). Every candle is judged only on what was known when it closed. The settings were written
down before the first test and were not tuned: PAST is what they did over a year.
"""
from __future__ import annotations

from .indicators import ema

COST = 0.0012               # 0.1% fee + 0.02% slippage, per side
STOP_ATR = 1.5
NEED, GRADE_A = 7, 9        # Precision: checks of 10 that must agree, and for an A
WIDE, TIGHT = 3.6, 1.8      # Self-Aware: the line sits this many ATR away in chop / in a clean trend
LOOK = 20
# year to 2026-12-27, 19 coins, after COST: {candle seconds: (trades, % won, average R, average R before costs)}. All lose; no coin made money on 5m or 15m.
PAST = {
    "sniper": {300: (95710, 15, -0.91, -0.02), 900: (31103, 18, -0.48, -0.01), 3600: (7693, 22, -0.18, 0.04)},
    "precision": {300: (110857, 20, -0.87, 0.0), 900: (37797, 22, -0.44, 0.02), 3600: (9874, 24, -0.15, 0.05)},
    "aware": {300: (69570, 26, -0.42, -0.02), 900: (20655, 31, -0.19, 0.02), 3600: (5106, 36, -0.04, 0.06)},
}


def vwap(bars: list) -> list[float]:
    """Volume-weighted average price since 00:00 UTC."""
    out, day, pv, vol = [], None, 0.0, 0.0
    for t, _, h, l, c, v in bars:
        if t // 86400 != day:
            day, pv, vol = t // 86400, 0.0, 0.0
        pv, vol = pv + (h + l + c) / 3 * v, vol + v
        out.append(pv / vol if vol else c)
    return out


def macd(closes: list) -> tuple[list, list]:
    line = [a - b for a, b in zip(ema(closes, 12), ema(closes, 26))]
    return line, ema(line, 9)


def close_trade(t: dict, i: int, px: float) -> None:
    s = 1 if t["side"] == "L" else -1
    t.update(out_i=i, out=px, gross=(px - t["entry"]) * s / t["risk"], r=((px - t["entry"]) * s - (px + t["entry"]) * COST) / t["risk"])


def new_trade(i: int, side: str, c: float, risk: float, score: int) -> dict:
    return {"i": i, "side": side, "entry": c, "risk": risk, "score": score, "stop": c - risk if side == "L" else c + risk, "out_i": None, "out": None, "r": None, "gross": None}


def stopped(t: dict, bar: list) -> float | None:
    """The price a stop fills at on this candle: the stop, or the open after a gap."""
    if t["side"] == "L":
        return min(t["stop"], bar[1]) if bar[3] <= t["stop"] else None
    return max(t["stop"], bar[1]) if bar[2] >= t["stop"] else None


def sniper(bars, x, n) -> dict:
    """In when the 9 average crosses the 21. Out at 1.5 ATR, or when a candle closes back through the 21."""
    c, e9, e21, vw, (m, ms) = x["c"], ema(x["c"], 9), ema(x["c"], 21), x["vwap"], x["macd"]
    bull, retest, trades, t = [], [], [], None
    for i, b in enumerate(bars):
        busy = x["vol"][i] > 1
        up = [c[i] > vw[i], e9[i] > e21[i], x["rsi"][i] > 50, m[i] > ms[i], x["di"][i] > 0, busy and c[i] > b[1]]
        dn = [c[i] < vw[i], e9[i] < e21[i], x["rsi"][i] < 50, m[i] < ms[i], x["di"][i] < 0, busy and c[i] < b[1]]
        bull.append(round(100 * sum(up) / max(1, sum(up) + sum(dn))))
        trend = 1 if e9[i] > e21[i] else -1
        lo, hi = min(e9[i], e21[i]), max(e9[i], e21[i])
        retest.append(1 if (trend > 0 and b[3] <= hi and c[i] > hi) or (trend < 0 and b[2] >= lo and c[i] < lo) else 0)
        if t:
            px = stopped(t, b)
            if px is None and i < n and ((c[i] < e21[i]) if t["side"] == "L" else (c[i] > e21[i])):
                px = c[i]
            if px is not None:
                close_trade(t, i, px)
                t = None
        if t is None and 0 < i < n and x["atr"][i] > 0 and (e9[i] > e21[i]) != (e9[i - 1] > e21[i - 1]):
            side = "L" if e9[i] > e21[i] else "S"
            t = new_trade(i, side, c[i], STOP_ATR * x["atr"][i], bull[-1] if side == "L" else 100 - bull[-1])
            trades.append(t)
            retest[-1] = 0
    return {"lines": {"a": e9, "b": e21, "c": vw}, "bull": bull, "mark": retest, "trades": trades}


def precision(bars, x, n) -> dict:
    """In when 7 of 10 checks agree. The stop starts at 1.5 ATR and steps up by 1R for every 1R the price has gained."""
    c, vw, (m, ms) = x["c"], x["vwap"], x["macd"]
    e9, e21, e55, e200 = (ema(c, k) for k in (9, 21, 55, 200))
    ups, dns, stop, trades, t, best = [], [], [], [], None, 0.0
    for i, b in enumerate(bars):
        hist, was = m[i] - ms[i], m[i - 1] - ms[i - 1] if i else 0.0
        busy, strong, r = x["vol"][i] > 1.2, x["adx"][i] > 20, x["rsi"][i]
        up = [e9[i] > e21[i], e21[i] > e55[i], c[i] > e55[i], c[i] > e200[i], 50 < r < 75, m[i] > ms[i], hist > was, c[i] > vw[i], busy and c[i] > b[1], strong and x["di"][i] > 0]
        dn = [e9[i] < e21[i], e21[i] < e55[i], c[i] < e55[i], c[i] < e200[i], 25 < r < 50, m[i] < ms[i], hist < was, c[i] < vw[i], busy and c[i] < b[1], strong and x["di"][i] < 0]
        ups.append(sum(up))
        dns.append(sum(dn))
        side = "-" if not 0 < i < n else "L" if ups[i] >= NEED > ups[i - 1] else "S" if dns[i] >= NEED > dns[i - 1] else "-"
        if t:
            px = stopped(t, b)
            if px is None and side != "-" and side != t["side"]:
                px = c[i]
            if px is not None:
                close_trade(t, i, px)
                t = None
            else:
                s = 1 if t["side"] == "L" else -1
                best = max(best, (c[i] - t["entry"]) * s / t["risk"])
                t["stop"] = t["entry"] + s * t["risk"] * (int(best) - 1)
        if t is None and side != "-" and x["atr"][i] > 0:
            t, best = new_trade(i, side, c[i], STOP_ATR * x["atr"][i], ups[i] if side == "L" else dns[i]), 0.0
            trades.append(t)
        stop.append(t["stop"] if t else None)
    return {"lines": {"a": e9, "b": e21, "c": e55}, "stop": stop, "up": ups, "dn": dns, "trades": trades}


def aware(bars, x, n) -> dict:
    """A trailing line: close to the price in a clean trend, far away in chop. A close through it turns the trend."""
    c, stop, way, quality, trades, t = x["c"], [], [], [], [], None
    side, line, path = 1, None, 0.0
    for i, b in enumerate(bars):
        path += abs(c[i] - c[i - 1]) if i else 0.0
        if i > LOOK:
            path -= abs(c[i - LOOK] - c[i - LOOK - 1])
        win = bars[max(0, i - LOOK + 1):i + 1]
        hi, lo = max(w[2] for w in win), min(w[3] for w in win)
        straight = min(1.0, abs(c[i] - c[max(0, i - LOOK)]) / path) if path > 0 else 0.0
        edge = abs(2 * (c[i] - lo) / (hi - lo) - 1) if hi > lo else 0.0
        q = (straight + min(1.0, x["adx"][i] / 40) + edge + min(1.0, x["vol"][i] / 2)) / 4
        gap, mid = (WIDE - (WIDE - TIGHT) * q) * x["atr"][i], (b[2] + b[3]) / 2
        flip = line is not None and i < n and ((c[i] < line) if side > 0 else (c[i] > line))
        if flip:
            side = -side
        new = mid - side * gap
        line = new if line is None or flip else max(line, new) if side > 0 else min(line, new)
        if flip:
            if t:
                close_trade(t, i, c[i])
            t = new_trade(i, "L" if side > 0 else "S", c[i], max(abs(c[i] - line), 0.1 * x["atr"][i], 1e-12), round(100 * q))
            trades.append(t)
        stop.append(line)
        way.append(side)
        quality.append(round(100 * q))
    return {"lines": {}, "stop": stop, "way": way, "quality": quality, "trades": trades}


RUN = {"sniper": sniper, "precision": precision, "aware": aware}


def indicators(bars: list, x: dict, start: int, closed: int, digits: int, tf: int) -> dict:
    """x: what the score has already worked out (atr, adx, di, rsi, vol). closed: candles that are final; only they give signals."""
    c = [b[4] for b in bars]
    x = {**x, "c": c, "vwap": vwap(bars), "macd": macd(c), "rsi": [50 if r is None else r for r in x["rsi"]]}
    out = {}
    for name, f in RUN.items():
        r = f(bars, x, closed)
        cut = lambda a: [None if v is None else round(v, digits) for v in a[start:]]  # noqa: E731
        trades = [{"i": t["i"] - start, "side": t["side"], "score": t["score"], "entry": round(t["entry"], digits), "stop": round(t["stop"], digits),
                   "out_i": None if t["out_i"] is None else t["out_i"] - start, "r": None if t["r"] is None else round(t["r"], 2)}
                  for t in r["trades"] if t["i"] >= start]
        out[name] = {**{k: (cut(v) if k == "stop" else v[start:]) for k, v in r.items() if k not in ("trades", "lines")},
                     "lines": {k: cut(v) for k, v in r["lines"].items()}, "trades": trades, "past": PAST.get(name, {}).get(tf)}
    return out
