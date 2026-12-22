"""💧 Liquidity Pool Analysis: rules, chat line, Skills row. No network."""
import asyncio
import os
import tempfile
import time

from app import pools
from app.agent import AgentEngine
from app.chat import DeskChat
from app.store import Store
from tests.test_deskroom import F, tok

M = "TokenMint11111111111111111111111111111111"


def pool(usd, dex="pumpswap", h=5, chain="solana", sol=100):
    return {"chainId": chain, "dexId": dex, "baseToken": {"address": M, "symbol": "ABC"}, "quoteToken": {"address": "So1", "symbol": "SOL"}, "priceUsd": "0.0001",
            "fdv": 100000, "liquidity": {"usd": usd, "base": 2e8, "quote": sol}, "pairCreatedAt": (time.time() - h * 3600) * 1000}


def test_reads_every_solana_pool_and_judges_it():
    rows = pools.parse([pool(1000, "orca"), pool(40000), pool(9e9, chain="bsc")], M)
    state, s = pools.judge(rows, 100)
    assert state == "ok" and "$41.0K liquidity in 2 pools" in s and "PumpSwap" in s and "200.0M coins and 100.0 SOL" in s and "opened 5h ago" in s
    assert "Supply 1.00B" in s and "about 2.0%" in s and "100% locked" in s
    assert pools.judge(rows, None)[0] == "meh" and pools.judge(rows, 10)[0] == "bad"
    assert pools.judge(pools.parse([pool(3000)], M), 100)[0] == "bad" and pools.judge(pools.parse([pool(8000)], M), 100)[0] == "meh"
    fake, busy = {**pool(800000, "meteora"), "priceUsd": "0.5"}, {**pool(40000), "volume": {"h24": 9000}}      # seen live on BONK: one dead pool, price 5000x too high
    got = pools.parse([fake, busy], M)
    assert got[0]["dex"] == "PumpSwap" and round(got[1]["usd"]) == 160
    assert "30+ pools" in pools.judge(pools.parse([pool(40000)] * 30, M), 100)[1]
    assert pools.judge(None, 100)[0] == "unknown" and pools.judge([], 100)[0] == "unknown"


def test_chat_line():
    async def run(d):
        st, f = Store(os.path.join(d, "t.db")), F()
        st.user(1)

        async def get(name, url, params=None):
            return [pool(40000)] if M in url else None
        f._get_json, f.tokens[M] = get, tok(mint=M, lp_locked_pct=100)
        ch = DeskChat(st, f, AgentEngine(st, f))
        for q in ("Check the liquidity pool for $ABC on SOL", f"Check the liquidity pool for {M} on SOL", "liquidity of abc"):
            r = await ch.ask(1, q)
            assert len(r) == 1 and r[0]["who"] == "flux" and "PumpSwap" in r[0]["text"], (q, r)
        assert "Solana only" in (await ch.ask(1, "Check the liquidity pool for 0x2170Ed0880ac9A755fd29B2688956BD959F933F8 on BSC, including DEX name and creation time"))[0]["text"]
        st.db.close()
    with tempfile.TemporaryDirectory() as d:
        asyncio.run(run(d))
