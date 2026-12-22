"""🧬 Feature of the day (app/labfeature.py): control vs test pair, one Agent feature per day. Local only, no network."""
import datetime as dt
import json
import os
import sqlite3
import tempfile
import time

os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app import labarena, labfeature, labsim


def mk():
    return labsim.Store(sqlite3.connect(os.path.join(tempfile.mkdtemp(), "lab.db")))


def cfg_file(**kw):
    p = os.path.join(tempfile.mkdtemp(), "feat.json")
    with open(p, "w") as f:
        json.dump({**labfeature.DEFAULT_CFG, **kw}, f)
    return p


def ts(day: str, hour_manila: float) -> float:
    d = dt.date.fromisoformat(day)
    return dt.datetime(d.year, d.month, d.day, tzinfo=dt.timezone.utc).timestamp() + (hour_manila - 8) * 3600


def cand(m, price=0.0001, **kw):
    c = {"mint": m, "symbol": m.upper(), "price": price, "mc": 30000, "liq": 15000, "holders": None, "top10": None,
         "dev_pct": None, "age_s": 600, "vol_m5": 5000, "buys_m5": 40, "sells_m5": 15, "tx_m5": 55, "buy_ratio": 40 / 55,
         "chg_m5": 12, "chg_h1": 20, "alert_kinds": [], "alert_ages": {}, "alert_age_s": None, "alert_mult": None, "rug": False,
         "dropped": False, "tags": [], "suspect": False, "ret60": 1.0}
    c.update(kw)
    return c


BOT11 = {**labsim.default_params("scalper"), "tp_pct": 35, "sl_pct": 12.5, "chg_m5_min": 10}


def pair(feature, day="2026-12-23", base=BOT11):
    p = cfg_file(start=day, order=[feature])
    a = labfeature.FeatureArena(mk(), dict(base) if base else None, config_path=p)
    return a, p


def test_two_bots_start_on_a_frozen_copy_of_bot11_with_one_sol():
    a, _ = pair("pump_cap")
    assert set(a.bots) == {labfeature.CONTROL, labfeature.TEST}
    assert all(b.params == BOT11 for b in a.bots.values())
    assert all(abs(b.balance - 1.0) < 1e-9 for b in a.bots.values())
    BOT11["tp_pct"] = 99                       # bot #11 changing later never changes the copy
    try:
        assert all(b.params["tp_pct"] == 35 for b in a.bots.values())
    finally:
        BOT11["tp_pct"] = 35


def test_missing_bot11_falls_back_to_scalper_defaults():
    a, _ = pair("pump_cap", base=None)
    assert a.bots[labfeature.CONTROL].params == labsim.default_params("scalper")


def test_feature_rotates_at_9am_manila_and_schedule_overrides():
    c = labfeature.load_cfg(cfg_file(start="2026-12-23", order=["pump_cap", "liq_floor"], schedule={"2026-12-26": "breakeven"}))
    assert labfeature.day_of(ts("2026-12-23", 8.9), c) == "2026-12-22"
    assert labfeature.day_of(ts("2026-12-23", 9.0), c) == "2026-12-23"
    assert labfeature.feature_for("2026-12-23", c) == "pump_cap"
    assert labfeature.feature_for("2026-12-24", c) == "liq_floor"
    assert labfeature.feature_for("2026-12-25", c) == "pump_cap"
    assert labfeature.feature_for("2026-12-26", c) == "breakeven"
    assert labfeature.feature_for("2026-12-20", c) == "pump_cap"        # before the start: first feature
    assert abs(labfeature.next_switch_ts(ts("2026-12-23", 10), c) - ts("2026-12-24", 9)) < 1


def test_bad_or_unknown_config_entries_are_ignored():
    c = labfeature.load_cfg(cfg_file(order=["nope", "dev_cap"], schedule={"2026-12-24": "nope"}))
    assert c["order"] == ["dev_cap"] and c["schedule"] == {}
    assert labfeature.load_cfg("/no/such/file.json")["order"] == labfeature.DEFAULT_ORDER


