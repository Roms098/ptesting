"""Live trades feed: CoinData.live returns tape swaps newer than `since`, newest first, with the wallet kept."""
import os, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app.coin import CoinData
from app.feeds import Feed


def test_live_returns_only_newer_swaps_newest_first_with_wallet():
    c = CoinData(Feed())
    now = time.time()
    c.remember_trades("M", [{"ts": now - 30, "side": "buy", "usd": 10, "tx": "a", "wallet": "W1aaaaaaaaaaaaaaaaaaaaaaaaaaaa"},
                            {"ts": now - 5, "side": "sell", "usd": 4, "tx": "b", "wallet": "W2bbbbbbbbbbbbbbbbbbbbbbbbbbbb"}], now)
    d = c.live("M", 0)
    assert [t["tx"] for t in d["trades"]] == ["b", "a"] and d["trades"][0]["w"]
    assert [t["tx"] for t in c.live("M", now - 10)["trades"]] == ["b"]
    assert c.live("M", now)["trades"] == []
    assert c.live("UNKNOWN", 0)["trades"] == []
