"""Win-rate shield (paper): take-profit ladder + ladder lock, rug guard on every trade, thin-liquidity entry filter and
the strong-coin runner hold. Local only, no network."""
import asyncio
import os
import sys
import time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
sys.path.insert(0, os.path.dirname(__file__))

from app import winrate as wr
from app.agent import evaluate, sanitize
from test_mirror_arena import event, setup, tok

M = "WinRateMint1111111111111111111111111111pump"
BASE = {"rug_autosell": False, "rug_ready": False, "flat_exit": False, "post_guard": False, "guard_all": False,
        "tp_again": False, "be_arm_pct": 0, "trail": 0, "copy_sell": False}


def opened(patch=None, **tokkw):
    """Engine holding M as the Agent's OWN position (opened through the mirror path, then marked as a scan buy)."""
    st, f, eng, arena = setup()
    f.tokens[M] = dict(tok(M), **tokkw)
    eng.save_cfg(1, {"mirror_arena": True, "max_open": 5, "budget_sol": 5.0, "verify_entry": False, "rug_filter": False,
                     "mirror_gate": False, **BASE, **(patch or {})})
    eng.set_running(1, True)
    cfg, _ = eng.cfg(1)
    asyncio.run(eng._mirror(1, cfg))                      # first look: cursor only
    event(arena, "buy", mint=M)
    asyncio.run(eng._mirror(1, cfg))
    assert st.position(1, M) is not None, eng.logs(1)
    with st.lock:
        st.db.execute("UPDATE agent_src SET src='new' WHERE user_id=1 AND mint=?", (M,))
        st.db.commit()
    return st, f, eng


def tick(eng, f, **kw):
    f.tokens[M].update(price_ts=time.time(), **kw)
    asyncio.run(eng.tick_user(1))


def entry_px(eng):
    return eng._apos(1)[M]["entry_usd"]


def set_px(eng, f, gain_pct):
    """Move the price to entry * (1 + gain%) on both the USD and SOL quote."""
    e = entry_px(eng)
    k = e and (1 + gain_pct / 100)
    base = tok(M)
    tick(eng, f, price_usd=e * (1 + gain_pct / 100),
         price_sol=base["price_sol"] * (e * (1 + gain_pct / 100)) / base["price_usd"])
    return k


# ---------------------------------------------------------------- ladder helpers
def test_parse_ladder_text_list_sorting_and_100pct_cap():
    assert wr.parse_ladder("40:25, 20:25 ,80:25") == [[20, 25], [40, 25], [80, 25]]
    assert wr.parse_ladder([[20, 60], [40, 60], [80, 10]]) == [[20, 60], [40, 40]]      # the bag is only 100%
    assert wr.parse_ladder("junk") == [] and wr.parse_ladder(None) == []
    assert wr.parse_ladder("0:10, 20:0, 30:50") == [[30, 50]]                             # out-of-range steps dropped
    assert len(wr.parse_ladder(", ".join(f"{g}:5" for g in range(10, 200, 10)))) == wr.LADDER_MAX_STEPS
    assert sanitize({"tp_ladder": "20:25, 40:25"})["tp_ladder"] == [[20, 25], [40, 25]]
    assert sanitize({})["tp_ladder"] == []                                                # default: TP1 / TP2 rules


def test_ladder_step_sells_share_of_original_bag_and_jumps():
    L = [[20, 25], [40, 25], [80, 25], [150, 25]]
    assert wr.ladder_step(L, 0, 10) is None
    j, pct, _ = wr.ladder_step(L, 0, 25)
    assert j == 1 and pct == 25                       # 25% of the full bag
    j, pct, _ = wr.ladder_step(L, 1, 45)
    assert j == 2 and abs(pct - 33.33) < 0.01         # 25 of the 75% left
    j, pct, label = wr.ladder_step(L, 1, 90)
    assert j == 3 and pct == round(50 / 75 * 100, 2) and "TP2-3" in label
    j, pct, _ = wr.ladder_step(L, 3, 200)
    assert j == 4 and pct == 100                      # last step closes it
    assert wr.ladder_step(L, 4, 999) is None
    assert wr.ladder_floor(L, 1) is None and wr.ladder_floor(L, 2) == 20 and wr.ladder_floor(L, 3) == 40


