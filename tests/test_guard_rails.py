"""Guard rails from the lab record: no buying 100%+ 5m pumps or pools under $10k (scaled with SOL), alerts exempt."""
import os, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app.agent import default_cfg, evaluate, scaled_cfg, ALERT_RELAX
from app import labsim


def tok(**k):
    t = {"mint": "X", "mc_usd": 30000, "liq_usd": 25000, "holders": 300, "top10": 20, "dev_pct": 2, "twitter": "x",
         "vol_m5": 9000, "buys_m5": 80, "sells_m5": 30, "chg_m5": 20, "created_ms": time.time() * 1000 - 1800_000}
    t.update(k); return t


def reasons(t, c):
    return evaluate(t, c)["fails"]


def test_agent_blocks_pump_chasing_and_thin_pools_by_default():
    c = {**default_cfg("aggressive"), "chg_m5_max": 1000}
    assert "chasing a pump" in reasons(tok(chg_m5=140), c)
    assert "liquidity under the floor" in reasons(tok(liq_usd=8000), c)
    assert not {"chasing a pump", "liquidity under the floor"} & set(reasons(tok(), c))
    off = {**c, "max_pump_m5": 0, "liq_floor": 0}                        # 0 switches each rail off
    assert not {"chasing a pump", "liquidity under the floor"} & set(reasons(tok(chg_m5=140, liq_usd=8000), off))


def test_floor_follows_sol_price_and_alerts_are_exempt():
    c = default_cfg("balanced")
    assert scaled_cfg(c, 62)["liq_floor"] < 10000                        # cheap SOL: smaller USD pools are the same size
    t = tok(liq_usd=3000, chg_m5=150)
    assert not {"chasing a pump", "liquidity under the floor"} & set(reasons(t, {**c, **ALERT_RELAX}))


def test_lab_traders_use_only_their_own_settings():
    """Owner choice: the guard rails are Agent-only; lab bots (e.g. #11, liq>=6k) trade on their own evolved settings."""
    import inspect
    src = inspect.getsource(labsim.entry_check)
    assert not hasattr(labsim, "PUMP_CHASE_MAX") and not hasattr(labsim, "LIQ_FLOOR") and "chasing a 100%" not in src
