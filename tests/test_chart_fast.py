"""The Trade page chart: who goes first in the GeckoTerminal line, shared requests, candles before trades. No network."""
import asyncio
import os
import time
import types

os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app import coin as C
from app import feeds as F
from app.coin import CoinData, minute_volume


def run(c):
    return asyncio.run(c)


def lim(per_min=1200, **k):             # 20 a second: the same rules, quick to test
    rl = F.RateLimiter(per_min, burst=2, **k)
    rl.tokens = 0
    return rl


async def ask(rl, prio, name, out):
    F.set_gt_prio(prio)
    out.append((name, await rl.wait()))


# ------------------------------------------------------------------ the line
def test_sell_checks_first_then_the_open_chart_then_the_rest():
    async def go():
        rl, out = lim(reserve=1), []
        ts = [asyncio.create_task(ask(rl, p, n, out)) for p, n in
              ((2, "bot1"), (2, "bot2"), (1, "chart1"), (0, "sell"), (1, "chart2"))]
        await asyncio.gather(*ts)
        return [n for n, ok in out if ok], rl.line
    assert run(go()) == (["sell", "chart1", "chart2", "bot1", "bot2"], [])


def test_background_leaves_one_request_for_the_page_and_the_total_stays():
    async def go():
        rl = F.RateLimiter(6, burst=2, reserve=1)
        assert await rl.wait()                                  # the bucket is full: one bot may go
        bot = asyncio.create_task(rl.wait())
        await asyncio.sleep(0.05)
        F.set_gt_prio(F.GT_PAGE)
        t = time.monotonic()
        assert await rl.wait() and time.monotonic() - t < 0.2 and not bot.done()
        bot.cancel()
        return rl.stats["calls"]
    assert run(go()) == 2
    assert F.Feed().gt_limit.reserve == 1 and F.RateLimiter(60, burst=3).reserve == 0


def test_a_long_wait_moves_up(monkeypatch):
    monkeypatch.setattr(F, "GT_AGE_S", 0.1)

    async def go():
        rl, out = lim(60, reserve=1), []
        old = asyncio.create_task(ask(rl, 2, "bot", out))
        await asyncio.sleep(0.15)
        new = asyncio.create_task(ask(rl, 1, "chart", out))
        await asyncio.gather(old, new)
        return [n for n, _ in out]
    assert run(go()) == ["bot", "chart"]


def test_cancelled_waiter_and_pause_never_block_the_line():
    async def go():
        rl, out = lim(), []
        gone = asyncio.create_task(ask(rl, 0, "gone", out))
        nxt = asyncio.create_task(ask(rl, 2, "next", out))
        await asyncio.sleep(0)
        gone.cancel()
        await asyncio.wait_for(nxt, 1)
        rl.note_429(None, "/x")
        t = time.monotonic()
        assert await rl.wait() is False and time.monotonic() - t < 0.1
        assert 18 <= rl.paused_s() <= 20 and rl.line == []
        return out
    assert run(go()) == [("next", True)]


# ------------------------------------------------------------------ the coin page
class Desk:
    def __init__(self):
        self.tokens = {"M": {"pool": "solana_P", "price_usd": 0.00001, "mc_usd": 10000, "vol_m5": 77}}
        self.sol_usd = 200.0


def trade(ago, usd, tx, kind="buy"):
    iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() - ago))
    a = {"kind": kind, "volume_in_usd": str(usd), "block_timestamp": iso, "tx_from_address": "W", "tx_hash": tx}
    a["price_to_in_usd" if kind == "buy" else "price_from_in_usd"] = "0.00001"
    return {"attributes": a}


