"""Watchlist/candidates: scores reflect tradeability, peaked/dead/unfixable coins are evicted, running coins are kept.
Plus position management: add on strength, take profit again + breakeven stop, sell if flat. Paper only, no network."""
import asyncio
import os
import tempfile
import time

os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""

from app.agent import AgentEngine, default_cfg, scaled_cfg  # noqa: E402
from app.store import Store  # noqa: E402
from app.watchlife import PeakTracker, desk_min_mc, tradeability  # noqa: E402
from tests.test_agent import FakeFeed, MINT  # noqa: E402


def _tok(mc, age_min=5, vol5=5000, **kw):
    t = {"mint": kw.pop("mint", "X"), "symbol": kw.pop("symbol", "X"), "mc_usd": mc, "liq_usd": 20000, "holders": 80,
         "top10": 20, "dev_pct": 2, "twitter": "x", "vol_usd": 5000, "vol_m5": vol5, "buys_m5": 80, "sells_m5": 20,
         "chg_m5": 12, "created_ms": time.time() * 1000 - age_min * 60000, "price_usd": mc / 1e9, "price_sol": mc / 1e9 / 150}
    t.update(kw)
    return t


def test_position_management_defaults():
    want = {"calm": (False, True, False), "balanced": (False, True, True), "aggressive": (False, True, True), "alert": (True, True, True)}
    for p, (si, tpa, fl) in want.items():
        c = default_cfg(p)
        assert (c["scale_in"], c["tp_again"], c["flat_exit"]) == (si, tpa, fl), (p, c["scale_in"], c["tp_again"], c["flat_exit"])
        assert c["flat_min"] == 3


def test_score_capped_for_hard_fails_and_peaked_coins():
    cfg = scaled_cfg(default_cfg("balanced"), 62.0)          # SOL $62: desk floor = 8000 * 0.413 = $3.3K, preset min MC $12.4K
    floor = desk_min_mc(cfg, 62.0)
    assert 3000 < floor < 4000 or floor > 10000
    now = time.time()
    from app.agent import evaluate
    dead = _tok(3000, age_min=39, vol5=50)
    ev = evaluate(dead, cfg)
    assert not ev["pass"] and ev["score"] >= 60, ev           # raw score was high (the 86/100 problem)
    g = tradeability({**dead, **ev}, dead, cfg, None, floor, now)
    assert g["score"] <= 50 and g["score"] < cfg["min_score"] and g["blocked"] and g["unfixable"], g
    # peaked: observed peak 40K, now 15K (-62%), no new highs
    pt = PeakTracker()
    pt.update("P", 40000, now - 1200)
    e = pt.update("P", 15000, now)
    pk = _tok(15000)
    ev = evaluate(pk, cfg)
    g = tradeability({**pk, **ev}, pk, cfg, e, floor, now)
    assert g["off_peak_pct"] >= 60 and g["peaked"] and g["score"] < ev["score"], g
    # running: keeps making new highs -> not peaked, ranked up
    pt2 = PeakTracker()
    pt2.update("R", 20000, now - 300)
    pt2.update("R", 30000, now - 120)
    e2 = pt2.update("R", 40000, now - 10)
    rn = _tok(40000)
    ev = evaluate(rn, cfg)
    g = tradeability({**rn, **ev}, rn, cfg, e2, floor, now)
    assert g["running"] and not g["peaked"] and g["can_pass"] >= g["score"] + 15, g
    # rug
    rg = _tok(20000, rug_ok=False)
    ev = evaluate(rg, cfg)
    g = tradeability({**rg, **ev}, rg, cfg, None, floor, now)
    assert g["score"] == 0 and g["rug"] and g["unfixable"], g


def test_watchlist_evicts_unfixable_and_peaked_keeps_running_and_waiting():
    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed = Store(os.path.join(d, "t.db")), FakeFeed()
            eng = AgentEngine(store, feed)
            uid = 31
            store.user(uid)
            eng.save_cfg(uid, {"verify_entry": False, "preset": "aggressive", "sources": ["new"], "watch_max": 8, "usd_scale": False})
            base = feed.tokens[MINT]
            old = dict(base, mint="OLD", symbol="OLD", created_ms=time.time() * 1000 - 9 * 3600 * 1000, mc_usd=16000)
            small = dict(base, mint="SMALL", symbol="SMALL", mc_usd=3000)
            run_ = dict(base, mint="RUN", symbol="RUN", mc_usd=20000)
            feed.tokens.update({"OLD": old, "SMALL": small, "RUN": run_})
            feed.lists["new"] = [MINT, "OLD", "SMALL", "RUN"]
            eng.set_running(uid, True)
            # RUN keeps making new highs
            for mc in (20000, 26000, 33000):
                feed.tokens["RUN"]["mc_usd"] = mc
                await eng.tick()
            wl = eng.view(uid)["watchlist"]
            syms = [w["symbol"] for w in wl]
            assert "OLD" not in syms and "SMALL" not in syms, syms          # too old / under desk min MC: evicted
            assert "RUN" in syms and wl[0]["symbol"] == "RUN" and wl[0]["running"], wl
            cands = {c["symbol"]: c for c in eng.view(uid)["candidates"]}
            assert cands["OLD"]["hopeless"] and cands["SMALL"]["hopeless"], cands
            assert cands["SMALL"]["score"] <= 50
            store.db.close()
    asyncio.run(run())


