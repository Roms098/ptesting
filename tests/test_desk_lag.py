"""Desk lag: only the Pulse page polls Pulse, its coins are built once per answer, the polled answers skip FastAPI's slow
encoder, and the rug check reuses one HTTP client per event loop."""
import asyncio
import datetime
import json
import os
import time

os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""

import httpx  # noqa: E402

from app import rugfilter  # noqa: E402


def test_rug_check_reuses_one_http_client_per_loop(monkeypatch):
    made = []
    real = httpx.AsyncClient

    class Counting(real):
        def __init__(self, *a, **k):
            made.append(1)
            super().__init__(*a, **k)

    async def no_network(client, mint, tok):
        return None, None, None

    monkeypatch.setattr(rugfilter.httpx, "AsyncClient", Counting)
    monkeypatch.setattr(rugfilter, "_gather", no_network)
    rf = rugfilter.RugFilter()

    async def three_coins():
        for m in ("A", "B", "C"):
            await rf.inspect(m, {"mint": m})

    asyncio.run(three_coins())
    assert len(made) == 1                      # not one new client (and TLS setup) per coin
    asyncio.run(rf.inspect("D", {"mint": "D"}))
    assert len(made) == 2                      # a new event loop gets a client that belongs to it


def test_pulse_builds_each_coin_once(monkeypatch):
    from app import main

    built = []
    real = main.public_token

    def counting(t):
        built.append(t["mint"])
        return real(t)

    now_ms = time.time() * 1000
    toks = {m: {"mint": m, "symbol": m, "name": "Coin " + m, "created_ms": now_ms - 60_000, "mc_usd": 5000,
                "tx_m5": 0, "vol_m5": 0, "source": "live", "price_ts": time.time()} for m in ("A", "B", "C")}
    monkeypatch.setattr(main, "public_token", counting)
    monkeypatch.setattr(main.feed, "tokens", toks)
    monkeypatch.setattr(main.feed, "lists", {"new": ["A", "B"], "stretch": [], "migrated": [],
                                             "trending": ["A", "C"]})

    out = json.loads(asyncio.run(main.pulse(cu={"id": 1})).body)
    assert len(built) == len(set(built)) == 3  # "A" sits in two lists: built once, not twice
    listed = [c["mint"] for lst in out["lists"].values() for c in lst]
    assert listed.count("A") == 2              # still shown in both lists


def test_fast_answers_are_the_same_json():
    from fastapi.encoders import jsonable_encoder
    from fastapi.responses import JSONResponse

    from app import main

    odd = {"a": {1}, "t": datetime.datetime(2026, 12, 24), 5: ("x", None, 1.5), "ñ": "🪞", "tup": (1, [True])}
    for data in (odd, main.engine.view(1)):
        assert main.FastJSON(data).body == JSONResponse(jsonable_encoder(data)).body
    for handler in (main.pulse, main.agent_state):
        assert isinstance(asyncio.run(handler(cu={"id": 1})), main.FastJSON)


def test_only_the_pulse_page_polls_pulse():
    page = open("web/app.js", encoding="utf-8").read()
    timer = page[page.index("if (document.hidden) return;   // phone screen off"):].split("}, 5000);")[0]
    assert 'if (state.route === "pulse") loadPulse();' in timer and timer.count("loadPulse(") == 1
    assert 'if (name === "pulse") { renderPulse(); if (state.pulse) loadPulse(); }' in page      # fresh again when you open it
