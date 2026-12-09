"""Gemini AI entry gate: mocked HTTP only. RUN_BOT=0, no real key, no Telegram."""
import asyncio, os, sys, tempfile, time
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ["DESK_SKIP_DOTENV"] = "1"
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""
os.environ["HELIUS_API_KEY"] = ""
os.environ["XAI_API_KEY"] = ""
os.environ["GEMINI_API_KEY"] = "test-gemini-key"
os.environ["GEMINI_MODEL"] = "gemini-2.0-flash"

import httpx
from app.gemini import GeminiGate
from app.agent import AgentEngine
from app.store import Store
import tests.test_agent as ta

CLEAN = {"mint_auth": False, "freeze_auth": False, "top10": 20, "whale_pct": 2, "rugcheck": "ok"}


def gemini_body(decision="BUY", confidence=78, reason="solid setup"):
    return {"candidates": [{"content": {"parts": [{"text":
        '{"decision":"%s","confidence":%s,"reason":"%s"}' % (decision, confidence, reason)}]}}]}


def transport(kind="buy"):
    calls = {"n": 0}

    def h(req: httpx.Request):
        calls["n"] += 1
        if kind == "429":
            return httpx.Response(429, json={"error": {"status": "RESOURCE_EXHAUSTED", "message": "quota"}},
                                  headers={"Retry-After": "600"})
        if kind == "skip":
            return httpx.Response(200, json=gemini_body("SKIP", 90, "weak liquidity"))
        return httpx.Response(200, json=gemini_body("BUY", 78, "solid setup"))
    return httpx.MockTransport(h), calls


def _eng(store, feed, client):
    eng = AgentEngine(store, feed)
    eng.gemini = GeminiGate()
    eng._gemini_client = client
    eng.rugs._cache[ta.MINT] = (time.time(), CLEAN)
    eng.save_cfg(42, {"preset": "aggressive"})
    eng.save_cfg(42, {"verify_entry": False})  # a lone preset loads exactly its defaults
    eng.save_cfg(42, {"verify_entry": False, "sources": ["new"], "confirm_s": 0, "ai_gate": True, "rug_filter": True})
    eng.set_running(42, True)
    return eng


def test_buy_skip_quota():
    async def run():
        # BUY enters
        tr, calls = transport("buy")
        async with httpx.AsyncClient(transport=tr, timeout=6) as c:
            with tempfile.TemporaryDirectory() as d:
                store, feed = Store(os.path.join(d, "t.db")), ta.FakeFeed()
                store.user(42)
                eng = _eng(store, feed, c)
                await eng.tick()
                assert store.positions(42), eng.logs(42)
                assert any("AI BUY MOCK (78)" in l["msg"] for l in eng.logs(42)), eng.logs(42)
                assert calls["n"] == 1
                store.db.close()
        # SKIP skips
        tr, calls = transport("skip")
        async with httpx.AsyncClient(transport=tr, timeout=6) as c:
            with tempfile.TemporaryDirectory() as d:
                store, feed = Store(os.path.join(d, "t.db")), ta.FakeFeed()
                store.user(42)
                eng = _eng(store, feed, c)
                await eng.tick()
                assert not store.positions(42), eng.logs(42)
                assert any("AI SKIP MOCK: weak liquidity" in l["msg"] for l in eng.logs(42)), eng.logs(42)
                store.db.close()
        # 429: fall back to rules (enter) and one quota log; second tick must not log again
        tr, calls = transport("429")
        async with httpx.AsyncClient(transport=tr, timeout=6) as c:
            with tempfile.TemporaryDirectory() as d:
                store, feed = Store(os.path.join(d, "t.db")), ta.FakeFeed()
                store.user(42)
                eng = _eng(store, feed, c)
                await eng.tick()
                assert store.positions(42), eng.logs(42)
                qlogs = [l["msg"] for l in eng.logs(42) if "AI quota reached, using rules only until" in l["msg"]]
                assert len(qlogs) == 1, eng.logs(42)
                # force another decide (new mint cache miss) while quota is set
                eng.gemini._cache.clear()
                n_before = len(eng.logs(42))
                # already in a position, so no second entry — call decide_entry directly
                r = await eng.gemini.decide_entry({"mint": "OtherMint"}, client=c)
                assert r is None or r.get("decision") is None
                extra = [l for l in eng.logs(42)]
                # quota already set, generate() short-circuits, no new log from decide
                qlogs2 = [l["msg"] for l in extra if "AI quota reached" in l["msg"]]
                assert len(qlogs2) == 1
                assert eng.gemini.status(True)["status"] == "quota"
                store.db.close()
        print("PASS test_buy_skip_quota")
    asyncio.run(run())


if __name__ == "__main__":
    test_buy_skip_quota()
