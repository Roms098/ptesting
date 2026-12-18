"""Grok Core: owner-controlled AI core trader for the PAPER desk. All xAI calls are mocked (no network)."""
import asyncio
import json
import logging
import os
import tempfile
import time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""

import pytest

from app import grok_core as gc
from app.agent import AgentEngine
from app.chat import DeskChat, PERSONAS
from app.grok_core import GrokCore, clean_patch
from app.store import Store

KEY = "xai-TESTSECRET-0123456789abcdef"
MINT = "GrokMint11111111111111111111111111111pump"
MINT2 = "GrokMint22222222222222222222222222222pump"


class Feed:
    def __init__(self):
        self.tokens, self.lists, self.sol_usd, self.status = {}, {"new": [], "stretch": [], "migrated": []}, 150.0, {}
        self.quote_cache = {}

    async def prices(self, mints):
        return {}

    async def quote(self, mint, max_age=5.0):
        return self.tokens.get(mint)


def tok(mint, sym, now=None):
    now = now or time.time()
    return {"mint": mint, "symbol": sym, "source": "pump", "price_sol": 0.0000004, "price_usd": 0.00006, "price_ts": now,
            "liq_usd": 30000, "mc_usd": 60000, "buys_m5": 40, "sells_m5": 20, "vol_m5": 3000, "chg_m5": 5}


class FakeXAI:
    """Stands in for GrokCore._post: records payloads, returns queued Responses API bodies."""
    def __init__(self, replies=None, code=200):
        self.payloads, self.replies, self.code, self.timeouts = [], list(replies or []), code, []

    async def __call__(self, payload, timeout=None):
        self.payloads.append(payload)
        self.timeouts.append(timeout)
        if self.code != 200:
            return self.code, {"error": "nope"}
        body = self.replies.pop(0) if self.replies else {"reply": "ok"}
        text = body if isinstance(body, str) else json.dumps(body)
        return 200, {"output": [{"type": "x_search_call"}, {"type": "message", "content": [{"type": "output_text", "text": text}]}]}


@pytest.fixture
def desk(monkeypatch):
    monkeypatch.setenv("XAI_API_KEY", KEY)
    for k in ("GROK_CALLS_PER_MIN", "GROK_MAX_PER_DAY", "GROK_X_CACHE_S", "GROK_CORE_MODEL", "GROK_TUNE_MODEL"):
        monkeypatch.delenv(k, raising=False)
    d = tempfile.mkdtemp()
    st, f = Store(os.path.join(d, "t.db")), Feed()
    st.user(1)
    eng = AgentEngine(st, f)
    chat = DeskChat(st, f, eng)
    g = GrokCore(st, eng, chat, f)
    eng.grok, chat.grok = g, g
    fx = FakeXAI()
    g._post = fx
    return st, f, eng, chat, g, fx, d


def ask(chat, text):
    return asyncio.run(chat.ask(1, text))


def grok_msgs(chat):
    return [m["text"] for m in chat.messages(1) if m["who"] == "grok"]


def hold(st, f, eng, mint=MINT, sym="GROKY"):
    f.tokens[mint] = tok(mint, sym)
    return asyncio.run(eng.grok_buy(1, mint, "test"))


# ------------------------------------------------------------------ state
def test_default_stopped_and_persona():
    assert PERSONAS["grok"] == {"name": "Grok Core", "role": "Core Trader", "tint": "cyan", "icon": "grok"}


def test_state_persists_across_reload(desk):
    st, f, eng, chat, g, fx, d = desk
    assert g.get(1)["state"] == "stopped"
    for state in ("running", "paused", "stopped", "paused"):
        g.set_state(1, state)
        st2 = Store(os.path.join(d, "t.db"))
        g2 = GrokCore(st2, AgentEngine(st2, f), None, f)
        assert g2.get(1)["state"] == state
    g.update(1, exit_gate=False, tune_interval_s=5)
    g3 = GrokCore(Store(os.path.join(d, "t.db")), eng, None, f)
    assert g3.get(1)["exit_gate"] is False and g3.get(1)["tune_interval_s"] == gc.TUNE_MIN_S
    with pytest.raises(ValueError):
        g.update(1, state="yolo")


