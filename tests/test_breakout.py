"""app/breakout.py: the locked 4h breakout paper test."""
import random

from app import breakout as K


def candles(n=900, seed=1, drift=0.0, t0=0):
    rng, px, out = random.Random(seed), 100.0, []
    for i in range(n):
        o, px = px, px * (1 + rng.gauss(drift, 0.01))
        out.append([t0 + i * K.TF_S, o, max(o, px) * 1.003, min(o, px) * 0.997, px, 1.0])
    return out


def bar(i, o, h, l, c):
    return [i * K.TF_S, o, h, l, c, 1.0]


def test_the_rule_is_locked():
    """Changing any of these restarts the test: say so in AI_HANDOFF.md and move BEGIN to the next candle."""
    assert (K.COINS, K.BEGIN, K.LOOK, K.TREND, K.STOP_ATR, K.TRAIL_ATR, K.COST, K.NEED, K.MIN_T) == (
        ("BTC", "ETH", "SOL"), 1798272000, 55, 200, 2.5, 5.0, 0.0012, 90, 1.65)
    assert K.BEGIN % K.TF_S == 0


def test_stop_trails_the_best_close_and_a_gap_fills_worse():
    bars = [bar(0, 100, 100, 100, 100), bar(1, 100, 121, 100, 120), bar(2, 109, 112, 108, 111)]
    t = K.run(bars, [2.0] * 3, [1, 0, 0], 0)[0]
    assert t["risk"] == 5 and t["stop"] == 110            # 120 - 5 x 2
    assert t["out"] == 109 and round(t["r"], 4) == round((9 - 209 * K.COST) / 5, 4)


def test_short_mirrors_and_first_stop_loses_1r_plus_costs():
    t = K.run([bar(0, 100, 100, 100, 100), bar(1, 100, 106, 99, 104)], [2.0] * 2, [-1, 0], 0)[0]
    assert t["out"] == 105 and round(t["r"], 4) == round((-5 - 205 * K.COST) / 5, 4)


def test_nothing_before_begin_and_the_forming_candle_only_gives_the_price():
    b = candles(drift=0.002)
    begin, now = b[600][0], b[-1][0] + 10
    r = K.report({"BTC": b}, now, begin)
    c = r["coins"][0]
    assert all(t["t"] >= begin for t in c["trades"]) and (r["closed"] or c["open"])
    spike = b[:-1] + [[b[-1][0], b[-1][1], 1e6, 0.01, 77.0, 1.0]]
    s = K.report({"BTC": spike}, now, begin)
    assert (s["closed"], s["avg"], s["coins"][0]["above"]) == (r["closed"], r["avg"], c["above"]) and s["coins"][0]["price"] == 77.0


def test_verdict_waits_for_90_and_never_changes_after():
    b = {c: candles(9000, seed=i, drift=0.0004) for i, c in enumerate(K.COINS)}
    end = b["BTC"][-1][0] + K.TF_S
    assert K.report(b, 1000 * K.TF_S)["verdict"] == "collecting"
    full = K.report(b, end, 0)
    early = K.report(b, end - 2000 * K.TF_S, 0)
    assert full["closed"] > early["closed"] >= K.NEED and full["verdict"] in ("passed", "failed")
    assert all(full[k] == early[k] for k in ("verdict", "avg", "t", "random"))
