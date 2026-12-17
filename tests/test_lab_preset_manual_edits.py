"""Manual edits on 🧪 Scalper (lab) / 🧪 Quality (lab) stick after Save; re-selecting the preset or a new lab export still resets."""
import json, os, shutil, tempfile, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""
import pytest
import tests.test_agent as ta
from app import labpresets
from app.agent import AgentEngine, default_cfg
from app.store import Store


def setup(monkeypatch):
    d = tempfile.mkdtemp()
    p = os.path.join(d, "lab_presets.json")
    shutil.copy(labpresets.PATH, p)
    monkeypatch.setattr(labpresets, "PATH", p)
    store = Store(os.path.join(d, "t.db"))
    store.user(7)
    return p, AgentEngine(store, ta.FakeFeed())


def stored(eng, uid=7):
    return json.loads(eng.store.db.execute("SELECT cfg FROM agent_cfg WHERE user_id=?", (uid,)).fetchone()["cfg"])


def full_form_save(eng, **edits):
    """What the Strategy Save button sends: the whole draft (incl. preset + lab meta)."""
    draft = dict(eng.cfg(7)[0])
    draft.update(edits)
    return eng.save_cfg(7, draft)


@pytest.mark.parametrize("preset", ["scalper", "quality"])
def test_manual_edit_on_lab_preset_persists(monkeypatch, preset):
    p, eng = setup(monkeypatch)
    eng.save_cfg(7, {"preset": preset})
    assert default_cfg(preset)["max_open"] != 8
    full_form_save(eng, max_open=8)
    for _ in range(3):
        c = eng.cfg(7)[0]
        assert c["preset"] == preset and c["max_open"] == 8
    s = stored(eng)
    meta = default_cfg(preset)
    assert s["lab_pid"] == meta["lab_pid"] and s["lab_synced_at"] == meta["lab_synced_at"]   # save keeps the lab markers
    # a later single-field save keeps the earlier edit too
    eng.save_cfg(7, {"sl": 9})
    c = eng.cfg(7)[0]
    assert c["max_open"] == 8 and c["sl"] == 9


@pytest.mark.parametrize("preset", ["scalper", "quality"])
def test_reselecting_lab_preset_resets_manual_edits(monkeypatch, preset):
    p, eng = setup(monkeypatch)
    eng.save_cfg(7, {"preset": preset})
    full_form_save(eng, max_open=8)
    assert eng.cfg(7)[0]["max_open"] == 8
    eng.save_cfg(7, {"preset": preset})          # tapping the preset pill sends only {preset}
    c = eng.cfg(7)[0]
    assert c["max_open"] == default_cfg(preset)["max_open"] and c == default_cfg(preset)
    eng.reset_cfg(7)


@pytest.mark.parametrize("preset", ["scalper", "quality"])
def test_new_lab_export_still_resyncs_over_manual_edits(monkeypatch, preset):
    p, eng = setup(monkeypatch)
    eng.save_cfg(7, {"preset": preset})
    full_form_save(eng, max_open=8)
    assert eng.cfg(7)[0]["max_open"] == 8
    d = json.load(open(p))
    d["presets"][preset]["lab_pid"] = 9100 + len(preset)
    d["presets"][preset]["synced_at"] = "2026-12-18 07:00 Asia/Manila"
    json.dump(d, open(p, "w"))
    os.utime(p, (time.time() + 5, time.time() + 5))
    c = eng.cfg(7)[0]
    assert c == default_cfg(preset) and c["lab_pid"] == 9100 + len(preset)
    assert any("re-synced to lab" in l["msg"] for l in eng.logs(7))
