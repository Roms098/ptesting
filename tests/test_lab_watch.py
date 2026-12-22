"""⏱ Watch before buying: 10 s or more, for every Lab bot but #11 and the feature pair. No network."""
import time

import pytest

from app import labarena, lablive, labsim, labwatch
from tests.test_lab_new_bots import good
from tests.test_rug_guard import cand, mk

NOW = time.time()


def path(*px, liq=20000, br=0.7):
    return [(NOW + 6 * i, p, liq, br) for i, p in enumerate(px)]


def test_verdicts():
    v = labwatch.verdict
    assert v(path(1, 1.01, 1.02), 6)[0] == "wait"                        # never before 10 s
    assert v(path(1, 1.02), 30)[0] == "wait"                             # not on old prices
    assert v(path(1, 1.01, 1.02), 12)[0] == "buy"
    assert v(path(1, 1.05, 1.02), 12)[0] == "wait"                       # just turned down
    assert v(path(1, 0.99, 0.96), 12) == ("skip", "falling") and v(path(1, 1.2), 6) == ("skip", "ran away")
    assert v(path(1, 1.0, 1.0)[:2] + [(NOW, 1.02, 15000, 0.7)], 12) == ("skip", "pool shrinking")
    assert v(path(1, 1.0, 1.0)[:2] + [(NOW, 1.02, 20000, 0.5)], 12)[0] == "wait"      # buyers left
    assert v(path(1, 0.99, 0.99), 50) == ("skip", "no clear move")


def lab():
    e = labsim.Engine(mk())
    e.watch = labwatch.Watch(e.store)
    return e


def c(px, t, **kw):
    return {"aaa": good("runner", price=0.0001 * px, mc=80000 * px, px_ts=t, **kw)}


def held(e):
    return "aaa" in e.champion("runner").positions


def test_a_bot_buys_after_the_watch_at_the_later_price():
    e = lab()
    for i, px in enumerate((1, 1.01)):
        e.tick(NOW + 6 * i, c(px, NOW + 6 * i))
        assert not held(e)
    e.tick(NOW + 12, c(1.02, NOW + 12))
    assert held(e) and e.champion("runner").positions["aaa"]["entry_mark"] == pytest.approx(0.000102)
    r = e.store.q("SELECT * FROM lab_watch")
    assert len(r) == 1 and r[0]["verdict"] == "buy" and r[0]["wait_s"] == 12      # one line, though several bots bought it


def test_a_falling_coin_is_skipped_and_left_alone():
    e = lab()
    for i, px in enumerate((1, 0.96, 1.0, 1.01, 1.02)):
        e.tick(NOW + 6 * i, c(px, NOW + 6 * i))
    assert not held(e) and e.store.q("SELECT why FROM lab_watch")[0]["why"] == "falling"


def test_an_old_price_that_repeats_is_no_news():
    e = lab()
    for i in range(5):
        e.tick(NOW + 6 * i, c(1, NOW))
    assert not held(e)


def test_bot_11_buys_at_once_and_the_others_watch():
    a = labarena.Arena(mk())
    a.watch = labwatch.Watch(a.store)
    for b in a.bots.values():
        b.params = dict(a.bots[1].params)
    a.tick(NOW, {"aaa": cand("aaa", px_ts=NOW)})
    assert [s for s, b in a.bots.items() if b.positions] == [labarena.PINNED_SLOT]
    a.tick(NOW + 6, {"aaa": cand("aaa", px_ts=NOW + 6)})
    a.tick(NOW + 12, {"aaa": cand("aaa", px_ts=NOW + 12)})
    assert all(b.positions for b in a.bots.values())


def test_without_the_watch_nothing_changes():
    e = labsim.Engine(mk())
    e.tick(NOW, c(1, NOW))
    assert held(e)


def test_the_result_is_checked_later_for_bought_and_skipped():
    w = labwatch.Watch(mk())
    for m, v in (("a", "buy"), ("b", "skip"), ("z", "skip")):
        w._log("x", m, {"symbol": m, "t0": NOW, "path": path(1, 1)}, v, "", NOW)
    w.check(NOW + 100, lambda m: 9)
    assert w.view(NOW)["result"]["buy"]["n"] == 0                       # too early
    w.check(NOW + 301, {"a": 1.1, "b": 0.0}.get)                        # b: pool empty, z: price unknown
    r = w.view(NOW)["result"]
    assert r["buy"] == {"n": 1, "avg": 10.0, "up": 100} and r["skip"] == {"n": 1, "avg": -100.0, "up": 0}


def test_the_live_lab_wires_it(tmp_path, monkeypatch):
    from tests.test_lablive import FakeFeed
    monkeypatch.setattr(lablive, "seed_if_missing", lambda p: False)
    for on in ("1", "0"):
        monkeypatch.setenv("LAB_WATCH", on)
        ll = lablive.LabLive(FakeFeed({}, {}), path=str(tmp_path / f"l{on}.db"))
        ll.open()
        assert (ll.engine.watch is ll.arena.watch is ll.watch) and (ll.watch is not None) == (on == "1")
        assert ll.featarena.watch is None and ll.watching() == set()
        ll.step()
        assert "watch_error" not in ll.status and (ll.view()["watch"] is None) == (on == "0")
