"""📘 GMGN Guide: the free sniper estimate (app/snipers.py), its Helius budget lane and how the guide's step 3 uses it. No network."""
import asyncio
import os
import sys
import time

import pytest

sys.path.insert(0, os.path.dirname(__file__))
from app import guide, snipers, helius as hx  # noqa: E402
from test_guide import MINT, desk, walk  # noqa: E402

NOW = time.time()
LAUNCH = NOW - 5400


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    snipers.reset()
    monkeypatch.setattr(snipers, "PACE_S", 0)
    yield
    snipers.reset()


class Rpc:
    """first: token account -> seconds after launch of its first transaction (None = no answer, "busy" = a full page)."""
    enabled = True

    def __init__(self, first, slots=None):
        self.first, self.slots, self.calls = first, slots or {}, []

    async def _rpc(self, method, params, lane=None):
        a = params[0]
        self.calls.append(a)
        assert method == "getSignaturesForAddress" and lane == "snipers"
        f = self.first.get(a)
        if f is None:
            return None
        if f == "busy":
            return [{"blockTime": NOW, "slot": 9}] * snipers.SIG_LIMIT
        return [{"blockTime": NOW, "slot": 999}, {"blockTime": LAUNCH + f, "slot": self.slots.get(a, int(f) + 100)},
                {"blockTime": LAUNCH - 999, "slot": 1, "err": {"x": 1}}]         # a failed transaction never counts


def rep(pcts, **kw):
    return {"markets": [{"pubkey": "POOL", "lp": {"lpLockedPct": 100}}], "creator": "dev", "topHolders": [
        {"address": "A_POOL", "owner": "POOL", "pct": 40}, {"address": "A_DEV", "owner": "dev", "pct": 3},
        *({"address": a, "owner": "w" + a, "pct": p} for a, p in pcts.items())], **kw}


def run(pcts, first, launch=LAUNCH, slots=None):
    accs = snipers.accounts(rep(pcts), {"POOL"})
    h = Rpc(first, slots)
    asyncio.run(snipers.look(accs, h))
    return snipers.summarize(accs, launch), h


def test_counts_only_wallets_filled_at_launch_and_never_the_pool_or_dev():
    est, h = run({"a": 6.0, "b": 5.0, "c": 4.0}, {"a": 5, "b": 30, "c": 31})
    assert (est["snipers"], est["read"], est["total"]) == (11.0, 3, 3)
    assert h.calls == ["a", "b", "c"]
    asyncio.run(snipers.look(snipers.accounts(rep({"a": 6.0}), {"POOL"}), h))
    assert len(h.calls) == 3                                           # a first buy never changes: not asked twice


def test_unclear_answers_are_unknown_not_zero():
    pcts = {"a": 5.0, "b": 5.0, "c": 5.0, "d": 5.0}
    assert run(pcts, {})[0] is None                                    # Helius down
    snipers.reset()
    assert run(pcts, {"a": 5, "b": 5})[0] is None                      # half read
    snipers.reset()
    est, _ = run(pcts, {"a": 5, "b": 5, "c": 500, "d": "busy"})
    assert (est["snipers"], est["read"], est["total"]) == (10.0, 3, 4)
    snipers.reset()
    assert run(pcts, dict.fromkeys(pcts, 5), launch=None)[0] is None
    snipers.reset()
    assert run(pcts, {"a": -600, "b": 5, "c": 5, "d": 5})[0] is None   # held before "launch": it moved pools


def test_same_block_needs_three_wallets():
    first = {"a": 2, "b": 2, "c": 2, "d": 9, "e": 9}
    est, _ = run(dict.fromkeys(first, 2.0), first)
    assert est["same_block"] == 6.0


def test_stops_asking_when_helius_does_not_answer():
    pcts = {f"x{i}": 1.0 for i in range(20)}
    assert len(run(pcts, {})[1].calls) == 3


