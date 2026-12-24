"""🎯 A Lab bot learns a stricter buy filter from its own trades instead of changing a random number (owner asked, Dec 24). No network."""
import json
import random
import time

from app import labarena, labsim
from tests.test_rug_guard import mk

NOW = time.time()
P = labsim.default_params("scalper")


def trades(n=80, rule=lambda m: m["liq"] >= 9000, noise=0.0, seed=1):
    """Small pools lose, big pools win (or whatever rule says)."""
    r, out = random.Random(seed), []
    for i in range(n):
        m = {"mc": r.uniform(6e3, 6e4), "liq": r.uniform(4e3, 1.6e4), "buy_ratio": r.uniform(.62, .95), "vol_m5": r.uniform(2e3, 3e4), "chg_m5": r.uniform(8, 60),
             "age_m": r.uniform(1, 30)}
        win = rule(m) if r.random() >= noise else r.random() < 0.5
        out.append({"mint": f"m{i}", "pnl_pct": 28.0 if win else -20.0, "meta": json.dumps(m)})
    return out


def test_it_finds_the_filter_that_parts_winners_from_losers():
    p, ch = labsim.own_filter("scalper", P, trades(noise=0.3))
    assert list(ch) == ["liq_min"] and 7000 <= p["liq_min"] <= 10000 and {**p, "liq_min": P["liq_min"]} == P


def test_it_stays_quiet_on_luck_few_coins_one_lucky_coin_and_a_pattern_that_ended():
    found = sum(bool(labsim.own_filter("scalper", P, trades(noise=1.0, seed=s))[1]) for s in range(60))
    assert found <= 15                                                      # luck alone rarely looks like a filter (and must still win live)
    assert not labsim.own_filter("scalper", P, trades(n=25))[1]
    assert not labsim.own_filter("scalper", P, [{**t, "mint": f"m{i % 5}"} for i, t in enumerate(trades())])[1]
    old, new = trades(60), trades(60, rule=lambda m: m["liq"] < 9000, seed=2)
    assert "liq_min" not in labsim.own_filter("scalper", P, old + [{**t, "mint": "n" + t["mint"]} for t in new])[1]
    assert not labsim.own_filter("scalper", P, [{"mint": "a", "pnl_pct": None, "meta": None}] * 40)[1]


def fill(e, pid, ts):
    for i, t in enumerate(ts):
        e.store.x("INSERT INTO trades(pid,trader,role,mint,pnl,pnl_pct,hold_s,exit_ts,reason,meta) VALUES(?,'scalper','champion',?,?,?,60,?,'tp',?)",
                  pid, t["mint"], t["pnl_pct"] / 1000, t["pnl_pct"], NOW - 9000 + i, t["meta"])


def test_the_bot_tests_it_first_and_needs_20_trades_to_use_it():
    e = labsim.Engine(mk(), random.Random(3))
    champ = e.champion("scalper")
    fill(e, champ.pid, trades(noise=0.2) + [{**t, "mint": "z" + t["mint"], "pnl_pct": 28.0} for t in trades(n=6, seed=9)])
    champ.n_closed = 86
    e._evolve("scalper", NOW)
    ch = e.challenger("scalper")
    assert ch.own and ch.params["liq_min"] > P["liq_min"] and e.champion("scalper").params == P
    assert "learned from its own trades" in e.store.q("SELECT msg FROM events ORDER BY id DESC LIMIT 1")[0]["msg"]
    ch.n_closed = 19
    e._evolve("scalper", NOW + 8 * 3600)                                    # a random one would be gone after 10 trades or 6 h
    assert e.challenger("scalper") is ch


def test_a_losing_bot_starts_again_with_its_own_filter():
    e = labsim.Engine(mk(), random.Random(3))
    champ = e.champion("scalper")
    fill(e, champ.pid, trades(noise=0.2) + [{**t, "mint": "z" + t["mint"], "pnl_pct": -20.0} for t in trades(n=10, rule=lambda m: False, seed=9)])
    e._evolve("scalper", NOW)
    new = e.champion("scalper")
    assert new.pid != champ.pid and [k for k in P if new.params[k] != P[k]] == ["liq_min"]


def test_fixed_bots_and_bot_11_are_left_alone():
    assert not hasattr(labarena.Arena, "_own")
    assert not {"deeppool", "ofall", "runner2", "runner3"} & {t for t in labsim.ORDER if t not in labsim.LOCKED and t not in labsim.FOLLOW and t not in labsim.FIXED}


def test_the_sell_screen_hides_the_sol_amount():
    assert '$("amtLabel").hidden = !buy' in open("web/app.js", encoding="utf-8").read()
