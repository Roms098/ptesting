"""🧪 Scalper (lab) preset = only the desk-lab Scalper (champion #5) logic; desk extras off for this preset only."""
import asyncio, os, tempfile, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""
import tests.test_agent as ta
from app.agent import PRESETS, AgentEngine, default_cfg, sanitize, evaluate
from app.store import Store

OFF = ("flat_exit", "tp_again", "scale_in", "verify_entry", "rug_filter")


def test_scalper_preset_matches_lab_champion_5_and_extras_off():
    c = sanitize(default_cfg("scalper"))
    # lab champion #5 entry filters (MC $8-70K)
    assert (c["min_age_s"], c["max_age_min"]) == (60, 30)
    assert (c["mc_min"], c["mc_max"], c["liq_min"]) == (8000, 70000, 4000)
    assert (c["min_vol_m5"], c["min_txns_m5"], c["min_buy_ratio"], c["chg_m5_min"]) == (2000, 20, 62, 8)
    assert c["max_dev"] == 15
    # lab exits: TP +30% / SL -15% on the gross price move, 10m max hold, no ladder
    assert (c["tp1"], c["tp1_sell"], c["tp2"], c["sl"], c["max_hold_min"], c["trail"]) == (30, 100, 30, 15, 10, 0)
    assert c["exit_gross"] is True
    for k in OFF:
        assert c[k] is False, k
    assert c["be_arm_pct"] == 0 and c["liq_drop_skip"] is False
    assert c["confirm_s"] == 0 and c["max_run_pct"] == 0 and c["max_drop_pct"] == 0
    assert c["chg_m5_max"] >= 1e6
    assert (c["max_top10"], c["max_snipers"], c["max_insiders"], c["max_bundlers"]) == (100, 100, 100, 100)
    assert c["usd_scale"] is False


def test_other_presets_keep_desk_extras():
    for name in ("balanced", "aggressive", "alert"):
        c = sanitize(default_cfg(name))
        assert c["tp_again"] is True and c["verify_entry"] is True and c["rug_filter"] is True, name
        assert c["exit_gross"] is False and c["liq_drop_skip"] is True and c["be_arm_pct"] == 5, name
    assert sanitize(default_cfg("balanced"))["flat_exit"] is True


def test_scalper_entry_filters_do_not_reject_lab_ok_coin():
    c = sanitize(default_cfg("scalper"))
    now = time.time()
    tok = {"mint": "X", "mc_usd": 20000, "liq_usd": 5000, "vol_m5": 3000, "buys_m5": 40, "sells_m5": 15,
           "chg_m5": 150, "top10": 60, "dev_pct": 12, "snipers": 40, "created_ms": now * 1000 - 5 * 60000}
    ev = evaluate(tok, c)
    assert ev["pass"], ev["fails"]          # +150% 5m, top10 60%, snipers 40%: lab has no cap on these
    ev2 = evaluate(dict(tok, dev_pct=16), c)
    assert not ev2["pass"]                  # lab: dev > 15% fails


def _scalper_engine(d, uid):
    store, feed = Store(os.path.join(d, "t.db")), ta.FakeFeed()
    store.user(uid)
    eng = AgentEngine(store, feed)
    eng.save_cfg(uid, {"preset": "scalper"})
    eng.set_running(uid, True)
    return store, feed, eng


def test_scalper_exits_on_gross_price_move():
    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed, eng = _scalper_engine(d, 41)
            await eng.tick()
            assert store.positions(41), eng.logs(41)
            entry = eng._apos(41)[ta.MINT]["entry_usd"]
            feed.set_price(entry * 1.31)                 # +31% gross -> TP, even though net is well under +30%
            await eng.tick()
            assert not store.positions(41), eng.logs(41)
            msg = [l["msg"] for l in eng.logs(41) if l["kind"] == "tp1"][0]
            assert "price ≥ +30%" in msg, msg
        with tempfile.TemporaryDirectory() as d:
            store, feed, eng = _scalper_engine(d, 42)
            await eng.tick()
            entry = eng._apos(42)[ta.MINT]["entry_usd"]
            feed.set_price(entry * 0.86)                 # -14% gross: lab SL is -15% gross -> hold
            await eng.tick()
            assert store.positions(42), eng.logs(42)
            feed.set_price(entry * 0.84)                 # -16% gross -> SL
            await eng.tick()
            assert not store.positions(42), eng.logs(42)
            assert any("price ≤ -15%" in l["msg"] for l in eng.logs(42) if l["kind"] == "sl"), eng.logs(42)
    asyncio.run(run())