# ---------------------------------------------------------------- engine: ladder + lock
def test_engine_sells_in_ladder_steps_then_ladder_lock_sells_the_rest():
    st, f, eng = opened({"tp_ladder": "20:25, 40:25, 80:25, 150:25", "ladder_lock": True, "sl": 50})
    full = st.position(1, M)["tokens"]
    set_px(eng, f, 10)
    assert st.position(1, M)["tokens"] == full                        # below step 1
    set_px(eng, f, 30)
    left = st.position(1, M)["tokens"]
    assert abs(left / full - 0.75) < 0.01, eng.logs(1)                 # step 1: a quarter of the bag
    set_px(eng, f, 55)
    assert abs(st.position(1, M)["tokens"] / full - 0.5) < 0.01        # step 2
    assert eng._apos(1)[M]["tp_steps"] == 2
    set_px(eng, f, 30)
    assert st.position(1, M) is not None                              # above the lock (+20 net)
    set_px(eng, f, 12)
    assert st.position(1, M) is None                                  # fell back to step 1's level: rest sold
    assert any("Ladder lock" in str(x) for x in eng.logs(1))


def test_without_ladder_lock_the_rest_rides():
    st, f, eng = opened({"tp_ladder": "20:25, 40:25", "ladder_lock": False, "sl": 50})
    set_px(eng, f, 30)
    set_px(eng, f, 55)
    set_px(eng, f, 12)
    assert st.position(1, M) is not None


# ---------------------------------------------------------------- rug guard on every trade
def test_rug_guard_sells_own_positions_when_on():
    st, f, eng = opened({"guard_all": True})
    tick(eng, f, liq_usd=29500)
    assert st.position(1, M) is not None
    tick(eng, f, liq_usd=15000)                                       # -50% liquidity since the buy
    assert st.position(1, M) is None
    assert any("RUG GUARD" in str(x) for x in eng.logs(1))


def test_rug_guard_on_own_positions_leaves_price_dumps_to_the_stops():
    st, f, eng = opened({"guard_all": True, "sl": 50})
    px = f.tokens[M]["price_usd"]
    tick(eng, f, price_usd=px * 0.7, price_sol=f.tokens[M]["price_sol"] * 0.7)   # -30% fast, liquidity unchanged
    assert st.position(1, M) is not None, eng.logs(1)


def test_rug_guard_off_holds_own_positions():
    st, f, eng = opened({"guard_all": False})
    tick(eng, f, liq_usd=29500)
    tick(eng, f, liq_usd=15000)
    assert st.position(1, M) is not None


def test_guard_all_default_off():
    # owner asked (2026-12-22): "Rug guard on every trade" off by default
    assert sanitize({})["guard_all"] is False


def test_guard_all_switched_off_once_then_owner_choice_sticks():
    import json
    import os
    import tempfile
    from app.agent import AgentEngine
    from app.store import Store
    from tests.fakefeed import FakeFeed
    with tempfile.TemporaryDirectory() as d:
        st = Store(os.path.join(d, "t.db"))
        st.user(1)
        eng = AgentEngine(st, FakeFeed())
        eng.save_cfg(1, {"guard_all": True})
        with st.lock:                                   # an old desk: saved before this update, no switch-off done yet
            st.db.execute("DELETE FROM agent_migr")
            st.db.commit()
        assert eng.cfg(1)[0]["guard_all"] is False      # switched off once
        eng.save_cfg(1, {"guard_all": True})            # owner turns it back on
        assert eng.cfg(1)[0]["guard_all"] is True       # and it stays on
        st.db.close()


# ---------------------------------------------------------------- thin liquidity filter
def test_min_liq_mc_pct_rejects_thin_pools_and_is_off_by_default():
    t = {"mc_usd": 100000, "liq_usd": 4000, "price_usd": 1, "created_ms": (time.time() - 1200) * 1000}
    assert "thin liquidity" not in evaluate(t, sanitize({}))["fails"]
    r = evaluate(t, sanitize({"min_liq_mc_pct": 8}))
    assert "thin liquidity" in r["fails"] and not r["pass"]
    r = evaluate(dict(t, liq_usd=12000), sanitize({"min_liq_mc_pct": 8}))
    assert "thin liquidity" not in r["fails"]


