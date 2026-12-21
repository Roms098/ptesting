"""Jupiter tokens v2 search fills holders / top10 / dev / authorities / picture for up to 100 Pulse coins per call."""
import os
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app.feeds import Feed


def test_apply_jup_audit_fills_missing_fields():
    f = Feed()
    f.tokens = {"A": {"mint": "A"}, "B": {"mint": "B", "image": "keep.png", "dev_pct": 1.0}}
    n = f.apply_jup_audit([
        {"id": "A", "holderCount": 412, "icon": "a.png",
         "audit": {"topHoldersPercentage": 23.456, "devBalancePercentage": 2.5, "mintAuthorityDisabled": True, "freezeAuthorityDisabled": False}},
        {"id": "B", "holderCount": 9, "icon": "b.png", "audit": {"devBalancePercentage": 9}},
        {"id": "NOT_LISTED", "holderCount": 1},
    ])
    a, b = f.tokens["A"], f.tokens["B"]
    assert n == 2
    assert a["holders"] == 412 and a["top10"] == 23.5 and a["dev_pct"] == 2.5 and a["image"] == "a.png"
    assert a["mint_auth"] is False and a["freeze_auth"] is True
    assert b["image"] == "keep.png" and b["dev_pct"] == 1.0 and b["holders"] == 9   # existing values not overwritten


async def test_enrich_jup_once_batches_100_and_waits_before_reasking():
    f = Feed()
    f.lists = {"new": [f"M{i}" for i in range(150)], "stretch": [], "migrated": []}
    f.tokens = {m: {"mint": m} for m in f.lists["new"]}
    asked = []

    async def fake(name, url, params=None):
        asked.append(params["query"].split(","))
        return [{"id": m, "holderCount": 5} for m in asked[-1]]
    f._get_json = fake
    assert await f.enrich_jup_once() == 100
    assert await f.enrich_jup_once() == 50          # the rest, not the same 100 again
    assert await f.enrich_jup_once() == 0           # all asked recently
    assert len(asked[0]) == 100 and not set(asked[0]) & set(asked[1])
    assert f.tokens["M149"]["holders"] == 5
