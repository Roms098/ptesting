"""The desk's 4h breakout rule (app/breakout.py, unchanged) on 12 coins. Paper only: it reads public candles and prints.

    python tools/breakout_check.py            trades since BEGIN, judged once on the first 100 closed
    python tools/breakout_check.py history    the same rule on past candles

COINS, NEED and the pass mark were written on 2026-12-26 before any result of the nine new coins was seen.
Changing one of them restarts the test. The desk's own BTC + ETH + SOL test (90 trades) is separate.
"""
import json
import os
import random
import sys
import time
import urllib.request
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from app import breakout as bo  # noqa: E402
from app.btcdesk import atr_adx  # noqa: E402
from app.indicators import ema  # noqa: E402

COINS = ("BTC", "ETH", "SOL", "XRP", "DOGE", "BNB", "SUI", "LINK", "AVAX", "ADA", "LTC", "BCH")
NEED = 100                  # passes when t >= bo.MIN_T and the average beats random entries
URL = "https://data-api.binance.vision/api/v3/klines?symbol={}USDT&interval=4h&limit=1000&startTime={}&endTime={}"
OLD, SPLIT = 1514764800, 1704067200     # 2018, 2024: the rule was chosen on BTC before 2024


def candles(coin: str, start: int, now: int) -> list:
    step, rows = bo.TF_S * 1000, {}
    for a in range(start, now, step):
        url = URL.format(coin, a * 1000, (a + step) * 1000 - 1)
        for wait in (1, 3, 0):
            try:
                with urllib.request.urlopen(url, timeout=20) as r:
                    got = json.load(r)
                break
            except OSError:
                if not wait:
                    raise
                time.sleep(wait)
        rows.update({k[0] // 1000: [k[0] // 1000, *map(float, k[1:6])] for k in got})
    return [rows[t] for t in sorted(rows) if t + bo.TF_S <= now]


def trades(bars: list, begin: int) -> tuple[list, list]:
    atr = atr_adx(bars)[0]
    return atr, bo.run(bars, atr, bo.signals(bars, ema([b[4] for b in bars], bo.TREND)), begin)


def judge(closed: list, ready: dict, begin: int) -> str:
    """closed: (coin, trade), oldest close first."""
    if len(closed) < NEED:
        return f"collecting: {len(closed)} of {NEED} closed trades"
    first = closed[:NEED]
    m, t = bo.mean_t([x["r"] for _, x in first])
    rnd = bo.random_mean(ready, first, begin)
    ok = t >= bo.MIN_T and m > rnd
    return f"{'PASSED' if ok else 'FAILED'} on the first {NEED}: average {m:+.3f}R, t {t:.2f} (needs {bo.MIN_T}), random entries {rnd:+.3f}R"


def line(rs: list) -> str:
    m, t = bo.mean_t(rs)
    return f"{len(rs)} trades, {100 * sum(r > 0 for r in rs) / len(rs):.0f}% won, average {m:+.3f}R, t {t:.2f}, total {sum(rs):+.1f}R" if rs else "no closed trades"


def live(now: int) -> None:
    ready, closed = {}, []
    with ThreadPoolExecutor(4) as p:
        got = dict(zip(COINS, p.map(lambda c: candles(c, bo.BEGIN - bo.WARM * bo.TF_S, now), COINS)))
    for c, bars in got.items():
        atr, ts = trades(bars, bo.BEGIN)
        ready[c] = (bars, atr)
        closed += [(c, t) for t in ts if t["r"] is not None]
        o = ts[-1] if ts and ts[-1]["r"] is None else None
        print(f"{c:5}{line([t['r'] for t in ts if t['r'] is not None])}" + (f"; open {'LONG' if o['side'] > 0 else 'SHORT'} from {o['entry']:g}, stop {o['stop']:g}" if o else ""))
    closed.sort(key=lambda x: (x[1]["out_t"], x[0]))
    print("ALL  " + line([t["r"] for _, t in closed]))
    print(judge(closed, ready, bo.BEGIN))


def past(job: tuple) -> tuple:
    coin, now = job
    bars = candles(coin, OLD, now)
    atr, ts = trades(bars, OLD)
    done = [(coin, t) for t in ts if t["r"] is not None]
    new = [x for x in done if x[1]["t"] >= SPLIT]
    bo.DRAWS = 40
    tail = bars[max(0, next(i for i, b in enumerate(bars) if b[0] >= SPLIT) - bo.WARM):]
    return coin, bars[0][0], done, bo.random_mean({coin: (tail, atr_adx(tail)[0])}, new, SPLIT)


def history(now: int) -> None:
    with ProcessPoolExecutor(4) as p:
        got = list(p.map(past, [(c, now) for c in COINS]))
    day = lambda t: time.strftime("%Y-%m", time.gmtime(t))  # noqa: E731
    for c, first, done, rnd in got:
        print(f"{c:5}from {day(first)} | before 2024: {line([t['r'] for _, t in done if t['t'] < SPLIT])} | since 2024: {line([t['r'] for _, t in done if t['t'] >= SPLIT])}, random {rnd:+.3f}R")
    for name, pick in (("12 coins", COINS), ("9 new coins", COINS[3:])):
        rows = [(t, rnd) for c, _, done, rnd in got if c in pick for _, t in done]
        new = [t for t, _ in rows if t["t"] >= SPLIT]
        rnd = sum(r for t, r in rows if t["t"] >= SPLIT) / len(new)
        print(f"\n{name}\n  before 2024: {line([t['r'] for t, _ in rows if t['t'] < SPLIT])}\n  since 2024:  {line([t['r'] for t in new])}, random {rnd:+.3f}R")
        for s, side in ((1, "long"), (-1, "short")):
            print(f"  since 2024, {side}: {line([t['r'] for t in new if t['side'] == s])}")
        months: dict = {}
        for t in new:
            months.setdefault(day(t["t"]), []).append(t["r"])
        # coins move together, so whole months are drawn again, not single trades
        rng, ms, av = random.Random(19), list(months.values()), []
        for _ in range(4000):
            z = [r for m in rng.choices(ms, k=len(ms)) for r in m]
            av.append(sum(z) / len(z))
        av.sort()
        print(f"  since 2024, 90% range by month: {av[200]:+.3f}R to {av[3799]:+.3f}R; without the best 5: {line(sorted(t['r'] for t in new)[:-5])}")
        for y in range(2018, 2027):
            print(f"  {y}: {line([t['r'] for t, _ in rows if time.gmtime(t['t'])[0] == y])}")


if __name__ == "__main__":
    (history if sys.argv[1:] == ["history"] else live)(int(time.time()))
