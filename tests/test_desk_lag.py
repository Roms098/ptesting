"""Desk lag: only the Pulse page polls Pulse, its coins are built once per answer, the polled answers skip FastAPI's slow
encoder, and the rug check reuses one HTTP client per event loop. The Lab and the desk don't wait for the phone's storage on every
save, a Lab step builds each coin once, and a bot's stats are worked out again only when they can have changed."""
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


def _lab(tmp_path, monkeypatch, tokens=None, lists=None):
    import types

    from app import lablive

    feed = types.SimpleNamespace(tokens=tokens or {}, lists=lists or {}, sol_usd=150.0)
    lab = lablive.LabLive(feed, path=str(tmp_path / "lab.db"))
    lab.open()
    return lab


def test_saves_do_not_wait_for_the_storage(tmp_path, monkeypatch):
    from app.store import Store

    for db in (_lab(tmp_path, monkeypatch).conn, Store(str(tmp_path / "paper.db")).db):
        assert db.execute("PRAGMA journal_mode").fetchone()[0] == "wal"        # the mode that keeps NORMAL safe
        assert db.execute("PRAGMA synchronous").fetchone()[0] == 1             # NORMAL, not FULL (2)


def test_lab_step_builds_each_coin_once(tmp_path, monkeypatch):
    from app import lablive

    built = []
    real = lablive.public_token
    monkeypatch.setattr(lablive, "public_token", lambda t: built.append(t["mint"]) or real(t))
    now = time.time()
    toks = {m: {"mint": m, "symbol": m, "name": m, "created_ms": (now - 600) * 1000, "mc_usd": 5e4, "liq_usd": 2e4, "price_usd": 1e-4,
                "source": "live", "price_ts": now} for m in ("A", "B", "C")}
    lab = _lab(tmp_path, monkeypatch, toks, {"new": ["A", "B"], "stretch": ["A"], "migrated": [], "trending": ["C", "A"]})
    out = lab.candidates(now)
    assert sorted(built) == ["A", "B", "C"] and set(out) == {"A", "B", "C"}
    assert lab._discover() == ["A", "B", "C"]                                  # same order as before


def test_lab_stats_follow_new_trades_and_a_new_champion(tmp_path, monkeypatch):
    from app import labsim

    lab = _lab(tmp_path, monkeypatch)
    runs = []
    real = labsim.stats
    monkeypatch.setattr(labsim, "stats", lambda t: runs.append(1) or real(t))

    def card():
        return next(t for t in lab.view()["traders"] if t["trader"] == "runner")

    def trade(pid, pnl):
        lab.store.x("INSERT INTO trades(pid,trader,role,mint,symbol,entry_ts,exit_ts,pnl,pnl_pct,hold_s,reason) "
                    "VALUES(?,'runner','champion','M','M',1,2,?,1,1,'tp')", pid, pnl)

    first = card()
    pid, had = first["champion_pid"], first["stats"]["trades"]
    n = len(runs)
    card()
    assert len(runs) - n <= 1                                                  # nothing new: no bot is worked out again
    trade(pid, 0.01)
    assert card()["stats"]["trades"] == had + 1 and card()["exit_reasons"]["tp"] >= 1
    lab.store.x("UPDATE param_sets SET role='retired', status='closed' WHERE pid=?", pid)
    new = lab.store.x("INSERT INTO param_sets(trader,params,role,created_ts,status,changes,balance,entries) "
                      "VALUES('runner','{}','champion',1,'active','{}',1,1)")
    assert card()["champion_pid"] == new and card()["stats"]["trades"] == 0    # the new settings start from zero
