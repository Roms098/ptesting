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
          ret60=2, mig_age_s=600, rug_level="ok", age_s=2 * 86400,
          socials=True, dev_pct=2, vol_usd=9000)
def dip(high):          # 5 minutes at the high, a low 40 s ago, and now 0.0001
    return NOW, [(NOW - 300 + 30 * i, high) for i in range(9)] + [(NOW - 40, 0.000098)]


GOOD = {"claudedip": dict(OK, path=dip(0.00012)), "deeppool": dict(OK, chg_m5=2), "ofall": dict(OK, of_all="buy", of_all_age_s=5), "quickdip": dict(OK, path=dip(0.00012)), "dip": dict(OK, chg_m5=-12), "runner": dict(OK, chg_m5=6), "runner2": dict(OK, chg_m5=6), "runner3": dict(OK, chg_m5=6), "grad": dict(OK, chg_m5=6), "safe": dict(OK, chg_m5=1),
        "dexlab": dict(OK, chg_m5=6, age_s=3600),
        "dexearly": dict(OK, chg_m5=6, age_s=300, mc=20000, tags=["new"], socials=False),
        "dexfinal": dict(OK, chg_m5=6, age_s=3600, mc=60000, tags=["stretch"]),
        "dexmig": dict(OK, chg_m5=6, age_s=3600, mig_age_s=None, tags=["migrated"]),
        "fomo": dict(OK, chg_m5=25, vol_h1=30000),
        "fomocrowd": dict(OK, chg_m5=10, fomo_buys=[{"who": x, "age_s": 60} for x in "abc"]),
        "nextup": dict(OK, chg_m5=6, near=[{"bot": x, "gap": 0.1, "move": "closer"} for x in "ab"])}
