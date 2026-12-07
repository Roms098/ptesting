"""Local tests for PumpPortal parsing, paper quotes, and optional Helius (no Telegram, no keys required)."""
from __future__ import annotations

import asyncio
import json
import logging
import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
os.environ["DESK_SKIP_DOTENV"] = "1"
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""
os.environ["HELIUS_API_KEY"] = ""
os.environ["DEV_AUTH"] = "1"
os.environ["DB_PATH"] = "/tmp/ddp-portal-test.db"

from app import helius as helius_mod
from app.feeds import Feed
from app.helius import Helius
from app.pumpportal import PumpPortal, bonding_from_event, classify, price_sol_from_event
from app.secretslog import RedactSecretsFilter
from app.store import Store

CREATE = {
    "signature": "sigcreate",
    "mint": "MintNew11111111111111111111111111111111111",
    "traderPublicKey": "Creator111",
    "txType": "create",
    "name": "Test Cat",
    "symbol": "TCAT",
    "uri": "https://example.com/meta.json",
    "initialBuy": 100000000,
    "solAmount": 1,
    "bondingCurveKey": "Curve111",
    "vTokensInBondingCurve": 900000000,
    "vSolInBondingCurve": 31,
    "marketCapSol": 32.7,
}
STRETCH_TRADE = {
    "mint": "MintStretch1111111111111111111111111111111",
    "txType": "buy",
    "solAmount": 2.0,
    "tokenAmount": 20_000_000,
    "vTokensInBondingCurve": 400000000,
    "vSolInBondingCurve": 80,
    "marketCapSol": 280,
    "name": "Almost",
    "symbol": "ALMS",
}
MIGRATE = {
    "mint": "MintNew11111111111111111111111111111111111",
    "txType": "migration",
    "pool": "pump-amm",
}


def test_parsers():
    assert classify(CREATE) == "create"
    assert classify(STRETCH_TRADE) == "buy"
    assert classify(MIGRATE) == "migrate"
    b = bonding_from_event(CREATE)
    assert 0 <= b < 10, b
    b2 = bonding_from_event(STRETCH_TRADE)
    assert b2 >= 35, b2
    assert bonding_from_event(MIGRATE) == 100
    ps = price_sol_from_event(CREATE)
    assert ps and abs(ps - 31 / 900000000) < 1e-12
    print("parsers ok", b, b2, ps)


def test_feed_lists_and_quote():
    feed = Feed()
    feed.sol_usd = 60.0
    ev = {**CREATE, "_kind": "create", "_bonding": bonding_from_event(CREATE),
          "_price_sol": price_sol_from_event(CREATE)}
    feed.apply_portal_event(ev)
    assert ev["mint"] in feed.lists["new"]
    assert ev["mint"] not in feed.lists["stretch"]
    q = asyncio.get_event_loop().run_until_complete(feed.quote(ev["mint"], max_age=5))
    assert q and q["price_sol"] == ev["_price_sol"]
    ev2 = {**STRETCH_TRADE, "_kind": "buy", "_bonding": bonding_from_event(STRETCH_TRADE),
           "_price_sol": price_sol_from_event(STRETCH_TRADE)}
    feed.apply_portal_event(ev2)
    assert ev2["mint"] in feed.lists["stretch"]
    ev3 = {**MIGRATE, "_kind": "migrate", "_bonding": 100.0, "_price_sol": ev["_price_sol"]}
    feed.apply_portal_event(ev3)
    assert ev["mint"] in feed.lists["migrated"]
    assert ev["mint"] not in feed.lists["new"]
    # paper fill uses portal price
    tok = asyncio.get_event_loop().run_until_complete(feed.quote(ev2["mint"]))
    st = Store("/tmp/ddp-portal-test.db")
    r = st.buy(1000, tok, 0.2, slippage=50, sol_usd=60.0)
    assert r["side"] == "buy" and r["tokens"] > 0
    print("lists+paper buy ok", r["sol"], r["impact_pct"], "lists", {k: len(v) for k, v in feed.lists.items()})
    asyncio.get_event_loop().run_until_complete(feed.client.aclose())
    asyncio.get_event_loop().run_until_complete(feed.helius.close())


