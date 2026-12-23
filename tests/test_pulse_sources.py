"""Widened Pulse: every Solana DEX (not just pump.fun/PumpSwap), discovery even while PumpPortal is live,
rate-limit-safe GeckoTerminal rotation, bigger list caps and trending in /api/pulse."""
import asyncio
import json
import os
import time
from types import SimpleNamespace

os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""

from app import feeds
from app.feeds import Feed, LIST_CAPS, QUOTE_MINTS, launchpad_dex, on_curve

NOW_MS = time.time() * 1000


def iso(ms):
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(ms / 1000))


def pool(mint, dex, created_ms, mc=50000, liq=20000, name=None):
    sym = name or mint[:4]
    return {"id": "solana_P" + mint, "type": "pool",
            "attributes": {"address": "P" + mint, "name": f"{sym} / SOL", "base_token_price_usd": "0.001",
                           "market_cap_usd": str(mc), "reserve_in_usd": str(liq), "pool_created_at": iso(created_ms),
                           "volume_usd": {"m5": "500", "h1": "4000", "h24": "9000"},
                           "transactions": {"h24": {"buys": 50, "sells": 20}},
                           "price_change_percentage": {"m5": "1.5", "h24": "12"}},
            "relationships": {"base_token": {"data": {"id": "solana_" + mint}},
                              "quote_token": {"data": {"id": "solana_" + feeds.SOL_MINT}},
                              "dex": {"data": {"id": dex}}}}


def gt_body(pools):
    inc = [{"id": p["relationships"]["base_token"]["data"]["id"], "type": "token",
            "attributes": {"symbol": p["attributes"]["name"].split(" / ")[0], "name": p["attributes"]["name"]}}
           for p in pools]
    return {"data": pools, "included": inc}


class Resp:
    def __init__(self, body, status=200):
        self.body, self.status_code = body, status

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(f"HTTP {self.status_code}")

    def json(self):
        return self.body


class FakeClient:
    """Network stub for keyless discovery GETs (DexScreener discovery + Jupiter tokens v2)."""

    def __init__(self, routes):
        self.routes, self.calls = routes, []

    async def get(self, url, params=None, timeout=None):
        self.calls.append(url)
        for k, v in self.routes.items():
            if url.endswith(k):
                return Resp(v)
        return Resp([], 404)

    async def aclose(self):
        pass


class StubFeed(Feed):
    def __init__(self, gt_routes=None, client_routes=None, portal_live=True):
        super().__init__()
        self.gt_routes = gt_routes or {}
        self.gt_calls = []
        self.client = FakeClient(client_routes or {})
        self.portal = SimpleNamespace(healthy=portal_live, connected=portal_live, status=lambda: {"healthy": portal_live})
        self.sol_usd = 150.0
        self.ds_pairs = []

    async def refresh_sol(self):
        return None

    async def gt(self, path, params=None, limiter=None):
        self.gt_calls.append((path, dict(params or {})))
        if not await self.gt_limit.wait():
            return None
        return self.gt_routes.get(path)

    async def ds_tokens(self, mints):
        want = set(mints)
        return [p for p in self.ds_pairs if (p.get("baseToken") or {}).get("address") in want]


def ds_pair(mint, dex, liq=30000, price="0.002"):
    return {"chainId": "solana", "dexId": dex, "pairAddress": "DP" + mint, "baseToken": {"address": mint, "symbol": mint[:4]},
            "priceUsd": price, "marketCap": 200000, "liquidity": {"usd": liq}, "volume": {"m5": 900, "h1": 9000, "h24": 50000},
            "txns": {"m5": {"buys": 12, "sells": 5}, "h1": {"buys": 90, "sells": 40}, "h24": {"buys": 400, "sells": 200}},
            "priceChange": {"m5": 2.0, "h1": 5.0, "h24": 30.0}, "pairCreatedAt": NOW_MS - 3 * 3600e3,
            "info": {"socials": [{"type": "twitter", "url": "https://x.com/c"}]}}