def test_entry_feature_only_changes_the_test_bot():
    a, _ = pair("pump_cap")
    now = ts("2026-12-23", 10)
    a.tick(now, {"pump": cand("pump", chg_m5=150)})
    assert "pump" in a.bots[labfeature.CONTROL].positions
    assert "pump" not in a.bots[labfeature.TEST].positions
    a.tick(now + 6, {"calm": cand("calm", chg_m5=20)})
    assert "calm" in a.bots[labfeature.TEST].positions


def test_each_entry_feature_blocks_what_it_should():
    a, _ = pair("pump_cap")
    now = time.time()
    ok = cand("ok")
    blocks = {
        "pump_cap": cand("x", chg_m5=101),
        "liq_floor": cand("x", liq=9000),
        "dev_cap": cand("x", dev_pct=7),
        "holder_spread": cand("x", top10=40),
        "buy_share_cap": cand("x", buy_ratio=0.95),
        "h1_floor": cand("x", chg_h1=None),
        "chase_guard": cand("x", chg_m5=90),
        "liq_vs_mc": cand("x", liq=2000, mc=30000),
    }
    for feat, c in blocks.items():
        assert a.entry_block(c, now, feat), feat
        assert a.entry_block(ok, now, feat) is None, feat
    assert a.entry_block(cand("x", holders=None, top10=None), now, "holder_spread") is None     # unknown passes


def test_chase_guard_uses_the_15_minute_low():
    a, _ = pair("chase_guard")
    now = ts("2026-12-23", 10)
    a.tick(now, {})
    a._px["run"] = __import__("collections").deque([(now - 600, 0.00004)])
    assert a.entry_block(cand("run", price=0.0001), now, "chase_guard")
    a._px["run"] = __import__("collections").deque([(now - 600, 0.00008)])
    assert a.entry_block(cand("run", price=0.0001), now, "chase_guard") is None


def test_breakeven_stop_sells_the_test_bot_only():
    a, _ = pair("breakeven")
    now = ts("2026-12-23", 10)
    a.tick(now, {"be": cand("be")})
    assert all("be" in b.positions for b in a.bots.values())
    a.tick(now + 10, {"be": cand("be", price=0.000116)})     # ~ +7% net: armed
    a.tick(now + 20, {"be": cand("be", price=0.0001085)})    # ~ +0.1% net: back under the floor
    assert "be" not in a.bots[labfeature.TEST].positions
    assert "be" in a.bots[labfeature.CONTROL].positions
    r = a._q("SELECT reason FROM arena_trades WHERE bot=?", a.bots[labfeature.TEST].id)
    assert [x["reason"] for x in r] == ["be-stop"]


def test_flat_exit_waits_3_minutes_and_needs_little_trading():
    a, _ = pair("flat_exit")
    now = ts("2026-12-23", 10)
    a.tick(now, {"f": cand("f")})
    busy = {"f": cand("f", price=0.000101)}
    quiet = {"f": cand("f", price=0.000101, vol_m5=100, buys_m5=1, sells_m5=1, tx_m5=2)}
    a.tick(now + 30, busy)
    a.tick(now + 200, busy)
    assert "f" in a.bots[labfeature.TEST].positions          # busy trading: not flat
    a.tick(now + 210, quiet)
    a.tick(now + 300, quiet)
    assert "f" in a.bots[labfeature.TEST].positions          # quiet for only 90 s
    a.tick(now + 400, quiet)
    assert "f" not in a.bots[labfeature.TEST].positions
    assert "f" in a.bots[labfeature.CONTROL].positions


def test_slow_rug_sells_only_while_losing():
    a, _ = pair("slow_rug")
    now = ts("2026-12-23", 10)
    a.tick(now, {"s": cand("s", top10=30)})
    a.tick(now + 10, {"s": cand("s", top10=30)})
    a.tick(now + 20, {"s": cand("s", price=0.000112, top10=20)})   # winner spreading holders: keep
    assert "s" in a.bots[labfeature.TEST].positions
    a.tick(now + 30, {"s": cand("s", price=0.000095, top10=20)})   # losing and top 10 down 10 points
    assert "s" not in a.bots[labfeature.TEST].positions