def _engine(d, preset="alert", **patch):
    store, feed = Store(os.path.join(d, "t.db")), FakeFeed()
    eng = AgentEngine(store, feed)
    eng.rugs._cache[MINT] = (time.time(), {"mint_auth": False, "freeze_auth": False, "top10": 20, "whale_pct": 2, "rugcheck": "ok"})
    uid = 51
    store.user(uid)
    eng.save_cfg(uid, {"verify_entry": False, "preset": preset, "sources": ["new"], "confirm_s": 0, "max_hold_min": 0, "mc_min": 0, "liq_min": 0, "min_holders": 0, **patch})
    eng.set_running(uid, True)
    return store, feed, eng, uid


def test_take_profit_again_partials_runner_and_breakeven_stop():
    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed, eng, uid = _engine(d, "balanced", tp1=50, tp1_sell=100, tp2=100, sl=30, trail=0)
            assert eng.cfg(uid)[0]["tp_again"] is True
            await eng.tick()
            assert store.positions(uid)
            feed.set_price(0.00001 * 1.6)          # +60% -> TP1 partial 1/3, runner stays
            await eng.tick()
            pos = store.positions(uid)
            assert pos, eng.logs(uid)
            feed.set_price(0.00001 * 2.1)          # +110% -> TP2 partial
            await eng.tick()
            assert store.positions(uid)
            feed.set_price(0.00001 * 3.3)          # +57% above the TP2 sell -> TP again
            await eng.tick()
            sells = [t for t in store.trades(uid) if t["side"] == "sell"]
            reasons = [t["reason"] for t in sells]
            assert reasons.count("tp1") == 1 and reasons.count("tp2") == 1 and reasons.count("tp3") == 1, reasons
            assert store.positions(uid), "runner kept"
            feed.set_price(0.00001 * 0.95)         # back under breakeven -> breakeven stop closes the runner
            await eng.tick()
            assert not store.positions(uid), eng.logs(uid)
            assert store.trades(uid)[0]["reason"] == "breakeven", store.trades(uid)[0]
            store.db.close()
    asyncio.run(run())


def test_add_on_strength_once_or_twice_and_rearms_tp():
    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed, eng, uid = _engine(d, "alert", scale_in=True, budget_sol=5)
            await eng.tick()
            assert len(store.positions(uid)) == 1
            feed.set_price(0.00001 * 1.4)          # +40% and a new high, healthy buys/volume
            await eng.tick()
            a = eng._apos(uid)[MINT]
            assert a["adds"] == 1, (a, eng.logs(uid))
            buys = [t for t in store.trades(uid) if t["side"] == "buy"]
            assert any((t["reason"] or "").startswith("add 1") for t in buys), buys
            assert a["stop_floor_usd"] and a["ladder_ref_usd"] > a["entry_usd"]
            await eng.tick()                        # same price: no new high, no second add
            assert eng._apos(uid)[MINT]["adds"] == 1
            feed.set_price(0.00001 * 2.0)
            await eng.tick()
            assert eng._apos(uid)[MINT]["adds"] == 2
            feed.set_price(0.00001 * 3.0)
            await eng.tick()
            assert eng._apos(uid)[MINT]["adds"] == 2, "max 2 adds"
            store.db.close()
    asyncio.run(run())


def test_sell_if_flat_after_three_minutes():
    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed, eng, uid = _engine(d, "balanced", flat_exit=True, flat_min=3, sl=90)
            await eng.tick()
            assert store.positions(uid)
            feed.tokens[MINT]["vol_m5"] = 20         # quiet
            with store.lock:
                store.db.execute("UPDATE agent_pos SET opened_at=?, flat_ref=?, flat_since=? WHERE user_id=?",
                                 (time.time() - 600, 0.00001, time.time() - 200, uid))
                store.db.commit()
            await eng.tick()
            assert not store.positions(uid), eng.logs(uid)
            assert store.trades(uid)[0]["reason"] == "Flat 3m", store.trades(uid)[0]
            store.db.close()
        with tempfile.TemporaryDirectory() as d:
            store, feed, eng, uid = _engine(d, "balanced", flat_exit=True, flat_min=3, sl=90)
            await eng.tick()
            feed.tokens[MINT]["vol_m5"] = 20
            with store.lock:   # flat for 200s but entered only 100s ago: grace period
                store.db.execute("UPDATE agent_pos SET opened_at=?, flat_ref=?, flat_since=? WHERE user_id=?",
                                 (time.time() - 100, 0.00001, time.time() - 200, uid))
                store.db.commit()
            await eng.tick()
            assert store.positions(uid)
            store.db.close()
    asyncio.run(run())