# ------------------------------------------------------------------ chat commands
def test_chat_stop_pause_resume_status_without_api_calls(desk):
    st, f, eng, chat, g, fx, _ = desk
    out = ask(chat, "resume grok")
    assert g.get(1)["state"] == "running" and out[-1]["who"] == "grok" and "running" in out[-1]["text"]
    out = ask(chat, "/pause grok")
    assert g.get(1)["state"] == "paused" and "paper desk keeps running normally" in out[-1]["text"]
    out = ask(chat, "stop grok")
    assert g.get(1)["state"] == "stopped" and "keeps running normally" in out[-1]["text"]
    ask(chat, "/start grok")
    assert g.get(1)["state"] == "running"
    ask(chat, "grok pause")
    assert g.get(1)["state"] == "paused"
    out = ask(chat, "grok status")
    assert "Grok Core: paused" in out[-1]["text"] and "calls today 0/200" in out[-1]["text"]
    assert fx.payloads == []   # all deterministic, zero xAI calls


def test_resume_warns_without_key(desk, monkeypatch):
    st, f, eng, chat, g, fx, _ = desk
    monkeypatch.delenv("XAI_API_KEY")
    out = ask(chat, "resume grok")
    assert "XAI_API_KEY is not set" in out[-1]["text"]
    assert g.status(1)["label"] == "No XAI_API_KEY" and not g.status(1)["has_key"]


def test_non_grok_chat_untouched(desk):
    st, f, eng, chat, g, fx, _ = desk
    assert asyncio.run(g.handle_chat(1, "what is my balance")) is None
    assert asyncio.run(g.handle_chat(1, "grokking the market")) is None


def test_grok_check_x_payload_and_cache(desk):
    st, f, eng, chat, g, fx, _ = desk
    fx.replies = [{"verdict": "bearish", "sentiment": "fear", "reply_warnings": ["dev sold"], "engagement": "bot/shill",
                   "trending": True, "posts_seen": 12, "summary": "Replies call out a dev dump."}]
    out = ask(chat, "grok check x BONK")   # works while stopped (on-demand)
    txt = out[-1]["text"]
    assert "bearish" in txt and "dev sold" in txt and "bot/shill" in txt
    p = fx.payloads[0]
    assert p["tools"] == [{"type": "x_search"}] and p["model"] == "grok-4-1-fast-non-reasoning"
    sys_prompt = p["input"][0]["content"].lower()
    assert "replies" in sys_prompt and "views" in sys_prompt and "engagement" in sys_prompt
    assert "$BONK" in p["input"][1]["content"]
    out = ask(chat, "/grok x bonk")
    assert len(fx.payloads) == 1 and "(cached)" in out[-1]["text"]


def test_x_cache_expires(desk, monkeypatch):
    st, f, eng, chat, g, fx, _ = desk
    monkeypatch.setenv("GROK_X_CACHE_S", "0")
    fx.replies = [{"verdict": "neutral", "summary": "a"}, {"verdict": "neutral", "summary": "b"}]
    asyncio.run(g.x_check(1, "WIF"))
    asyncio.run(g.x_check(1, "WIF"))
    assert len(fx.payloads) == 2


def test_rate_and_daily_caps(desk, monkeypatch):
    st, f, eng, chat, g, fx, _ = desk
    monkeypatch.setenv("GROK_CALLS_PER_MIN", "2")
    for s in ("A1", "A2", "A3"):
        asyncio.run(g.x_check(1, s))
    assert len(fx.payloads) == 2
    g._calls = []
    monkeypatch.setenv("GROK_MAX_PER_DAY", "2")
    assert asyncio.run(g.x_check(1, "A4")) is None and len(fx.payloads) == 2
    assert g.status(1)["calls_today"] == 2


def test_429_sets_cooldown_and_fails_open(desk):
    st, f, eng, chat, g, fx, _ = desk
    g.set_state(1, "running")
    fx.code = 429
    assert asyncio.run(g.entry_decision(1, {"mint": MINT, "symbol": "X"})) is None
    assert g.status(1)["rate_limited_until"] and "429" in g.status(1)["last_error"]
    assert asyncio.run(g.entry_decision(1, {"mint": MINT2, "symbol": "Y"})) is None and len(fx.payloads) == 1