def run(coro):
    return asyncio.run(coro)


def test_non_pump_dex_tokens_reach_new_and_migrated_and_stay_out_of_stretch():
    f = StubFeed()
    pools = [
        pool("RayFresh111", "raydium", NOW_MS - 10 * 60e3, mc=900000),       # fresh Raydium pair, big MC
        pool("OrcaFresh11", "orca", NOW_MS - 20 * 60e3),
        pool("MetActive11", "meteora", NOW_MS - 3 * 3600e3),                 # active Meteora pair 3h old
        pool("ClmmOld1111", "raydium-clmm", NOW_MS - 30 * 3600e3),           # too old for any column
        pool("LaunchCrv11", "raydium-launchlab", NOW_MS - 15 * 60e3, mc=30000),
        pool("DbcCurve111", "meteora-dbc", NOW_MS - 5 * 60e3, mc=20000),
        pool("NewCoinpump", "pump-fun", NOW_MS - 2 * 60e3, mc=6000),
    ]
    stable = pool(feeds.USDC_MINT, "raydium-launchlab", NOW_MS - 60e3)
    inc = {x["id"]: x for x in gt_body(pools)["included"]}
    for p in pools + [stable]:
        f._upsert_pool(p, inc)
    f.tokens["LaunchCrv11"].update(bonding=62.0, bonding_est=False)       # real LaunchLab progress (GT launchpad_details)
    f._rebuild_lists()
    new, stretch, mig = f.lists["new"], f.lists["stretch"], f.lists["migrated"]
    assert {"RayFresh111", "OrcaFresh11", "DbcCurve111", "NewCoinpump"} <= set(new), new
    assert "MetActive11" in mig and "MetActive11" not in new
    assert "ClmmOld1111" not in new + stretch + mig
    assert stretch == ["LaunchCrv11"]
    assert "RayFresh111" not in stretch and f.tokens["RayFresh111"].get("bonding") is None   # no pump.fun maths on Raydium
    assert feeds.USDC_MINT not in f.tokens and feeds.USDC_MINT in QUOTE_MINTS
    assert on_curve(f.tokens["DbcCurve111"]) and on_curve(f.tokens["NewCoinpump"]) and not on_curve(f.tokens["OrcaFresh11"])


def test_launchpad_coin_seen_on_amm_pool_counts_as_graduated():
    f = StubFeed()
    p1 = pool("LLgrad11111", "raydium-launchlab", NOW_MS - 50 * 60e3)
    p2 = pool("LLgrad11111", "raydium-cpmm", NOW_MS - 5 * 60e3)
    f._upsert_pool(p1, {})
    f._upsert_pool(p2, {})
    f._rebuild_lists()
    assert f.tokens["LLgrad11111"]["complete"] is True
    assert "LLgrad11111" in f.lists["migrated"]


def test_jupiter_launchpad_labels():
    assert launchpad_dex("pump.fun") == "pumpfun"
    assert launchpad_dex("met-dbc") == "meteora-dbc"
    assert launchpad_dex("letsbonk.fun") == "letsbonk"
    assert launchpad_dex("") == "" and launchpad_dex("some-amm") == ""


def _discovery_routes():
    return {
        "/token-boosts/top/v1": [{"chainId": "solana", "tokenAddress": "BoostRay111"}, {"chainId": "base", "tokenAddress": "0xabc"}],
        "/token-boosts/latest/v1": [{"chainId": "solana", "tokenAddress": "BoostMet111"}],
        "/token-profiles/latest/v1": [{"chainId": "solana", "tokenAddress": "NoPriceYet1"}],
        "/community-takeovers/latest/v1": [{"chainId": "solana", "tokenAddress": feeds.SOL_MINT}],
        "/tokens/v2/recent": [{"id": "JupBonk1111", "symbol": "JB", "name": "Jup Bonk", "launchpad": "letsbonk.fun",
                               "createdAt": iso(NOW_MS - 3 * 60e3), "firstPool": {"createdAt": iso(NOW_MS - 3 * 60e3)}}],
        "/tokens/v2/toptrending/1h": [{"id": "JupTrend111", "symbol": "JT", "mcap": 2_000_000},
                                      {"id": "BigMajor111", "symbol": "ZEC", "mcap": 69_000_000_000}],
    }


