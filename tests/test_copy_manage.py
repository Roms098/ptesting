"""🪞 After a copy buy the Agent decides itself: sell, hold longer or buy more. Paper only, no network."""
import json
import os
import re
import sys
import time

import pytest

sys.path.insert(0, os.path.dirname(__file__))
from app import agent, copycheck, rugrisk  # noqa: E402
from test_copy_with_guide import COPIED, both  # noqa: E402,F401
from test_guide import SOL  # noqa: E402

STRONG = dict(liq_usd=60000, holders=900, buys_m5=90, sells_m5=30, vol_m5=20000, chg_m5=8, chg_h1=60)
WEAK = dict(liq_usd=12000, holders=60, buys_m5=10, sells_m5=40, vol_m5=900, chg_m5=-8, chg_h1=-20)


@pytest.fixture
def held(both, monkeypatch):  # noqa: F811
    """One copied coin, bought at 1e-4. The rug badge and copy verdict are fixed so each test controls only strength."""
    badge = {"level": "ok", "score": 0, "reasons": []}
    monkeypatch.setattr(rugrisk, "assess_tok", lambda *a, **k: badge)
    monkeypatch.setattr(rugrisk, "early_exit", lambda *a, **k: None)
    monkeypatch.setattr(copycheck, "check", lambda *a, **k: {"verdict": "clean", "text": "clean", "size_x": 1.0})

    def make(**cfg):
        d = both("balanced", rug_filter=False, tp_ladder=[], tp1=400, tp2=500, **cfg)
        d.badge = badge
        d.tick()
        d.lab.add("buy")
        d.tick()
        assert [p["mint"] for p in d.held()] == [COPIED], d.reasons()
        return d
    return make


def price(d, x, **kw):
    p = 1e-4 * x
    d.feed.tokens[COPIED].update(price_usd=p, price_sol=p / SOL, price_ts=time.time(), mc_usd=1e9 * p, **kw)
    d.tick()


def bot_sells(d, reason="tp"):
    d.lab.add("sell")
    d.lab.events[-1]["reason"] = reason
    d.tick()


def buys(d):
    return [t for t in d.store.trades(d.uid) if t["side"] == "buy"]


def test_strong_coin_is_kept_then_sold_when_it_fades(held):
    d = held(post_guard=False)                               # the rug guard would sell first on a drop this fast
    price(d, 1.145, **STRONG)
    bot_sells(d)
    assert d.held() and any("your Agent keeps" in m for m in d.reasons()), d.reasons()
    price(d, 1.3)
    assert d.held(), d.reasons()
    price(d, 1.25, **WEAK)
    assert not d.held() and any("no longer strong" in m for m in d.reasons()), d.reasons()


def test_kept_coin_is_sold_20_percent_under_its_high(held):
    d = held(post_guard=False)                               # the rug guard would sell first on a drop this fast
    price(d, 1.6, **STRONG)
    bot_sells(d)
    price(d, 1.4)
    assert d.held(), d.reasons()
    price(d, 1.27)
    assert not d.held() and any("under its high" in m for m in d.reasons()), d.reasons()


@pytest.mark.parametrize("x,kw,reason,level,cfg", [
    (1.13, WEAK, "tp", "ok", {}),                            # weak coin
    (1.02, STRONG, "tp", "ok", {}),                          # not in profit
    (0.95, STRONG, "sl", "ok", {}),                          # in loss
    (1.13, STRONG, "rug-liq", "ok", {}),                     # the bot saw a rug
    (1.13, STRONG, "tp", "high", {}),                        # the coin's own rug badge
    (1.13, STRONG, "tp", "ok", {"copy_manage": False}),      # switched off
])
def test_otherwise_it_sells_with_the_bot(held, x, kw, reason, level, cfg):
    d = held(**cfg)
    price(d, x, **kw)
    d.badge["level"] = level
    bot_sells(d, reason)
    assert not d.held(), d.reasons()


def test_rug_sale_is_followed_even_after_keeping(held):
    d = held()
    price(d, 1.145, **STRONG)
    bot_sells(d)
    assert d.held(), d.reasons()
    bot_sells(d, "rug-dump")
    assert not d.held(), d.reasons()


def test_buys_more_once_at_a_new_high_with_the_copy_size(held):
    d = held()
    first = buys(d)[0]
    price(d, 1.2, **STRONG)
    price(d, 1.21)
    assert len(buys(d)) == 2, d.reasons()
    assert buys(d)[0]["sol"] == pytest.approx(first["sol"], rel=0.02) and len(d.held()) == 1
    price(d, 1.17)                                           # a small dip does not shake it out
    assert d.held(), d.reasons()
    price(d, 1.6)
    price(d, 1.61)
    assert len(buys(d)) == 2                                 # once per coin