def test_natural_language_set_applies_validated_patch(desk):
    st, f, eng, chat, g, fx, _ = desk
    ask(chat, "resume grok")
    fx.replies = [{"reply": "Tightened stop, wider TP.", "patch": {"stop_loss": 12, "tp1": 30, "real_mode": True,
                                                                  "private_key": "x", "wallet": "y"}, "agent_action": None}]
    out = ask(chat, "grok set sl 12 tp 30")
    cfg = eng.cfg(1)[0]
    assert cfg["sl"] == 12 and cfg["tp1"] == 30
    assert "real_mode" not in cfg and "private_key" not in cfg and "wallet" not in cfg
    assert any("sl" in m and "→ 12" in m for m in grok_msgs(chat))
    assert "ignored" in out[-1]["text"]


def test_natural_language_refused_when_stopped_or_paused(desk):
    st, f, eng, chat, g, fx, _ = desk
    before = eng.cfg(1)[0]
    out = ask(chat, "grok set sl 5")
    assert "stopped" in out[-1]["text"] and "resume grok" in out[-1]["text"]
    g.set_state(1, "paused")
    out = ask(chat, "grok switch to copy trade")
    assert "paused" in out[-1]["text"]
    assert eng.cfg(1)[0] == before and fx.payloads == []


# ------------------------------------------------------------------ safety / config control
def test_clean_patch_rejects_unknown_and_unsafe():
    clean, rej = clean_patch({"sl": "15", "buy_sol": 0.2, "preset": "copy", "rug_filter": "on", "sources": ["smart"],
                              "real": True, "live_mode": 1, "wallet_secret": "x", "auth": 1, "preset_bad": 1,
                              "XAI_API_KEY": "k", "foo": 3})
    assert clean == {"sl": 15.0, "size": 0.2, "preset": "copy", "rug_filter": True, "sources": ["smart"]}
    assert {"real", "live_mode", "wallet_secret", "auth", "XAI_API_KEY", "foo"} <= set(rej)
    assert clean_patch({"preset": "nonexistent"})[0] == {}


def test_paused_or_stopped_makes_zero_changes(desk):
    st, f, eng, chat, g, fx, _ = desk
    before = eng.cfg(1)[0]
    for state in ("stopped", "paused"):
        g.set_state(1, state)
        assert g.apply_patch(1, {"sl": 7}) == ([], [])
        assert g.agent_action(1, "start") is None
        assert asyncio.run(g.entry_decision(1, {"mint": MINT, "symbol": "X"})) is None   # bypass: desk rules decide
        res = asyncio.run(g.tune(1))
        assert res["ok"] is False
        asyncio.run(g.tick())
    assert eng.cfg(1)[0] == before and fx.payloads == [] and not eng.cfg(1)[1]


def test_entry_gate_parses_buy_skip_and_caches(desk):
    st, f, eng, chat, g, fx, _ = desk
    g.set_state(1, "running")
    fx.replies = [{"decision": "SKIP", "reason": "dev sold on X", "x": "replies warn of a dev dump"},
                  "garbage, not json", {"decision": "BUY", "reason": "organic buzz"}]
    d = asyncio.run(g.entry_decision(1, {"mint": MINT, "symbol": "AAA"}))
    assert d == {"decision": "SKIP", "reason": "dev sold on X"}
    assert fx.payloads[0]["tools"] == [{"type": "x_search"}]
    assert asyncio.run(g.entry_decision(1, {"mint": MINT, "symbol": "AAA"})) == d and len(fx.payloads) == 1   # cached
    assert g.cached_x(MINT)["summary"].startswith("replies warn")
    assert asyncio.run(g.entry_decision(1, {"mint": MINT2, "symbol": "BBB"})) is None   # bad answer -> bypass
    g._entry_cache.clear()
    g.update(1, x_search=False)
    assert asyncio.run(g.entry_decision(1, {"mint": MINT2, "symbol": "BBB"}))["decision"] == "BUY"
    assert "tools" not in fx.payloads[-1]
    g.update(1, entry_gate=False)
    g._entry_cache.clear()
    assert asyncio.run(g.entry_decision(1, {"mint": MINT2, "symbol": "BBB"})) is None