def test_sweep_runs_while_pumpportal_is_live_and_respects_cooldowns():
    gt_routes = {"/new_pools": gt_body([pool("GtRayNew111", "raydium", NOW_MS - 5 * 60e3),
                                        pool("GtOrcaNew11", "orca", NOW_MS - 8 * 60e3)])}
    f = StubFeed(gt_routes, _discovery_routes(), portal_live=True)
    f.lists["new"] = ["Seedpump"]                       # PumpPortal is live and already filled a list
    f.tokens["Seedpump"] = {"mint": "Seedpump", "source": "live", "dex": "pumpfun", "created_ms": NOW_MS, "seen": time.time()}
    f.ds_pairs = [ds_pair("BoostRay111", "raydium"), ds_pair("BoostMet111", "meteora"), ds_pair("JupTrend111", "orca"),
                  ds_pair("JupBonk1111", "letsbonk", liq=0), ds_pair("GtRayNew111", "raydium")]
    run(f.refresh())
    assert [p for p, _ in f.gt_calls] == ["/new_pools"], f.gt_calls          # one GT call per tick while PumpPortal is live
    urls = " ".join(f.client.calls)
    for path in feeds.DS_DISCOVERY + ("/tokens/v2/recent", "/tokens/v2/toptrending/1h"):
        assert path in urls, path
    tr = f.lists["trending"]
    assert {"BoostRay111", "BoostMet111", "JupTrend111"} <= set(tr), tr
    assert "NoPriceYet1" not in tr and "BigMajor111" not in tr and feeds.SOL_MINT not in tr
    assert {"GtRayNew111", "GtOrcaNew11", "Seedpump"} <= set(f.lists["new"])
    assert "JupBonk1111" in f.lists["new"] and f.tokens["JupBonk1111"]["curve_dex"] == "letsbonk"
    assert f.status["source"] == "live" and f.status["sources"]["jup/recent"]["n"] == 1
    # an immediate second tick: GT and discovery are both still on cooldown
    n_gt, n_http = len(f.gt_calls), len(f.client.calls)
    run(f.refresh())
    assert len(f.gt_calls) == n_gt and len(f.client.calls) == n_http
    # after the GT interval the rotation moves on to the next source (never the same call twice in a row)
    f._last_gt_sweep -= feeds.GT_ROTATE_EVERY_S + 1
    f.gt_limit.tokens = f.gt_limit.capacity                 # 60s later the bucket has refilled (spare budget back)
    run(f.refresh())
    assert f.gt_calls[-1][0] == feeds.GT_ROTATION[1][0]


def test_gt_discovery_only_spends_spare_rate_limit_tokens():
    f = StubFeed({"/new_pools": gt_body([pool("X1111111111", "raydium", NOW_MS)])}, {}, portal_live=True)
    f.lists["new"] = ["Seedpump"]
    f.tokens["Seedpump"] = {"mint": "Seedpump", "source": "live", "dex": "pumpfun", "created_ms": NOW_MS, "seen": time.time()}
    f._last_ds_trend = time.time()
    f.gt_limit.tokens = 0.5                                 # charts/orderflow are using the bucket
    f.gt_limit.updated = time.monotonic()
    run(f.refresh())
    assert f.gt_calls == []
    f.gt_limit.tokens = f.gt_limit.capacity
    f.gt_limit.cooldown_until = time.monotonic() + 60       # a 429 cooldown is active
    f._last_gt_sweep = 0
    run(f.refresh())
    assert f.gt_calls == [] and f.gt_limit.headroom() == 0.0
    f.gt_limit.cooldown_until = 0
    f._last_gt_sweep = 0
    run(f.refresh())
    assert len(f.gt_calls) == 1


