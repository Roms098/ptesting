"""Mocked-feed test: the server-side paper agent makes one entry and one exit. No network, no Telegram."""
import asyncio
import os
import tempfile
import time

os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""

from app.agent import AgentEngine  # noqa: E402
from app.store import Store  # noqa: E402

MINT = "MockMint1111111111111111111111111111111pump"


class FakeFeed:
    def __init__(self):
        self.sol_usd = 150.0
        self.status = {"source": "mock"}
        self.quote_cache = {}
        self.tokens = {}
        self.lists = {"new": [], "stretch": [], "migrated": []}
        self.set_price(0.00001)

    def set_price(self, usd):
        t = {"mint": MINT, "symbol": "MOCK", "name": "Mock", "image": None, "price_usd": usd,
             "price_sol": usd / self.sol_usd, "price_ts": time.time(), "mc_usd": usd * 1e9, "liq_usd": 20000,
             "holders": 60, "top10": 20, "dev_pct": 2, "twitter": "x", "buys": 80, "sells": 20,
             "vol_usd": 5000, "chg_m5": 12, "created_ms": time.time() * 1000 - 120000, "source": "pumpportal",
             "bonding": 40, "complete": False}
        self.tokens[MINT] = t
        self.lists["new"] = [MINT]

    async def quote(self, mint, max_age=10):
        t = self.tokens.get(mint)
        return dict(t, price_ts=time.time()) if t else None

    async def prices(self, mints):
        return {m: self.tokens[m]["price_usd"] for m in mints if m in self.tokens}


def test_agent_one_entry_one_exit():
    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed = Store(os.path.join(d, "t.db")), FakeFeed()
            uid = 42
            store.user(uid)
            eng = AgentEngine(store, feed)
            eng.save_cfg(uid, {"preset": "early"})
            eng.set_running(uid, True)
            await eng.tick()
            pos = [p for p in store.positions(uid) if p["source"] == "agent"]
            assert len(pos) == 1, eng.logs(uid)
            bal_after_buy = store.user(uid)["balance_sol"]
            feed.set_price(0.00001 * 3.0)  # +200% → beyond TP2 (160%)
            await eng.tick()
            assert not [p for p in store.positions(uid) if p["source"] == "agent"], eng.logs(uid)
            kinds = [l["kind"] for l in eng.logs(uid)]
            assert "enter" in kinds and "tp2" in kinds, kinds
            assert store.user(uid)["balance_sol"] > bal_after_buy
            # SL path on a second token-less tick: nothing re-entered (agent_seen) and day stats work
            v = eng.view(uid)
            assert v["stats"]["closed"] == 1 and v["stats"]["win_rate"] == 100
            for l in reversed(eng.logs(uid)):
                print(time.strftime("%H:%M:%S", time.localtime(l["ts"])), l["kind"], l["msg"])
            store.db.close()
    asyncio.run(run())