def test_step_three_uses_the_estimate():
    e = {"snipers": 25.0, "read": 18, "total": 20, "same_block": 12.0}
    w = walk(snipers_est=e)
    assert w["stop"]["text"] == "Step 3 ✗ snipers hold about 25%, limit 20%"
    w = walk(snipers_est={**e, "snipers": 12.0})
    vals = {r["k"]: r["value"] for r in w["steps"][2]["rules"]}
    assert w["pass"] and vals["snipers"] == "~12% (18 of 20 wallets checked)" and vals["same_block"] == 12.0
    assert not walk(snipers=30.0, snipers_est={**e, "snipers": 5.0})["pass"]        # the riskier number wins
    assert walk(sniper_until=time.time() + 60)["stop"]["text"] == "Step 3 ⏳ snipers not known yet"
    assert walk(sniper_until=time.time() - 1)["pass"]


def guided(first, **tok):
    d = desk(guide_top1=None, guide_top10=None, guide_at=None, **tok)
    d.feed.helius = Rpc(first)
    d.feed.tokens[MINT]["created_ms"] = LAUNCH * 1000

    async def inspect(m, tok=None, client=None, max_age=None):
        return {}

    async def report(m):
        assert not guide.walk(d.feed.tokens[MINT], d.cfg, 150.0)["pass"]          # held while the first check runs
        return rep({"a": 8.0, "b": 7.0, "c": 6.0})
    d.eng.rugs.inspect, d.eng.guide_report = inspect, report
    d.cfg = d.eng.cfg(d.uid)[0]
    return d


def test_agent_skips_a_sniped_coin_and_buys_a_clean_one():
    for first, bought in (({"a": 5, "b": 5, "c": 5}, 0), ({"a": 500, "b": 5, "c": 900}, 1), ({}, 1)):
        snipers.reset()
        d = guided(first)
        d.tick()
        assert not d.held()
        asyncio.run(d.eng.guide_fetch(MINT, d.cfg))
        d.tick()
        assert len(d.held()) == bought, (first, d.reasons())


def test_no_credits_spent_on_a_coin_another_rule_stops_or_without_a_key():
    d = guided({"a": 5}, sell_tax_pct=9.0)
    asyncio.run(d.eng.guide_fetch(MINT, d.cfg))
    assert d.feed.helius.calls == []
    d = guided({"a": 5})
    d.feed.helius.enabled = False
    t = d.feed.tokens[MINT]

    async def report(m):
        return rep({"a": 9.0})
    d.eng.guide_report = report
    asyncio.run(d.eng.guide_fetch(MINT, d.cfg))
    assert d.feed.helius.calls == [] and "sniper_until" not in t and guide.walk(t, d.cfg, 150.0)["pass"]


def test_slow_helius_is_cut_off():
    d = guided({"a": 5, "b": 5, "c": 5})

    async def slow(*a, **k):
        await asyncio.sleep(5)
    d.feed.helius._rpc = slow
    t0 = time.time()
    asyncio.run(d.eng.guide_fetch(MINT, d.cfg, early_s=0.05))
    assert time.time() - t0 < 2 and "snipers_est" not in d.feed.tokens[MINT]


def test_lane_keeps_other_lookups_and_a_quarter_of_the_day(monkeypatch, tmp_path):
    monkeypatch.setenv("HELIUS_API_KEY", "k")
    monkeypatch.setenv("HELIUS_USAGE_PATH", str(tmp_path / "u.json"))
    monkeypatch.setenv("HELIUS_DAILY_CAP", "40")
    h = hx.Helius()

    class R:
        status_code = 200
        def raise_for_status(self): pass
        def json(self): return {"result": []}

    class C:
        async def post(self, *a, **k): return R()
    h.client = C()

    async def go():
        lane = [await h._rpc("getSignaturesForAddress", ["a"], lane="snipers") for _ in range(40)]
        rest = [await h._rpc("getTokenSupply", ["a"]) for _ in range(12)]
        return sum(x is not None for x in lane), sum(x is not None for x in rest)
    assert asyncio.run(go()) == (30, 10)                               # 10 of 40 credits left; the normal 10 a minute still work


def test_early_alert_data_on_the_coin_is_left_alone():
    d = guided({"a": 500, "b": 5, "c": 900}, early={"score": 77})
    asyncio.run(d.eng.guide_fetch(MINT, d.cfg))
    t = d.feed.tokens[MINT]
    assert t["early"] == {"score": 77} and t["snipers_est"]["snipers"] == 7.0
