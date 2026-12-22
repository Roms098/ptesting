"""A stopped Agent buys nothing but still sells open trades; settings can be put back after a preset or Reset."""
import asyncio
import os
import tempfile

import pytest

from app.agent import PRESETS, AgentEngine
from app.store import Store
from test_agent import EARLY, MINT, FakeFeed

UID = 42


def held(store):
    return [p for p in store.positions(UID) if p["source"] == "agent"]


def bought(d, **cfg):
    store, feed = Store(os.path.join(d, "t.db")), FakeFeed()
    store.user(UID)
    eng = AgentEngine(store, feed)
    eng.rugs._cache[MINT] = (__import__("time").time(), {"mint_auth": False, "freeze_auth": False, "top10": 20, "whale_pct": 2, "rugcheck": "ok"})
    eng.save_cfg(UID, {"verify_entry": False, **EARLY, "confirm_s": 0, "tp_again": False, **cfg})
    eng.set_running(UID, True)
    asyncio.run(eng.tick())
    assert len(held(store)) == 1, eng.logs(UID)
    return store, feed, eng


@pytest.mark.parametrize("price, kind", [(0.4, "sl"), (3.0, "tp2")])
def test_stopped_agent_still_sells(price, kind):
    with tempfile.TemporaryDirectory() as d:
        store, feed, eng = bought(d)
        eng.set_running(UID, False)
        asyncio.run(eng.tick())
        assert len(held(store)) == 1                        # stopping alone sells nothing
        feed.set_price(0.00001 * price)
        asyncio.run(eng.tick())
        assert not held(store) and kind in [r["kind"] for r in eng.logs(UID)]
        store.db.close()


def test_day_loss_stop_still_sells():
    with tempfile.TemporaryDirectory() as d:
        store, feed, eng = bought(d)
        eng.day_pnl = lambda uid: -99.0
        asyncio.run(eng.tick())
        assert eng.cfg(UID)[1] is False and len(held(store)) == 1
        feed.set_price(0.00001 * 0.4)
        asyncio.run(eng.tick())
        assert not held(store)
        store.db.close()


def test_stopped_agent_never_buys():
    with tempfile.TemporaryDirectory() as d:
        store, feed, eng = bought(d, reentry=True, reentry_cooldown_s=0)
        eng.set_running(UID, False)
        feed.set_price(0.00001 * 3)
        asyncio.run(eng.tick())                              # sells at a profit, and re-entry is on
        other = "Other" + MINT[5:]
        feed.set_price(0.00001)
        feed.tokens[other] = dict(feed.tokens[MINT], mint=other)
        feed.lists["new"] = [MINT, other]
        for _ in range(3):
            asyncio.run(eng.tick())
            asyncio.run(eng.tick_user(UID))
        assert not held(store)
        store.db.close()


@pytest.mark.parametrize("preset", list(PRESETS))
def test_undo_restores_every_setting(preset):
    with tempfile.TemporaryDirectory() as d:
        store = Store(os.path.join(d, "t.db"))
        store.user(UID)
        eng = AgentEngine(store, FakeFeed())
        eng.save_cfg(UID, {"preset": preset})
        assert not eng.is_custom(eng.cfg(UID)[0])
        eng.save_cfg(UID, {"budget_sol": 3})
        assert not eng.is_custom(eng.cfg(UID)[0])            # the budget survives a preset switch: nothing to lose
        eng.save_cfg(UID, {"prompt": "dog"})
        eng.save_cfg(UID, {"sl": 33, "sources": ["final"], "tp_ladder": "20:50, 40:50"})
        mine = eng.cfg(UID)[0]
        assert eng.is_custom(mine)
        for wipe in (lambda: eng.save_cfg(UID, {"preset": "calm" if preset != "calm" else "balanced"}), lambda: eng.reset_cfg(UID)):
            wipe()
            assert eng.cfg(UID)[0] != mine
            eng.save_cfg(UID, mine)
            eng.save_cfg(UID, mine)      # like web/agent.js: the first save may re-pick sources from the prompt
            assert eng.cfg(UID)[0] == mine
        store.db.close()
