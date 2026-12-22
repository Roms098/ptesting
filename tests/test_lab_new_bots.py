"""🪂 Dip Bounce, 🚀 Runner, 🎓 New Graduate, 🛡 Safe & Slow, and the owner's Remove bot button. Paper, no network."""
import asyncio
import random
import sqlite3
import time
import types

import pytest

from app import copyview, labpresets, labsim
from app.agent import LAB_MIRROR_KEYS, AgentEngine
from tests.test_copy_lab_preset import MINT, setup, tick, tok
from tests.test_mirror_lab import FakeLab
from tests.test_rug_guard import cand, mk, pos

NOW = time.time()
OK = dict(vol_m5=9000, tx_m5=80, buys_m5=60, sells_m5=20, buy_ratio=0.75, liq=80000, mc=100000, holders=900, top10=20, chg_h1=40,
          ret60=2, mig_age_s=600, rug_level="ok", age_s=2 * 86400)
GOOD = {"dip": dict(OK, chg_m5=-12), "runner": dict(OK, chg_m5=6), "grad": dict(OK, chg_m5=6), "safe": dict(OK, chg_m5=1)}
BAD = {
    "dip": dict(chg_h1=5, chg_m5=-2, ret60=-1, buy_ratio=0.4, liq=3000, mc=5000, tx_m5=3),
    "runner": dict(chg_h1=2, chg_m5=-3, buy_ratio=0.5, vol_m5=500, liq=3000, mc=9e6),
    "grad": dict(mig_age_s=30, chg_m5=-9, buy_ratio=0.5, vol_m5=500, liq=3000, tx_m5=3),
    "safe": dict(age_s=3600, liq=20000, holders=90, top10=60, rug_level="rug", chg_h1=-5, buy_ratio=0.4, tx_m5=2),
}


def good(t, **kw):
    return cand("aaa", **{**GOOD[t], **kw})


@pytest.mark.parametrize("t", labsim.STYLE_BOTS)
def test_buys_only_when_every_rule_holds_and_every_number_is_known(t):
    p = labsim.default_params(t)
    assert labsim.entry_check(t, p, good(t)) == (True, "")
    for k, v in BAD[t].items():
        assert not labsim.entry_check(t, p, good(t, **{k: v}))[0], k
        if k != "mc":
            assert not labsim.entry_check(t, p, good(t, **{k: None}))[0], k + " unknown"
            assert copyview.nearly(t, p, good(t, **{k: None})) is None
    assert not labsim.entry_check(t, p, good(t, dev_pct=40))[0] and not labsim.entry_check(t, p, good(t, rug=True))[0]


def test_pool_age_and_dip_have_an_upper_limit():
    assert not labsim.entry_check("grad", labsim.default_params("grad"), good("grad", mig_age_s=2 * 3600))[0]
    assert not labsim.entry_check("dip", labsim.default_params("dip"), good("dip", chg_m5=-40))[0]


def test_candidate_carries_the_move_time_and_the_rug_badge():
    base = {"mint": "m", "price_usd": 1e-4, "mc_usd": 1e5}
    c = labsim.make_candidate({**base, "complete": True, "migrated_ms": (NOW - 300) * 1000, "rug": {"level": "risky"}}, NOW)
    assert abs(c["mig_age_s"] - 300) < 1 and c["rug_level"] == "risky"
    c = labsim.make_candidate(base, NOW)
    assert c["mig_age_s"] is None and c["rug_level"] is None


def acts(t, gain, held_m=1, state=None):
    q = pos(NOW - held_m * 60)
    q["state"].update(state or {})
    q["state"]["peak"] = max(q["state"]["peak"], q["entry_mark"] * (1 + gain / 100))
    return labsim.exit_actions(t, dict(labsim.default_params(t), rug_guard=False), q, good(t, price=q["entry_mark"] * (1 + gain / 100)), NOW)


def test_exits():
    for t in ("dip", "grad", "safe"):
        p = labsim.default_params(t)
        assert acts(t, 0) == []
        assert acts(t, p["tp_pct"] + 1)[0][1] == "tp" and acts(t, -p["sl_pct"] - 1)[0][1] == "sl"
        assert acts(t, 0, p["max_hold_m"] + 1)[0][1] == "time"
    assert acts("runner", 200) == []                                                  # no profit target
    assert acts("runner", 50, state={"peak": 0.0002})[0][1] == "trail"                # 25% under its top
    assert acts("runner", 1, 61)[0][1] == "flat" and acts("runner", 30, 61) == []
    assert acts("runner", 30, 361)[0][1] == "time" and acts("runner", -16)[0][1] == "sl"


