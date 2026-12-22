"""🦺 Paper buy with take profit / stop loss, 📉 trailing stop, order list and cancel, 🎓 migrated list. No network."""
import asyncio
import os
import tempfile
import time

from app import brackets as bk
from app.agent import AgentEngine
from app.chat import DeskChat
from app.store import Store
from tests.test_deskroom import F, tok

LINE = "Buy $ABC on SOL with 0.1 SOL: sell 50% at +100%, sell remaining at +300%, stop-loss all at -65%"


def test_the_line_is_read_right():
    o = bk.parse(LINE)
    assert o["sym"] == "ABC" and o["sol"] == .1 and o["levels"] == [{"at": -65, "sell": 100}, {"at": 100, "sell": 50}, {"at": 300, "sell": 100}]
    assert bk.parse("buy ABC with 1 SOL: sell all at -30%, trailing stop loss 20% from the peak")["levels"] == [{"at": -30, "sell": 100}, {"trail": 20, "sell": 100}]
    assert bk.parse("should I buy $ABC with 1 SOL") is None and bk.parse("buy $ABC") is None
    assert bk.bad([]) and bk.bad([{"at": -100, "sell": 100}]) and bk.bad([{"at": 50, "sell": 0}]) and not bk.bad(o["levels"])
    assert bk.parse_trail("Set a trailing stop loss on my ABC on SOL: sell all when it drops 30% from the peak") == {"sym": "ABC", "level": {"trail": 30, "sell": 100}}
    lv = o["levels"]
    assert bk.due(lv, 50) is None and bk.due(lv, 400)["at"] == 100 and bk.due(lv, -70)["at"] == -65
    assert bk.due([{"trail": 30, "sell": 100}], 200, 29) is None and bk.due([{"trail": 30, "sell": 100}], 200, 30)


def desk(d):
    st, f = Store(os.path.join(d, "t.db")), F()
    st.user(1)
    f.sol_usd = 100.0
    f.tokens["M1"] = tok(mc_usd=50000, price_usd=0.00005, price_sol=5e-7, liq_usd=200000)

    async def quote(mint, max_age=5.0):
        return f.tokens.get(mint)
    f.quote = quote
    ch = DeskChat(st, f, AgentEngine(st, f))
    ch.brackets = bk.Brackets(st, f, ch)

    def price(x):
        f.tokens["M1"].update(price_sol=5e-7 * x, price_usd=0.00005 * x, mc_usd=50000 * x)
    return st, f, ch, ch.brackets, price


def test_paper_buy_then_sells_at_each_level():
    async def run(d):
        st, f, ch, br, price = desk(d)
        assert "Nothing was bought. Add your levels" in (await ch.ask(1, "buy $ABC with 0.1 SOL"))[0]["text"] and not st.positions(1)
        r = (await ch.ask(1, LINE))[0]["text"]
        assert "PAPER buy: $ABC" in r and "take profit +100% sells 50%" in r and st.position(1, "M1")
        assert "already hold" in (await ch.ask(1, LINE))[0]["text"]
        assert "$ABC: stop loss -65% sells all" in (await ch.ask(1, "Show my open orders"))[0]["text"]
        n = st.position(1, "M1")["tokens"]
        price(1.5)
        await br.tick()
        assert st.position(1, "M1")["tokens"] == n
        price(2.2)
        await br.tick()
        await br.tick()
        assert abs(st.position(1, "M1")["tokens"] - n / 2) < 1 and len(br.list(1)[0]["levels"]) == 2      # the +100% level runs once
        price(4.2)
        await br.tick()
        assert st.position(1, "M1") is None and br.list(1) == []
        assert any("Take profit +300% reached" in m["text"] for m in ch.messages(1))
        price(1)
        await ch.ask(1, LINE)
        price(.3)
        await br.tick()
        assert st.position(1, "M1") is None and st.trades(1)[0]["reason"] == "Stop loss -65%"
        price(1)
        await ch.ask(1, LINE)
        assert "no stop loss" in (await ch.ask(1, "cancel order $ABC"))[0]["text"] and br.list(1) == [] and st.position(1, "M1")
        assert "Solana coins only" in (await ch.ask(1, LINE.replace("on SOL", "on BSC")))[0]["text"]
        st.db.close()
    with tempfile.TemporaryDirectory() as d:
        asyncio.run(run(d))


def test_trailing_stop_follows_the_peak_and_leaves_the_agent_alone():
    async def run(d):
        st, f, ch, br, price = desk(d)
        q = "Set a trailing stop loss on my $ABC on SOL: sell all when it drops 30% from the peak"
        assert "do not hold" in (await ch.ask(1, q))[0]["text"]
        st.buy(1, f.tokens["M1"], 0.1, 50, 100.0, source="agent")
        assert "Your Agent bought this coin" in (await ch.ask(1, q))[0]["text"] and br.list(1) == []
        st.sell(1, f.tokens["M1"], 100, 50, 100.0)
        st.buy(1, f.tokens["M1"], 0.1, 50, 100.0)
        assert "30% under the peak sells all" in (await ch.ask(1, q))[0]["text"]
        for x in (1, 3, 2.2):
            price(x)
            await br.tick()
            assert st.position(1, "M1")                                                  # 2.2 is 27% under the peak of 3
        price(2.0)
        await br.tick()
        assert st.position(1, "M1") is None and st.trades(1)[0]["pnl_sol"] > 0
        st.buy(1, f.tokens["M1"], 0.1, 50, 100.0)
        await ch.ask(1, q)
        st.sell(1, f.tokens["M1"], 100, 50, 100.0)                                       # sold by hand, then bought again: the old order is gone
        st.buy(1, f.tokens["M1"], 0.1, 50, 100.0)
        price(.1)
        await br.tick()
        assert st.position(1, "M1") and br.list(1) == []
        st.db.close()
    with tempfile.TemporaryDirectory() as d:
        asyncio.run(run(d))


def test_a_stop_in_a_thin_pool_is_sold_after_a_few_tries():
    async def run(d):
        st, f, ch, br, price = desk(d)
        await ch.ask(1, LINE.replace("0.1 SOL", "5 SOL"))
        price(.3)
        f.tokens["M1"]["liq_usd"] = 300
        await br.tick()
        assert st.position(1, "M1") and any("paper sell failed" in m["text"] for m in ch.messages(1))
        await br.tick()
        await br.tick()
        assert st.position(1, "M1") is None
        st.db.close()
    with tempfile.TemporaryDirectory() as d:
        asyncio.run(run(d))


def test_migrated_list():
    async def run(d):
        st, f, ch, _, _ = desk(d)
        q = "Show tokens that have just migrated to a DEX on SOL"
        f.lists = {"migrated": ["M1", "M2"]}
        f.tokens["M1"].update(complete=True, migrated_ms=(time.time() - 600) * 1000, holders=80, vol_h1=3000)
        f.tokens["M2"] = tok(mint="M2", symbol="PAIR")
        r = (await ch.ask(1, q))[0]
        assert r["who"] == "flow" and "Newest of 1 migrated coins: $ABC 10m ago, $50.0K cap, $200.0K liquidity, $3.0K volume 1h, 80 holders" in r["text"], r["text"]
        assert "Solana only" in (await ch.ask(1, "Show FourMeme tokens that have just migrated to a DEX on BSC"))[0]["text"]
        st.db.close()
    with tempfile.TemporaryDirectory() as d:
        asyncio.run(run(d))
