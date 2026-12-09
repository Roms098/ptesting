"""No-fresh-price: on-demand pricing (DexScreener, then Jupiter) and 2m -> 10m skip backoff. No network."""
import asyncio, os, tempfile, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""

import httpx
from app.feeds import Feed
from app.agent import AgentEngine
from app.store import Store

M1 = "SmartMint111111111111111111111111111111"
M2 = "OtherMint222222222222222222222222222222"


def test_quote_uses_jupiter_when_ds_has_nothing():
    async def run():
        f = Feed()
        calls = []

        def h(req):
            calls.append(str(req.url))
            if "jup.ag" in str(req.url):
                return httpx.Response(200, json={"data": {M1: {"price": "0.002"}}})
            return httpx.Response(200, json=[])
        await f.client.aclose()
        f.client = httpx.AsyncClient(transport=httpx.MockTransport(h))
        async def no_gt(path, params=None): return None
        f.gt = no_gt
        f.sol_usd = 150
        f.tokens[M1] = {"mint": M1, "symbol": "SM", "source": "smart", "price_usd": 0.001}  # stale, no price_ts
        tok = await f.quote(M1, max_age=10)
        assert tok["price_usd"] == 0.002 and time.time() - tok["price_ts"] < 5, tok.get("price_ts")
        assert any("jup.ag" in u for u in calls)
        # nothing prices it: stale value is not re-stamped as fresh
        f.tokens[M2] = {"mint": M2, "symbol": "OT", "source": "smart", "price_usd": 0.001}
        def h2(req): return httpx.Response(200, json=[] if "dexscreener" in str(req.url) else {})
        await f.client.aclose()
        f.client = httpx.AsyncClient(transport=httpx.MockTransport(h2))
        tok2 = await f.quote(M2, max_age=10)
        assert tok2 and not tok2.get("price_ts")
        await f.client.aclose()
        print("PASS quote jupiter fallback")
    asyncio.run(run())


class FeedMock:
    sol_usd = 150.0
    status = {"source": "mock"}
    quote_cache = {}
    def __init__(self):
        self.tokens = {}
        self.lists = {"new": [], "stretch": [], "migrated": []}
        self.quote_cache = {}
        self.priced = set()
    def add(self, m, sym):
        self.tokens[m] = {"mint": m, "symbol": sym, "price_usd": 0.00001, "price_sol": 0.00001 / 150,
                          "mc_usd": 10000, "liq_usd": 20000, "holders": 60, "top10": 20, "dev_pct": 2, "twitter": "x",
                          "buys": 80, "sells": 20, "vol_usd": 5000, "vol_m5": 5000, "buys_m5": 80, "sells_m5": 20,
                          "chg_m5": 12, "created_ms": time.time() * 1000 - 120000, "source": "smart"}
    async def quote(self, mint, max_age=10):
        t = self.tokens.get(mint)
        if not t: return None
        if mint in self.priced:
            t["price_ts"] = time.time()
        return dict(t)
    async def prices(self, mints):
        return {m: self.tokens[m]["price_usd"] for m in mints if m in self.tokens}


def test_backoff_and_other_candidates():
    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed = Store(os.path.join(d, "t.db")), FeedMock()
            uid = 3
            store.user(uid)
            feed.add(M1, "AAA"); feed.add(M2, "BBB")
            eng = AgentEngine(store, feed)
            eng.smart_tracker = type("T", (), {"window_mints": lambda self: [M1, M2]})()
            for m in (M1, M2):
                eng.rugs._cache[m] = (time.time(), {"mint_auth": False, "freeze_auth": False, "top10": 20, "whale_pct": 2, "rugcheck": "ok"})
            eng.save_cfg(uid, {"verify_entry": False, "sources": ["smart"], "rug_filter": True, "confirm_s": 0, "cooldown_s": 0, "mc_min": 0, "mc_max": 0,
                           "liq_min": 0, "min_holders": 0, "min_vol_m5": 0, "min_buy_ratio": 0, "chg_m5_min": -100,
                           "chg_m5_max": 1000, "min_age_s": 0, "max_age_min": 0, "min_score": 0, "require_socials": False})
            eng.set_running(uid, True)
            feed.priced.add(M2)  # BBB can be priced; AAA cannot
            await eng.tick()
            pos = [p["mint"] for p in store.positions(uid)]
            assert M2 in pos, eng.logs(uid)   # unpriced AAA did not block BBB
            logs = [l["msg"] for l in eng.logs(uid) if "no fresh price" in l["msg"]]
            assert len(logs) == 1 and "2m" in logs[0], logs
            await eng.tick()
            logs = [l["msg"] for l in eng.logs(uid) if "no fresh price" in l["msg"]]
            assert len(logs) == 1, logs   # still inside the 2m window: no repeat
            eng._skip_until[(uid, M1)] = 0  # window elapsed
            await eng.tick()
            logs = [l["msg"] for l in eng.logs(uid) if "no fresh price" in l["msg"]]
            assert len(logs) == 2 and sum("10m" in l for l in logs) == 1 and sum("2m" in l for l in logs) == 1, logs
            assert eng._skip_until[(uid, M1)] - time.time() > 500
            print("PASS backoff + other candidates")
            store.db.close()
    asyncio.run(run())


if __name__ == "__main__":
    test_quote_uses_jupiter_when_ds_has_nothing()
    test_backoff_and_other_candidates()
