"""Shadow live: paper Agent trades are quoted as real Jupiter swaps and the gap is logged. Fully local: Jupiter/RPC are faked."""
import asyncio
import os
import tempfile
import time
os.environ["RUN_BOT"] = "0"

from app import real, shadowlive
from app.store import Store

MINT = "ShadowMint111111111111111111111111111111pump"


class FakeResp:
    def __init__(self, code, body):
        self.status_code, self._b = code, body

    def json(self):
        return self._b


class FakeClient:
    code = 200
    out_buy = 900_000_000        # raw tokens for the buy quote (6 decimals -> 900 tokens)
    out_sell = 95_000_000        # lamports for the sell quote

    def __init__(self, *a, **k): pass
    async def __aenter__(self): return self
    async def __aexit__(self, *a): return False

    async def get(self, url, params=None, headers=None, timeout=None):
        if FakeClient.code != 200:
            return FakeResp(FakeClient.code, {})
        out = FakeClient.out_buy if params["outputMint"] == MINT else FakeClient.out_sell
        return FakeResp(200, {"outAmount": str(out), "priceImpactPct": "0.012", "routePlan": [{"swapInfo": {"label": "Meteora"}}]})


async def fake_rpc(client, method, params):
    return {"value": {"decimals": 6}}


def tok():
    return {"mint": MINT, "symbol": "SHDW", "price_sol": 0.0001, "price_usd": 0.015, "price_ts": time.time(), "liq_usd": 40000, "mc_usd": 60000}


def setup(monkeypatch, enabled=True):
    monkeypatch.setattr(shadowlive.httpx, "AsyncClient", FakeClient)
    monkeypatch.setattr(real, "rpc", fake_rpc)
    FakeClient.code = 200
    st = Store(os.path.join(tempfile.mkdtemp(), "t.db"))
    st.user(1)
    sh = shadowlive.Shadow(st, lambda uid: {"shadow_live": enabled})
    return st, sh


def trade(st, source="agent"):
    async def go():
        st.buy(1, tok(), 0.1, 10, 150.0, source=source)
        await asyncio.sleep(0.2)
        st.sell(1, tok(), 100, 10, 150.0, source=source)
        await asyncio.sleep(1.2)
    asyncio.run(go())


def test_buy_and_sell_are_quoted_and_the_gap_is_logged(monkeypatch):
    st, sh = setup(monkeypatch)
    trade(st)
    s = sh.summary(1)
    assert s["trades"] == 2 and s["quoted"] == 2 and s["failed"] == 0
    assert s["buy_gap_pct"] is not None and s["sell_gap_pct"] is not None
    assert s["recent"][0]["route"] == "Meteora" and s["recent"][0]["impact_pct"] == 1.2
    assert s["round_trip_drag_pct"] is not None and s["fee_per_trade_sol"] > 0


def test_nothing_is_recorded_when_disabled_or_not_an_agent_trade(monkeypatch):
    st, sh = setup(monkeypatch, enabled=False)
    trade(st)
    assert sh.summary(1)["trades"] == 0
    st2, sh2 = setup(monkeypatch, enabled=True)
    trade(st2, source="manual")
    assert sh2.summary(1)["trades"] == 0


def test_a_failed_quote_is_logged_not_raised(monkeypatch):
    st, sh = setup(monkeypatch)
    FakeClient.code = 429
    trade(st)
    s = sh.summary(1)
    assert s["trades"] == 2 and s["quoted"] == 0 and s["failed"] == 2
    assert "rate limited" in s["recent"][0]["error"]


def test_hook_never_breaks_a_paper_trade(monkeypatch):
    st, sh = setup(monkeypatch)
    st.trade_hooks.append(lambda *a: 1 / 0)
    r = st.buy(1, tok(), 0.1, 10, 150.0, source="agent")      # no running loop here: hook must skip quietly, and a bad hook must not raise
    assert r["side"] == "buy" and st.position(1, MINT)
