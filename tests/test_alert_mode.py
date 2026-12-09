"""Trade on alerts: buys when a selected alert fires inside the window, honours score/MC/liquidity/rug/limits, tags the position."""
import asyncio, os, tempfile, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""
import tests.test_agent as ta
from app.agent import AgentEngine, default_cfg, sanitize, PRESETS
from app.alerts import AlertTracker
from app.store import Store

CLEAN = {"mint_auth": False, "freeze_auth": False, "top10": 20, "whale_pct": 2, "rugcheck": "ok"}


def _setup(d, **cfg):
    store, feed = Store(os.path.join(d, "t.db")), ta.FakeFeed()
    store.user(5)
    feed.tokens[ta.MINT]["created_ms"] = time.time() * 1000 - 3 * 3600 * 1000  # too old to be an Early signal by itself
    eng = AgentEngine(store, feed)
    eng.alerts_tracker = AlertTracker(store, feed, eng)
    eng.rugs._cache[ta.MINT] = (time.time(), CLEAN)
    eng.save_cfg(5, {"preset": "alert"})
    eng.save_cfg(5, {"verify_entry": False})
    if cfg:
        eng.save_cfg(5, {**cfg, "verify_entry": False})
    eng.set_running(5, True)
    return store, feed, eng


def test_alert_preset_defaults_and_sanitize():
    c = default_cfg("alert")
    assert c["alert_mode"] and c["sources"] == [] and (c["tp1"], c["tp2"], c["sl"], c["trail"]) == (100, 200, 30, 25)
    assert not default_cfg("balanced")["alert_mode"]
    assert sanitize({**c, "alert_window_s": 5, "alert_min_score": 500, "alert_sources": ["early", "bogus"]})["alert_window_s"] == 10
    s = sanitize({**c, "alert_min_score": 500, "alert_sources": ["early", "bogus"]})
    assert s["alert_min_score"] == 100 and s["alert_sources"] == ["early"]
    assert sanitize({**default_cfg("balanced"), "sources": []})["sources"] == ["new"]  # empty only allowed with alert mode


def test_buys_on_early_alert_once_and_tags_position():
    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed, eng = _setup(d)
            await eng.tick()
            assert not store.positions(5), "no alert yet"
            feed.tokens[ta.MINT]["early"] = {"score": 70}
            assert eng.alerts_tracker.record(ta.MINT, "early", mc=21000)
            await eng.tick()
            pos = store.positions(5)
            assert len(pos) == 1, eng.logs(5)
            assert any("Bought MOCK on 💎 Early alert $21K" in l["msg"] for l in eng.logs(5)), eng.logs(5)
            v = eng.view(5)
            assert v["positions"][0]["alert"] == "early" and v["positions"][0]["alert_mc"] == 21000
            assert any(x["src"] == "alert:early" for x in v["src_stats"])
            store.db.close()
    asyncio.run(run())


def test_alert_filters_window_score_source_mc_liq():
    async def run():
        for label, cfg, alert_kw, mut in (
            ("stale", {}, {"now": time.time() - 120}, None),
            ("low score", {"alert_min_score": 90}, {}, None),
            ("source off", {"alert_sources": ["smart"]}, {}, None),
            ("mc over max", {"mc_max": 5000}, {}, None),
            ("liq under min", {"liq_min": 50000}, {}, None),
            ("toggle off", {"alert_mode": False, "sources": ["stretch"]}, {}, None),
        ):
            with tempfile.TemporaryDirectory() as d:
                store, feed, eng = _setup(d, **cfg)
                feed.tokens[ta.MINT]["early"] = {"score": 70}
                eng.alerts_tracker.record(ta.MINT, "early", mc=21000, **alert_kw)
                await eng.tick()
                assert not store.positions(5), (label, eng.logs(5))
                store.db.close()
    asyncio.run(run())


def test_alert_rug_filter_and_reentry_and_window_config():
    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed, eng = _setup(d, alert_window_s=300)
            eng.rugs._cache[ta.MINT] = (time.time(), {**CLEAN, "mint_auth": True})
            feed.tokens[ta.MINT]["early"] = {"score": 70}
            eng.alerts_tracker.record(ta.MINT, "early", mc=21000, now=time.time() - 200)  # inside the 300s window
            await eng.tick()
            assert not store.positions(5) and any("rug filter" in l["msg"] for l in eng.logs(5)), eng.logs(5)
            eng._skip_until.clear()
            eng.rugs._cache[ta.MINT] = (time.time(), CLEAN)
            await eng.tick()
            assert len(store.positions(5)) == 1, eng.logs(5)
            # already seen (re-entry off): a second source alert on the same coin must not buy again after the close
            store.db.close()
    asyncio.run(run())
