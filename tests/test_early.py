"""💎 Early trigger + dual-multiple feed. No network."""
import asyncio, os, tempfile, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app.early import early, early_mints
from app.store import Store
from app.alerts import AlertTracker

NOW = 1_800_000_000.0

def tok(**kw):
    t = {"source": "live", "created_ms": (NOW - 10 * 60) * 1000, "mc_usd": 21000, "buys_m5": 18, "sells_m5": 6,
         "vol_m5": 1500, "chg_m5": 12, "price_usd": 0.000021}
    t.update(kw); return t

def test_early_trigger():
    assert early(tok(), NOW)["buy_pct"] == 75                       # $21K counts
    assert early(tok(mc_usd=100000), NOW) is None                    # $100K does not
    assert early(tok(mc_usd=31000), NOW) is None                     # default cap is $30K
    assert early(tok(created_ms=(NOW - 3600) * 1000), NOW) is None   # too old
    assert early(tok(buys_m5=10, sells_m5=10), NOW) is None          # buy share < 60%
    assert early(tok(mint_auth=True), NOW) is None                   # rug basics
    assert early(tok(top10=85), NOW) is None
    assert early(tok(chg_m5=-4), NOW) is None
    assert early(tok(source="sample"), NOW) is None
    assert early(tok(smart_n=2), NOW)["score"] > early(tok(), NOW)["score"]
    assert early_mints({"A": tok(), "B": tok(mc_usd=90000)}, NOW) == ["A"]

class Feed:
    def __init__(self): self.tokens, self.pairs = {}, []
    async def ds_tokens(self, mints): return self.pairs

def pair(m, mc):
    return {"chainId": "solana", "baseToken": {"address": m}, "marketCap": mc, "priceUsd": mc / 1e9, "liquidity": {"usd": 30000}}

def test_dual_multiple():
    st = Store(os.path.join(tempfile.mkdtemp(), "t.db")); feed = Feed(); tr = AlertTracker(st, feed)
    feed.tokens["A"] = tok(symbol="AAA", spark=[[NOW - 120, 0.000018], [NOW - 60, 0.00002]],
                           heat={"score": 70})
    assert tr.scan_signals(NOW) >= 1                                  # early alert fires first
    row = [r for r in tr.stats(NOW + 1)["recent"] if r["source"] == "early"][0]
    assert row["alert_mc"] == 21000
    # token runs to $63K, then Heaters fires at the higher MC
    feed.pairs = [pair("A", 63000)]
    feed.tokens["A"]["mc_usd"] = 63000; feed.tokens["A"]["price_usd"] = 0.000063
    feed.tokens["A"]["vol_m5"] = 9000; feed.tokens["A"]["vol_h1"] = 9000
    feed.tokens["A"]["created_ms"] = (NOW - 12 * 60) * 1000
    t1 = NOW + 300
    assert tr.record("A", "heaters", now=t1)
    feed.pairs = [pair("A", 126000)]
    asyncio.run(tr.step(t1 + 90))
    v = tr.feed_view("all", "new", t1 + 100)
    r = v["rows"][0]
    assert r["mint"] == "A" and r["early_mult"] == 6.0 and r["reg_mult"] == 2.0, r   # 126K/21K vs 126K/63K
    assert r["pts"][0][0] < 0 and any(p[0] == 0 for p in r["pts"]), r["pts"]        # pre-alert ticks + alert point
    assert tr.feed_view("early", "new", t1 + 100)["rows"][0]["mint"] == "A"
    assert tr.feed_view("smart", "new", t1 + 100)["rows"] == []
    s = v["strip"]
    assert s["early_pct"] == 100.0 and s["reg_pct"] == 100.0 and s["top_symbol"] == "AAA" and s["top_mult"] == 6.0, s

if __name__ == "__main__":
    test_early_trigger(); test_dual_multiple(); print("PASS test_early")
