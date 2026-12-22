"""The desk never pays paper SOL for a coin whose pool is drained. No network."""
import time

import pytest

from app import labsim
from app.pricing import pool_empty
from app.store import Store, TradeError
from tools import desk_check

M = "M" * 40


def tok(liq=24000, x=1.0, **kw):
    return {"mint": M, "symbol": "X", "price_usd": 1e-4 * x, "price_sol": 1e-4 * x / 150, "mc_usd": 1e5 * x, "liq_usd": liq,
            "dex": "pumpswap", "complete": True, "price_ts": time.time(), **kw}


@pytest.fixture
def st(tmp_path):
    s = Store(str(tmp_path / "p.db"))
    s.buy(1, tok(), 0.1, 20, 150)
    return s


@pytest.mark.parametrize("bad", [tok(0, 2.5), tok(20, 2.5), tok(24000, 2.5, dead_pool=True)])
def test_no_sale_into_an_empty_pool_and_a_write_off_pays_nothing(st, bad):
    before = st.user(1)["balance_sol"]
    with pytest.raises(TradeError, match="pool is empty") as e:
        st.sell(1, bad, 100, 20, 150)
    assert e.value.impact_pct == 100 and st.position(1, M) and st.user(1)["balance_sol"] == before
    r = st.write_off(1, bad, 150)
    assert r["sol"] == 0 and r["pnl_sol"] < 0 and st.user(1)["balance_sol"] == before


def test_no_forced_payout_and_no_buy(st):
    assert st.sell(1, tok(0, 2.5), 50, 20, 150, force=True)["sol"] == 0
    with pytest.raises(TradeError, match="Nothing was bought"):
        st.buy(1, tok(0), 0.1, 20, 150)


def test_normal_unknown_and_launch_curve_sales_still_work(st):
    assert st.sell(1, tok(24000, 2.5), 20, 20, 150)["pnl_sol"] > 0
    assert st.sell(1, tok(None, 2.5), 20, 20, 150)["pnl_sol"] > 0
    curve = tok(0, 2.5, dex="pumpfun", complete=False, dead_pool=True)
    assert not pool_empty(curve) and st.sell(1, curve, 100, 20, 150)["pnl_sol"] > 0


def test_the_lab_uses_the_same_rule():
    c = labsim.make_candidate(tok(20), time.time())
    assert c["dead"] and labsim.known_liq(c) == 0
    c = labsim.make_candidate(tok(20, dex="pumpfun", complete=False), time.time())
    assert not c["dead"] and labsim.known_liq(c) is None and labsim.known_liq(c, 9000) == 9000


def test_desk_check_finds_sales_made_without_a_pool(st):
    st.sell(1, tok(24000, 1.5), 50, 20, 150)
    st.sell(1, tok(None, 2.5), 100, 20, 150)
    out = desk_check.report(st.db, look=lambda m: {M: 0})
    assert "Pool was known: 1 sales" in out and "Doubtful (no pool seen): 1 sales" in out and "pool now $0" in out
