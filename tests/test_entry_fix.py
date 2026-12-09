"""Why the desk agent made 0 entries: RugCheck score read as danger, USD limits ignoring the SOL price, silent balance skips."""
import asyncio, os, tempfile, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""
import tests.test_agent as ta
from app.agent import AgentEngine, default_cfg, scaled_cfg, usd_scale, evaluate
from app.rugfilter import RugFilter, _parse_rugcheck
from app.store import Store


def test_rugcheck_clean_token_is_not_danger():
    info = {}
    _parse_rugcheck(info, {"score": 1, "score_normalised": 1, "risks": []})   # real RugCheck reply for a clean coin
    assert info.get("rugcheck") == "ok" and RugFilter().verdict({**info, "mint_auth": False}, {"max_top10": 30}) is None
    info = {}
    _parse_rugcheck(info, {"score_normalised": 85, "risks": []})              # 0-100 scale, high = risky
    assert info["rugcheck"] == "danger"
    info = {}
    _parse_rugcheck(info, {"score_normalised": 52, "risks": [{"name": "Large Amount of LP Unlocked", "level": "danger"}]})
    assert info["rugcheck"] == "danger"


def test_usd_limits_follow_sol_price():
    assert usd_scale(150) == 1.0 and usd_scale(300) == 1.0 and usd_scale(62) < 0.5 and usd_scale(1) == 0.25
    c = default_cfg("balanced")
    s = scaled_cfg(c, 62.15)
    assert s["mc_min"] < c["mc_min"] * 0.5 and s["liq_min"] < c["liq_min"] and s["_usd_k"] < 0.5
    assert scaled_cfg(c, 150) is c and scaled_cfg({**c, "usd_scale": False}, 62) ["mc_min"] == c["mc_min"]
    t = {"mc_usd": 22000, "liq_usd": 5000, "vol_m5": 1200, "buys_m5": 30, "sells_m5": 10, "holders": 60, "chg_m5": 5,
         "created_ms": time.time() * 1000 - 600000, "twitter": "x"}
    assert not evaluate(t, c)["pass"]            # a $22K final-stretch coin at SOL $62 failed MC/liquidity at the SOL=$150 numbers
    assert evaluate(t, s)["pass"], evaluate(t, s)["fails"]


def test_scan_line_top_rejects_and_near_miss_values():
    store = Store(os.path.join(tempfile.mkdtemp(), "t.db"))
    eng = AgentEngine(store, ta.FakeFeed())
    cfg = default_cfg("balanced")
    mk = lambda sym, fails, why, score=60: {"symbol": sym, "pass": False, "fails": fails, "fail_why": why, "score": score}
    cands = [mk("A", ["liquidity low"], ["liquidity $2.6K < $10K"]), mk("B", ["liquidity low", "5m volume low"], ["liquidity $3K < $10K", "5m vol $200 < $1.5K"]),
             mk("C", ["liquidity low", "MC out of range", "no socials"], ["x", "y", "z"])]
    line = eng.scan_line(1, cfg, cands)
    head, det = line.split("\n", 1)
    assert head == "balanced · 0/3 pass · 0 watching", head                     # compact one-liner
    assert "Top reject: liquidity low (3)" in det and "Near miss: A: liquidity $2.6K < $10K" in det, det


def test_low_balance_logs_one_clear_line():
    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed = Store(os.path.join(d, "t.db")), ta.FakeFeed()
            store.user(3)
            store.db.execute("UPDATE users SET balance_sol=0.001 WHERE id=3"); store.db.commit()
            eng = AgentEngine(store, feed)
            eng.rugs._cache[ta.MINT] = (time.time(), {"mint_auth": False, "freeze_auth": False, "top10": 20, "whale_pct": 2, "rugcheck": "ok"})
            eng.save_cfg(3, {"verify_entry": False, **ta.EARLY, "confirm_s": 0})
            eng.set_running(3, True)
            await eng.tick(); await eng.tick()
            msgs = [l["msg"] for l in eng.logs(3) if "Not enough paper SOL" in l["msg"]]
            assert len(msgs) == 1 and "0.001 < 0.1" in msgs[0], eng.logs(3)
            assert not store.positions(3)
            assert eng.view(3)["balance_sol"] == 0.001
            store.refill(3, 10)
            await eng.tick()
            assert store.positions(3), eng.logs(3)
            store.db.close()
    asyncio.run(run())


def test_entry_size_shrinks_to_small_balance():
    async def run():
        for bal, size, expect in ((1.0, 0.3, 0.3), (0.2, 0.3, 0.197), (0.1, 0.3, None)):
            with tempfile.TemporaryDirectory() as d:
                store, feed = Store(os.path.join(d, "t.db")), ta.FakeFeed()
                store.user(4)
                store.db.execute("UPDATE users SET balance_sol=? WHERE id=4", (bal,)); store.db.commit()
                eng = AgentEngine(store, feed)
                eng.rugs._cache[ta.MINT] = (time.time(), {"mint_auth": False, "freeze_auth": False, "top10": 20, "whale_pct": 2, "rugcheck": "ok"})
                eng.save_cfg(4, {"verify_entry": False, **ta.EARLY, "confirm_s": 0, "size": size})
                eng.set_running(4, True)
                await eng.tick()
                pos = store.positions(4)
                if expect is None:
                    assert not pos and any("Not enough paper SOL" in l["msg"] for l in eng.logs(4))
                else:
                    assert len(pos) == 1 and abs(pos[0]["cost_sol"] - expect) < 0.01, (bal, pos and pos[0]["cost_sol"], eng.logs(4))
                store.db.close()
    asyncio.run(run())