def desk():
    cd = CoinData(Desk())
    cd.calls, cd.fail, cd.hold = [], False, {}
    base = int(time.time() // 3600 * 3600)

    async def gt(path, params=None):
        cd.calls.append(path.split("/P/")[1])
        ev = cd.hold.get(cd.calls[-1].split("/")[0])
        if ev:
            await ev.wait()
        if cd.fail:
            return None
        if path.endswith("/trades"):
            return {"data": [trade(10, 50, "a"), trade(80, 20, "b", "sell")]}
        return {"data": {"attributes": {"ohlcv_list": [[base - 3600 * i, 1e-5, 2e-5, 1e-5, 1e-5, 9] for i in range(1, 6)]}}}
    cd.gt = gt
    return cd


def test_candles_do_not_wait_for_trades_and_cost_one_request():
    async def go():
        cd = desk()
        cd.hold["trades"] = asyncio.Event()
        tr = asyncio.create_task(cd.trades("M", ui=True))
        ch = await asyncio.wait_for(cd.candles("M", "60", ui=True), 1)
        assert len(ch["candles"]) >= 5 and not tr.done()
        assert ch["unit"] == "5m" and ch["vol1m"] == 77          # no trades yet: the 5-minute number, labelled so
        assert [c for c in cd.calls if c.startswith("ohlcv")] == ["ohlcv/hour"]
        cd.hold["trades"].set()
        await tr
        ch = await cd.candles("M", "60", ui=True)
        assert (ch["unit"], ch["vol1m"], ch["vol1m_prev"]) == ("1m", 50, 20)
        return cd.calls
    assert sorted(run(go())) == ["ohlcv/hour", "trades"]


def test_minute_volume_only_when_two_minutes_are_covered():
    now = 1000.0
    rows = [{"ts": 990, "usd": 5}, {"ts": 930, "usd": 3}, {"ts": 700, "usd": 100}]
    assert minute_volume(rows, now) == (5, 3)
    assert minute_volume(rows[:2], now, page=2) is None           # full page that starts 70 s ago
    assert minute_volume(rows, now, page=3) == (5, 3) and minute_volume([], now) is None


def test_same_swap_from_two_sources_counts_once():
    cd = desk()
    now = time.time()
    cd.remember_trades("M", [{"ts": now - 5, "side": "buy", "usd": 50, "mc": 10000, "tx": "x"},
                             {"ts": now - 4, "side": "buy", "usd": 51, "mc": 10000, "tx": "x"}])
    cd.fail = True
    assert sum(c[5] for c in run(cd.candles("M", "60"))["candles"]) == 50


def test_callers_share_one_request_and_a_sell_check_moves_it_up():
    async def go():
        cd = desk()
        ev = cd.hold["trades"] = asyncio.Event()

        async def one(prio, limit=None):
            F.set_gt_prio(prio)
            return await asyncio.wait_for(cd.trades("M"), limit)
        bot, sell, page = (asyncio.create_task(one(p, t)) for p, t in ((2, 0.05), (0, None), (1, None)))
        await asyncio.sleep(0)
        await asyncio.sleep(0)
        assert cd._fly[("tr", "M")].cell == [0]
        try:
            await bot
            raise AssertionError("the bot should have given up")
        except asyncio.TimeoutError:
            pass
        ev.set()
        a, b = await asyncio.gather(sell, page)
        assert len(a["trades"]) == len(b["trades"]) == 2 and cd.calls == ["trades"]
        # nobody left waiting: the request is dropped, and the next caller starts a new one
        cd._c.clear()
        cd.hold["trades"] = asyncio.Event()
        try:
            await one(2, 0.02)
        except asyncio.TimeoutError:
            pass
        assert ("tr", "M") not in cd._fly
        cd.hold.clear()
        assert (await one(2))["trades"]
    run(go())


def age(cd, key, by):
    cd._c[key] = (cd._c[key][0] - by, cd._c[key][1])


def test_failed_refresh_keeps_the_page_chart_but_the_agent_never_gets_old_data():
    async def go():
        cd = desk()
        good = len((await cd.candles("M", "60", ui=True))["candles"])
        await cd.trades("M", ui=True)
        cd.fail = True
        for k in (("ch", "M", "60"), ("tr", "M")):
            age(cd, k, 90)
        assert len((await cd.candles("M", "60", ui=True))["candles"]) == good
        assert (await cd.trades("M", ui=True))["trades"]
        await asyncio.sleep(0.01)
        n = len(cd.calls)
        assert len((await cd.candles("M", "60", ui=True))["candles"]) == good and len(cd.calls) == n    # no hammering
        assert (await cd.trades("M"))["trades"] == []             # Agent: asks again, gets nothing rather than old swaps
        assert len((await cd.candles("M", "60"))["candles"]) < good and len(cd.calls) == n + 2
        age(cd, ("ch", "M", "60"), C.UI_KEEP_S)
        assert len((await cd.candles("M", "60", ui=True))["candles"]) < good      # over 10 minutes old: not shown
    run(go())


def test_one_minute_of_an_open_chart_costs_at_most_five_requests(monkeypatch):
    clock = [time.time()]

    monkeypatch.setattr(C, "time", types.SimpleNamespace(time=lambda: clock[0]))

    async def go():
        cd = desk()
        for s in range(60):                                       # the timers in web/coin.js and web/orderflow.js
            if s % 5 == 0:
                await cd.candles("M", "60", ui=True)
            if s % 10 == 0:
                await cd.trades("M", ui=True)
                await cd.orderflow("M", "60")
            await asyncio.sleep(0)
            await asyncio.sleep(0)
            clock[0] += 1
        return cd.calls
    calls = run(go())
    assert 2 <= len(calls) <= 5, calls


def test_chart_endpoint_auto_timeframe():
    from fastapi.testclient import TestClient
    import app.main as main
    m = "So11111111111111111111111111111111111111112"
    cd = desk()
    cd.feed.tokens[m] = {**cd.feed.tokens["M"], "created_ms": (time.time() - 86400) * 1000}
    old, had = main.coin, main.feed.tokens.get(m)
    main.coin, main.feed.tokens[m] = cd, cd.feed.tokens[m]
    main.app.dependency_overrides[main.current_user] = lambda: {"id": 1, "auth": "test"}
    try:
        j = TestClient(main.app).get(f"/api/coin/{m}/chart?tf=auto").json()
        assert j["tf"] == "60" and len(j["candles"]) >= 5 and j["paused_s"] == 0 and "signals" in j
    finally:
        main.coin = old
        main.feed.tokens.pop(m)
        if had:
            main.feed.tokens[m] = had
        main.app.dependency_overrides.clear()
