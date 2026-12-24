"""🤖 Claude's Dip (owner asked, Dec 24) and 8 open trades for the Lab bots. Paper, no network."""
import time

from app import copyview, labsim
from app.agent import LAB_MIRROR_KEYS
from tests.test_lab_new_bots import dip, good
from tests.test_rug_guard import mk

NOW = time.time()
T = "claudedip"
P = labsim.default_params(T)


def ok(**kw):
    return labsim.entry_check(T, P, good(T, **kw))


def test_it_buys_only_a_deep_dip_that_turned_up():
    assert ok()[0] and ok(path=dip(0.0001 / 0.76))[0]
    assert ok(path=dip(0.00011))[1] == "no quick dip"            # 9% down: Quick Dip's coin, not this bot's
    assert ok(path=dip(0.0001 / 0.74))[1] == "no quick dip"      # more than 25% down: it may be dying
    assert ok(path=None)[1] == "no quick dip" and ok(rug_level="rug")[1] == "rug badge" and ok(buy_ratio=0.49)[1] == "buy ratio"


def held(x, after):
    e = labsim.Engine(mk())
    e.tick(NOW, {})
    e._buy(e.champion(T), good(T), NOW)
    e.tick(NOW + after, {"aaa": good(T, price=0.0001 * x, mc=100000 * x, px_ts=NOW + after, path=None)})
    return [r["reason"] for r in e.store.q("SELECT reason FROM trades WHERE trader=?", T)]


def test_it_sells_at_20_up_40_down_or_20_minutes():
    assert held(1.21, 60) == ["tp"] and held(1.19, 60) == []
    assert held(0.7, 60) == [] and held(0.59, 60) == ["sl"]
    assert held(1.05, 19 * 60) == [] and held(1.05, 20 * 60) == ["time"]


def test_its_settings_never_change_and_the_page_and_agent_know_it():
    e = labsim.Engine(mk())
    b = e.champion(T)
    b.balance = 0.4
    e.tick(NOW, {})
    assert e.champion(T).pid == b.pid and round(b.balance, 9) == 1 and b.params == P and e.challenger(T) is None
    assert T in LAB_MIRROR_KEYS and T in labsim.COPY_ONLY
    for f in ("web/lab.js", "web/agent.js"):
        assert 'claudedip: "Claude\'s Dip"' in open(f, encoding="utf-8").read()
    c = {"aaa": good(T, mc=300000, chg_m5=6)}
    copyview.near_map(e, None, c, copyview.Track(), NOW)
    assert not any(n["bot"] == T for n in c["aaa"].get("near") or ())


def test_lab_bots_hold_8_coins_but_bot_11_and_arena_1_keep_4():
    assert labsim.max_open("runner") == labsim.max_open(T) == 8
    assert labsim.MAX_OPEN == labsim.max_open("quality") == 4 and labsim.max_open("dexlab") == 7
    e = labsim.Engine(mk())
    e.tick(NOW, {str(i): {**good("deeppool"), "mint": str(i)} for i in range(12)})
    assert len(e.champion("deeppool").positions) == 8
