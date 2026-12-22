"""🛡 Rug guard switch on the Lab card: every bot, kept after a restart, held coins judged from now. No network."""
import sqlite3
import time
import types

import pytest

from app import labarena, lablive, labsim
from tests.test_rug_guard import cand, mk


@pytest.fixture(autouse=True)
def keep(monkeypatch):
    monkeypatch.setattr(labsim, "RUG_GUARD", False)


def lab():
    live = types.SimpleNamespace(engine=labsim.Engine(mk()), arena=labarena.Arena(mk()), ofarena=None, featarena=None)
    live.engine.rugs.attach_db(sqlite3.connect(":memory:", check_same_thread=False))
    live.arena.rugs = live.engine.rugs
    live.set = lambda on: lablive.LabLive.set_rug_guard(live, on)
    return live


def test_switch_reaches_the_bots_and_starts_from_now():
    live, now = lab(), time.time()
    a, b = live.arena, live.arena.bots[1]
    a.tick(now, {"aaa": cand("aaa")})
    a.tick(now + 6, {"aaa": cand("aaa", liq=6000)})
    assert "aaa" in b.positions                                   # off: held through the drain
    assert live.set(True) is True and live.engine.rugs.view(now)["enabled"] is True
    a.tick(now + 12, {"aaa": cand("aaa", liq=6000)})
    assert "aaa" in b.positions                                   # the old drop does not sell it now ...
    a.tick(now + 18, {"aaa": cand("aaa", liq=3000)})
    assert "aaa" not in b.positions and a.rugs.guard_exits >= 1   # ... a new one does


def test_choice_survives_a_restart_and_wins_over_the_env_value(monkeypatch):
    db = sqlite3.connect(":memory:")
    r = labsim.RugBook()
    r.attach_db(db)
    assert labsim.RUG_GUARD is False                              # nothing saved yet: the env value stays
    r.set_guard(True)
    monkeypatch.setattr(labsim, "RUG_GUARD", False)
    labsim.RugBook().attach_db(db)
    assert labsim.RUG_GUARD is True
    r.set_guard(False)
    monkeypatch.setattr(labsim, "RUG_GUARD", True)
    labsim.RugBook().attach_db(db)
    assert labsim.RUG_GUARD is False


def test_dev_ban_works_with_the_guard_off(monkeypatch):
    from app import devhistory
    monkeypatch.setattr(devhistory, "dev_flag", lambda c, m, now=None: "dev rugged 3 coins before")
    live = lab()
    live.engine.rugs.creator_of = lambda m: {"creator": "DEV", "symbol": "X"}
    live.set(False)
    assert live.engine.rugs.banned("mint", time.time())


def test_endpoint(monkeypatch):
    from fastapi.testclient import TestClient
    import app.main as main
    live = lab()
    monkeypatch.setattr(main, "lab_live", types.SimpleNamespace(engine=live.engine, set_rug_guard=live.set))
    monkeypatch.setattr(main.lablive, "enabled", lambda: True)
    main.app.dependency_overrides[main.current_user] = lambda: {"id": 1, "auth": "test"}
    try:
        c = TestClient(main.app)
        assert c.post("/api/lab/rugguard", json={"on": True}).json()["enabled"] is True and labsim.RUG_GUARD
        assert c.post("/api/lab/rugguard", json={"on": False}).json()["enabled"] is False
        assert c.post("/api/lab/rugguard", json={}).status_code == 422
        main.lab_live.engine = None
        assert c.post("/api/lab/rugguard", json={"on": True}).status_code == 503
    finally:
        main.app.dependency_overrides.pop(main.current_user, None)
