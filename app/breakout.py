"""4h breakout, paper only: one fixed rule on BTC, ETH and SOL, judged on candles from BEGIN on.

UNPROVEN. Chosen from 1,350 versions on 2018-2023 BTC candles; on unseen 2024-2026 BTC it only broke even.
The rule, BEGIN and the pass mark were written down before the first trade: changing any of them restarts the test.
Pure functions. Never places an order, never touches the SOL balance, and the Agent must not read it.
"""
from __future__ import annotations

import random

from .btcdesk import atr_adx
from .indicators import ema

COINS = ("BTC", "ETH", "SOL")
TF_S = 14400
BEGIN = 1798272000          # 2026-12-26 08:00 UTC, the first candle that can give a signal
WARM = 1000                 # candles loaded before BEGIN so the averages have settled
LOOK, TREND = 55, 200       # close past the high / low of the 55 candles before it, on the same side of the 200 average
STOP_ATR, TRAIL_ATR = 2.5, 5.0
COST = 0.0012               # 0.1% fee + 0.02% slippage, per side
START, RISK = 10_000.0, 0.01
NEED, MIN_T, DRAWS = 90, 1.65, 200      # judged once, on the first 90 closed trades


def signals(bars, avg) -> list[int]:
    out = [0] * len(bars)
    for i in range(TREND + 1, len(bars)):
        c, past = bars[i][4], bars[i - LOOK:i]
        if c > avg[i] and c > max(b[2] for b in past):
            out[i] = 1
        elif c < avg[i] and c < min(b[3] for b in past):
            out[i] = -1
    return out


def run(bars, atr, sig, begin: int) -> list[dict]:
    """One trade at a time, in at the close of the signal candle. The stop trails the best close and fills at the open on a gap."""
    trades, t = [], None
    for i, (ts, o, h, l, c, _) in enumerate(bars):
        if t:
            s = t["side"]
            if (l <= t["stop"]) if s > 0 else (h >= t["stop"]):
                px = min(t["stop"], o) if s > 0 else max(t["stop"], o)
                t.update(out=px, out_t=ts, r=((px - t["entry"]) * s - (px + t["entry"]) * COST) / t["risk"])
                t = None
            else:
                t["best"] = max(t["best"], c) if s > 0 else min(t["best"], c)
                trail = t["best"] - s * TRAIL_ATR * atr[i]
                t["stop"] = max(t["stop"], trail) if s > 0 else min(t["stop"], trail)
        if t is None and sig[i] and ts >= begin and atr[i] > 0:
            risk = STOP_ATR * atr[i]
            t = {"side": sig[i], "t": ts + TF_S, "entry": c, "risk": risk, "stop": c - sig[i] * risk, "best": c, "out": None, "out_t": None, "r": None}
            trades.append(t)
    return trades


def mean_t(rs: list[float]) -> tuple[float, float]:
    n = len(rs)
    m = sum(rs) / n if n else 0.0
    sd = (sum((r - m) ** 2 for r in rs) / (n - 1)) ** 0.5 if n > 1 else 0.0
    return m, m / (sd / n ** 0.5) if sd else 0.0


def random_mean(coins: dict, judged: list[tuple[str, dict]], begin: int) -> float:
    """Average R of random entries: same exits, about as many entries, same share of longs, up to the last judged close."""
    rng, end, rs = random.Random(7), judged[-1][1]["out_t"], []
    longs = sum(t["side"] > 0 for _, t in judged) / len(judged)
    for name, (bars, atr) in coins.items():
        bars = [b for b in bars if b[0] <= end]
        spots = [i for i, b in enumerate(bars) if b[0] >= begin]
        k = min(len(spots), 2 * sum(c == name for c, _ in judged))      # twice, as some land inside an open trade
        for _ in range(DRAWS):
            sig = [0] * len(bars)
            for i in rng.sample(spots, k):
                sig[i] = 1 if rng.random() < longs else -1
            rs += [t["r"] for t in run(bars, atr, sig, begin) if t["r"] is not None]
    return mean_t(rs)[0]


def report(raw: dict[str, list], now: float, begin: int = BEGIN) -> dict:
    """raw: coin -> candles, the last one may still be forming (used for the price only)."""
    coins, closed, ready = [], [], {}
    for name, all_bars in raw.items():
        bars = [b for b in all_bars if b[0] + TF_S <= now]
        atr, avg = atr_adx(bars)[0], ema([b[4] for b in bars], TREND)
        trades, price = run(bars, atr, signals(bars, avg), begin), all_bars[-1][4]
        ready[name] = (bars, atr)
        done = [t for t in trades if t["r"] is not None]
        closed += [(name, t) for t in done]
        bal = START
        for t in done:
            bal *= 1 + RISK * t["r"]
        live = trades[-1] if trades and trades[-1]["r"] is None else None
        coins.append({
            "coin": name, "price": price, "bal": round(bal, 2),
            "above": max(avg[-1], max(b[2] for b in bars[-LOOK:])), "below": min(avg[-1], min(b[3] for b in bars[-LOOK:])),
            "open": live and {"side": live["side"], "t": live["t"], "entry": live["entry"], "stop": live["stop"],
                              "r": round(((price - live["entry"]) * live["side"] - (price + live["entry"]) * COST) / live["risk"], 2)},
            "trades": [{"side": t["side"], "t": t["t"], "r": round(t["r"], 2)} for t in done[-8:]]})
    closed.sort(key=lambda x: (x[1]["out_t"], x[0]))
    judged = closed[:NEED]
    m, t = mean_t([x["r"] for _, x in judged])
    verdict, rnd = "collecting", None
    if len(judged) == NEED:
        rnd = random_mean(ready, judged, begin)
        verdict = "passed" if t >= MIN_T and m > rnd else "failed"
    return {"begin": begin, "need": NEED, "closed": len(closed), "avg": round(m, 3), "t": round(t, 2),
            "random": rnd if rnd is None else round(rnd, 3), "verdict": verdict, "coins": coins}
