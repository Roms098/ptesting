"""🎓 Migrated Token Quality Screener. No network."""
import asyncio
import os
import tempfile

from app import screen, walletage
from app.agent import AgentEngine
from app.chat import DeskChat
from app.store import Store
from tests.test_deskroom import F, tok

Q = "Screen migrated tokens on SOL: market cap $50K–$200K, liquidity above $10K, top-10 concentration below 20%, bundle rate below 20%, fresh wallet rate below 20%"


def test_limits_come_from_the_text():
    assert screen.limits(Q) == screen.DEFAULT == screen.limits("screen migrated tokens")
    got = screen.limits("Screen migrated tokens: market cap $100K-$1.5M, liquidity above $25,000, top-10 concentration below 30%, bundle rate below 5%, fresh wallet rate below 12.5%")
    assert got == {"mc_min": 100_000, "mc_max": 1_500_000, "liq": 25_000, "top10": 30, "bundlers": 5, "fresh": 12.5}
    assert screen.limits("filter migrated cap 50-200k")["mc_min"] == 50_000


def test_screen_in_chat(monkeypatch):
    ages = {"new": True, "old": False}
    monkeypatch.setattr(walletage, "info", lambda o, now=None: {"fresh": ages[o]} if o in ages else None)

    async def run(d):
        st, f = Store(os.path.join(d, "t.db")), F()
        st.user(1)
        good = dict(mc_usd=90000, liq_usd=20000, top10=12, bundlers=3)
        coins = {"GOOD": good, "TOP": {**good, "top10": 40}, "BUN": {**good, "bundlers": 25}, "SMALL": {**good, "mc_usd": 9000}, "THIN": {**good, "liq_usd": 4000},
                 "FRESH": {**good}, "HALF": {**good, "bundlers": None}}
        for m, kw in coins.items():
            f.tokens[m] = tok(mint=m, symbol=m, **kw)
        f.lists = {"migrated": list(coins)}

        class Coin:
            async def report(self, mint):
                own = {"GOOD": "old", "FRESH": "new"}.get(mint)
                return {"topHolders": [{"owner": own, "address": "a", "pct": 25 if own == "new" else 11}, {"owner": "POOL", "address": "b", "pct": 60}],
                        "markets": [{"liquidityA": "POOL"}]} if own else None

            async def check_fresh(self, owners):
                return {o for o in owners if ages.get(o)}
        ch = DeskChat(st, f, AgentEngine(st, f))
        ch.coin = Coin()
        r = (await ch.ask(1, Q))[0]
        t = r["text"]
        assert r["who"] == "flow" and "1 of 7 pass all five, 1 more pass what is known" in t, t
        assert "$GOOD $90.0K cap, $20.0K liquidity, top 10 11%, bundles 3%, new wallets 0%" in t and "$HALF" in t and "bundles and new wallets NOT KNOWN" in t
        assert not any(f"${x} " in t for x in ("TOP", "BUN", "SMALL", "THIN", "FRESH")) and not st.positions(1)
        assert "none of 7 fit" in (await ch.ask(1, "screen migrated tokens market cap $5M-$9M"))[0]["text"]
        f.lists = {}
        assert "wait for it to load" in (await ch.ask(1, Q))[0]["text"]
        assert "Solana only" in (await ch.ask(1, Q.replace("on SOL", "on BSC")))[0]["text"]
        st.db.close()
    with tempfile.TemporaryDirectory() as d:
        asyncio.run(run(d))