def test_old_database_keeps_everything_and_gains_exactly_the_four(monkeypatch):
    old = tuple(t for t in labsim.ORDER if t not in labsim.STYLE_BOTS)
    db = sqlite3.connect(":memory:")
    with monkeypatch.context() as m:
        m.setattr(labsim, "ORDER", old)
        e = labsim.Engine(labsim.Store(db))
        e.tick(NOW, {"aaa": cand("aaa")})
        before = {v.pid: (v.trader, v.params, v.balance, sorted(v.positions)) for v in e.v.values()}
    assert any(x[3] for x in before.values())
    e = labsim.Engine(labsim.Store(db))
    after = {v.pid: (v.trader, v.params, v.balance, sorted(v.positions)) for v in e.v.values()}
    assert {k: after[k] for k in before} == before
    assert sorted(v[0] for k, v in after.items() if k not in before) == sorted(labsim.STYLE_BOTS)


def test_settings_stay_in_their_limits_and_old_bots_never_learn_from_the_new_ones():
    rnd = random.Random(3)
    for t in labsim.STYLE_BOTS:
        p = labsim.default_params(t)
        for i in range(400):
            p, _ = (labsim.mutate if i % 2 else lambda a, b, r: labsim.reset_params(a, b, r, None))(t, p, rnd)
            assert all(labsim.SPECS[t][k][1] <= v <= labsim.SPECS[t][k][2] for k, v in p.items()) and labsim._valid(t, p)
    e = labsim.Engine(mk())
    pid = e.champion("runner").pid
    for i in range(6):
        e.store.x("INSERT INTO trades(pid,trader,pnl,hold_s,exit_ts,reason) VALUES(?,?,?,?,?,?)", pid, "runner", 0.1, 5, NOW + i, "trail")
    assert e._best_set("scalper") == (None, None) and e._best_set("safe") == (None, None) and e._best_set("runner")[0] == pid


def test_removed_bot_stops_buying_still_sells_and_comes_back():
    st = mk()
    e = labsim.Engine(st)
    e.tick(NOW, {"aaa": good("grad")})
    b = e.champion("grad")
    assert "aaa" in b.positions
    e.set_bot("grad", False)
    e.tick(NOW + 6, {"aaa": good("grad"), "bbb": cand("bbb", **GOOD["grad"])})
    assert "bbb" not in b.positions and "aaa" in b.positions and "bbb" in e.champion("runner").positions
    v = copyview.view([], ["grad"], None, e, {}, {}, set(), NOW, str)
    assert v["bots"][0]["can_buy"] is False and "removed" in v["bots"][0]["why"]
    e.tick(NOW + 12, {"aaa": good("grad", price=0.00015, mc=150000)})
    assert "aaa" not in b.positions and [x for x in e.events if x["trader"] == "grad"][-1]["kind"] == "sell"    # copies still sell
    assert labsim.Engine(st).off == {"grad"}                      # kept after a restart, trades too
    assert st.q("SELECT COUNT(*) n FROM trades WHERE trader='grad'")[0]["n"] == 1
    e.set_bot("grad", True)
    e.tick(NOW + 18, {"ccc": cand("ccc", **GOOD["grad"])})
    assert "ccc" in b.positions and labsim.Engine(st).off == frozenset()


def test_remove_endpoint(monkeypatch):
    from fastapi.testclient import TestClient
    import app.main as main
    e = types.SimpleNamespace(calls=[])
    e.set_bot = lambda t, on: e.calls.append((t, on))
    monkeypatch.setattr(main, "lab_live", types.SimpleNamespace(engine=e))
    monkeypatch.setattr(main.lablive, "enabled", lambda: True)
    main.app.dependency_overrides[main.current_user] = lambda: {"id": 1, "auth": "test"}
    try:
        c = TestClient(main.app)
        assert c.post("/api/lab/bot", json={"trader": "dip", "on": False}).json()["label"] == "Dip Bounce"
        for bad in ("nope", "quality", "ofa"):
            assert c.post("/api/lab/bot", json={"trader": bad, "on": False}).status_code == 400
        assert e.calls == [("dip", False)]
    finally:
        main.app.dependency_overrides.pop(main.current_user, None)


@pytest.mark.parametrize("t", labsim.STYLE_BOTS)
def test_copy_buys_and_copy_to_agent(t):
    assert t in LAB_MIRROR_KEYS and t in AgentEngine.LAB_NAMES
    st, f, eng, _ = setup()
    f.tokens[MINT] = tok(MINT)
    lab = FakeLab()
    eng.lab_source = lambda: lab
    eng.save_cfg(1, {"mirror_lab": [t]})
    eng.save_cfg(1, {"preset": "copylab"})
    eng.set_running(1, True)
    tick(eng)
    lab.add("buy", t)
    tick(eng)
    assert st.position(1, MINT)
    lab.add("sell", t, reason="tp")
    tick(eng)
    assert not st.position(1, MINT)
    p = labsim.default_params(t)
    c = eng.save_cfg(2, labpresets.map_lab_trader(t, p))
    assert c["preset"] == "balanced" and c["sl"] == p["sl_pct"] and c["max_hold_min"] == p["max_hold_m"] and c["liq_min"] == p["liq_min"]
    if t == "dip":
        assert (c["chg_m5_min"], c["chg_m5_max"]) == (-25, -8)
    if t == "runner":
        assert c["trail"] == p["trail_pct"]
