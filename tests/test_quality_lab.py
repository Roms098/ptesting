"""🧪 Quality (lab) = desk-lab Quality champion #6 (scalper exits + tightened entries); 🧪 Scalper (lab) = scalper champion #5.
Both are pure lab and both work with the full-replace preset switch."""
import asyncio, json, os, tempfile, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""
import tests.test_agent as ta
from app.agent import PRESETS, AgentEngine, default_cfg, sanitize, evaluate
from app.store import Store

# lab/report.py --json, param_sets pid 6 (quality champion) and pid 5 (scalper champion), as of Dec 10 00:05
LAB6 = {"age_max_m": 60, "age_min_m": 10, "buy_ratio_max": 0.85, "buy_ratio_min": 0.6, "chg_m5_max": 60, "chg_m5_min": 0,
        "exit_style": "scalper", "holders_min": 50, "liq_min": 10000, "max_hold_m": 10, "mc_max": 80000, "mc_min": 10000,
        "min_tx_m5": 15, "sl_pct": 15, "top10_max": 35, "tp_pct": 30}
LAB5 = {"age_max_m": 30, "age_min_m": 1, "buy_ratio_min": 0.62, "chg_m5_min": 8, "liq_min": 4000, "max_hold_m": 10,
        "mc_max": 70000, "mc_min": 8000, "min_tx_m5": 20, "sl_pct": 15, "tp_pct": 30, "vol_m5_min": 2000}
OFF = ("flat_exit", "tp_again", "scale_in", "verify_entry", "rug_autosell", "rug_ready", "liq_drop_skip", "rug_filter")
NOW = time.time()


def coin(**kw):
    t = {"mint": "Q" * 40, "symbol": "Q", "price_usd": 3e-5, "price_sol": 2e-7, "price_ts": NOW, "mc_usd": 30000, "liq_usd": 15000,
         "holders": 120, "top10": 20, "dev_pct": 3, "buys_m5": 70, "sells_m5": 30, "vol_m5": 5000, "chg_m5": 20,
         "created_ms": (NOW - 30 * 60) * 1000, "source": "pumpportal", "twitter": "https://x.com/realdev"}
    t.update(kw)
    return t


def test_quality_preset_matches_lab_quality_champion_6():
    c = default_cfg("quality")
    assert (c["min_age_s"], c["max_age_min"]) == (LAB6["age_min_m"] * 60, LAB6["age_max_m"])
    assert (c["mc_min"], c["mc_max"]) == (LAB6["mc_min"], LAB6["mc_max"])
    assert c["liq_min"] == LAB6["liq_min"]
    assert (c["min_holders"], c["max_top10"]) == (LAB6["holders_min"], LAB6["top10_max"])
    assert (c["min_buy_ratio"], c["max_buy_ratio"]) == (LAB6["buy_ratio_min"] * 100, LAB6["buy_ratio_max"] * 100)
    assert (c["chg_m5_min"], c["chg_m5_max"]) == (LAB6["chg_m5_min"], LAB6["chg_m5_max"])
    assert c["min_txns_m5"] == LAB6["min_tx_m5"] and c["max_dev"] == 15
    assert (c["tp1"], c["tp1_sell"], c["tp2"], c["sl"], c["max_hold_min"]) == (LAB6["tp_pct"], 100, LAB6["tp_pct"], LAB6["sl_pct"], LAB6["max_hold_m"])
    assert c["exit_gross"] is True and c["usd_scale"] is False and c["lab_unknown_fails"] is True
    assert (c["size"], c["max_open"]) == (0.1, 4)          # lab SIZE_SOL 0.1, MAX_OPEN 4
    assert c["min_vol_m5"] == 0 and c["min_score"] == 0 and c["confirm_s"] == 0


def test_both_lab_presets_have_desk_extras_off():
    for n in ("scalper", "quality"):
        c = default_cfg(n)
        for k in OFF:
            assert c[k] is False, (n, k)
        assert c["be_arm_pct"] == 0 and c["no_socials_mode"] == "off", n
    for n in ("balanced", "aggressive", "alert"):
        assert default_cfg(n)["rug_ready"] is True and default_cfg(n)["rug_autosell"] is True


