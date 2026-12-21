"""Holder wallet age (Helius getSignaturesForAddress, cached) on the token page, and the Lab rug guard ban when
5+ of a coin's top holders are brand-new wallets."""
import asyncio
import time

from app import labsim, walletage
from app.rugfilter import _parse_rugcheck

NOW = time.time()


class FakeHelius:
    enabled = True

    def __init__(self, txs):
        self.txs, self.calls = txs, 0

    async def _rpc(self, method, params):
        self.calls += 1
        n, oldest_h = self.txs[params[0]]
        # newest first, like getSignaturesForAddress; the oldest tx is oldest_h hours ago
        rows = [{"blockTime": int(NOW - oldest_h * 3600 * i / max(n - 1, 1))} for i in range(n)]
        return rows[:params[1]["limit"]]


def test_age_exact_for_small_wallets_and_lower_bound_for_busy_ones():
    walletage.reset()
    h = FakeHelius({"new": (3, 2), "old": (500, 2000), "empty": (0, 0)})
    assert asyncio.run(walletage.look(["new", "old", "empty", "new"], h, max_calls=10, now=NOW)) == 3
    a = walletage.info("new", NOW)
    assert a["fresh"] and a["exact"] and 1.5 * 3600 < a["age_s"] <= 2 * 3600 + 5
    b = walletage.info("old", NOW)
    assert not b["fresh"] and not b["exact"] and b["age_s"] > 0
    assert walletage.info("empty", NOW)["fresh"] and walletage.info("empty", NOW)["age_s"] is None
    assert asyncio.run(walletage.look(["new"], h, max_calls=10, now=NOW + 60)) == 0          # cached
    assert walletage.age_label(a) == "2h" and walletage.age_label(b).startswith("≥")
    walletage.reset()


def test_budget_limits_calls():
    walletage.reset()
    h = FakeHelius({f"w{i}": (3, 1) for i in range(10)})
    assert asyncio.run(walletage.look([f"w{i}" for i in range(10)], h, max_calls=4, now=NOW)) == 4 and h.calls == 4
    walletage.reset()


def test_rugcheck_report_keeps_top_owner_wallets():
    info = {}
    _parse_rugcheck(info, {"score_normalised": 5, "topHolders": [{"owner": "o1", "pct": 4.0}, {"owner": "o2", "pct": 3.0},
                                                                 {"address": "x", "pct": 2.0}]})
    assert info["top_owners"] == ["o1", "o2"]


def test_lab_bans_coins_with_five_brand_new_top_holders():
    book = labsim.RugBook()
    book.creator_of = {"bad": {"symbol": "BAD", "fresh_holders": 5, "fresh_checked": 10},
                       "ok": {"symbol": "OK", "fresh_holders": 2, "fresh_checked": 10}}.get
    assert book.banned("bad", NOW) and "5 of the top 10 holders" in book.events[0]["why"]
    assert not book.banned("ok", NOW)
    assert book.view(NOW)["fresh_bans"] == 1
