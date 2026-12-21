"""Orderflow sell-or-hold from real swaps: fresh data only, a call per held coin, live switch, Sources toggle."""
import asyncio
import os
import tempfile
import time

from app import orderflow as of
from tests.test_orderflow_preset import TK, buying_bar, selling_bar

NOW = time.time()
T0 = int(NOW // 60 * 60) - 180          # three 1m bars ending now


def fp(trades):
    f = of.footprint(trades, 60, tick=TK)
    f["price"] = trades[-1]["mc"]
    return f


BUY = buying_bar(T0) + buying_bar(T0 + 60, 10400) + buying_bar(T0 + 120, 10800)
SELL = buying_bar(T0) + selling_bar(T0 + 60, 10900) + selling_bar(T0 + 120, 10500)


def test_hold_call_sell_hold_and_no_data():
    s = of.hold_call(fp(SELL), dict(of.OF_DEFAULTS), NOW)
    assert s["action"] == "sell" and s["why"]
    h = of.hold_call(fp(BUY), dict(of.OF_DEFAULTS), NOW)
    assert h["action"] == "hold" and "delta" in h["why"] and "trades" in h["why"]
    assert of.hold_call(None, {}, NOW)["action"] == "nodata"


def test_stale_footprint_is_no_data_and_no_buy():
    old = fp([dict(t, ts=t["ts"] - 3600) for t in BUY])
    assert of.is_stale(old, NOW) and not of.is_stale(fp(BUY), NOW)
    assert of.hold_call(old, {}, NOW)["action"] == "nodata"


def _eng(trades):
    from app.agent import AgentEngine, default_cfg
    from app.store import Store
    from tests.fakefeed import FakeFeed
    d = tempfile.mkdtemp()
    eng = AgentEngine(Store(os.path.join(d, "t.db")), FakeFeed())

    async def src(mint, tf, bars):
        return fp(trades)
    eng.orderflow_fp = src
    return eng, default_cfg("orderflow")


def test_agent_entry_refuses_stale_swaps():
    eng, cfg = _eng([dict(t, ts=t["ts"] - 3600) for t in BUY])
    ok, why = asyncio.run(eng._of_entry("M", cfg))
    assert not ok and "old" in why


def test_agent_keeps_a_call_per_held_coin_and_follows_live_switch():
    eng, cfg = _eng(SELL)
    assert asyncio.run(eng._of_exit("M", cfg, NOW))
    assert eng.of_calls["M"]["action"] == "sell"
    eng2, cfg2 = _eng(BUY)
    assert asyncio.run(eng2._of_exit("M", cfg2, NOW)) is None and eng2.of_calls["M"]["action"] == "hold"
    assert eng.of_exit_on({"of_exit": False}, {"of_exit": True}) and not eng.of_exit_on({"of_exit": False}, {"of_exit": False})


def test_ui_orderflow_switch_and_position_call():
    js = open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web", "agent.js")).read()
    assert "data-agof" in js and "of_gate: on, of_exit: on" in js and "p.of_call" in js
