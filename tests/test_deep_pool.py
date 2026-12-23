"""💧 Deep Pool (owner asked, Dec 24): buys only coins whose pool is big for their market cap. Fixed settings. Paper, no network."""
import time

from app import copyview, labsim
from app.agent import LAB_MIRROR_KEYS
from tests.test_lab_new_bots import good
from tests.test_rug_guard import mk

NOW = time.time()
T = "deeppool"
P = labsim.default_params(T)


def ok(**kw):
    return labsim.entry_check(T, P, good(T, **kw))


def test_the_limits_the_owner_agreed_to():
    assert ok(liq=15000, mc=100000, age_s=3600, top10=30, buy_ratio=0.55) == (True, "")
    assert ok(liq=14900, mc=100000) == (False, "small pool")
    assert ok(age_s=3590)[1] == "age" and ok(top10=30.1)[1] == "top10" and ok(buy_ratio=0.54)[1] == "buy ratio"
    assert ok(rug_level="rug")[1] == "rug badge" and ok(chg_m5=-1)[1] == "no momentum"


def test_it_sells_like_scalper_11():
    assert (P["tp_pct"], P["sl_pct"], P["max_hold_m"]) == (30, 14, 15)
    e = labsim.Engine(mk())
    e.tick(NOW, {"aaa": good(T)})
    assert "aaa" in e.champion(T).positions
    e.tick(NOW + 60, {"aaa": good(T, price=0.0002, mc=200000, liq=100000, px_ts=NOW + 60)})
    assert e.store.q("SELECT reason FROM trades WHERE trader=?", T) == [{"reason": "tp"}]


def test_its_settings_never_change_and_it_gets_new_play_money():
    e = labsim.Engine(mk())
    b = e.champion(T)
    b.balance = 0.4
    e.tick(NOW, {})
    assert e.champion(T).pid == b.pid and round(b.balance, 9) == 1 and b.params == P and e.challenger(T) is None


def test_the_agent_can_copy_it_and_next_up_does_not_listen_to_it():
    assert T in LAB_MIRROR_KEYS and T in labsim.COPY_ONLY
    text, gap = copyview.nearly(T, P, good(T, liq=14000, mc=100000))
    assert "14% of market cap" in text and "15%" in text and 0 < gap < 0.1
    e = labsim.Engine(mk())
    c = {"aaa": good(T, mc=300000)}
    copyview.near_map(e, None, c, copyview.Track(), NOW)
    assert c["aaa"]["near"] and not any(n["bot"] == T for n in c["aaa"].get("near") or ())


def test_the_page_knows_its_name():
    for f in ("web/lab.js", "web/agent.js"):
        assert 'deeppool: "Deep Pool"' in open(f, encoding="utf-8").read()
