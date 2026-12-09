"""File-driven lab presets: app/lab_presets.json drives 🧪 Scalper (lab) / 🧪 Quality (lab); agents on a lab preset follow it."""
import json, os, shutil, tempfile, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""
import tests.test_agent as ta
from app import labpresets
from app.agent import AgentEngine, default_cfg, sanitize
from app.store import Store


def tmp_file():
    d = tempfile.mkdtemp()
    p = os.path.join(d, "lab_presets.json")
    shutil.copy(labpresets.PATH, p)
    return p


def rewrite(p, fn):
    d = json.load(open(p))
    fn(d)
    time.sleep(0.01)
    json.dump(d, open(p, "w"))
    os.utime(p, (time.time() + 5, time.time() + 5))     # make sure the mtime differs


def test_file_has_both_lab_presets_with_source_and_timestamp():
    d = json.load(open(labpresets.PATH))
    for k in ("scalper", "quality"):
        e = d["presets"][k]
        assert isinstance(e["lab_pid"], int) and e["synced_at"] and e["lab_params"] and e["config"]
        assert e["config"] == labpresets.map_params(k, e["lab_params"])      # file == mapping of its lab params
    assert d["presets"]["scalper"]["lab_trader"] == "scalper" and d["presets"]["quality"]["lab_trader"] == "quality"


def test_presets_are_built_from_the_file_and_reload_on_change(monkeypatch):
    p = tmp_file()
    monkeypatch.setattr(labpresets, "PATH", p)
    entry = json.load(open(p))["presets"]["scalper"]
    s = default_cfg("scalper")
    assert (s["mc_min"], s["mc_max"]) == (entry["lab_params"]["mc_min"], entry["lab_params"]["mc_max"]) and s["lab_pid"] == entry["lab_pid"]

    def bump(d):
        e = d["presets"]["scalper"]
        e["lab_pid"] = 9001
        e["synced_at"] = "2026-12-11 09:00 Asia/Manila"
        e["lab_params"]["mc_min"] = 9000 if e["lab_params"]["mc_min"] != 9000 else 9500
        e["config"] = labpresets.map_params("scalper", e["lab_params"])
    rewrite(p, bump)
    s2 = default_cfg("scalper")
    assert s2["mc_min"] != s["mc_min"] and s2["lab_pid"] == 9001 and s2["lab_synced_at"] == "2026-12-11 09:00 Asia/Manila"
    for k in ("flat_exit", "tp_again", "scale_in", "verify_entry", "rug_autosell", "rug_ready", "liq_drop_skip", "rug_filter"):
        assert s2[k] is False
    assert s2["no_socials_mode"] == "off" and s2["exit_gross"] is True


def test_broken_file_falls_back_to_builtin(monkeypatch):
    d = tempfile.mkdtemp()
    p = os.path.join(d, "lab_presets.json")
    open(p, "w").write("{not json")
    monkeypatch.setattr(labpresets, "PATH", p)
    monkeypatch.setattr(labpresets, "_cache", {"mtime": None, "data": None})
    assert default_cfg("quality")["mc_min"] == 10000


