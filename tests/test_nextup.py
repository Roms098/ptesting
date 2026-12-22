"""👀 Next Up: buys what other Lab bots are about to buy, and the "getting closer" line on the Copy Lab card. Paper, no network."""
import os
import tempfile
import time
import types

from app import copyview, labarena, lablive, labsim
from tests.test_lab_new_bots import good
from tests.test_rug_guard import cand, mk

NOW = time.time()


def near(gap, move):
    return {"bot": "x", "gap": gap, "move": move}


def coin(br, **kw):
    """One rule short for Runner (buyers 56%) and New Graduate (56%), and for nothing else that is a style bot."""
    return cand("aaa", **{**dict(vol_m5=9000, tx_m5=80, buys_m5=45, buy_ratio=br, liq=80000, mc=100000, holders=100, top10=20, chg_h1=15, chg_m5=3,
                                 ret60=1, mig_age_s=600, rug_level="ok", age_s=2 * 86400, dev_pct=2), **kw})


def test_track_says_closer_only_after_a_real_change():
    t = copyview.Track()
    assert t.move("b", "m", 0.30, NOW) == "" and t.move("b", "m", 0.10, NOW + 6) == ""        # too soon to say
    assert t.move("b", "m", 0.10, NOW + 25) == "closer" and t.move("b", "m", 0.29, NOW + 27) == ""
    assert t.move("b", "m", 0.50, NOW + 60) == "away" and t.move("b", "other", 0.1, NOW + 60) == ""
    assert t.move("b", "m", 0.10, NOW + 400) == ""                                             # old looks are forgotten
    t.sweep(NOW + 900)
    assert not t.seen


def test_only_bots_that_close_in_or_already_pass_count():
    c = {"near": [near(0, ""), near(0.1, "closer"), near(0.1, ""), near(0.1, "away"), near(0.3, "closer")]}
    assert labsim.near_bots(c, 0.15) == 2 and labsim.near_bots(c, 0.3) == 3 and labsim.near_bots({}, 0.3) == 0
    p = labsim.default_params("nextup")
    one = good("nextup", near=[near(0, "")])
    assert labsim.entry_check("nextup", p, one) == (False, "few bots close")
    assert copyview.nearly("nextup", p, one)[0] == "1 Lab bot is about to buy, needs 2"
    assert copyview.nearly("nextup", p, good("nextup", near=[near(0.1, "")])) is None


def lab_with_near():
    e, t = labsim.Engine(mk()), copyview.Track()
    e.near = lambda c, now: (setattr(e, "_last", c), copyview.near_map(e, None, c, t, now))
    return e


def test_buys_before_the_others_do():
    e = lab_with_near()
    b = e.champion("nextup")
    for i in range(12):                                               # near, but not moving: no buy
        e.tick(NOW + i * 10, {"aaa": coin(0.52)})
        assert i < 6 or e._last["aaa"]["near"]                          # it was asked about, it just did not move
    assert not b.positions
    for i in range(5):
        e.tick(NOW + 120 + i * 10, {"aaa": coin(0.55)})                # closing in, still under 56%
    assert "aaa" in b.positions
    assert not any("aaa" in e.champion(t).positions for t in ("runner", "grad"))
    assert [x["trader"] for x in e.events if x["kind"] == "buy" and x["mint"] == "aaa"].count("nextup") == 1


def test_never_asks_about_bad_coins_or_counts_bots_that_cannot_buy():
    e, t = labsim.Engine(mk()), copyview.Track()
    ask = lambda **kw: (c := {"aaa": coin(0.57, **kw)}, copyview.near_map(e, None, c, t, NOW), c["aaa"].get("near"))[1:]  # noqa: E731
    n, got = ask()
    names = {x["bot"] for x in got}
    assert n == 1 and {"runner", "grad"} <= names and "nextup" not in names
    for bad in (dict(rug_level="rug"), dict(rug_level="risky"), dict(rug_level=None), dict(ret60=-1), dict(rug=True), dict(only="fomocrowd"), dict(liq=2000)):
        assert ask(**bad) == (0, None), bad
    e.set_bot("runner", False)
    e.champion("grad").positions["aaa"] = {}
    assert not {"runner", "grad"} & {x["bot"] for x in ask()[1]}
    e.set_bot("runner", True)
    e.champion("runner").balance = 0.0
    assert "runner" not in {x["bot"] for x in ask()[1]}


def test_a_broken_signal_never_stops_the_other_bots():
    e = labsim.Engine(mk())
    e.near = lambda c, now: 1 / 0
    e.tick(NOW, {"aaa": good("grad")})
    assert "aaa" in e.champion("grad").positions and not e.champion("nextup").positions


def test_the_running_lab_has_the_signal():
    feed = types.SimpleNamespace(tokens={}, lists={}, status={})
    ll = lablive.LabLive(feed, None, None, path=os.path.join(tempfile.mkdtemp(), "lab.db"))
    ll.open()
    c = {"aaa": coin(0.57)}
    ll.engine.near(c, NOW)
    assert ll.status["near_checked"] == 1 and c["aaa"]["near"] and labarena.PINNED_SLOT in ll.arena.bots


def test_card_puts_coins_that_come_closer_first():
    e, t = labsim.Engine(mk()), copyview.Track()

    def card(a, b, now):
        return copyview.view([], ["runner", "grad"], None, e, {"aaa": coin(a), "bbb": {**coin(b), "mint": "bbb", "symbol": "BBB"}}, {}, set(), now, str, track=t)["next"]
    first = card(0.45, 0.53, NOW)
    assert [x["mint"] for x in first] == ["bbb", "aaa"] and all(x["move"] == "" and x["n"] == 2 for x in first)
    later = card(0.52, 0.51, NOW + 30)
    assert [(x["mint"], x["move"]) for x in later] == [("aaa", "closer"), ("bbb", "away")]
