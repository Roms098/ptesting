"""Copied buys are investigated first: clean = full size, careful = smaller + money back early, bad = skipped. No network."""
import asyncio
import time

import pytest

from app import agent, copycheck
from app.agent import default_cfg, sanitize
from tests.test_mirror_arena import MINT, event, setup, tok


@pytest.fixture(autouse=True)
def offline(monkeypatch):
    async def inspect(self, mint, t=None, client=None, max_age=None):
        self.apply(t, INFO)
        return INFO
    INFO.clear()
    INFO.update(mint_auth=False, freeze_auth=False, top10=18, whale_pct=3, rugcheck="good", rc_score=1, lp_locked_pct=100)
    monkeypatch.setattr(agent.RugFilter, "inspect", inspect)


INFO: dict = {}
CLEAN = {"twitter": "https://x.com/mirrcoin", "dev_pct": 1, "holders": 300}


def copy(cfg=None, **t):
    st, f, eng, arena = setup()
    f.tokens[MINT] = {**tok(MINT), **CLEAN, **t}
    c = {**eng.cfg(1)[0], "mirror_arena": True, "size": 0.2, "budget_sol": 5.0, **(cfg or {})}
    asyncio.run(eng._mirror(1, c))
    event(arena, "buy")
    asyncio.run(eng._mirror(1, c))
    return st, f, eng, st.position(1, MINT)


def log(eng):
    return " | ".join(r["msg"] for r in eng.logs(1))


@pytest.mark.parametrize("t,why", [({"chg_m5": 140}, "up 140% in 5 min"), ({"liq_usd": 3000}, "liquidity"),
                                   ({"suspect": True}, "price"), ({"buys_m5": 10, "sells_m5": 40, "chg_m5": -20}, "sell")])
def test_bad_coin_is_not_copied_and_the_log_says_why(t, why):
    st, f, eng, pos = copy(**t)
    assert pos is None and why in log(eng)


def test_clean_coin_is_bought_and_the_log_shows_the_check():
    st, f, eng, pos = copy()
    assert abs(pos["cost_sol"] - 0.1005) < 1e-6 and "checked: clean" in log(eng)


def test_holder_data_found_by_the_check_now_counts():
    INFO.update(top10=70, whale_pct=30)          # used to arrive after the risk was already rated, so it changed nothing
    st, f, eng, pos = copy()
    assert pos["cost_sol"] < 0.06 and "careful" in log(eng)


def test_rugcheck_flags_alone_never_block_a_copy():
    INFO.update(rugcheck="danger", rc_score=90, rc_flags=[{"level": "danger", "name": "x"}, {"level": "danger", "name": "y"}])
    assert copy()[3] is not None


def test_missing_data_never_blocks_a_copy():
    INFO.clear()
    assert copy(liq_usd=None, buys_m5=None, sells_m5=None, chg_m5=None, twitter=None, dev_pct=None, holders=None)[3] is not None


def test_check_can_be_switched_off():
    assert copy({"copy_check": False}, chg_m5=140)[3] is not None


def test_split_opens_twice_as_many_trades_at_half_the_size():
    st, f, eng, arena = setup()
    c = {**eng.cfg(1)[0], "mirror_arena": True, "size": 0.2, "budget_sol": 5.0, "max_open": 2}
    asyncio.run(eng._mirror(1, c))
    for i in range(6):
        m = f"Mint{i}" + "1" * 38
        f.tokens[m] = {**tok(m), **CLEAN}
        event(arena, "buy", mint=m)
    asyncio.run(eng._mirror(1, c))
    ps = st.positions(1)
    assert len(ps) == 4 and sum(p["cost_sol"] for p in ps) < 0.41
    assert eng.slots({**c, "copy_split": 1}) == 2 and eng.slots({**c, "mirror_arena": False}) == 2


def test_split_never_makes_a_trade_so_small_that_fees_eat_it():
    assert abs(copy({"size": 0.04})[3]["cost_sol"] - 0.0305) < 1e-6
    assert abs(copy({"size": 0.02})[3]["cost_sol"] - 0.0205) < 1e-6


def test_open_count_on_the_agent_tab_uses_the_real_limit():
    st, f, eng, _ = setup()
    eng.save_cfg(1, {"mirror_arena": True, "max_open": 3})
    assert eng.view(1)["stats"]["max_open"] == 6


def test_settings():
    d = default_cfg("balanced")
    assert d["copy_check"] and d["copy_smart_tp"] and d["copy_split"] == 2
    s = sanitize({"copy_check": 0, "copy_smart_tp": 0, "copy_split": 9})
    assert s["copy_check"] is False and s["copy_smart_tp"] is False and s["copy_split"] == 4


LADDER = {"tp_ladder": [[30, 40], [60, 30], [100, 30]], "ladder_lock": True}


def sell_at(x, cfg=None, then=None, **t):
    st, f, eng, pos = copy({**LADDER, "max_open": 5, **(cfg or {})}, **t)
    eng.save_cfg(1, {k: v for k, v in (cfg or {}).items()})
    q = f.tokens[MINT]
    q.update(price_sol=q["price_sol"] * x, price_usd=q["price_usd"] * x, price_ts=time.time(), **(then or {}))
    q.pop("_rr", None)
    asyncio.run(eng.tick_user(1))
    return st, pos["cost_sol"]


def test_clean_coin_follows_your_take_profit_steps():
    st, cost = sell_at(1.45)
    assert abs(st.position(1, MINT)["cost_sol"] / cost - 0.6) < 0.01


def test_careful_coin_gets_its_cost_back_at_the_first_take_profit():
    INFO.update(top10=70, whale_pct=30)
    st, cost = sell_at(1.45)
    got = [t for t in st.trades(1) if t["side"] == "sell"][0]["sol"]
    assert got >= cost                                         # a rug after this cannot lose money
    assert 0 < st.position(1, MINT)["cost_sol"] < cost * 0.35


def test_clean_coin_with_sellers_taking_over_also_gets_its_cost_back():
    st, cost = sell_at(1.45, then={"buys_m5": 20, "sells_m5": 30})
    assert [t for t in st.trades(1) if t["side"] == "sell"][0]["sol"] >= cost


def test_smart_take_profit_can_be_switched_off():
    INFO.update(top10=70, whale_pct=30)
    st, cost = sell_at(1.45, {"copy_smart_tp": False})
    assert abs(st.position(1, MINT)["cost_sol"] / cost - 0.6) < 0.01


def test_check_is_pure_and_names_its_reasons():
    r = copycheck.check({**tok(MINT), **CLEAN, "liq_usd": 7000}, time.time())
    assert r["verdict"] == "careful" and any("$7" in w for w in r["warn"])