def test_running_agent_on_lab_preset_follows_file_but_positions_keep_snapshot(monkeypatch):
    p = tmp_file()
    monkeypatch.setattr(labpresets, "PATH", p)
    d = tempfile.mkdtemp()
    store = Store(os.path.join(d, "t.db"))
    store.user(9)
    eng = AgentEngine(store, ta.FakeFeed())
    eng.save_cfg(9, {"preset": "quality"})
    before = eng.cfg(9)[0]
    qentry = json.load(open(p))["presets"]["quality"]
    assert before["sl"] == qentry["lab_params"]["sl_pct"] and before["lab_pid"] == qentry["lab_pid"]
    old_sl = before["sl"]
    # an open position opened with the old exit rules
    with store.lock:
        store.db.execute("INSERT INTO agent_pos(user_id, mint, entry_usd, peak_usd, tp1_done, opened_at, snap) VALUES(?,?,?,?,0,?,?)",
                         (9, "M" * 40, 1.0, 1.0, time.time(), json.dumps({"sl": old_sl, "tp1": 30, "preset": "quality"})))
        store.db.commit()

    def bump(j):
        e = j["presets"]["quality"]
        e["lab_pid"] = 9002
        e["synced_at"] = "2026-12-11 10:00 Asia/Manila"
        e["lab_params"]["sl_pct"] = old_sl + 3
        e["config"] = labpresets.map_params("quality", e["lab_params"])
    rewrite(p, bump)
    after = eng.cfg(9)[0]                                   # reload: full replace with the new lab values
    assert after["sl"] == old_sl + 3 and after["lab_pid"] == 9002 and after["preset"] == "quality"
    assert after == sanitize(default_cfg("quality"))
    snap = json.loads(eng._apos(9)["M" * 40]["snap"])
    assert snap["sl"] == old_sl                              # open position keeps the rules it was opened with
    assert any("re-synced to lab #9002" in l["msg"] for l in eng.logs(9))
    n = len([l for l in eng.logs(9) if "re-synced" in l["msg"]])
    eng.cfg(9)
    assert len([l for l in eng.logs(9) if "re-synced" in l["msg"]]) == n      # logged once


def test_non_lab_preset_is_not_touched_by_file(monkeypatch):
    p = tmp_file()
    monkeypatch.setattr(labpresets, "PATH", p)
    d = tempfile.mkdtemp()
    store = Store(os.path.join(d, "t.db"))
    store.user(3)
    eng = AgentEngine(store, ta.FakeFeed())
    eng.save_cfg(3, {"preset": "balanced", "sl": 7})
    rewrite(p, lambda j: j["presets"]["scalper"].update(synced_at="later"))
    c = eng.cfg(3)[0]
    assert c["preset"] == "balanced" and c["sl"] == 7 and "lab_pid" not in c


LAB_SOURCES = ["new", "stretch", "migrated", "smart", "trending", "momentum", "heaters", "liquidity", "social"]


def test_lab_presets_scan_every_lab_feed_list_but_not_early():
    from app.agent import SOURCES
    for k in ("scalper", "quality"):
        c = default_cfg(k)
        assert c["sources"] == LAB_SOURCES, (k, c["sources"])
        assert "early" not in c["sources"] and c["alert_mode"] is False
        assert set(c["sources"]) <= set(SOURCES)
        assert sanitize(c)["sources"] == LAB_SOURCES       # survives sanitize (liquidity/social no longer dropped)


def test_every_preset_follows_the_documented_plan():
    plan = {   # rug_autosell, rug_ready, no_socials_mode
        "calm": (True, True, "skip"), "balanced": (True, True, "skip"), "aggressive": (True, True, "cautious"),
        "alert": (True, True, "cautious"), "scalper": (False, False, "off"), "quality": (False, False, "off"),
    }
    for k, (ra, rr, ns) in plan.items():
        c = default_cfg(k)
        assert (c["rug_autosell"], c["rug_ready"], c["no_socials_mode"]) == (ra, rr, ns), k
        # no contradictory buy-ratio window
        assert c["min_buy_ratio"] <= c["max_buy_ratio"], k
        # age window
        if c["max_age_min"]:
            assert c["min_age_s"] <= c["max_age_min"] * 60, k
        # MC window
        if c["mc_max"]:
            assert c["mc_min"] <= c["mc_max"], k
    a = default_cfg("alert")
    assert a["alert_mode"] is True and a["alert_sources"] == ["early", "heaters", "smart"] and a["sources"] == []
    for k in ("calm", "balanced", "aggressive", "scalper", "quality"):
        assert default_cfg(k)["alert_mode"] is False, k
    assert default_cfg("calm")["sources"] == ["migrated"]
    assert default_cfg("balanced")["sources"] == ["stretch", "migrated"]
