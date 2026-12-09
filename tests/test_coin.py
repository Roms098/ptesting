"""Coin detail calculations: top-N %, buy pressure, tags, stack bar, supply held, trades. No network."""
import os
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app.coin import (top_n_pct, stack_bar, buy_pressure, holder_tags, supply_held, cluster_view, rug_status,
                      parse_trades, short)

H = [{"owner": "POOL", "pct": 40.0, "pool": True},
     {"owner": "DEV", "pct": 9.0}, {"owner": "A", "pct": 6.0, "insider": True}, {"owner": "B", "pct": 5.0},
     {"owner": "C", "pct": 4.0}, {"owner": "D", "pct": 3.0}, {"owner": "E", "pct": 2.0}, {"owner": "F", "pct": 1.0},
     {"owner": "G", "pct": 1.0}, {"owner": "H", "pct": 1.0}, {"owner": "I", "pct": 1.0}, {"owner": "J", "pct": 1.0}]

def test_top_n_and_stack():
    t = top_n_pct(H)                          # pool excluded
    assert t == {"top1": 9.0, "top3": 20.0, "top5": 27.0, "top10": 33.0}, t
    assert stack_bar(H) == {"top3": 20.0, "mid": 13.0, "rest": 67.0}
    assert top_n_pct([])["top1"] is None and stack_bar([]) is None

def test_buy_pressure():
    now = 1000.0
    tr = [{"ts": 990, "side": "buy", "usd": 300}, {"ts": 980, "side": "sell", "usd": 100}, {"ts": 100, "side": "buy", "usd": 9999}]
    p = buy_pressure(tr, now, 300)
    assert p["buy_pct"] == 75 and p["n"] == 2 and p["sell_usd"] == 100, p
    assert buy_pressure([], now) is None

def test_tags_and_supply():
    assert holder_tags({"owner": "DEV"}, set(), "DEV", set()) == ["Dev"]
    assert holder_tags({"owner": "A", "insider": True}, {"A"}, None, {"A"}) == ["Insider", "New", "Smart"]
    assert holder_tags({"owner": "P", "pool": True}, set(), None, set()) == ["Pool"]
    hs = [dict(h, tags=holder_tags(h, set(), "DEV", {"B"})) for h in H]
    sh = supply_held(hs, 9.0, {}, 3)
    assert sh["dev"] == 9.0 and sh["insiders"] == 6.0 and sh["fresh"] == 5.0 and sh["bundles"] is None, sh
    assert supply_held(hs, None, {"dev_pct": 4.2}, 0)["dev"] == 4.2 and supply_held(hs, None, {}, 0)["fresh"] is None
    cv = cluster_view(hs)
    assert cv["clustered_pct"] == 6.0 and cv["grouped"] and len(cv["bubbles"]) == 11

def test_rug_and_trades():
    assert rug_status({"risks": [{"level": "warn", "name": "Mutable"}]}, {})["status"] == "Clean"
    r = rug_status({"mintAuthority": "x", "risks": [{"level": "danger", "name": "Low liquidity"}]}, {})
    assert r["status"] == "Flagged" and len(r["reasons"]) == 2
    assert rug_status(None, {})["status"] is None and rug_status(None, {"rug_ok": False})["status"] == "Flagged"
    rows = [{"attributes": {"kind": "buy", "volume_in_usd": "120.5", "price_to_in_usd": "0.00013", "tx_from_address": "EbYfxxxxxxxxnmE2",
                            "block_timestamp": "2026-12-09T13:00:05Z"}},
            {"attributes": {"kind": "sell", "volume_in_usd": "40", "price_from_in_usd": "0.00012", "price_to_in_usd": "1",
                            "tx_from_address": "W2", "block_timestamp": "2026-12-09T13:00:01Z"}}, {"attributes": {"kind": "add"}}]
    t = parse_trades(rows, 1e9)
    assert [x["side"] for x in t] == ["buy", "sell"] and t[0]["mc"] == 130000 and t[1]["mc"] == 120000, t
    assert short("EbYfxxxxxxxxnmE2") == "EbYf…nmE2"

if __name__ == "__main__":
    test_top_n_and_stack(); test_buy_pressure(); test_tags_and_supply(); test_rug_and_trades(); print("PASS test_coin")


def test_fresh_check_budget():
    import asyncio
    from app.coin import CoinData, FRESH_BATCH

    class H:
        enabled = True
        def __init__(self): self.calls = 0
        async def _rpc(self, m, p):
            self.calls += 1
            return [1, 2] if p[0] == "NEW" else list(range(10))

    class F: pass
    f = F(); f.helius = H(); f.tokens = {}
    cd = CoinData(f)
    owners = ["NEW"] + [f"OLD{i}" for i in range(10)]
    fresh = asyncio.run(cd.check_fresh(owners))
    assert fresh == {"NEW"} and f.helius.calls == FRESH_BATCH, (fresh, f.helius.calls)   # budget cap per refresh
    asyncio.run(cd.check_fresh(owners))                                                  # next refresh fills more, cached ones not repeated
    assert f.helius.calls == min(len(owners), 2 * FRESH_BATCH)


if __name__ == "__main__":
    test_fresh_check_budget(); print("PASS fresh")
