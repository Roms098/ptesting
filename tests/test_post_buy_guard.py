"""Copy-buy safety (paper): the entry gate skips unsafe coins, the post-buy guard sells a copied position at the first
sign of a rug (liquidity drain, vanished liquidity, fast dump), and normal coins are left alone. Local only, no network."""
import asyncio
import os
import sys
import time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
sys.path.insert(0, os.path.dirname(__file__))

from app.agent import AgentEngine, sanitize
from test_mirror_arena import event, setup, tok

M = "GuardMint11111111111111111111111111111pump"


def run(eng, cfg):
    asyncio.run(eng._mirror(1, cfg))


def mirrored(**tokkw):
    """Engine with a mirrored position already open and the agent running."""
    st, f, eng, arena = setup()
    f.tokens[M] = dict(tok(M), **tokkw)
    eng.save_cfg(1, {"mirror_arena": True, "max_open": 5, "budget_sol": 5.0, "verify_entry": False, "rug_filter": False})
    eng.set_running(1, True)
    cfg, _ = eng.cfg(1)
    run(eng, cfg)                                            # first look: cursor only
    event(arena, "buy", mint=M)
    run(eng, cfg)
    assert st.position(1, M) is not None, eng.logs(1)
    return st, f, eng, arena, cfg


def tick(eng, f, **kw):
    f.tokens[M].update(price_ts=time.time(), **kw)
    asyncio.run(eng.tick_user(1))


def test_settings_default_on_and_are_clamped():
    c = sanitize({})
    assert c["mirror_gate"] is True and c["post_guard"] is True
    assert c["mirror_min_liq"] == 8000 and c["pg_liq_drop_pct"] == 25 and c["pg_dump_pct"] == 25
    c = sanitize({"pg_liq_drop_pct": 1, "pg_dump_pct": 500, "mirror_liq_drop_pct": 0, "post_guard": 0})
    assert c["pg_liq_drop_pct"] == 5 and c["pg_dump_pct"] == 99 and c["mirror_liq_drop_pct"] == 1 and c["post_guard"] is False


def test_entry_gate_rules():
    cfg = sanitize({})
    g = AgentEngine._mirror_gate
    assert g(cfg, {"liq_usd": 30000}, None) is None
    assert "unknown" in g(cfg, {"liq_usd": None}, None)
    assert "under" in g(cfg, {"liq_usd": 3000}, None)
    assert "fell" in g(cfg, {"liq_usd": 14000}, 30000)
    assert g(cfg, {"liq_usd": 25000}, 30000) is None          # a small wobble is fine
    assert "wrong" in g(cfg, {"liq_usd": 30000, "suspect": True}, None)


def test_copy_buy_of_a_thin_or_unknown_pool_is_skipped_and_the_gate_can_be_switched_off():
    for kw in ({"liq_usd": 2000}, {"liq_usd": None}):
        st, f, eng, arena = setup()
        f.tokens[M] = dict(tok(M), **kw)
        eng.save_cfg(1, {"mirror_arena": True, "max_open": 5, "budget_sol": 5.0})
        cfg, _ = eng.cfg(1)
        run(eng, cfg)
        event(arena, "buy", mint=M)
        run(eng, cfg)
        assert st.position(1, M) is None
        assert any("safety gate" in str(x) for x in eng.logs(1))
        run(eng, dict(cfg, mirror_gate=False))
        event(arena, "buy", mint=M)
        run(eng, dict(cfg, mirror_gate=False))
        assert st.position(1, M) is not None


def test_liquidity_drain_after_the_buy_sells_everything_at_once():
    st, f, eng, arena, cfg = mirrored()
    tick(eng, f, liq_usd=29000)
    assert st.position(1, M) is not None                      # -3%: normal wobble
    tick(eng, f, liq_usd=18000)                               # -40% from the high since the buy
    assert st.position(1, M) is None
    assert any("RUG GUARD" in str(x) for x in eng.logs(1))


def test_liquidity_that_vanishes_for_three_ticks_sells():
    st, f, eng, arena, cfg = mirrored()
    for _ in range(2):
        tick(eng, f, liq_usd=None)
    assert st.position(1, M) is not None                      # two missing readings: not yet
    tick(eng, f, liq_usd=None)
    assert st.position(1, M) is None


def test_fast_price_dump_sells_but_a_slow_slide_does_not():
    st, f, eng, arena, cfg = mirrored()
    px = f.tokens[M]["price_usd"]
    tick(eng, f, price_usd=px * 0.6)                          # -40% inside the window
    assert st.position(1, M) is None
    st, f, eng, arena, cfg = mirrored()
    key = (1, M)
    eng._pg[key]["px"] = [(time.time() - 120, px * 1.5)]      # the high is 2 minutes old: outside the window
    tick(eng, f, price_usd=px)
    assert st.position(1, M) is not None


def test_guard_can_be_switched_off():
    st, f, eng, arena, cfg = mirrored()
    eng.save_cfg(1, {"post_guard": False})
    tick(eng, f, liq_usd=9000)
    assert not any("RUG GUARD" in str(x) for x in eng.logs(1))


def test_guard_ignores_positions_the_mirror_does_not_own():
    st, f, eng, arena = setup()
    f.tokens[M] = tok(M)
    eng.save_cfg(1, {"max_open": 5, "budget_sol": 5.0, "verify_entry": False, "rug_filter": False})
    eng.set_running(1, True)
    asyncio.run(eng.grok_buy(1, M, "manual"))
    assert eng._src_of(1, M) != "mirror"
    tick(eng, f, liq_usd=9000)
    assert not any("RUG GUARD" in str(x) for x in eng.logs(1))
