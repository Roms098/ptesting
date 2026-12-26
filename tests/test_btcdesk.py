"""₿ BTC tab: the score, its paper trades and the news tags. No network."""
import asyncio
import random
from pathlib import Path

import pytest

from app import btcdesk as B

ROOT = Path(__file__).resolve().parent.parent
T0 = 1_760_000_400 // 14400 * 14400


def candles(n=700, seed=3, tf=900):
    rnd, p, out = random.Random(seed), 50_000.0, []
    for i in range(n):
        o = p
        p *= 1 + rnd.gauss(0.0004 if i // 90 % 2 else -0.0004, 0.002)
        out.append([T0 + i * tf, o, max(o, p) * 1.0008, min(o, p) * 0.9992, p, rnd.uniform(50, 250)])
    return out


def four_hours(up=True, n=120):
    return [[T0 - (n - i) * B.H4_S, 1, 1, 1, 100 + (i if up else -i) * 0.5, 1] for i in range(n)]


def flat(n, px=100.0):
    return [[T0 + i * 900, px, px + 1, px - 1, px, 10] for i in range(n)]


def sim(bars, longs, shorts=None, wild=None, now=9e12):
    n = len(bars)
    return B.simulate(bars, [2.0] * n, longs, shorts or [0] * n, wild or [0] * n, 0, 900, now)


def test_score_never_changes_when_later_candles_arrive():
    bars, h4 = candles(), four_hours()
    full = B.analyse(bars, h4, 900, 9e12)
    part = B.analyse(bars[:500], h4, 900, 9e12)
    k = len(part["bars"])
    assert k == 300
    for f in ("pts", "wild", "bal", "e200", "rsi"):
        assert full[f][:k] == part[f], f
    assert [b for b in full["bos"] if b[0] < k] == part["bos"]
    assert [(t["i"], t["entry"]) for t in full["trades"] if t["i"] < k] == [(t["i"], t["entry"]) for t in part["trades"]]


def test_a_4h_candle_counts_only_after_it_closed():
    bars = flat(20)
    down_then_up = four_hours(up=False) + [[T0, 1, 1, 1, 10_000, 1]]       # opens with bar 0, closes with bar 15
    r = B.analyse(bars, down_then_up, 900, 9e12)
    assert not r["bars"]                                                     # still warming up
    h4 = B.h4_trend(down_then_up)
    assert h4[-1] == (T0 + B.H4_S, "L") and h4[-2] == (T0, "S")
    more = flat(260)
    late = [[more[200][0] // B.H4_S * B.H4_S, 1, 1, 1, 10_000, 1]]
    pts = B.analyse(more, four_hours(up=False) + late, 900, 9e12)["pts"]
    close = late[0][0] + B.H4_S
    for b, p in zip(more[200:], pts):
        assert (p[5] > 0) == (b[0] + 900 >= close)


def test_points_stay_within_100_and_go_to_one_side():
    r = B.analyse(candles(), four_hours(), 900, 9e12)
    for p in r["pts"]:
        assert 0 <= p[0] + p[1] <= 20 and all(-20 <= x <= 20 for x in p[2:])
    assert r["trades"], "the test needs at least one trade"


def test_video_numbers_target_pays_3r_minus_fees():
    bars = flat(4)
    bars[2] = [bars[2][0], 100, 110, 99, 109, 10]                             # stop 97, target 109
    trades, bal = sim(bars, [0, 80, 0, 0])
    t = trades[0]
    assert (t["entry"], t["stop"], t["t1"], t["t2"]) == (100, 97, 104.5, 109)
    assert t["why"] == "target" and t["out_i"] == 2
    q = 10_000 * 0.01 / 3
    assert t["pnl"] == pytest.approx(300 - q * 0.1 - q * 0.109, abs=0.01)
    assert bal[1] == pytest.approx(10_000 - q * 0.1, abs=0.01) and bal[-1] == pytest.approx(10_000 + t["pnl"], abs=0.01)


def test_stop_wins_when_one_candle_touches_both_and_a_gap_fills_worse():
    bars = flat(4)
    bars[2] = [bars[2][0], 100, 120, 90, 100, 10]
    t = sim(bars, [0, 80, 0, 0])[0][0]
    assert (t["why"], t["out"]) == ("stopped", 97)
    bars[2] = [bars[2][0], 95, 96, 90, 92, 10]
    assert sim(bars, [0, 80, 0, 0])[0][0]["out"] == 95


def test_short_trade_is_the_mirror():
    bars = flat(4)
    bars[2] = [bars[2][0], 100, 101, 90, 91, 10]
    t = sim(bars, [0] * 4, [0, 74, 0, 0])[0][0]
    assert (t["side"], t["stop"], t["t2"], t["why"]) == ("S", 103, 91, "target") and t["pnl"] > 0


def test_no_trade_when_wild_forming_or_not_a_new_signal():
    bars = flat(6)
    assert sim(bars, [0, 80, 80, 0, 0, 0], wild=[0, 95, 95, 0, 0, 0])[0] == []
    assert sim(bars, [0, 0, 0, 0, 0, 80], now=bars[-1][0] + 10)[0] == []      # the last candle is still open
    bars[2] = [bars[2][0], 100, 101, 90, 100, 10]
    assert len(sim(bars, [0, 80, 80, 80, 80, 80])[0]) == 1                    # stopped out: the same signal is not bought again


RSS = """<rss><channel>%s</channel></rss>"""
ITEM = "<item><title>%s</title><link>%s</link><pubDate>Wed, 23 Dec 2026 10:00:00 +0000</pubDate></item>"


def test_news_tags_and_unsafe_links():
    x = RSS % "".join(ITEM % a for a in (
        ("Bitcoin ETFs pull in $418M in one day", "https://a.com/1"), ("Bitcoin ETFs see $90M outflows", "https://a.com/2"),
        ("Bitcoin ETFs draw $282M on Christmas Eve, reversing weekly outflows", "https://a.com/7"),
        ("Fed decides on rates tonight", "https://a.com/3"), ("Crypto exchange hacked", "https://a.com/4"),
        ("Bitcoin trades flat", "https://a.com/5"), ("Bitcoin prize", "javascript:alert(1)"), ("A new phone", "https://a.com/6")))
    got = B.read_news("X", x)
    assert [n["tag"] for n in got] == ["Helps longs", "Helps shorts", "Helps longs", "Risk event", "Careful", ""]


def test_news_goes_to_the_coins_it_names():
    x = RSS % "".join(ITEM % (t, "https://a.com/1") for t in ("Ether ETFs see outflows", "Solana and Bitcoin climb", "Fed decides tonight", "How to solve a puzzle"))
    assert [n["coins"] for n in B.read_news("X", x)] == [["ETH"], ["BTC", "SOL"], ["BTC", "ETH", "SOL"]]


class Client:
    def __init__(self):
        self.up, self.calls = True, []

    async def get(self, url, params=None, **kw):
        self.calls.append(params["symbol"])
        if not self.up:
            raise OSError("down")
        rows = four_hours() if params["interval"] == "4h" else candles(300)

        class R:
            def raise_for_status(self): pass
            def json(self): return [[b[0] * 1000] + [str(v) for v in b[1:]] for b in rows]
        return R()


def test_desk_caches_and_keeps_the_last_good_answer():
    async def run():
        c = Client()
        desk = B.BtcDesk(c)
        a = await desk.chart("15m")
        await desk.chart("15m")
        assert len(c.calls) == 2 and len(a["bars"]) == 100                      # one 4h request, one 15m request
        assert (await desk.chart("15m", "ETH"))["coin"] == "ETH" and c.calls == ["BTCUSDT"] * 2 + ["ETHUSDT"] * 2
        c.up = False
        desk._c = {k: (at - 200, v) for k, (at, v) in desk._c.items()}
        old = await desk.chart("15m")
        assert old["bars"] == a["bars"] and old["age_s"] >= 200
        with pytest.raises(RuntimeError):
            await B.BtcDesk(c).chart("15m")
    asyncio.run(run())


def test_tab_is_wired():
    html, app = (ROOT / "web/index.html").read_text(), (ROOT / "web/app.js").read_text()
    assert html.count('data-go="btc"') == 2 and 'id="view-btc"' in html and '"btc"' in app
