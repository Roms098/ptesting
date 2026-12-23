"""⏱ The signal test (default, buys at once) and the watch before buying (LAB_WATCH=1). No network."""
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
    e.watch = labwatch.Watch(e.store, gate=True)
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
    a.watch = labwatch.Watch(a.store, gate=True)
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
    w = labwatch.Watch(mk(), gate=True)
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
    for on in ("1", "log", "0"):
        monkeypatch.setenv("LAB_WATCH", on)
        ll = lablive.LabLive(FakeFeed({}, {}), path=str(tmp_path / f"l{on}.db"))
        ll.open()
        assert (ll.engine.watch is ll.arena.watch is ll.watch) and (ll.watch is not None) == (on != "0")
        assert ll.featarena.watch is None and ll.watching() == set()
        ll.step()
        assert "watch_error" not in ll.status and (ll.view()["watch"] is None) == (on == "0")


def test_the_signal_test_never_delays_a_buy_and_takes_notes():
    e = labsim.Engine(mk())
    w = e.watch = labwatch.Watch(e.store)
    for i in range(3):
        t = NOW + 6 * i
        cs = c(1 + i / 100, t, liq=9000 + i, buys_m5=60 + 5 * i, sells_m5=20 + i)
        cs["aaa"]["liq"] = 15000
        e.tick(t, cs)
        w.step(t, cs)
        assert held(e)                                                  # bought on the first look
    r = e.store.q("SELECT * FROM lab_signal")
    assert len(r) == 1 and r[0]["wait_s"] == 12 and (r[0]["deep"], r[0]["grow"]) == (1, 1) and "aaa" in w.mints(NOW + 20)
    w.check(NOW + 320, lambda m: 0.000204)
    assert e.store.q("SELECT after_pct FROM lab_signal")[0]["after_pct"] == 100
    v = w.view(NOW + 320)
    assert v["mode"] == "log" and v["coins"] == 1 and v["signals"][0]["yes"] == {"n": 1, "avg": 50.0} and v["signals"][0]["result"] == "collecting"


def test_signals_say_nothing_on_missing_numbers_and_repeats_are_not_logged():
    f = {k: s[2] for k, s in labwatch.SIGNALS.items()}
    assert f["deep"]({}, {"liq": None, "mc": 1}) is None and f["grow"]({"buys_m5": 1}, {"buys_m5": 2}) is None
    assert f["deep"]({}, {"liq": 14, "mc": 100}) is False
    w = labwatch.Watch(mk())
    for t in range(0, 60, 6):
        w.ready("x", [{"mint": "a", "price": 1, "px_ts": NOW}], NOW + t)
        w.step(NOW + t, {"a": {"mint": "a", "price": 1, "px_ts": NOW}})
    assert not w.store.q("SELECT 1 FROM lab_signal")


def test_a_signal_wins_only_with_enough_coins_and_a_clear_gap():
    j = labwatch.judge
    mix = lambda n, up, tag, yes: [(f"{tag}{i}", yes, up + (i % 5 - 2) * 4) for i in range(n)]  # noqa: E731
    assert j(mix(40, 9, "a", 1) + mix(40, 0, "b", 0))["result"] == "collecting"
    assert j(mix(60, 9, "a", 1) + mix(60, 0, "b", 0))["result"] == "wins"
    assert j(mix(60, 1, "a", 1) + mix(60, 0, "b", 0))["result"] == "no clear difference"
    assert j(mix(60, 0, "a", 1) + mix(60, 9, "b", 0))["result"] == "worse"
    assert j(mix(2, 9, "a", 1) * 100 + mix(60, 0, "b", 0))["result"] == "collecting"      # the same 2 coins again and again


def test_modes(monkeypatch):
    for v, m in (("", "log"), ("log", "log"), ("1", "buy"), ("0", "")):
        monkeypatch.setenv("LAB_WATCH", v)
        assert labwatch.mode() == m
    monkeypatch.delenv("LAB_WATCH")
    assert labwatch.mode() == "log"