def test_scalper_synced_to_lab_champion_5():
    c = default_cfg("scalper")
    assert (c["mc_min"], c["mc_max"]) == (LAB5["mc_min"], LAB5["mc_max"]) == (8000, 70000)
    assert (c["min_age_s"], c["max_age_min"]) == (LAB5["age_min_m"] * 60, LAB5["age_max_m"])
    assert (c["liq_min"], c["min_vol_m5"], c["min_txns_m5"]) == (LAB5["liq_min"], LAB5["vol_m5_min"], LAB5["min_tx_m5"])
    assert c["min_buy_ratio"] == LAB5["buy_ratio_min"] * 100 and c["chg_m5_min"] == LAB5["chg_m5_min"]
    assert (c["tp1"], c["sl"], c["max_hold_min"]) == (LAB5["tp_pct"], LAB5["sl_pct"], LAB5["max_hold_m"])
    assert c["lab_unknown_fails"] is False and c["max_buy_ratio"] == 100


def test_quality_entry_filters():
    q = default_cfg("quality")
    assert evaluate(coin(), q)["pass"] is True, evaluate(coin(), q)["fails"]
    bad = {
        "age < 10m": coin(created_ms=(NOW - 5 * 60) * 1000),
        "age > 60m": coin(created_ms=(NOW - 90 * 60) * 1000),
        "age unknown": coin(created_ms=None),
        "mc < 10K": coin(mc_usd=8000),
        "mc > 80K": coin(mc_usd=90000),
        "liq < 10K": coin(liq_usd=9000),
        "liq unknown": coin(liq_usd=None),
        "holders < 50": coin(holders=40),
        "top10 > 35": coin(top10=40),
        "buy ratio < 60": coin(buys_m5=50, sells_m5=50),
        "buy ratio > 85": coin(buys_m5=95, sells_m5=5),
        "tx < 15": coin(buys_m5=8, sells_m5=3),
        "chg < 0": coin(chg_m5=-2),
        "chg > 60": coin(chg_m5=75),
        "dev > 15": coin(dev_pct=20),
    }
    for name, t in bad.items():
        assert evaluate(t, q)["pass"] is False, name
    # unknown holders / top10 pass, like the lab
    assert evaluate(coin(holders=None, top10=None), q)["pass"] is True
    # other presets keep "unknown = not checked"
    assert not any("unknown" in f for f in evaluate(coin(created_ms=None), default_cfg("balanced"))["fails"])


def test_quality_and_scalper_full_replace_switch():
    d = tempfile.mkdtemp()
    store = Store(os.path.join(d, "t.db"))
    store.user(7)
    eng = AgentEngine(store, ta.FakeFeed())
    eng.save_cfg(7, {"preset": "balanced", "sl": 3, "rug_ready": False, "size": 0.5})     # manual edits
    eng.save_cfg(7, {"preset": "quality"})
    assert eng.cfg(7)[0] == sanitize(default_cfg("quality"))
    eng.save_cfg(7, {"preset": "scalper"})
    assert eng.cfg(7)[0] == sanitize(default_cfg("scalper"))
    eng.save_cfg(7, {"preset": "quality"})
    q = eng.cfg(7)[0]
    assert q == sanitize(default_cfg("quality")) and q["preset"] == "quality" and q["max_buy_ratio"] == 85
    eng.save_cfg(7, {"preset": "balanced"})
    b = eng.cfg(7)[0]
    assert b == sanitize(default_cfg("balanced")) and b["lab_unknown_fails"] is False and b["max_buy_ratio"] == 100
    assert any(l["msg"].startswith("Preset → 🧪 Quality (lab)") for l in eng.logs(7))


def test_quality_exits_on_gross_price_move():
    d = tempfile.mkdtemp()
    store, feed = Store(os.path.join(d, "t.db")), ta.FakeFeed()
    store.user(42)
    eng = AgentEngine(store, feed)
    eng.rugs._cache[ta.MINT] = (time.time(), {"mint_auth": False, "freeze_auth": False, "top10": 20, "whale_pct": 2, "rugcheck": "ok"})
    eng.save_cfg(42, {"verify_entry": False, **ta.EARLY, "confirm_s": 0})
    eng.save_cfg(42, {"preset": "quality"})
    # make the mock token pass Quality: 30m old, holders, 5m trades
    feed.tokens[ta.MINT].update(holders=80, created_ms=(time.time() - 30 * 60) * 1000)
    eng.set_running(42, True)
    asyncio.run(eng.tick())
    pos = [p for p in store.positions(42) if p["source"] == "agent"]
    assert len(pos) == 1, eng.logs(42)
    feed.set_price(0.00001 * 1.33)
    feed.tokens[ta.MINT].update(holders=80, created_ms=(time.time() - 30 * 60) * 1000)
    asyncio.run(eng.tick())
    assert not [p for p in store.positions(42) if p["source"] == "agent"], eng.logs(42)
    assert "tp1" in [l["kind"] for l in eng.logs(42)]