# ---------------------------------------------------------------- strong-coin runner hold
def test_strength_needs_profit_clean_badge_and_four_signs():
    t = {"buys_m5": 40, "sells_m5": 20, "chg_h1": 30, "chg_m5": 4, "liq_usd": 40000, "price_usd": 1.0, "holders": 500}
    ok, signs = wr.strength(t, trending=True, has_socials=True, rug_level="ok", net=50, peak=1.05)
    assert ok and len(signs) >= 4
    assert not wr.strength(t, trending=True, has_socials=True, rug_level="risky", net=50, peak=1.0)[0]
    assert not wr.strength(t, trending=True, has_socials=True, rug_level="ok", net=10, peak=1.0)[0]
    weak = {"buys_m5": 5, "sells_m5": 20, "price_usd": 0.5}
    assert not wr.strength(weak, trending=False, has_socials=False, rug_level="ok", net=50, peak=1.0)[0]


def _age_position(eng, st, minutes):
    with st.lock:
        st.db.execute("UPDATE agent_pos SET opened_at=? WHERE user_id=1 AND mint=?", (time.time() - minutes * 60, M))
        st.db.commit()


def test_strong_coin_skips_max_hold_but_a_normal_one_times_out(monkeypatch):
    from app import rugrisk
    monkeypatch.setattr(rugrisk, "assess_tok", lambda t, now=None: {"level": "ok", "reasons": [], "score": 0})
    strong_tok = {"chg_h1": 40, "holders": 800, "liq_usd": 30000}
    for hold, expect_open in ((True, True), (False, False)):
        st, f, eng = opened({"hold_strong": hold, "max_hold_min": 1, "sl": 50, "tp1": 500, "tp2": 1000}, **strong_tok)
        f.lists["trending"] = [M]
        _age_position(eng, st, 10)
        set_px(eng, f, 60)
        assert (st.position(1, M) is not None) is expect_open, (hold, eng.logs(1))
        if hold:
            assert any("strong runner" in str(x) for x in eng.logs(1))


def test_strong_runner_still_uses_a_trailing_stop(monkeypatch):
    from app import rugrisk
    monkeypatch.setattr(rugrisk, "assess_tok", lambda t, now=None: {"level": "ok", "reasons": [], "score": 0})
    st, f, eng = opened({"hold_strong": True, "hold_trail_pct": 20, "max_hold_min": 1, "sl": 50, "tp1": 500, "tp2": 1000},
                        chg_h1=40, holders=800, liq_usd=30000)
    f.lists["trending"] = [M]
    set_px(eng, f, 80)
    assert st.position(1, M) is not None
    set_px(eng, f, 40)                                    # ~22% off the peak, still +40%
    assert st.position(1, M) is None


def test_strong_coin_keeps_a_runner_share_at_the_final_tp(monkeypatch):
    from app import rugrisk
    monkeypatch.setattr(rugrisk, "assess_tok", lambda t, now=None: {"level": "ok", "reasons": [], "score": 0})
    for hold in (True, False):
        st, f, eng = opened({"hold_strong": hold, "tp1": 30, "tp1_sell": 100, "tp2": 60, "sl": 50},
                            chg_h1=40, holders=800, liq_usd=30000)
        f.lists["trending"] = [M]
        full = st.position(1, M)["tokens"]
        set_px(eng, f, 45)
        if not hold:
            assert st.position(1, M) is None                         # TP1 sells it all
            continue
        assert abs(st.position(1, M)["tokens"] / full - 0.25) < 0.01, eng.logs(1)   # 25% rides
        assert any("runner" in str(x) for x in eng.logs(1))
        set_px(eng, f, 70)
        assert abs(st.position(1, M)["tokens"] / full - 0.25) < 0.01                # no second TP on the runner


def test_strong_coin_keeps_a_runner_on_the_last_ladder_step(monkeypatch):
    from app import rugrisk
    monkeypatch.setattr(rugrisk, "assess_tok", lambda t, now=None: {"level": "ok", "reasons": [], "score": 0})
    st, f, eng = opened({"hold_strong": True, "tp_ladder": "20:50, 40:50", "sl": 50}, chg_h1=40, holders=800, liq_usd=30000)
    f.lists["trending"] = [M]
    full = st.position(1, M)["tokens"]
    set_px(eng, f, 45)                                     # both steps at once would close it: a quarter rides
    assert abs(st.position(1, M)["tokens"] / full - 0.25) < 0.01, eng.logs(1)


def test_preset_switch_keeps_the_shield_settings():
    st, f, eng, arena = setup()
    eng.save_cfg(1, {"tp_ladder": "20:50, 40:50", "hold_strong": True, "guard_all": False})
    cfg = eng.save_cfg(1, {"preset": "aggressive"})
    assert cfg["tp_ladder"] == [[20, 50], [40, 50]] and cfg["hold_strong"] is True and cfg["guard_all"] is False
