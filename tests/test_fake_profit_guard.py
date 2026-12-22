"""A wrong price must never become paper profit (owner's desk booked +1091 SOL on a 0.1 SOL trade). No network."""
import asyncio
import sqlite3
import time

import pytest

from app import main
from app.store import Store, TradeError
from tests.test_mirror_arena import MINT, event, run, setup, tok


def bought(**buy):
    st, f, eng, arena = setup()
    f.tokens[MINT] = {**tok(MINT), **buy}
    run(eng)
    event(arena, "buy")
    run(eng)
    assert st.position(1, MINT)
    return st, f, eng, arena


def times(t, x, **kw):
    t.update(price_sol=t["price_sol"] * x, price_usd=t["price_usd"] * x, price_ts=time.time(), **kw)


def test_copied_sell_waits_while_the_price_is_marked_wrong_then_sells():
    st, f, eng, arena = bought()
    bal = st.user(1)["balance_sol"]
    times(f.tokens[MINT], 11000, suspect=True, suspect_why="price jumped", liq_usd=None)
    event(arena, "sell", reason="tp")
    run(eng)
    assert st.position(1, MINT) and st.user(1)["balance_sol"] == bal
    times(f.tokens[MINT], 1.02 / 11000, suspect=False, liq_usd=30000)
    asyncio.run(eng.tick_user(1))
    assert st.position(1, MINT) is None                       # the bot's sell was not forgotten
    assert abs(st.realized(1)) < 0.05


@pytest.mark.parametrize("quote", [{"suspect": True}, {"liq_usd": None}, {"mc_usd": None}, {"mc_usd": 60000}])
def test_no_sell_books_an_unproven_50x(quote):
    st, f, eng, _ = bought()
    t = f.tokens[MINT]
    times(t, 11000, **{"mc_usd": 60000 * 11000, "liq_usd": 1e9, **quote})
    with pytest.raises(TradeError, match="price looks wrong"):
        st.sell(1, t, 100, 100, 150.0)
    assert st.position(1, MINT)


def test_a_real_big_winner_can_still_be_sold():
    st, f, eng, _ = bought()
    t = f.tokens[MINT]
    times(t, 60, mc_usd=60000 * 60, liq_usd=400000)
    assert st.sell(1, t, 100, 100, 150.0)["pnl_sol"] > 1


def test_a_losing_or_normal_sell_is_never_blocked():
    for x, sus in ((0.5, True), (2.0, True), (4.0, False)):
        st, f, eng, _ = bought()
        times(f.tokens[MINT], x, suspect=sus)
        assert st.sell(1, f.tokens[MINT], 100, 100, 150.0)["pnl_sol"] is not None


def test_buy_is_refused_when_price_and_market_cap_cannot_both_be_true():
    st = setup()[0]
    t = tok(MINT)
    t.update(price_sol=t["price_sol"] / 1e6, price_usd=t["price_usd"] / 1e6)     # unit error: implied supply 1e15
    with pytest.raises(TradeError, match="price looks wrong"):
        st.buy(1, t, 0.1, 10, 150.0)


def test_agent_gives_the_money_back_when_the_buy_price_itself_was_wrong():
    st, f, eng, _ = bought(mc_usd=None)
    cost = st.position(1, MINT)["cost_sol"]
    bal = st.user(1)["balance_sol"]
    times(f.tokens[MINT], 1e6, mc_usd=6e10 / 1e6, liq_usd=30000)
    asyncio.run(eng.tick_user(1))
    assert st.position(1, MINT)
    eng._badpx[(1, MINT)] -= 601
    asyncio.run(eng.tick_user(1))
    assert st.position(1, MINT) is None
    assert abs(st.user(1)["balance_sol"] - bal - cost) < 1e-9 and st.realized(1) == 0


def fake_history(path):
    st = Store(path)
    st.user(1)
    ins = ("INSERT INTO trades(user_id,mint,symbol,side,sol,tokens,price_sol,price_usd,pnl_sol,ts,source,reason,suspect) "
           "VALUES(1,?,?,'sell',?,1,1,1,?,?,'agent','mirror',?)")
    st.db.execute(ins, ("A", "FAKE", 1091.6, 1091.5, 1.0, 0))
    st.db.execute(ins, ("B", "GOOD", 0.3, 0.2, 2.0, 0))
    st.db.execute(ins, ("C", "LOSS", 0.05, -0.05, 3.0, 1))
    st.db.execute("UPDATE users SET balance_sol=1092.277 WHERE id=1")
    st.db.execute("DROP TABLE IF EXISTS trades_voided")          # a desk from before this fix
    st.db.commit()
    st.db.close()


def test_old_fake_profit_is_removed_once_and_kept_in_a_backup(tmp_path):
    p = str(tmp_path / "p.db")
    fake_history(p)
    st = Store(p)
    assert abs(st.realized(1) - 0.15) < 1e-9
    assert abs(st.user(1)["balance_sol"] - 0.777) < 1e-6
    assert st.sell_counts(1) == {"closed": 2, "wins": 1, "losses": 1}
    assert [(r["symbol"], r["pnl_sol"]) for r in st.db.execute("SELECT * FROM trades_voided")] == [("FAKE", 1091.5)]
    assert st.voided == [(1, "FAKE", 1091.5)]
    st.db.close()
    again = Store(p)
    assert again.voided == [] and abs(again.user(1)["balance_sol"] - 0.777) < 1e-6


def test_owner_is_told_in_the_agent_log(tmp_path):
    from app.agent import AgentEngine
    from tests.test_mirror_arena import Feed
    p = str(tmp_path / "p.db")
    fake_history(p)
    eng = AgentEngine(Store(p), Feed())
    assert any("FAKE" in r["msg"] and "1091.5" in r["msg"] for r in eng.logs(1))


def test_open_trade_with_a_wrong_price_does_not_inflate_equity(monkeypatch):
    st, f, eng, _ = bought()
    times(f.tokens[MINT], 11000, suspect=True)

    async def prices(mints):
        return {m: f.tokens[m]["price_usd"] for m in mints}
    f.prices = prices
    monkeypatch.setattr(main, "store", st)
    monkeypatch.setattr(main, "feed", f)
    d = asyncio.run(main.portfolio_data(1))
    assert d["equity_sol"] < 11 and d["positions"][0]["pnl_sol"] is None
    assert eng.view(1)["stats"]["pnl_sol"] < 1
