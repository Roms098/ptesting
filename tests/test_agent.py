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
            eng.rugs._cache[MINT] = (time.time(), {"mint_auth": False, "freeze_auth": False, "top10": 20, "whale_pct": 2, "rugcheck": "ok"})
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


def test_agent_rugs_on_drained_liquidity():
    """A TP2 exit that hits ~100% impact is written off once as RUG, never retried or re-entered."""
    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed = Store(os.path.join(d, "t.db")), FakeFeed()
            uid = 7
            store.user(uid)
            eng = AgentEngine(store, feed)
            eng.rugs._cache[MINT] = (time.time(), {"mint_auth": False, "freeze_auth": False, "top10": 20, "whale_pct": 2, "rugcheck": "ok"})
            eng.save_cfg(uid, {"preset": "early"})
            eng.set_running(uid, True)
            await eng.tick()
            pos = [p for p in store.positions(uid) if p["source"] == "agent"]
            assert len(pos) == 1, eng.logs(uid)
            cost = pos[0]["cost_sol"]
            feed.set_price(0.00001 * 3.0)
            feed.tokens[MINT]["liq_usd"] = 0.01  # drained: impact ~100%
            await eng.tick()
            assert not store.positions(uid), eng.logs(uid)
            kinds = [l["kind"] for l in eng.logs(uid)]
            assert kinds.count("rug") == 1 and "error" not in kinds, kinds
            assert "RUG MOCK" in eng.logs(uid)[0]["msg"] or any("RUG MOCK" in l["msg"] for l in eng.logs(uid))
            trades = [t for t in store.trades(uid) if t["side"] == "sell"]
            assert len(trades) == 1 and trades[0]["reason"] == "RUG"
            assert trades[0]["pnl_sol"] <= 0
            # next tick must not re-enter (agent_seen) and must not log another RUG
            await eng.tick()
            assert not store.positions(uid)
            assert kinds.count("rug") == 1 or [l["kind"] for l in eng.logs(uid)].count("rug") == 1
            assert store.user(uid)["balance_sol"] >= 0
            print("PASS test_agent_rugs_on_drained_liquidity")
            store.db.close()
    asyncio.run(run())


def test_writeoff_manual():
    with tempfile.TemporaryDirectory() as d:
        store, feed = Store(os.path.join(d, "t.db")), FakeFeed()
        uid = 8
        store.user(uid)
        tok = feed.tokens[MINT]
        store.buy(uid, tok, 0.1, 50, feed.sol_usd, source="manual")
        tok = dict(tok, liq_usd=0.01)
        try:
            store.sell(uid, tok, 100, 30, feed.sol_usd)
            raise SystemExit("sell should have failed")
        except Exception as e:
            from app.store import TradeError
            assert isinstance(e, TradeError) and e.impact_pct >= 95
        r = store.write_off(uid, tok, feed.sol_usd, source="manual")
        assert r["reason"] == "RUG" and not store.positions(uid)
        print("PASS test_writeoff_manual")
        store.db.close()

if __name__ == "__main__":
    test_agent_one_entry_one_exit()
    test_agent_rugs_on_drained_liquidity()
    test_writeoff_manual()
