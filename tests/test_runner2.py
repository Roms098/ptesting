"""🚀 Runner 2: Runner's rules with a trailing stop that keeps a +25% coin above break-even. Paper, no network."""
import json
import random
import time

from app import labsim
from tests.test_lab_new_bots import acts, good
from tests.test_rug_guard import mk
from tools import lab_check

NOW = time.time()
P = labsim.default_params("runner2")


def net(mult):
    return mult / labsim.BREAK_EVEN_X - 1


def test_a_coin_that_reached_25_percent_sells_above_break_even():
    assert net(1.25 * 0.8) < -0.07                                                      # what Runner does with the same coin
    assert net(labsim.runner2_stop(P, 1.0, 1.25)) > 0
    assert acts("runner2", 11, state={"peak": 0.000125}) == [] and acts("runner2", 9.9, state={"peak": 0.000125}) == [(1.0, "trail")]
    assert acts("runner2", -5, state={"peak": 0.000124}) == [] and acts("runner2", -16) == [(1.0, "sl")]


def test_the_stop_never_moves_down_and_big_winners_get_room():
    stops = [labsim.runner2_stop(P, 1.0, 1.25 + i / 100) for i in range(400)]
    assert stops == sorted(stops)
    assert abs(labsim.runner2_stop(P, 1.0, 3.0) - 2.4) < 1e-9 and acts("runner2", 200) == []


def test_other_settings_can_never_bring_the_loss_back():
    p, rnd = dict(P), random.Random(2)
    for _ in range(300):
        p, _ch = labsim.mutate("runner2", p, rnd)
        assert labsim.runner2_stop(p, 1.0, 1 + p["trail_activate"] / 100) >= labsim.BREAK_EVEN_X - 1e-9


def test_follows_runner_and_is_never_tuned():
    e = labsim.Engine(mk())
    r, b = e.champion("runner"), e.champion("runner2")
    e._set_params(r, {**r.params, "liq_min": 30000, "sl_pct": 20, "trail_pct": 35})
    b.n_closed = 50
    e.tick(NOW, {"aaa": good("runner")})
    assert b.params == {**P, "liq_min": 30000, "sl_pct": 20} and e.challenger("runner2") is None
    assert "aaa" in r.positions and "aaa" in b.positions
    assert json.loads(e.store.q("SELECT params FROM param_sets WHERE pid=?", b.pid)[0]["params"]) == b.params


def test_trades_keep_the_liquidity_left_and_the_checker_reads_it():
    e = labsim.Engine(mk())
    e.tick(NOW, {"aaa": good("runner")})
    e.tick(NOW + 6, {"aaa": good("runner", price=0.0002, mc=200000, liq=900)})          # pool drained, price still "up"
    m = json.loads(e.store.q("SELECT meta FROM trades WHERE trader='runner'")[0]["meta"])
    assert m["exit_liq"] == 900 and m["peak_pct"] == 100 and m["liq"] == 80000
    out = lab_check.report(e.store.db, "runner")
    assert "Normal exits: 0 trades" in out and "Rug / stale exits: 1 trades, 1 wins" in out and "$80K > $900" in out
    assert "No closed trades" in lab_check.report(e.store.db, "nope")
