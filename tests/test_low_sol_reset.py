"""A Lab bot that is down to 0.5 SOL starts again with new settings and 1 SOL, whatever its win rate. No network."""
import time

import pytest

from app import labsim
from tests.test_rug_guard import mk

NOW = time.time()


def bot(pnls, t="scalper"):
    e = labsim.Engine(mk())
    v = e.champion(t)
    for i, p in enumerate(pnls):
        e.store.x("INSERT INTO trades(pid,trader,mint,exit_ts,cost,pnl,hold_s,reason) VALUES(?,?,?,?,0.1,?,60,?)", v.pid, t, f"m{i}", NOW - 99 + i, p, "sl" if p < 0 else "tp")
    e._set(v, balance=1 + sum(pnls))
    v.n_closed = len(pnls)
    return e, v


def test_half_the_trades_win_but_the_sol_is_gone():
    e, v = bot([0.01, -0.09] * 7)                       # 50% wins: the win-rate rule never fires
    e.tick(NOW, {})
    c = e.champion("scalper")
    assert c.pid != v.pid and c.params != v.params and c.balance == labsim.START_SOL
    assert "down to 0.44 SOL" in e.store.q("SELECT note FROM param_sets WHERE pid=?", v.pid)[0]["note"]
    e.tick(NOW + 6, {})
    assert e.champion("scalper").pid == c.pid           # once, not on every step
    assert len(e.store.q("SELECT 1 FROM trades WHERE trader='scalper'")) == 14


def test_a_few_big_losses_are_enough():
    e, v = bot([-0.1] * 5)
    e.tick(NOW, {})
    assert e.champion("scalper").pid != v.pid


def test_open_trades_are_not_losses():
    e, v = bot([-0.05, -0.05])
    for i in range(4):
        v.positions[f"o{i}"] = {"cost": 0.1, "realized": 0.0}
    v.balance = 0.5
    assert e._worth(v) == pytest.approx(0.9) and not e._streak_reset("scalper", NOW)


def test_fixed_bots_keep_the_owner_settings():
    for t in ("dexlab", "runner2"):
        e, v = bot([-0.1] * 6, t)
        e.tick(NOW, {})
        assert e.champion(t).pid == v.pid


def test_a_test_version_that_lost_half_is_dropped():
    e, v = bot([0.01] * 3)
    ch = e._new_variant("scalper", labsim.mutate("scalper", v.params, e.rng)[0], "challenger", v.pid, {}, NOW)
    ch.n_closed = 5
    e._set(ch, balance=0.45)
    e._evolve("scalper", NOW)
    assert e.challenger("scalper") is None and e.champion("scalper").pid == v.pid