def test_auto_tune_applies_patch_and_logs(desk):
    st, f, eng, chat, g, fx, _ = desk
    g.set_state(1, "running")
    fx.replies = [{"reply": "Losing on small caps", "patch": {"liq_min": 9000, "max_open": 2, "auth_token": "x"},
                   "agent_action": "start", "reason": "raise liquidity floor"}]
    res = asyncio.run(g.tune(1))
    cfg, running = eng.cfg(1)
    assert res["ok"] and cfg["liq_min"] == 9000 and cfg["max_open"] == 2 and running
    assert "auth_token" in res["rejected"]
    msgs = grok_msgs(chat)
    assert any("liq_min" in m and "→ 9000" in m and "raise liquidity floor" in m for m in msgs)
    assert any("Started the paper agent" in m for m in msgs)
    g.update(1, auto_tune=False)
    assert asyncio.run(g.tune(1))["ok"] is False


def test_tick_runs_tune_on_interval(desk):
    st, f, eng, chat, g, fx, _ = desk
    g.set_state(1, "running")
    eng.set_running(1, True)
    fx.replies = [{"reply": "fine", "patch": {}}]
    asyncio.run(g.tick())
    n = len(fx.payloads)
    assert n == 1
    asyncio.run(g.tick())   # interval not elapsed
    assert len(fx.payloads) == n


# ------------------------------------------------------------------ exits
def test_auto_exit_sell_vs_hold_and_throttle(desk):
    st, f, eng, chat, g, fx, _ = desk
    hold(st, f, eng)
    eng.set_running(1, True)
    g.set_state(1, "running")
    fx.replies = [{"action": "HOLD", "reason": "trend intact"}]
    assert asyncio.run(g.exit_tick(1)) == [] and st.position(1, MINT)
    fx.replies = [{"action": "SELL", "reason": "sellers took over"}]
    assert asyncio.run(g.exit_tick(1)) == [] and len(fx.payloads) == 1   # throttled: one check per coin per 60s
    g._exit_last.clear()
    done = asyncio.run(g.exit_tick(1))
    assert done and done[0]["reason"] == "sellers took over"
    assert st.position(1, MINT) is None
    assert any(m.startswith("Grok exit: sold $GROKY") for m in grok_msgs(chat))
    assert any("Grok exit: sellers took over" in l["msg"] for l in eng.logs(1, 20))
    sells = [t for t in st.trades(1) if t["side"] == "sell"]
    assert sells[0]["reason"] == "grok_exit" and sells[0]["source"] == "agent"


def test_no_grok_exits_when_paused_or_stopped(desk):
    st, f, eng, chat, g, fx, _ = desk
    hold(st, f, eng)
    eng.set_running(1, True)
    fx.replies = [{"action": "SELL", "reason": "x"}] * 4
    for state in ("paused", "stopped"):
        g.set_state(1, state)
        assert asyncio.run(g.exit_tick(1)) == []
        asyncio.run(g.tick())
    g.set_state(1, "running")
    g.update(1, exit_gate=False)
    assert asyncio.run(g.exit_tick(1)) == []
    assert st.position(1, MINT) and fx.payloads == []


def test_chat_sell_buy_and_exit_all(desk):
    st, f, eng, chat, g, fx, _ = desk
    ask(chat, "resume grok")
    f.tokens[MINT] = tok(MINT, "GROKY")
    f.tokens[MINT2] = tok(MINT2, "SECND")
    out = ask(chat, "grok buy " + MINT)
    assert "Bought $GROKY" in out[-1]["text"] and st.position(1, MINT)["source"] == "agent"
    assert eng._apos(1).get(MINT)
    out = ask(chat, "grok buy $SECND")
    assert "Bought $SECND" in out[-1]["text"]
    out = ask(chat, "grok sell groky")
    assert "Sold $GROKY" in out[-1]["text"] and st.position(1, MINT) is None
    out = ask(chat, "grok sell NOPE")
    assert "No open paper position" in out[-1]["text"]
    hold(st, f, eng)
    out = ask(chat, "grok exit all")
    assert "Sold 2 paper position(s)" in out[-1]["text"] and st.positions(1) == []
    assert fx.payloads == []   # buy/sell commands don't need the API