def test_after_buying_more_a_bigger_dip_closes_around_zero_not_at_a_loss(held):
    d = held()
    price(d, 1.2, **STRONG)
    price(d, 1.3)                                            # clearly past the 5% that arms the breakeven stop
    price(d, 1.1)
    assert not d.held(), d.reasons()
    assert abs(d.store.trades(d.uid)[0]["pnl_sol"]) < 0.01


def test_after_buying_more_the_first_entry_is_the_last_stop(held):
    d = held(be_arm_pct=0, sl=50, post_guard=False)
    price(d, 1.2, **STRONG)
    assert len(buys(d)) == 2, d.reasons()
    price(d, 1.01)
    assert d.held(), d.reasons()
    price(d, 0.999)
    assert not d.held() and any("Back to the first entry" in m for m in d.reasons()), d.reasons()


@pytest.mark.parametrize("case", ["weak", "small_gain", "big_run", "off", "budget", "careful", "kept", "paused"])
def test_does_not_buy_more(held, monkeypatch, case):
    d = held(**({"copy_manage": False} if case == "off" else {}))
    if case == "budget":
        d.eng.save_cfg(d.uid, {"budget_sol": 0.06})
    if case == "careful":
        monkeypatch.setattr(copycheck, "check", lambda *a, **k: {"verdict": "careful", "text": "careful", "size_x": .5})
    if case == "paused":
        with d.store.lock:
            d.store.db.execute("UPDATE agent_cfg SET paused_at=? WHERE user_id=?", (time.time(), d.uid))
            d.store.db.commit()
    if case == "kept":
        price(d, 1.145, **STRONG)
        bot_sells(d)
    for x in (1.1, 1.11) if case == "small_gain" else (1.5, 1.51) if case == "big_run" else (1.2, 1.21):
        price(d, x, **(WEAK if case == "weak" else STRONG))
    assert len(buys(d)) == 1, d.reasons()


def test_stop_loss_still_works_on_a_kept_coin(held):
    d = held()
    price(d, 1.145, **STRONG)
    bot_sells(d)
    price(d, 0.5)
    assert not d.held(), d.reasons()


def test_the_phone_keeps_the_same_settings_as_the_server():
    js = open(os.path.join(os.path.dirname(__file__), "..", "web", "agent.js"), encoding="utf-8").read()
    keys = {n: json.loads(re.search(rf"var {n} = (\[.*?\]);", js).group(1)) for n in ("COPY_KEYS", "KEEP_KEYS")}
    assert set(keys["COPY_KEYS"]) == set(agent.COPY_KEYS) and set(keys["KEEP_KEYS"]) == {"budget_sol", *agent.KEEP_ON_PRESET}


def test_only_four_presets_are_offered_and_the_engine_has_them():
    js = open(os.path.join(os.path.dirname(__file__), "..", "web", "agent.js"), encoding="utf-8").read()
    shown = json.loads(re.search(r"var SHOWN_PRESETS = (\[.*?\]);", js).group(1))
    assert shown == ["arena1", "orderflow", "gmgn", "copylab"] and set(shown) <= set(agent.PRESETS)
    assert {"balanced", "scalper", "quality"} <= set(agent.PRESETS)      # hidden, but Lab "Copy to Agent" still uses them


def test_budget_starts_at_one_sol_and_a_later_choice_stays(both):  # noqa: F811
    assert all(agent.default_cfg(p)["budget_sol"] == 1.0 for p in agent.PRESETS)
    d = both()
    with d.store.lock:                                       # an owner who saved 5 SOL before this update
        cfg = {**d.eng.cfg(d.uid)[0], "budget_sol": 5.0}
        d.store.db.execute("UPDATE agent_cfg SET cfg=? WHERE user_id=?", (json.dumps(cfg), d.uid))
        d.store.db.execute("DELETE FROM agent_migr WHERE user_id=? AND name='budget_1'", (d.uid,))
        d.store.db.commit()
    assert d.eng.cfg(d.uid)[0]["budget_sol"] == 1.0
    d.eng.save_cfg(d.uid, {"budget_sol": 2})
    assert d.eng.cfg(d.uid)[0]["budget_sol"] == 2 and d.eng.save_cfg(d.uid, {"preset": "orderflow"})["budget_sol"] == 2