def test_pumpportal_down_walks_several_gt_sources():
    f = StubFeed({}, {}, portal_live=False)
    f.gt_limit.tokens = f.gt_limit.capacity = 10
    run(f.refresh())
    paths = [p for p, _ in f.gt_calls]
    assert len(paths) == feeds.GT_FALLBACK_STEPS and len(set(map(str, f.gt_calls))) == len(paths)
    assert "/new_pools" in paths and "/trending_pools" in paths


def test_higher_caps_and_gc_keeps_expanded_pool():
    f = StubFeed()
    for i in range(400):
        m = f"Fresh{i:06d}"
        f.tokens[m] = {"mint": m, "source": "live", "dex": "raydium", "created_ms": NOW_MS - i * 1000, "seen": time.time()}
    for i in range(300):
        m = f"Grad{i:06d}"
        f.tokens[m] = {"mint": m, "source": "live", "dex": "pumpswap", "complete": True,
                       "migrated_ms": NOW_MS - i * 1000, "seen": time.time()}
    for i in range(200):
        m = f"Curve{i:05d}pump"
        f.tokens[m] = {"mint": m, "source": "live", "dex": "pumpfun", "bonding": 40 + i * 0.1,
                       "created_ms": NOW_MS, "seen": time.time()}
    f._rebuild_lists()
    assert len(f.lists["new"]) == LIST_CAPS["new"] >= 250
    assert len(f.lists["migrated"]) == LIST_CAPS["migrated"] >= 200
    assert len(f.lists["stretch"]) == min(200, LIST_CAPS["stretch"]) and LIST_CAPS["stretch"] >= 250
    assert LIST_CAPS["trending"] >= 120 and feeds.ENRICH_BATCH >= 150
    # unlisted tokens seen 90 minutes ago survive GC (was evicted after 1 h)
    f.tokens["Unlisted1"] = {"mint": "Unlisted1", "source": "live", "seen": time.time() - 90 * 60}
    f.tokens["Ancient1"] = {"mint": "Ancient1", "source": "live", "seen": time.time() - feeds.GC_KEEP_S - 60}
    f._gc()
    assert "Unlisted1" in f.tokens and "Ancient1" not in f.tokens


def test_api_pulse_exposes_trending_and_bigger_signal_tabs(monkeypatch):
    import app.main as main
    f = StubFeed()
    toks = {}
    for i in range(150):
        m = f"Soc{i:06d}"
        toks[m] = {"mint": m, "source": "live", "dex": "meteora", "twitter": "https://x.com/s",
                   "created_ms": NOW_MS - 4 * 3600e3 - i, "price_usd": 0.01, "seen": time.time()}
    toks["RayNew11111"] = {"mint": "RayNew11111", "source": "live", "dex": "raydium", "created_ms": NOW_MS - 60e3,
                           "price_usd": 0.02, "seen": time.time()}
    f.tokens.update(toks)
    f._rebuild_lists()
    f.lists["trending"] = ["Soc000003", "RayNew11111", "Soc000001"]
    monkeypatch.setattr(main, "feed", f)
    d = json.loads(run(main.pulse(cu={"id": 1, "auth": "test"})).body)
    assert [t["mint"] for t in d["lists"]["trending"]] == ["Soc000003", "RayNew11111", "Soc000001"]
    assert d["counts"]["trending"] == 3
    assert d["counts"]["social"] == min(main.PULSE_SIGNAL_CAP, 150) == 150 and main.PULSE_SIGNAL_CAP >= 200
    assert "RayNew11111" in [t["mint"] for t in d["lists"]["new"]]
    assert d["counts"]["migrated"] == 150 and d["lists"]["new"][0]["dex"] == "raydium"
