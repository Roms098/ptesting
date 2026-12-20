"""Drained-pool rug: a blocked sell exits at once, and the write-off books what a live account would get (nothing). Local only."""
import asyncio
import os
import sys
import time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
sys.path.insert(0, os.path.dirname(__file__))

from test_mirror_arena import MINT, setup, tok


def _hold(liq_after):
    st, f, eng, arena = setup()
    f.tokens[MINT] = tok(MINT)
    asyncio.run(eng.grok_buy(1, MINT, "test"))
    pos = st.position(1, MINT)
    assert pos and pos["cost_sol"] > 0
    f.tokens[MINT] = dict(tok(MINT), liq_usd=liq_after)      # the rug: same last price, but the pool is empty
    return st, f, eng, pos["cost_sol"]


def test_blocked_sell_on_a_drained_pool_is_only_a_hint_until_geckoterminal_agrees():
    st, f, eng, cost = _hold(liq_after=1.0)                  # a sell into $1 of liquidity = ~100% impact
    assert asyncio.run(eng._sell(1, MINT, "MIRR", 100, "mirror", "Mirrored bot #11 sell", reason="mirror")) is False
    assert st.position(1, MINT) is not None                  # DexScreener alone never writes a position off
    assert (1, MINT) in eng._rug_hint
    a = {"entry_usd": 0.00006}
    now = time.time()
    f.gt_px = {MINT: {"price": 0.0000001, "reserve": 1.0, "ts": now, "stale": False}}
    assert eng._rug_confirmed((1, MINT), MINT, a, dict(f.tokens[MINT]), now) is True       # ONE GT reading is enough now


def test_without_the_hint_geckoterminal_still_needs_two_checks():
    st, f, eng, cost = _hold(liq_after=1.0)
    a, now = {"entry_usd": 0.00006}, time.time()
    f.gt_px = {MINT: {"price": 0.0000001, "reserve": 1.0, "ts": now, "stale": False}}
    assert eng._rug_confirmed((1, MINT), MINT, a, dict(f.tokens[MINT], dead_pool=True), now) is False


def test_the_rug_write_off_after_a_hint_books_the_loss_not_a_profit():
    st, f, eng, cost = _hold(liq_after=1.0)
    asyncio.run(eng._sell(1, MINT, "MIRR", 100, "mirror", "x", reason="mirror"))
    bal = st.user(1)["balance_sol"]
    assert eng._rug(1, MINT, "MIRR", dict(f.tokens[MINT], liq_usd=None), "test", drained=True) is True
    t = [x for x in st.trades(1) if x["side"] == "sell"][0]
    assert t["sol"] == 0 and abs(t["pnl_sol"] + cost) < 1e-9 and abs(st.user(1)["balance_sol"] - bal) < 1e-9
    assert (1, MINT) not in eng._rug_hint and "rug" in [x["kind"] for x in eng.logs(1)]


def test_a_normal_slippage_failure_is_not_treated_as_a_rug():
    st, f, eng, cost = _hold(liq_after=400.0)                # thin, but over the drained line: only a modest impact
    f.tokens[MINT] = dict(f.tokens[MINT], liq_usd=400.0)
    ok = asyncio.run(eng._sell(1, MINT, "MIRR", 100, "mirror", "x", reason="mirror", slip=0.5))   # 0.5% tolerance: fails
    assert ok is False and st.position(1, MINT) is not None


def test_write_off_credits_nothing_when_the_pool_is_drained_even_with_a_stale_price():
    st, f, eng, cost = _hold(liq_after=30000.0)
    stale = dict(tok(MINT), liq_usd=None)                    # feed dropped the liquidity figure after the rug
    r = st.write_off(1, stale, 150.0, source="agent", drained=True)
    assert r["sol"] == 0 and r["pnl_sol"] < 0


def test_write_off_without_drain_evidence_still_credits_the_simulated_output():
    st, f, eng, cost = _hold(liq_after=30000.0)
    r = st.write_off(1, dict(tok(MINT)), 150.0, source="manual")     # healthy quote: unchanged behaviour
    assert r["sol"] > 0


def test_write_off_auto_detects_a_drained_pool_from_the_quote():
    st, f, eng, cost = _hold(liq_after=30000.0)
    r = st.write_off(1, dict(tok(MINT), liq_usd=50.0), 150.0, source="manual")
    assert r["sol"] == 0
