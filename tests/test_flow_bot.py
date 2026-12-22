"""Flow, the orderflow expert in Chat: reads the real footprint, calls BUY / SELL / WAIT, votes in owner-asked debates."""
import asyncio
import os
import tempfile
import time

from app import deskroom as dr
from tests.test_deskroom import NOW, F, tok
from tests.test_orderflow_hold import BUY, SELL, fp


def test_flow_read_calls_and_votes_from_the_footprint():
    line, vote = dr.flow_read(fp(BUY), "ABC", NOW)
    assert "BUY" in line and "delta" in line and vote is True
    line, vote = dr.flow_read(fp(SELL), "ABC", NOW)
    assert "SELL" in line and vote is False
    line, vote = dr.flow_read(None, "ABC", NOW)
    assert "no fresh swaps" in line.lower() and vote is False


def test_flow_votes_inside_the_debate():
    lines = dr.signal_thread(tok(whale_sol=8.0), ["new", "whale"], NOW, flow=dr.flow_read(fp(SELL), "ABC", NOW))
    who = [w for w, _ in lines]
    assert "flow" in who and all(a != b for a, b in zip(who, who[1:]))
    assert "4-1" in lines[-1][1] and "SELL" in lines[-1][1] and not dr.says_buy(lines)      # 4 buys, but the tape says sell


def test_chat_flow_and_debate_read_the_tape():
    from app.agent import AgentEngine
    from app.chat import DeskChat, PERSONAS
    from app.store import Store
    assert PERSONAS["flow"]["role"] == "Orderflow"

    async def run():
        with tempfile.TemporaryDirectory() as d:
            st, f = Store(os.path.join(d, "t.db")), F()
            st.user(1)
            eng = AgentEngine(st, f)

            async def src(mint, tf, bars):
                return fp(BUY)
            eng.orderflow_fp = src
            ch = DeskChat(st, f, eng)
            f.tokens["M1"] = tok(whale_sol=9.0)
            for q in ("flow $ABC", "orderflow abc", "footprint $ABC"):
                r = await ch.ask(1, q)
                assert len(r) == 1 and r[0]["who"] == "flow" and "BUY" in r[0]["text"], (q, r)
            r = await ch.ask(1, "is $ABC safe?")
            assert any(m["who"] == "flow" for m in r) and r[-1]["who"] == "ori"
            st.db.close()
    asyncio.run(run())


def _desk(d, src):
    from app.agent import AgentEngine
    from app.chat import DeskChat
    from app.store import Store
    st, f = Store(os.path.join(d, "t.db")), F()
    st.user(1)
    eng = AgentEngine(st, f)
    eng.orderflow_fp = src
    f.tokens["M1"] = tok(whale_sol=9.0, whale_last_ts=time.time(), created_ms=(time.time() - 120) * 1000)
    return st, f, DeskChat(st, f, eng)


def test_flow_votes_in_automatic_posts():
    calls = []

    def post(bars, spare=None, fail=False):
        async def src(mint, tf, n, net=True):
            calls.append(net)
            if fail:
                raise OSError("down")
            return fp(bars) if bars and net else None

        class Limit:
            def background_ok(self, n):
                return spare
        with tempfile.TemporaryDirectory() as d:
            st, f, ch = _desk(d, src)
            if spare is not None:
                f.gt_limit = Limit()
            asyncio.run(ch._tick_feed())
            out = {m["who"]: m["text"] for m in ch.messages(1)}
            st.db.close()
        return out
    out = post(BUY)
    assert "BUY" in out["flow"] and "Order flow says BUY too" in out["ori"], out
    out = post(SELL)
    assert "SELL" in out["flow"] and "order flow says SELL" in out["ori"] and out["ori"].endswith("SKIP."), out
    for kw in (dict(bars=None), dict(bars=BUY, fail=True), dict(bars=BUY, spare=False)):     # not read: the post still comes, no Flow vote
        out = post(**kw)
        assert "flow" not in out and "ori" in out, (kw, out)
    assert calls == [True, True, True, True, False]            # no spare budget: live swaps only, no request


def test_live_swaps_only_makes_no_request():
    from app.coin import CoinData
    c = CoinData.__new__(CoinData)
    now = time.time()
    c._tape = {"A": {i: {"ts": now - 1, "side": "buy", "usd": 50, "mc": 9000, "tx": str(i), "wallet": "w"} for i in range(14)}}

    async def boom(mint):
        raise AssertionError("asked the network")
    c.trades = boom
    assert asyncio.run(c.orderflow_fp("A", "1", 3, net=False))["price"] == 9000
    assert asyncio.run(c.orderflow_fp("B", "1", 3, net=False)) is None
