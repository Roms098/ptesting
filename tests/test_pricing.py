"""Fix 1: one trusted price / MC per coin (cases taken from the live desk on 2026-12-09)."""
import asyncio, os, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app.pricing import pick_pair, resolve, is_jump, SOL_MINT
from tests.fakefeed import FakeFeed, gt_multi

SOLQ = {"address": SOL_MINT, "symbol": "SOL"}

def P(mint, dex, price, liq, mc=None, quote=SOLQ, created=0, base=None):
    return {"chainId": "solana", "dexId": dex, "baseToken": {"address": base or mint}, "quoteToken": quote,
            "priceUsd": str(price), "liquidity": {"usd": liq} if liq is not None else None,
            "marketCap": mc if mc is not None else price * 1e9, "pairCreatedAt": created}

def test_pick_rejects_quote_side_and_dead_curve():
    m = "TOP"
    pairs = [P(m, "meteoradbc", 2.511e-5, None, created=1), P(m, "meteora", 7.4e-10, 0.85, created=2),
             P("OTHER", "raydium", 5.0, 90000, base="OTHER")]          # token is the quote here: not ours
    p, state = pick_pair(pairs, m, graduated=True)
    assert state == "dead" and p["dexId"] == "meteora"                   # TOPBLAST: migrated pool drained, curve is stale
    p, state = pick_pair([P(m, "meteoradbc", 2.5e-5, None)], m, graduated=True)
    assert state == "stale_curve"
    p, state = pick_pair([P(m, "pumpfun", 1e-5, None)], m, graduated=False)
    assert state == "curve"
    usdc = {"address": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "symbol": "USDC"}
    p, state = pick_pair([P(m, "raydium", 1e-5, 50000, quote=usdc), P(m, "pumpswap", 1e-5, 20000)], m)
    assert state == "live" and p["dexId"] == "pumpswap"                  # SOL-quoted pool preferred

def test_resolve_cases():
    now = 1000.0
    # LIANG: both sources drained -> dead (real rug), lowest price, not suspect
    r = resolve({"price": 9.6e-8, "liq": 0, "mc": 96, "ts": now}, {"price": 6.53e-5, "reserve": 0.0063, "ts": now}, now)
    assert r["dead"] and not r["suspect"] and r["mc"] == 96
    # LIANG earlier: DS drained, GT pool still $32K -> disagreement = suspect, use the deeper pool
    r = resolve({"price": 9.6e-8, "liq": 0, "mc": 96, "ts": now}, {"price": 6.53e-5, "reserve": 32000, "ts": now}, now)
    assert r["suspect"] and r["src"] == "gt"
    # TEPCROW: real supply 4M, DexScreener MC said 12-16M
    r = resolve({"price": 0.0159, "liq": 30000, "mc": 15.9e6, "ts": now}, {"price": 0.016, "reserve": 30000, "ts": now}, now, supply=4e6)
    assert not r["suspect"] and 60_000 < r["mc"] < 66_000
    # JOSE: sources agree -> trusted
    r = resolve({"price": 3e-5, "liq": 16000, "mc": 30000, "ts": now}, {"price": 3.1e-5, "reserve": 16000, "ts": now}, now)
    assert not r["suspect"] and not r["dead"]
    # GT stale (curve top pool of a graduated coin) is ignored
    r = resolve({"price": 7.4e-10, "liq": 0.85, "mc": 0.74, "ts": now, "dead": True}, {"price": 2.5e-5, "reserve": 22900, "ts": now, "stale": True}, now)
    assert r["dead"] and r["src"] == "ds" and r["mc"] < 1
    # unconfirmed jump stays suspect until GT is newer than the jump
    r = resolve({"price": 1e-4, "liq": 20000, "ts": now}, None, now, jump_ts=now)
    assert r["suspect"]
    r = resolve({"price": 1e-4, "liq": 20000, "ts": now}, {"price": 1.1e-4, "reserve": 20000, "ts": now + 5}, now + 5, jump_ts=now)
    assert not r["suspect"]
    assert is_jump(1e-5, 5e-5, now - 30, now) and not is_jump(1e-5, 2e-5, now - 30, now)

def test_feed_topblast_tepcrow_end_to_end():
    f = FakeFeed()
    f.tokens["TOP"] = {"mint": "TOP", "symbol": "TOPBLAST", "source": "live"}
    f.tokens["TEP"] = {"mint": "TEP", "symbol": "TEPCROW", "source": "live"}
    f.watch_mints = {"TOP", "TEP"}
    f.pairs = [P("TOP", "meteoradbc", 2.511e-5, None, created=1), P("TOP", "meteora", 7.4e-10, 0.85, created=2),
               P("TEP", "pumpswap", 0.0159, 30000, mc=15.9e6)]
    f.gt_json = gt_multi([("TOP", 2.5e-5, 22900, 1e9, True, "meteora-dbc"), ("TEP", 0.016, 30000, 4e6, True, "pumpswap")])
    asyncio.run(f.xcheck_once())
    top, tep = f.tokens["TOP"], f.tokens["TEP"]
    assert top["dead_pool"] and top["mc_usd"] < 5 and top["complete"]        # was stuck at $25,119
    assert 60_000 < tep["mc_usd"] < 66_000 and not tep["suspect"]           # was $11.9M-$16M
    pub = __import__("app.feeds", fromlist=["public_token"]).public_token(tep)
    assert pub["price_src"] == "ds" and pub["price_age"] is not None and pub["suspect"] is False

def test_topblast_curve_to_dead_pool_switch_is_not_a_jump():
    """8792 23:19: TOPBLAST alerts stayed at the stale curve MC $25,119 because the curve -> drained DAMM v2 switch
    was treated as an unconfirmed jump (GT's top pool is the stale curve, so no second source could confirm)."""
    f = FakeFeed()
    f.tokens["TOP"] = {"mint": "TOP", "symbol": "TOPBLAST", "source": "live"}
    f.watch_mints = {"TOP"}
    f.ingest_pairs([P("TOP", "meteoradbc", 2.511e-5, None, created=1)])
    assert f.tokens["TOP"]["ds_q"]["curve"]
    f.pairs = [P("TOP", "meteoradbc", 2.511e-5, None, created=1), P("TOP", "meteora", 5.132e-10, 0.72, mc=1, created=2)]
    f.gt_json = gt_multi([("TOP", 2.5166e-5, 22862, 1e9, True, "meteora-dbc")])
    asyncio.run(f.xcheck_once())
    top = f.tokens["TOP"]
    assert top["dead_pool"] and top["mc_usd"] < 1
    assert not top["suspect"] and not top.get("jump_ts")


def test_real_jump_on_live_pool_still_suspect():
    f = FakeFeed()
    f.tokens["J"] = {"mint": "J", "source": "live"}
    f.ingest_pairs([P("J", "pumpswap", 1e-5, 20000)])
    f.ingest_pairs([P("J", "pumpswap", 5e-5, 20000)])
    assert f.tokens["J"].get("jump_ts") and f.tokens["J"]["suspect"]
