import pytest
"""📊 Orderflow arena: 20 PAPER bots with different filters, buying only on BUY NOW (or copy buy). Local only, no network."""
import asyncio
import os
import sqlite3
import tempfile
import time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")

from app import labarena, labpresets, labsim, lablive, orderflow
from app.agent import sanitize
from tests.test_lab_orderflow import FakeCoin, FakeFeed


@pytest.fixture(autouse=True)
def buy_at_once(monkeypatch):
    monkeypatch.setenv("LAB_WATCH", "0")          # these test the BUY NOW calls; the watch has its own tests


@pytest.fixture(autouse=True)
def _no_live_flow(monkeypatch):
    """These tests check the BUY NOW / copy-buy triggers alone: switch the 🌊 live-flow trigger off."""
    monkeypatch.setattr(labsim, "FLOW_BR_MIN", 2.0)


M = "OfArenaMint1111111111111111111111111111pump"


def store():
    return labsim.Store(sqlite3.connect(os.path.join(tempfile.mkdtemp(), "lab.db")))


def cand(now, **kw):
    t = {"mint": M, "symbol": "OFA", "price_usd": 0.0001, "mc_usd": 100000, "liq_usd": 30000, "source": "live",
         "created_ms": (now - 120 * 60) * 1000, "vol_m5": 8000, "buys_m5": 70, "sells_m5": 20, "chg_m5": 5}
    t.update(kw)
    return labsim.make_candidate(t, now)


def test_20_bots_with_different_settings_in_their_own_tables():
    st = store()
    sc = labarena.Arena(st)
    oa = labarena.OfArena(st)
    assert len(oa.bots) == 20 and len(sc.bots) == 16
    keys = {labsim.pkey(b.params) for b in oa.bots.values()}
    assert len(keys) == 20 and all(labsim._valid("ofa", b.params) for b in oa.bots.values())
    assert st.q("SELECT COUNT(*) AS n FROM ofa_bots")[0]["n"] == 20
    assert st.q("SELECT COUNT(*) AS n FROM arena_bots")[0]["n"] == 16      # scalper arena untouched
    v = oa.view()
    assert v["size"] == 20 and v["trader"] == "ofa" and len(v["leaderboard"]) == 20 and v["pinned"] is None and v["pins"] == []
    assert labarena.OfArena(st).bots.keys() == oa.bots.keys()               # reload keeps the same bots


def test_buys_only_on_buy_now_and_sells_on_sell_now():
    st = store()
    oa = labarena.OfArena(st)
    b1 = oa.bots[1]                                    # the default settings
    now = time.time()
    oa.tick(now, {M: cand(now)})
    assert M not in b1.positions                       # no BUY NOW
    oa.tick(now + 1, {M: cand(now + 1, of_now="buy", of_ts=now + 1)})
    assert M in b1.positions
    oa.tick(now + 30, {M: cand(now + 30, of_now="sell", of_ts=now + 30)})
    assert M not in b1.positions
    assert st.q("SELECT reason FROM ofa_trades WHERE bot=?", b1.id)[0]["reason"] == "of-sell"


def test_each_bot_uses_its_own_filters():
    now = time.time()
    p = labsim.default_params("ofa")
    c = cand(now, of_now="buy", of_ts=now)
    assert labsim.entry_check("ofa", p, c) == (True, "")
    young = cand(now, of_now="buy", of_ts=now, created_ms=(now - 30 * 60) * 1000)
    assert labsim.entry_check("ofa", dict(p, age_min_m=60), young)[1] == "age"
    assert labsim.entry_check("ofa", dict(p, mc_max=300000), cand(now, of_now="buy", of_ts=now, mc_usd=400000))[1] == "mc"
    assert labsim.entry_check("ofa", p, cand(now, of_now="buy", of_ts=now, buys_m5=40, sells_m5=40))[1] == "buy ratio"
    assert labsim.entry_check("ofa", p, cand(now, smart_n=1, smart_last_ts=now - 20, smart_wallets=["W"])) == (True, "")
    assert labsim.entry_check("ofa", dict(p, copy_buy=0), cand(now, smart_n=1, smart_last_ts=now - 20))[1] == "no BUY NOW"


def test_live_lab_runs_it_and_asks_footprints_for_its_coins(monkeypatch):
    monkeypatch.setenv("LAB_OFARENA", "1")   # the arena is closed unless switched on
    now = time.time()
    t = {"mint": M, "symbol": "OFA", "price_usd": 0.0001, "mc_usd": 100000, "liq_usd": 30000, "source": "live",
         "created_ms": (now - 120 * 60) * 1000, "vol_m5": 8000, "buys_m5": 70, "sells_m5": 20, "chg_m5": 5}
    coin = FakeCoin(live=True)
    lab = lablive.LabLive(FakeFeed({M: t}), None, None, path=os.path.join(tempfile.mkdtemp(), "lab.db"))
    lab.open()
    lab.of_src = coin
    assert lab.ofarena is not None and lab.ofarena.rugs is lab.engine.rugs
    monkeypatch.setattr(orderflow, "now_call", lambda fp, cfg: {"action": "buy", "why": "aggressive buying"})
    lab.step(now)
    assert asyncio.run(lab.of_refresh(now)) == 1 and coin.calls == [M]      # wanted by the Orderflow arena
    lab.step(now + 1)
    assert M in lab.ofarena.bots[1].positions


def test_copy_best_to_agent_uses_the_orderflow_preset():
    p = dict(labsim.default_params("ofa"), age_min_m=30, age_max_m=480, tp_pct=40)
    cfg = sanitize(labpresets.map_lab_trader("ofa", p))
    assert cfg["preset"] == "orderflow" and cfg["of_gate"] is True and cfg["of_tf"] == "auto"
    assert cfg["min_age_s"] == 1800 and cfg["max_age_min"] == 480 and cfg["tp1"] == 40


def test_scalper_top3_keep_their_record_and_feed_copy_buys():
    st = store()
    sc = labarena.Arena(st)
    now = time.time()
    # bot in seat 3 has the best record (not a pinned seat): it becomes rank 1
    b3 = sc.bots[3]
    for i in range(5):
        st.x("INSERT INTO arena_trades(bot,mint,symbol,entry_ts,exit_ts,entry_mc,exit_mc,cost,proceeds,pnl,pnl_pct,hold_s,reason)"
             " VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)", b3.id, f"M{i}", "X", now - 100, now - 50, 1, 1, 0.1, 0.15, 0.05, 50, 50, "tp")
    sc.tick(now, {})
    assert sc.top[0] == 3 and len(sc.top) == 3
    v = sc.view()
    assert v["leaderboard"][0]["bot"] == 3 and v["leaderboard"][0]["trades"] == 5 and v["leaderboard"][0]["win_rate"] == 100
    assert [d["slot"] for d in v["top"]][0] == 3
    pos = {"mint": M, "symbol": "OFA"}
    sc._emit(b3, "buy", pos, now)
    assert [e["slot"] for e in sc.events_since(0, None)] == [3]     # top-3 seat feeds the Agent's Copy buys
    other = next(b for s, b in sc.bots.items() if s not in sc.top and s != labarena.PINNED_SLOT and s not in sc.pins)
    sc._emit(other, "buy", pos, now)
    assert len(sc.events_since(0, None)) == 1                       # others still don't