def test_chat_trade_commands_refused_when_paused(desk):
    st, f, eng, chat, g, fx, _ = desk
    hold(st, f, eng)
    g.set_state(1, "paused")
    out = ask(chat, "grok exit all")
    assert "paused" in out[-1]["text"] and st.position(1, MINT)
    out = ask(chat, "grok buy " + MINT2)
    assert "paused" in out[-1]["text"]


def test_engine_entry_hook_wired():
    """The engine asks Grok after its own gates; Grok returns None (bypass) unless running, so the desk buys on its rules."""
    src = open(os.path.join(os.path.dirname(gc.__file__), "agent.py")).read()
    assert "gk.entry_decision(uid" in src and "Grok SKIP" in src


# ------------------------------------------------------------------ secrets
def test_key_never_leaks(desk, caplog):
    st, f, eng, chat, g, fx, _ = desk
    caplog.set_level(logging.DEBUG)
    g.set_state(1, "running")
    fx.code = 500
    asyncio.run(g.x_check(1, "LEAK"))

    async def boom(payload, timeout=None):
        raise RuntimeError("connect failed " + KEY)
    g._post = boom
    g._calls = []
    asyncio.run(g.entry_decision(1, {"mint": MINT, "symbol": "Z"}))
    blob = json.dumps(g.status(1)) + caplog.text + json.dumps(chat.messages(1)) + g.status_text(1)
    assert KEY not in blob
    assert all(KEY not in json.dumps(p) for p in fx.payloads)


def test_http_post_sends_key_only_in_header(monkeypatch):
    monkeypatch.setenv("XAI_API_KEY", KEY)
    seen = {}

    class Resp:
        status_code = 200

        def json(self):
            return {"output_text": "{\"verdict\":\"none\",\"summary\":\"nothing\"}"}

    class Client:
        def __init__(self, *a, **k):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def post(self, url, headers=None, json=None):
            seen.update(url=url, headers=headers, json=json)
            return Resp()
    monkeypatch.setattr(gc.httpx, "AsyncClient", Client)
    d = tempfile.mkdtemp()
    st = Store(os.path.join(d, "t.db"))
    g = GrokCore(st, AgentEngine(st, Feed()), None, Feed())
    x = asyncio.run(g.x_check(1, "PEPE"))
    assert x["verdict"] == "none" and seen["url"] == "https://api.x.ai/v1/responses"
    assert seen["headers"]["Authorization"] == "Bearer " + KEY and KEY not in json.dumps(seen["json"])
    assert seen["json"]["tools"] == [{"type": "x_search"}]

def test_api_endpoints(desk):
    from fastapi.testclient import TestClient
    import app.main as main
    st, f, eng, chat, g, fx, _ = desk
    old = (main.store, main.grok, main.chat)
    main.store, main.grok, main.chat = st, g, chat
    try:
        main.app.dependency_overrides[main.current_user] = lambda: {"id": 1, "auth": "test"}
        c = TestClient(main.app)
        s = c.get("/api/grok").json()
        assert s["state"] == "stopped" and s["has_key"] and KEY not in json.dumps(s)
        assert c.post("/api/grok/tune").status_code == 409
        s = c.post("/api/grok", json={"state": "running", "exit_gate": False, "tune_interval_s": 600}).json()
        assert s["state"] == "running" and s["exit_gate"] is False and s["tune_interval_s"] == 600
        assert c.post("/api/grok", json={"state": "bogus"}).status_code == 400
        fx.replies = [{"reply": "all good", "patch": {}}]
        r = c.post("/api/grok/tune").json()
        assert r["ok"] and r["status"]["calls_today"] == 1
        s = c.post("/api/grok", json={"state": "paused"}).json()
        assert s["state"] == "paused" and "keeps running normally" in grok_msgs(chat)[-1]
    finally:
        main.store, main.grok, main.chat = old
        main.app.dependency_overrides.clear()