def test_helius_mock():
    import httpx

    async def handler(request: httpx.Request) -> httpx.Response:
        assert "api-key=" in str(request.url)
        body = json.loads(request.content)
        method = body["method"]
        if method == "getTokenSupply":
            data = {"value": {"uiAmount": 1_000_000_000, "decimals": 6, "amount": "1000000000000000"}}
        elif method == "getTokenLargestAccounts":
            data = {"value": [{"uiAmount": 400_000_000}, {"uiAmount": 100_000_000}, {"uiAmount": 50_000_000}]}
        elif method == "getTokenAccounts":
            data = {"total": 1234, "token_accounts": []}
        else:
            return httpx.Response(400, json={"error": "unknown"})
        return httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "result": data})

    os.environ["HELIUS_API_KEY"] = "test-helius-key-not-real"
    h = Helius()
    assert h.enabled
    h.client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    # swap URL to dummy — transport intercepts anyway
    info = asyncio.get_event_loop().run_until_complete(h.holders("Mint111"))
    asyncio.get_event_loop().run_until_complete(h.close())
    os.environ["HELIUS_API_KEY"] = ""
    assert info["holders"] == 1234
    # 550M / 1B = 55%
    assert info["top10"] == 55.0
    print("helius mock ok", info)


def test_helius_unset_is_quiet():
    os.environ.pop("HELIUS_API_KEY", None)
    # reload enable flag
    h = helius_mod.Helius()
    assert h.enabled is False
    out = asyncio.get_event_loop().run_until_complete(h.holders("Mint111"))
    assert out is None
    print("helius unset skips quietly")


def test_secret_filter():
    rec = logging.LogRecord("helius", logging.WARNING, __file__, 1,
                            "POST https://mainnet.helius-rpc.com/?api-key=supersecret123", (), None)
    RedactSecretsFilter().filter(rec)
    assert "supersecret123" not in rec.getMessage()
    assert "api-key=***" in rec.getMessage()
    rec2 = logging.LogRecord("httpx", logging.INFO, __file__, 1,
                             "https://api.telegram.org/bot111111111:AA" + "A" * 35 + "/getMe", (), None)
    RedactSecretsFilter().filter(rec2)
    assert "AA" + "A" * 10 not in rec2.getMessage() or "<redacted-token>" in rec2.getMessage()
    print("secret filter ok")


async def test_mock_ws_and_reconnect():
    import websockets
    from websockets.asyncio.server import serve

    events = []

    async def handler(ws):
        subs = []
        try:
            while True:
                raw = await ws.recv()
                subs.append(json.loads(raw))
                if len(subs) >= 2:
                    await ws.send(json.dumps(CREATE))
                    await ws.send(json.dumps(MIGRATE))
                    break
        except Exception:
            return

    async with serve(handler, "127.0.0.1", 18790):
        os.environ["PUMPPORTAL_WS"] = "ws://127.0.0.1:18790"
        # re-import URL? PumpPortal reads WS_URL at connect time from module global
        import app.pumpportal as pp
        pp.WS_URL = "ws://127.0.0.1:18790"
        portal = PumpPortal(lambda ev: events.append(ev))
        portal.start()
        for _ in range(50):
            if len(events) >= 2:
                break
            await asyncio.sleep(0.1)
        await portal.stop()
    kinds = [e.get("_kind") for e in events]
    assert "create" in kinds and "migrate" in kinds, kinds
    print("mock websocket ok", kinds, "connected_was", portal.counts)


async def test_real_portal_briefly():
    import app.pumpportal as pp
    pp.WS_URL = "wss://pumpportal.fun/api/data"
    events = []
    portal = PumpPortal(lambda ev: events.append(ev))
    portal.start()
    await asyncio.sleep(8)
    st = portal.status()
    await portal.stop()
    print("real pumpportal", st, "events", len(events))
    return st, events


def main():
    test_parsers()
    test_feed_lists_and_quote()
    test_helius_mock()
    test_helius_unset_is_quiet()
    test_secret_filter()
    asyncio.get_event_loop().run_until_complete(test_mock_ws_and_reconnect())
    st, ev = asyncio.get_event_loop().run_until_complete(test_real_portal_briefly())
    print("DONE")


if __name__ == "__main__":
    main()
