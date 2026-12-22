"""💰 Smart Money Buy Signal: several tracked wallets buying one coin close together. No network."""
import asyncio
import os
import tempfile
import time

from app.agent import AgentEngine
from app.chat import DeskChat
from app.smart import SmartTracker, find_clusters
from app.store import Store
from tests.test_deskroom import F, tok

NOW = time.time()


def tr(w, m, ago, side="buy", sol=1.0, tokens=1e6):
    return {"wallet": w, "side": side, "mint": m, "ts": NOW - ago, "sol_amount": sol, "token_amount": tokens}


def test_group_needs_different_wallets_inside_the_window():
    rows = [tr("a", "X", 900), tr("a", "X", 800), tr("b", "Y", 9000), tr("a", "Y", 100),                      # same wallet twice, and too far apart
            tr("a", "Z", 900), tr("b", "Z", 600, sol=2), tr("c", "Z", 60, sol=9), tr("b", "Z", 30, "sell"), tr("q", "Z", 20, "sell")]
    got = find_clusters(rows, 2, 1800)
    assert [g["mint"] for g in got] == ["Z"] and got[0]["wallets"] == 3 and got[0]["sold"] == 1
    assert round(NOW - got[0]["ts"]) == 600 and got[0]["price_sol"] == 2e-6                                   # the buy that completed the group
    assert find_clusters([tr("a", "X", 10)], 1, 1800) == []                                                  # one wallet is never a group


def test_chat_line():
    async def run(d):
        st, f = Store(os.path.join(d, "t.db")), F()
        st.user(1)
        eng = AgentEngine(st, f)
        ch, s = DeskChat(st, f, eng), SmartTracker(st, f, eng)
        eng.smart_tracker, f.sol_usd = s, 100.0

        async def get(name, url, params=None):
            return [{"baseToken": {"address": "Zpump", "symbol": "ZED"}, "priceUsd": "0.0004", "marketCap": 400000, "volume": {"h24": 5}}]
        f._get_json = get
        q = "Show smart money cluster-buy signals on Solana"
        st.db.execute("DELETE FROM smart_wallets")                                      # a new desk starts with built-in wallets
        assert "track no wallets" in (await ch.ask(1, q))[0]["text"]
        for w in "ab":
            st.db.execute("INSERT INTO smart_wallets(address, label, added_at) VALUES(?,?,?)", (w, w, NOW))
        assert "No group buy" in (await ch.ask(1, q))[0]["text"]
        s.record_trade("a", "buy", "Zpump", NOW - 700, "s1", 1.0, 1e6)
        s.record_trade("b", "buy", "Zpump", NOW - 600, "s2", 2.0, 1e6)
        r = (await ch.ask(1, q))[0]
        assert r["who"] == "vega" and "$ZED: 2 wallets, 10m ago, $200.0K then, $400.0K now (+100%)" in r["text"], r["text"]
        assert "Solana only" in (await ch.ask(1, "Show smart money cluster-buy signals on BSC"))[0]["text"]
        st.db.close()
    with tempfile.TemporaryDirectory() as d:
        asyncio.run(run(d))
