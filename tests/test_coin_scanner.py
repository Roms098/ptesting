"""Coin scanner: paste a CA -> the Agent's verdict with your settings; Watch -> it becomes a 🔎 Scanned source for 2 h."""
import os, tempfile, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app.agent import AgentEngine
from app.store import Store
from tests.test_agent import FakeFeed

CA = "So11111111111111111111111111111111111111112"


def tok():
    return {"mint": CA, "symbol": "SCAN", "name": "Scan Me", "price_usd": 0.0001, "mc_usd": 90000, "liq_usd": 30000,
            "holders": 400, "top10": 20, "vol_m5": 9000, "buys_m5": 60, "sells_m5": 30, "chg_m5": 5,
            "created_ms": int(time.time() * 1000) - 3600_000, "source": "live"}


def test_watched_scan_is_an_extra_source_that_expires():
    with tempfile.TemporaryDirectory() as d:
        feed = FakeFeed(); feed.tokens[CA] = tok()
        eng = AgentEngine(Store(os.path.join(d, "t.db")), feed)
        assert all(c["source"] != "scan" for c in eng.candidates(1))
        assert eng.scan_watch(1, CA) == [CA] and CA in eng.scanned_mints()
        c = [c for c in eng.candidates(1) if c["mint"] == CA]
        assert c and c[0]["source"] == "scan" and "score" in c[0] and "checks" in c[0]
        eng._scanned[1][CA] = time.time() - eng.SCAN_WATCH_S - 1      # 2 h later
        assert eng.scanned(1) == [] and all(c["source"] != "scan" for c in eng.candidates(1))
        eng.scan_watch(1, CA); assert eng.scan_watch(1, CA, on=False) == []


def test_scan_api_returns_verdict_and_watch_toggles():
    from fastapi.testclient import TestClient
    import app.main as main
    with tempfile.TemporaryDirectory() as d:
        old_store, old_eng = main.store, main.engine
        st = Store(os.path.join(d, "t.db")); main.store = st
        main.engine = AgentEngine(st, main.feed)
        main.feed.tokens[CA] = tok()
        main.app.dependency_overrides[main.current_user] = lambda: {"id": 1, "auth": "test"}
        try:
            c = TestClient(main.app)
            r = c.get(f"/api/agent/scan/{CA}").json()
            assert r["token"]["symbol"] == "SCAN" and isinstance(r["score"], int) and r["checks"] and r["watching"] is False
            assert "level" in r["rug"]
            assert c.post(f"/api/agent/scan/{CA}/watch", json={"on": True}).json()["scanned"] == [CA]
            assert c.get(f"/api/agent/scan/{CA}").json()["watching"] is True and CA in main.feed.watch_mints
            assert c.post(f"/api/agent/scan/{CA}/watch", json={"on": False}).json()["scanned"] == []
            assert c.get("/api/agent/scan/not-a-mint").status_code == 400
        finally:
            main.feed.tokens.pop(CA, None); main.store, main.engine = old_store, old_eng
            main.app.dependency_overrides.clear()


def test_switching_preset_keeps_the_budget():
    with tempfile.TemporaryDirectory() as d:
        eng = AgentEngine(Store(os.path.join(d, "t.db")), FakeFeed())
        eng.save_cfg(1, {"budget_sol": 1.0})
        assert eng.save_cfg(1, {"preset": "aggressive"})["budget_sol"] == 1.0
        assert eng.save_cfg(1, {"preset": "calm"})["budget_sol"] == 1.0
        assert eng.save_cfg(1, {"preset": "balanced", "budget_sol": 2.0})["budget_sol"] == 2.0   # explicit value wins


def test_rugcheck_summary_reads_score_lp_authorities_and_risks():
    from app.main import _rc_summary
    rc = {"score_normalised": 34, "mintAuthority": None, "freezeAuthority": "F1", "rugged": False,
          "markets": [{"lp": {"lpLockedPct": 99.6}}, {"lp": {"lpLockedPct": 10}}],
          "risks": [{"name": "Top 10 holders high ownership", "level": "danger", "description": "..."}, {"name": "Low liquidity", "level": "warn"}]}
    s = _rc_summary(rc)
    assert s["score"] == 34 and s["lp_locked_pct"] == 99.6 and s["mint_auth"] is False and s["freeze_auth"] is True
    assert [r["level"] for r in s["risks"]] == ["danger", "warn"]
    assert _rc_summary(None) is None and _rc_summary({}) is None