# ------------------------------------------------------------------ split models (fast vs reasoning tune)
def test_fast_model_for_entry_exit_x_and_chat(desk):
    st, f, eng, chat, g, fx, _ = desk
    g.set_state(1, "running")
    fx.replies = [{"verdict": "none", "summary": "quiet"}, {"decision": "BUY"}, {"decision": "HOLD"}, {"reply": "ok", "patch": {}}]
    asyncio.run(g.x_check(1, "GROKY"))
    asyncio.run(g.entry_decision(1, {"mint": MINT, "symbol": "GROKY"}))
    hold(st, f, eng)
    asyncio.run(g.exit_tick(1))
    ask(chat, "grok tighten SL to 12%")
    assert len(fx.payloads) >= 3
    assert all(p["model"] == "grok-4-1-fast-non-reasoning" for p in fx.payloads)
    assert all(t in (None, gc.TIMEOUT_S) for t in fx.timeouts)


def test_core_model_env_override_does_not_change_tune_model(desk, monkeypatch):
    st, f, eng, chat, g, fx, _ = desk
    monkeypatch.setenv("GROK_CORE_MODEL", "custom-fast")
    g.set_state(1, "running")
    asyncio.run(g.x_check(1, "GROKY"))
    fx.replies = [{"reply": "fine", "patch": {}}]
    asyncio.run(g.tune(1))
    assert fx.payloads[0]["model"] == "custom-fast"
    assert fx.payloads[-1]["model"] == "grok-4-1-fast-reasoning"


def test_auto_tune_uses_reasoning_model_and_longer_timeout(desk):
    st, f, eng, chat, g, fx, _ = desk
    g.set_state(1, "running")
    fx.replies = [{"reply": "fine", "patch": {}}]
    assert asyncio.run(g.tune(1))["ok"]
    assert fx.payloads[-1]["model"] == "grok-4-1-fast-reasoning"
    assert fx.timeouts[-1] == gc.TUNE_TIMEOUT_S == 45.0


def test_tune_model_env_override_and_status(desk, monkeypatch):
    st, f, eng, chat, g, fx, _ = desk
    assert g.status(1)["tune_model"] == "grok-4-1-fast-reasoning"
    assert g.status(1)["model"] == "grok-4-1-fast-non-reasoning"
    assert "tune model grok-4-1-fast-reasoning" in g.status_text(1)
    monkeypatch.setenv("GROK_TUNE_MODEL", "custom-reasoner")
    assert gc.tune_model_name() == "custom-reasoner" and g.status(1)["tune_model"] == "custom-reasoner"
    assert g.status(1)["model"] == "grok-4-1-fast-non-reasoning"
    g.set_state(1, "running")
    fx.replies = [{"reply": "fine", "patch": {}}]
    asyncio.run(g.tune(1))
    assert fx.payloads[-1]["model"] == "custom-reasoner"


def test_http_post_tune_timeout_reaches_client(monkeypatch):
    monkeypatch.setenv("XAI_API_KEY", KEY)
    seen = {}

    class Resp:
        status_code = 200

        def json(self):
            return {"output_text": "{\"reply\":\"fine\",\"patch\":{}}"}

    class Client:
        def __init__(self, *a, **k):
            seen["timeout"] = k.get("timeout")

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def post(self, url, headers=None, json=None):
            seen["model"] = json["model"]
            return Resp()
    monkeypatch.setattr(gc.httpx, "AsyncClient", Client)
    monkeypatch.delenv("GROK_TUNE_MODEL", raising=False)
    d = tempfile.mkdtemp()
    st = Store(os.path.join(d, "t.db"))
    g = GrokCore(st, AgentEngine(st, Feed()), None, Feed())
    g.set_state(1, "running")
    asyncio.run(g.tune(1))
    assert seen["timeout"] == 45.0 and seen["model"] == "grok-4-1-fast-reasoning"


