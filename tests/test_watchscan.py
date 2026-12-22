"""🔔 Scan Watchlist in Chat. No network."""
import asyncio
import os
import tempfile

from app.agent import AgentEngine
from app.chat import DeskChat
from app.store import Store
from tests.test_deskroom import F, tok


def test_scan_and_show():
    async def run(d):
        st, f = Store(os.path.join(d, "t.db")), F()
        st.user(1)
        eng = AgentEngine(st, f)
        ch = DeskChat(st, f, eng)
        chg = {"M1": {"m5": 2, "h1": 45}, "M2": {"m5": -35, "h1": -5}}

        async def get(name, url, params=None):
            return [{"baseToken": {"address": m, "symbol": m}, "priceUsd": "0.001", "marketCap": 50000, "liquidity": {"usd": 9000}, "priceChange": c} for m, c in chg.items()]
        f._get_json, f.tokens["M1"] = get, tok()
        q = "Scan all my SOL watchlist tokens and find those with a 1h price change over 20%, then run info and security checks on each"
        assert "empty" in (await ch.ask(1, q))[0]["text"]
        eng.watchlist = lambda uid: [{"mint": "M1", "symbol": "ABC"}, {"mint": "M2", "symbol": "DEF"}, {"mint": "M3", "symbol": "GHI"}]
        r = (await ch.ask(1, q))[0]
        assert r["who"] == "flow" and "1 of 3 (1 without a price)" in r["text"] and "$ABC +45%, $50.0K cap, $9.0K liquidity" in r["text"] and "$DEF" not in r["text"]
        assert "looks safe" in r["text"]
        r = (await ch.ask(1, 'Scan my SOL watchlist tokens in the "x" group for a 5m price change over 30%'))[0]["text"]
        assert "$DEF -35%" in r and "$ABC" not in r and "no groups" in r and "safety not checked" in r
        r = (await ch.ask(1, "show my watchlist"))[0]["text"]
        assert "2 of 3" in r and "$ABC" in r and "$DEF" in r
        assert "no 1m" in (await ch.ask(1, "scan my watchlist 1m over 5%"))[0]["text"]
        st.db.close()
    with tempfile.TemporaryDirectory() as d:
        asyncio.run(run(d))