def test_guard_in_profit_sells_on_a_liquidity_drop_after_10pct():
    a, _ = pair("guard_in_profit")
    now = ts("2026-12-23", 10)
    a.tick(now, {"g": cand("g")})
    a.tick(now + 10, {"g": cand("g", price=0.00012, liq=15000)})     # ~ +10.7% net
    a.tick(now + 20, {"g": cand("g", price=0.00012, liq=13000)})     # liquidity -13%
    assert "g" not in a.bots[labfeature.TEST].positions
    assert "g" in a.bots[labfeature.CONTROL].positions


def test_loss_pause_stops_test_buys_after_4_losses():
    a, _ = pair("loss_pause")
    now = ts("2026-12-23", 10)
    for i in range(4):
        m = f"l{i}"
        a.tick(now + i * 10, {m: cand(m)})
        a.tick(now + i * 10 + 5, {m: cand(m, price=0.00008)})          # stop loss
    assert a._pause_until > now
    a.tick(now + 100, {"n": cand("n")})
    assert "n" not in a.bots[labfeature.TEST].positions
    assert "n" in a.bots[labfeature.CONTROL].positions
    a.tick(now + 40 * 60, {"n2": cand("n2")})
    assert "n2" in a.bots[labfeature.TEST].positions


def test_day_switch_closes_positions_saves_the_day_and_resets_to_one_sol():
    p = cfg_file(start="2026-12-23", order=["pump_cap", "liq_floor"])
    a = labfeature.FeatureArena(mk(), dict(BOT11), config_path=p)
    d1 = ts("2026-12-23", 10)
    a.tick(d1, {"w": cand("w")})
    a.tick(d1 + 30, {"w": cand("w", price=0.00015), "h": cand("h")})   # take profit on w, h stays open
    assert a.feature() == "pump_cap"
    a.tick(ts("2026-12-24", 9) + 1, {})
    assert a.feature() == "liq_floor"
    assert all(not b.positions for b in a.bots.values())
    assert all(abs(b.balance - 1.0) < 1e-9 for b in a.bots.values())
    v = a.view()
    assert v["day"] == "2026-12-24" and v["label"] == "Liquidity floor"
    assert v["bots"]["control"]["trades"] == 0                       # yesterday's trades are not today's
    h = v["history"][0]
    assert h["day"] == "2026-12-23" and h["feature"] == "pump_cap"
    assert h["control"]["trades"] == 2 and h["test"]["trades"] == 2    # tp + day-end
    reasons = {x["reason"] for x in a._q("SELECT reason FROM arena_trades")}
    assert reasons == {"tp", "day-end"}


def test_config_change_is_picked_up_without_a_restart():
    a, p = pair("pump_cap")
    now = ts("2026-12-23", 10)
    a.tick(now, {})
    assert a.feature() == "pump_cap"
    with open(p, "w") as f:
        json.dump({**labfeature.DEFAULT_CFG, "start": "2026-12-23", "order": ["dev_cap"]}, f)
    os.utime(p, (now + 5, now + 5))
    a.tick(now + 6, {})
    assert a.feature() == "dev_cap"


def test_pair_reads_shared_bans_but_never_adds_to_them():
    shared = labsim.RugBook()
    a, _ = pair("pump_cap")
    a.attach_rugs(shared)
    now = ts("2026-12-23", 10)
    shared.ban["banned"] = now
    a.tick(now, {"banned": cand("banned"), "rug": cand("rug")})
    assert all("banned" not in b.positions for b in a.bots.values())
    a.tick(now + 5, {"rug": cand("rug", price=0.00003)})            # -70%: a rug-size loss on both bots
    assert "rug" in a.rugs.ban and "rug" not in shared.ban


def test_pair_sends_no_copy_or_mirror_events_and_restarts_cleanly():
    st = mk()
    p = cfg_file(start="2026-12-23", order=["pump_cap"])
    a = labfeature.FeatureArena(st, dict(BOT11), config_path=p)
    now = ts("2026-12-23", 10)
    a.tick(now, {"e": cand("e")})
    assert a.events == []
    b = labfeature.FeatureArena(st, {**BOT11, "tp_pct": 40}, config_path=p)    # restart: keeps the frozen copy and positions
    assert b.bots[labfeature.CONTROL].params == BOT11
    assert "e" in b.bots[labfeature.TEST].positions
    assert len(b._q("SELECT * FROM feat_days")) == 1
