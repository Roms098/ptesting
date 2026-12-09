"""Alert hit-rate tracker: dedupe, multiples, 2x log once, rug. No network."""
import asyncio, os, tempfile
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app.store import Store
from app.alerts import AlertTracker, peak_mult, fmt_usd

from tests.fakefeed import FakeFeed as Feed, gt_multi

class Eng:
    def __init__(self): self.lines = []
    def running_users(self): return [1]
    def log(self, uid, kind, msg): self.lines.append((uid, kind, msg))

def pair(m, mc, liq=20000):
    return {"chainId": "solana", "baseToken": {"address": m}, "marketCap": mc, "priceUsd": mc / 1e9, "liquidity": {"usd": liq}}

def test_alerts():
    db = os.path.join(tempfile.mkdtemp(), "t.db")
    st = Store(db); feed = Feed(); eng = Eng()
    tr = AlertTracker(st, feed, eng)
    t0 = 1_800_000_000.0
    feed.tokens["A"] = {"symbol": "AAA", "mc_usd": 42000, "price_usd": 0.000042, "buys_m5": 80, "sells_m5": 20, "heat": {"score": 77}}
    assert tr.record("A", "heaters", now=t0)
    assert not tr.record("A", "heaters", now=t0 + 3600)          # dedupe within 24h
    assert tr.record("A", "smart", now=t0)                       # other source is its own alert
    assert tr.record("A", "heaters", now=t0 + 25 * 3600)         # after 24h it can alert again
    assert peak_mult(42000, 130000) == 3.095 and fmt_usd(42000) == "$42K"
    # peak 3.1x
    feed.pairs = [pair("A", 130000)]
    asyncio.run(tr.step(t0 + 120))
    rows = tr.stats(t0 + 130)["recent"]
    a = [r for r in rows if r["source"] == "heaters" and r["alert_ts"] == int(t0)][0]
    assert a["mult"] == 3.095 and a["peak_mc"] == 130000, a
    assert a["buys"] == 80 and a["heat_score"] == 77 and a["t2x_s"] == 120, a
    hits = [m for _, k, m in eng.lines if k == "hit"]
    assert len(hits) == 2 and hits[0] == "🎯 AAA hit 2x since Heaters alert ($42K → $130K)", hits  # heaters + smart
    # later drop: peak stays, no second 2x line
    feed.pairs = [pair("A", 3000, liq=200)]
    asyncio.run(tr.step(t0 + 240))
    a = [r for r in tr.stats(t0 + 250)["recent"] if r["source"] == "heaters" and r["alert_ts"] == int(t0)][0]
    assert a["status"] != "rug", a        # a 43x crash in one update is unconfirmed (suspect) until a 2nd source agrees
    feed.gt_json = gt_multi([("A", 3e-6, 150, 1e9, True, "pumpswap")])
    assert "A" in asyncio.run(feed.xcheck_once())
    asyncio.run(tr.step(t0 + 360))
    a = [r for r in tr.stats(t0 + 250)["recent"] if r["source"] == "heaters" and r["alert_ts"] == int(t0)][0]
    assert a["mult"] == 3.095 and a["status"] == "rug" and a["cur_mult"] < 0.1, a
    assert len([m for _, k, m in eng.lines if k == "hit"]) == 2
    s = tr.stats(t0 + 250)["sources"]["heaters"]["7d"]
    assert s["n"] == 2 and s["x2"] == 50.0 and s["rugged_pct"] == 50.0, s
    print("PASS test_alerts")

if __name__ == "__main__":
    test_alerts()
