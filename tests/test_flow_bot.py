"""Flow, the orderflow expert in Chat: reads the real footprint, calls BUY / SELL / WAIT, votes in owner-asked debates."""
import asyncio
import os
import tempfile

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
