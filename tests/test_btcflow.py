"""₿ BTC tab footprint: built from one-second candles. No network."""
import asyncio

from app import btcflow as F

T = 1_760_000_400 // 3600 * 3600


def sec(t, price, buy, sell):
    v, u = buy + sell, price * (buy + sell)
    return [t * 1000, str(price), str(price), str(price), str(price), str(v), 0, str(u), 1, str(buy), str(price * buy), "0"]


def test_buys_and_sells_land_at_their_price_and_nothing_is_lost():
    rows = [sec(T, 50_000, 2, 1), sec(T + 1, 50_100, 0, 4), sec(T + 2, 50_100, 0, 0), sec(T + 400, 50_200, 1, 0)]
    out = F.build([F.compress(rows, T)], 300)
    a, b = out["bars"]
    assert (a["t"], b["t"]) == (T, T + 300)
    assert (a["buy"], a["sell"], a["delta"]) == (100_000, 250_400, -150_400)
    assert (b["delta"], b["run"]) == (50_200, -100_200)
    assert (a["o"], a["c"]) == (50_000, 50_100)
    assert a["poc"] <= 50_100 < a["poc"] + out["tick"]
    assert sum(x[1] for x in a["levels"]) == a["sell"] and sum(x[2] for x in a["levels"]) == a["buy"]


def test_an_imbalance_needs_a_neighbour_to_compare_with():
    rows = [sec(T, 50_000, 1, 1), sec(T + 1, 50_010, 9, 1), sec(T + 2, 50_020, 9, 1)]
    levels = {x[0]: x for x in F.build([F.compress(rows, T)], 300)["bars"][0]["levels"]}
    assert levels[min(levels)][3] == 0 and levels[max(levels)][4] == 0
    lone = F.build([F.compress([sec(T, 50_000, 9, 0)], T)], 300)["bars"][0]["levels"]
    assert lone[0][3:] == [0, 0]


def test_one_hour_candles_join_their_four_requests():
    chunks = [F.compress([sec(T + k * 900, 100 + k, 10, 5)], T + k * 900) for k in range(4)]
    bars = F.build(chunks, 3600)["bars"]
    assert len(bars) == 1 and bars[0]["o"] == 100 and bars[0]["c"] == 103


class Client:
    def __init__(self):
        self.asked = []

    async def get(self, url, params, timeout):
        self.asked.append(params["startTime"] // 1000)
        rows = [sec(params["startTime"] // 1000, 50_000 + len(self.asked), 1, 1)]

        class R:
            def raise_for_status(self): pass
            def json(self): return rows
        return R()


def test_finished_candles_are_asked_for_once(monkeypatch):
    now = [T + 1000]
    monkeypatch.setattr(F.time, "time", lambda: now[0])
    f = F.Flow(Client())
    assert len(asyncio.run(f.get("BTC", "15m"))["bars"]) == F.BARS and len(f.client.asked) == F.BARS
    now[0] += 20
    f._lock, f._few = asyncio.Lock(), asyncio.Semaphore(6)
    asyncio.run(f.get("BTC", "15m"))
    assert f.client.asked[F.BARS:] == [T + 900]          # only the candle that is still open