# ------------------------------------------------------------------ Grok log (history)
def test_grok_log_records_notes_and_kinds(desk):
    st, f, eng, chat, g, fx, d = desk
    g.set_state(1, "running")
    fx.replies = [{"decision": "SKIP", "reason": "thin liquidity"}]
    assert asyncio.run(g.entry_decision(1, {"mint": MINT, "symbol": "GROKY"}))["decision"] == "SKIP"
    hold(st, f, eng)
    eng.set_running(1, True)
    fx.replies = [{"action": "HOLD", "reason": "trend intact"}]
    asyncio.run(g.exit_tick(1))
    fx.replies = [{"reply": "steady", "patch": {}}]
    assert asyncio.run(g.tune(1))["ok"]
    fx.replies = [{"reply": "ok", "patch": {"sl": 12}}]
    asyncio.run(g.tune(1))
    fx.code = 429
    asyncio.run(g.ask(1, "s", "u"))
    rows = g.log_rows(1)
    kinds = [r["kind"] for r in rows]
    msgs = [r["msg"] for r in rows]
    assert rows[0]["id"] > rows[-1]["id"]                       # newest first
    assert "state" in kinds and "entry" in kinds and "exit" in kinds and "review" in kinds and "tune" in kinds
    assert "error" in kinds
    assert any(m.startswith("Entry SKIP GROKY") for m in msgs)
    assert any(m.startswith("Exit HOLD GROKY") for m in msgs)
    assert any(m.startswith("Review: no change") for m in msgs)
    assert any("Grok Core running by you" in m for m in msgs)
    # persists across reload
    g2 = GrokCore(Store(os.path.join(d, "t.db")), eng, None, f)
    assert len(g2.log_rows(1)) == len(rows)
    # per user
    assert g.log_rows(2) == []


def test_grok_log_cap(desk):
    st, f, eng, chat, g, fx, _ = desk
    for i in range(gc.LOG_CAP + 25):
        g.log_add(1, "review", f"row {i}")
    g.log_add(2, "review", "other user")
    rows = g.log_rows(1, 1000)
    assert len(rows) == gc.LOG_CAP and rows[0]["msg"] == f"row {gc.LOG_CAP + 24}"
    assert [r["msg"] for r in g.log_rows(2)] == ["other user"]


def test_grok_log_endpoint_reads_db_without_xai(desk):
    from fastapi.testclient import TestClient
    import app.main as main
    st, f, eng, chat, g, fx, _ = desk
    g.set_state(1, "running")
    g._note(1, "Entry BUY GROKY: ok")
    old = (main.store, main.grok, main.chat)
    main.store, main.grok, main.chat = st, g, chat
    try:
        main.app.dependency_overrides[main.current_user] = lambda: {"id": 1, "auth": "test"}
        c = TestClient(main.app)
        n = len(fx.payloads)
        r = c.get("/api/grok/log")
        assert r.status_code == 200
        rows = r.json()["log"]
        assert rows[0]["kind"] == "entry" and rows[0]["msg"] == "Entry BUY GROKY: ok" and rows[0]["ts"] > 0
        assert len(fx.payloads) == n and g.calls_today(1) == 0
        assert KEY not in r.text
    finally:
        main.store, main.grok, main.chat = old
        main.app.dependency_overrides.clear()


def test_grok_log_never_stores_key(desk):
    st, f, eng, chat, g, fx, _ = desk
    g._note(1, "xAI error", f"bad key {KEY} Bearer {KEY}")
    g.log_add(1, "chat", "echo " + KEY)
    blob = json.dumps(g.log_rows(1))
    assert KEY not in blob and "[redacted]" in blob
    with st.lock:
        raw = json.dumps([tuple(r) for r in st.db.execute("SELECT * FROM grok_log").fetchall()])
    assert KEY not in raw


def test_chat_grok_log_command_no_xai(desk):
    st, f, eng, chat, g, fx, _ = desk
    assert "empty" in ask(chat, "grok log")[-1]["text"] or "empty" in grok_msgs(chat)[-1]
    g.set_state(1, "paused")
    g._note(1, "Entry SKIP GROKY: thin")
    for cmd in ("grok log", "grok logs", "/grok log"):
        out = asyncio.run(g.handle_chat(1, cmd))
        assert out and out[0][0] == "grok"
        txt = out[0][1]
        assert "newest first" in txt and "[entry] Entry SKIP GROKY: thin" in txt and "[state] Grok Core paused" in txt
        assert txt.index("Entry SKIP") < txt.index("Grok Core paused")
    ask(chat, "grok logs")
    assert "[entry] Entry SKIP GROKY: thin" in grok_msgs(chat)[-1]
    assert fx.payloads == [] and g.calls_today(1) == 0
    assert KEY not in grok_msgs(chat)[-1]
