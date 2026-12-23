"""⏱ The signal test: bots buy at once, coins are watched on the side. No network."""
import time

from app import labarena, lablive, labsim, labwatch
from tests.test_lab_new_bots import good
from tests.test_rug_guard import cand, mk

NOW = time.time()


def c(px, t, **kw):
    return {"aaa": good("runner", price=0.0001 * px, mc=80000 * px, px_ts=t, **kw)}


def held(e):
    return "aaa" in e.champion("runner").positions


def test_without_the_watch_nothing_changes():
    e = labsim.Engine(mk())
    e.tick(NOW, c(1, NOW))
    assert held(e)


def test_the_live_lab_wires_it(tmp_path, monkeypatch):
    from tests.test_lablive import FakeFeed
    monkeypatch.setattr(lablive, "seed_if_missing", lambda p: False)
    for on in ("1", "log", "0"):                   # 1 was "watch before buying": it is the signal test now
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
        w.note([{"mint": "a", "price": 1, "px_ts": NOW}], NOW + t)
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


def test_bot_11_is_not_in_the_signal_test():
    a = labarena.Arena(mk())
    w = a.watch = labwatch.Watch(a.store)
    for s, b in a.bots.items():
        b.params = dict(a.bots[1].params)
        b.balance = 1.0 if s == labarena.PINNED_SLOT else 0.0
    a.tick(NOW, {"aaa": cand("aaa", px_ts=NOW)})
    assert a.bots[labarena.PINNED_SLOT].positions and not w.test
    a.bots[1].balance = 1.0
    a.tick(NOW + 6, {"aaa": cand("aaa", px_ts=NOW + 6)})
    assert a.bots[1].positions and set(w.test) == {"aaa"}
