"""🔔 Agent auto-buy on BUY NOW (paper): a watched coin is bought once, with the preset size, the first time the
Trade screen's orderflow call says BUY NOW and the rug checks pass; then normal exits manage it. Local only."""
import asyncio
import os
import sys
import time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
sys.path.insert(0, os.path.dirname(__file__))

from app import orderflow
from test_mirror_arena import setup, tok

M = "BuyNowMint111111111111111111111111111111pump"


def engine(call="wait", **cfg):
    st, f, eng, arena = setup()
    f.tokens[M] = dict(tok(M), created_ms=(time.time() - 600) * 1000)
    eng.save_cfg(1, {"budget_sol": 5.0, "max_open": 3, "rug_filter": False, "sources": ["new"], **cfg})
    eng.set_running(1, True)
    seen = {"tf": []}

    async def fp(mint, tf, bars):
        seen["tf"].append(tf)
        return {"bars": [1]}
    eng.orderflow_fp = fp
    state = {"call": call}
    orig = orderflow.now_call
    orderflow.now_call = lambda fp_, cfg_: {"action": state["call"], "why": "aggressive buying" if state["call"] == "buy" else "quiet"}
    return st, f, eng, state, seen, orig


def tick(eng):
    asyncio.run(eng._buynow(1, eng.cfg(1)[0], time.time() + 3600 * 0))


def test_buys_once_on_buy_now_and_stops_watching():
    st, f, eng, state, seen, orig = engine()
    try:
        eng.buynow_watch(1, M, True)
        tick(eng)
        assert st.position(1, M) is None and eng.buynow_view(1)[0]["call"] == "wait"
        assert seen["tf"] == ["1"]                                  # 10-minute-old coin: 1m footprint
        state["call"] = "buy"
        eng._bn[1][M]["last"] = 0                                   # skip the 10 s throttle
        tick(eng)
        p = st.position(1, M)
        assert p is not None and abs(p["cost_sol"] - eng.cfg(1)[0]["size"]) < 0.05, eng.logs(1)
        assert eng._src_of(1, M) == "buynow" and eng.buynow_view(1) == []
        assert any("BUY NOW" in str(x) for x in eng.logs(1))
        assert M in eng._apos(1)                                    # normal exits manage it
    finally:
        orderflow.now_call = orig


def test_rug_badge_and_max_open_block_the_buy():
    st, f, eng, state, seen, orig = engine(call="buy", max_open=1)
    try:
        from app import rugrisk
        real = rugrisk.assess_tok
        rugrisk.assess_tok = lambda t, now=None: {"level": "rug", "reasons": [], "score": 99}
        try:
            eng.buynow_watch(1, M, True)
            tick(eng)
            assert st.position(1, M) is None and eng.buynow_view(1)[0]["call"] == "blocked"
        finally:
            rugrisk.assess_tok = real
        eng._apos(1)                                                # max open reached by another position
        with st.lock:
            st.db.execute("INSERT OR REPLACE INTO agent_pos(user_id, mint, entry_usd, peak_usd, tp1_done, opened_at) VALUES(1,'X',1,1,0,?)", (time.time(),))
            st.db.commit()
        eng._bn[1][M]["last"] = 0
        tick(eng)
        assert st.position(1, M) is None and "max open" in eng.buynow_view(1)[0]["why"]
    finally:
        orderflow.now_call = orig


def test_watch_expires_and_can_be_stopped():
    st, f, eng, state, seen, orig = engine()
    try:
        eng.buynow_watch(1, M, True)
        assert [x["mint"] for x in eng.buynow_view(1)] == [M] and M in eng.scanned_mints()
        eng.buynow_watch(1, M, False)
        assert eng.buynow_view(1) == []
        eng.buynow_watch(1, M, True)
        eng._bn[1][M]["added"] -= eng.BN_WATCH_S + 1
        assert eng.buynow_view(1) == []
    finally:
        orderflow.now_call = orig


def test_view_carries_the_watch_list():
    st, f, eng, state, seen, orig = engine()
    try:
        eng.buynow_watch(1, M, True)
        assert eng.view(1)["buynow"][0]["mint"] == M
    finally:
        orderflow.now_call = orig