BAD = {
    "claudedip": dict(buy_ratio=0.49, tx_m5=3, liq=14000, mc=3e7, path=dip(0.00011)),
    "deeppool": dict(age_s=3500, liq=14000, top10=31, rug_level="rug", chg_m5=-1, buy_ratio=0.5, tx_m5=3),
    "dip": dict(chg_h1=5, chg_m5=-2, ret60=-1, buy_ratio=0.4, liq=3000, mc=5000, tx_m5=3),
    "runner": dict(chg_h1=2, chg_m5=-3, buy_ratio=0.5, vol_m5=500, liq=3000, mc=9e6),
    "runner2": dict(chg_h1=2, chg_m5=-3, buy_ratio=0.5, vol_m5=500, liq=3000, mc=9e6),
    "runner3": dict(chg_h1=2, chg_m5=-3, buy_ratio=0.5, vol_m5=500, liq=3000, mc=9e6),
    "ofall": dict(of_all="wait", of_all_age_s=99, age_s=3000, liq=14000, rug_level="risky"),
    "quickdip": dict(buy_ratio=0.5, tx_m5=3, liq=14000, mc=3e7, path=dip(0.000105)),
    "grad": dict(mig_age_s=30, chg_m5=-9, buy_ratio=0.5, vol_m5=500, liq=3000, tx_m5=3),
    "safe": dict(age_s=3600, liq=20000, holders=90, top10=60, rug_level="rug", chg_h1=-5, buy_ratio=0.4, tx_m5=2),
    "dexlab": dict(age_s=9 * 3600, liq=12000, holders=40, top10=33, dev_pct=7, socials=False, chg_m5=-6, buy_ratio=0.5, vol_m5=900, mc=20000),
    "dexearly": dict(age_s=13 * 60, liq=5000, holders=11, top10=39, dev_pct=10, tags=["stretch"], chg_m5=-1, buy_ratio=0.55, vol_m5=600, mc=46000),
    "dexfinal": dict(age_s=121 * 60, liq=14000, holders=89, top10=31, dev_pct=7, tags=["new"], socials=False, chg_m5=-4, buy_ratio=0.53,
                     vol_m5=2900, mc=75000),
    "dexmig": dict(age_s=601 * 60, liq=24000, holders=249, top10=29, dev_pct=6, tags=["stretch"], socials=False, chg_m5=0, buy_ratio=0.51,
                   vol_m5=4900, mc=74000),
    "fomo": dict(chg_m5=8, vol_h1=200000, age_s=500, buy_ratio=0.58, vol_m5=2000, liq=14000, mc=3e6, rug_level="rug", ret60=-0.5),
    "fomocrowd": dict(fomo_buys=[{"who": "a", "age_s": 60}], chg_m5=90, buy_ratio=0.45, liq=14000, mc=3e7, rug_level="rug", ret60=-0.5),
    "nextup": dict(near=[{"bot": "a", "gap": 0.0, "move": ""}, {"bot": "b", "gap": 0.1, "move": ""}], chg_m5=90, buy_ratio=0.45, tx_m5=3, liq=14000,
                   mc=3e7, rug_level="risky", ret60=-0.5),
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
    for t in ("dip", "grad", "safe", "fomo", "fomocrowd", "nextup"):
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
    for t in [x for x in labsim.STYLE_BOTS if x not in labsim.LOCKED]:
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
        for bad in ("nope", "quality", "copy"):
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
    if "tp_pct" in p:                      # was +50% / +100% for these bots
        assert (c["tp1"], c["tp2"], c["tp1_sell"]) == (p["tp_pct"], p["tp_pct"], 100)
    if t == "dexlab":
        assert (c["tp1"], c["tp1_sell"], c["tp2"], c["trail"], c["max_open"], c["min_score"], c["max_dev"], c["require_socials"]) == \
            (36, 50, 100, 15, 7, 62, 6, True)
        assert (c["chg_m5_max"], c["max_snipers"], c["max_insiders"], c["max_bundlers"]) == (120, 12, 14, 18)
    assert c["preset"] == "balanced" and c["sl"] == p["sl_pct"] and c["max_hold_min"] == p["max_hold_m"] and c["liq_min"] == p["liq_min"]
    if t == "dip":
        assert (c["chg_m5_min"], c["chg_m5_max"]) == (-25, -8)
    if t == "runner":
        assert c["trail"] == p["trail_pct"]


def test_dexlab_exits_follow_the_screenshot():
    half = {"tp1": True}
    assert acts("dexlab", 35) == [] and acts("dexlab", 36.1) == [(0.5, "tp1")] and acts("dexlab", 101) == [(1.0, "tp2")]
    assert acts("dexlab", -18.1) == [(1.0, "sl")] and acts("dexlab", 0, 321) == [(1.0, "time")] and acts("dexlab", 0, 319) == []
    peak = {**half, "peak": 0.000136}                       # top was +36%: sells at +21%, not before
    assert acts("dexlab", 22, state=peak) == [] and acts("dexlab", 20.9, state=peak) == [(1.0, "trail")]


def test_dexlab_score_and_too_hot():
    p = labsim.default_params("dexlab")
    weak = good("dexlab", buy_ratio=0.52, top10=30, dev_pct=5, chg_m5=-1, vol_usd=None, socials=True)
    assert labsim.cand_score(weak) == 69 and labsim.entry_check("dexlab", dict(p, score_min=70), weak) == (False, "score")
    assert not labsim.entry_check("dexlab", p, good("dexlab", chg_m5=121))[0]
    assert labsim.entry_check("dexlab", p, good("dexlab", chg_m5=119, snipers=12, insiders=14, bundlers=18))[0]
    for k in ("snipers", "insiders", "bundlers"):
        assert labsim.entry_check("dexlab", p, good("dexlab", **{k: 19})) == (False, k)


def test_dexlab_limits_cooldown_pause_and_day_loss():
    e = labsim.Engine(mk())
    b = e.champion("dexlab")
    many = {f"m{i}": cand(f"m{i}", **GOOD["dexlab"]) for i in range(12)}
    e.tick(NOW, many)
    e.tick(NOW + 6, many)
    assert len(b.positions) == 1                            # one buy per 15 s
    for i in range(1, 12):
        e.tick(NOW + 16 * i, many)
    assert len(b.positions) == 7 and len(e.champion("safe").positions) == 0

    def lose(n, pnl, ts):
        for _ in range(n):
            e.store.x("INSERT INTO trades(pid,trader,pnl,hold_s,exit_ts,reason) VALUES(?,?,?,?,?,?)", b.pid, "dexlab", pnl, 5, ts, "sl")
    noon = time.mktime(time.localtime(NOW)[:3] + (12, 0, 0, 0, 0, -1))
    lose(3, -0.01, noon)
    assert e.hold_why(b, noon + 5) == ""
    lose(1, -0.01, noon + 1)
    assert "4 losses" in e.hold_why(b, noon + 5) and e.hold_why(b, noon + 1900) == ""
    v = copyview.view([], ["dexlab"], None, e, {}, {}, set(), noon + 5, str)["bots"][0]
    assert v["max"] == 7 and not v["can_buy"]
    lose(1, -0.17, noon + 2)
    assert "day loss" in e.hold_why(b, noon + 5) and "day loss" not in e.hold_why(b, noon + 86400)


def test_dexlab_is_never_tuned():
    e = labsim.Engine(mk())
    b, p = e.champion("dexlab"), labsim.default_params("dexlab")
    for i in range(30):
        e.store.x("INSERT INTO trades(pid,trader,pnl,hold_s,exit_ts,reason) VALUES(?,?,?,?,?,?)", b.pid, "dexlab", -0.001, 5, NOW + i, "sl")
    b.n_closed = 30
    e.tick(NOW + 40, {})
    assert e.champion("dexlab").params == p and e.challenger("dexlab") is None


def test_agent_copies_the_half_sale():
    e = labsim.Engine(mk())
    e.tick(NOW, {"aaa": good("dexlab")})
    e.tick(NOW + 6, {"aaa": good("dexlab", price=0.00014, mc=140000)})
    ev = [x for x in e.events if x["trader"] == "dexlab"]
    assert [x["kind"] for x in ev] == ["buy", "part"] and abs(ev[1]["frac"] - 0.5) < 1e-6
    st, f, eng, _ = setup()
    f.tokens[MINT] = tok(MINT)
    lab = FakeLab()
    eng.lab_source = lambda: lab
    eng.save_cfg(1, {"mirror_lab": ["dexlab"]})
    eng.save_cfg(1, {"preset": "copylab"})
    eng.set_running(1, True)
    tick(eng)
    lab.add("part", "dexlab", reason="tp1")                 # a coin the Agent does not hold: nothing happens
    tick(eng)
    assert not st.position(1, MINT)
    lab.add("buy", "dexlab")
    tick(eng)
    n = st.position(1, MINT)["tokens"]
    lab.add("part", "dexlab", reason="tp1")
    lab.add("part", "dexlab", reason="tp1")                 # never twice
    tick(eng)
    assert abs(st.position(1, MINT)["tokens"] / n - 0.5) < 0.01
    lab.add("sell", "dexlab", reason="trail")
    tick(eng)
    assert not st.position(1, MINT)


@pytest.mark.parametrize("t,tp1,tp2,sl,trail,hold,score,n,wait,src", [
    ("dexearly", 60, 160, 25, 22, 8, 60, 5, 8, "new"), ("dexfinal", 35, 90, 16, 14, 20, 62, 4, 15, "stretch"),
    ("dexmig", 25, 70, 12, 10, 45, 64, 4, 20, "migrated")])
def test_dex_pages_match_the_screenshots(t, tp1, tp2, sl, trail, hold, score, n, wait, src):
    assert acts(t, tp1 - 1) == [] and acts(t, tp1 + .1) == [(0.5, "tp1")] and acts(t, tp2 + 1) == [(1.0, "tp2")]
    assert acts(t, -sl - .1) == [(1.0, "sl")] and acts(t, 0, hold - .5) == [] and acts(t, 0, hold + 1) == [(1.0, "time")]
    top = {"tp1": True, "peak": 0.0001 * (1 + tp1 / 100)}
    assert acts(t, tp1 - trail + 1, state=top) == [] and acts(t, tp1 - trail - .1, state=top) == [(1.0, "trail")]
    p = labsim.default_params(t)
    caps = labsim.DEX[t]["caps"]
    assert labsim.entry_check(t, p, good(t, **caps))[0]
    for k, cap in caps.items():
        assert labsim.entry_check(t, p, good(t, **{k: cap + 1})) == (False, k)
    e = labsim.Engine(mk())
    many = {f"m{i}": cand(f"m{i}", **GOOD[t]) for i in range(9)}
    e.tick(NOW, many)
    e.tick(NOW + wait - 1, many)
    assert len(e.champion(t).positions) == 1
    for i in range(1, 9):
        e.tick(NOW + i * (wait + 1), many)
    assert len(e.champion(t).positions) == n
    st, f, eng, _ = setup()
    c = eng.save_cfg(1, labpresets.map_lab_trader(t, p))
    assert (c["sources"], c["tp1"], c["tp2"], c["tp1_sell"], c["sl"], c["trail"], c["max_hold_min"], c["min_score"], c["max_open"], c["cooldown_s"]) == \
        ([src], tp1, tp2, 50, sl, trail, hold, score, n, wait)
    assert c["max_snipers"] == caps["snipers"] and c["max_bundlers"] == caps["bundlers"] and c["require_socials"] == (t != "dexearly")


def test_dex_migration_counts_age_from_the_move():
    p = labsim.default_params("dexmig")
    assert labsim.entry_check("dexmig", p, good("dexmig", age_s=3 * 86400, mig_age_s=130))[0]
    young = good("dexmig", age_s=3 * 86400, mig_age_s=90)
    assert labsim.entry_check("dexmig", p, young) == (False, "age") and "2 min" in copyview.nearly("dexmig", p, young)[0]
    assert labsim.entry_check("dexmig", p, good("dexmig", mig_age_s=601 * 60)) == (False, "too old")


def test_dex_bots_read_the_real_pulse_lists():
    """From a feed token to the bot: the list names the bots wait for are the ones the Lab puts on a coin."""
    from app import lablive
    t = {**tok(MINT), "mint": MINT, "complete": False, "source": "pump"}
    ll = lablive.LabLive.__new__(lablive.LabLive)
    ll.feed = types.SimpleNamespace(tokens={MINT: t}, lists={"new": [], "stretch": [MINT], "migrated": [], "trending": []})
    ll.smart, ll.heat_since = None, {}
    assert ll._pulse_lists()["stretch"] == [MINT] and set(ll.feed.lists) >= {d["scan"] for d in labsim.DEX.values()} - {""}


def test_fomo_needs_a_real_jump_in_volume_and_not_a_finished_pump():
    p = labsim.default_params("fomo")
    s = labsim.vol_surge
    assert abs(s(dict(vol_m5=9000, vol_h1=31000, age_s=9999)) - 4.5) < 1e-6              # 22000 in the 11 blocks before = 2000 each
    assert s(dict(vol_m5=9000, vol_h1=12000, age_s=900)) == 6.0                             # 15 min old: two blocks before
    assert s(dict(vol_m5=9000, vol_h1=9000, age_s=300)) is None and s(dict(vol_m5=9000, vol_h1=5000, age_s=9999)) is None
    assert s(dict(vol_m5=9000, vol_h1=9000, age_s=9999)) == 99.0 and s(dict(vol_m5=0, vol_h1=0, age_s=9999)) == 0
    assert labsim.entry_check("fomo", p, good("fomo", chg_m5=61)) == (False, "pumped too hard")
    near = copyview.nearly("fomo", p, good("fomo", vol_h1=70000))                        # 9000 against 5545 = 1.6 times
    assert near and "1.6 times its usual, needs 2.0" in near[0]
    c = setup()[2].save_cfg(1, labpresets.map_lab_trader("fomo", p))
    assert (c["tp1"], c["tp1_sell"], c["sl"], c["max_hold_min"], c["chg_m5_min"], c["chg_m5_max"], c["min_buy_ratio"], c["rug_filter"]) == (25, 100, 12, 10, 10, 60, 60, True)
