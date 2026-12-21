"""Portfolio → Routine: hand-trade limits, daily checklist and weekly review, from the desk's own paper trades."""
import os
import tempfile
from datetime import datetime, timedelta

import pytest

os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app.routine import LIMITS, Routine
from app.store import Store

NOW = datetime(2026, 12, 22, 21, 0).timestamp()
WEB = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web")


@pytest.fixture
def rt():
    with tempfile.TemporaryDirectory() as d:
        yield Routine(Store(os.path.join(d, "t.db")))


def add(rt, side, pnl=None, ago_h=1.0, mint="m", source="manual", reason=None, uid=1):
    rt.store.db.execute("INSERT INTO trades(user_id,mint,symbol,side,sol,pnl_sol,ts,source,reason) VALUES(?,?,?,?,?,?,?,?,?)",
                        (uid, mint, mint, side, 0.1, pnl, NOW - ago_h * 3600, source, reason))


def test_empty_desk_is_ok_and_has_no_invented_numbers(rt):
    v = rt.view(1, NOW)
    assert v["status"] == {"level": "ok", "why": []} and v["limits"] == LIMITS
    assert v["hand"]["win_rate"] is None and v["hours"] == [] and v["week"]["costs"] == []
    assert len(v["week"]["days"]) == 7 and v["week"]["days"][0]["today"]


def test_loss_limit_counts_only_my_hand_trades_from_today(rt):
    add(rt, "sell", -0.9, source="agent", reason="sl")      # the Agent has its own limit
    add(rt, "sell", -0.9, ago_h=22)                          # yesterday 23:00
    add(rt, "sell", -0.9, uid=2)                             # someone else
    assert rt.view(1, NOW)["status"]["level"] == "ok"
    add(rt, "sell", -0.1)
    assert rt.view(1, NOW)["status"]["level"] == "careful"
    add(rt, "sell", -0.1)
    v = rt.view(1, NOW)
    assert v["status"]["level"] == "stop" and v["hand"]["sells"] == 2 and v["agent"]["pnl_sol"] == pytest.approx(-0.9)


def test_streak_resets_on_a_win_and_coins_count_once(rt):
    for i, p in enumerate((-0.01, -0.01, 0.02, -0.01)):
        add(rt, "sell", p, ago_h=5 - i)
    assert rt.view(1, NOW)["hand"]["streak"] == 1
    for m in ("a", "a", "b", "c", "d"):
        add(rt, "buy", mint=m)
    v = rt.view(1, NOW)
    assert v["hand"]["coins"] == 4 and v["status"]["why"] == ["one coin left today"]
    add(rt, "buy", mint="e")
    assert rt.view(1, NOW)["status"]["level"] == "stop"


def test_limits_are_saved_clamped_validated_and_zero_turns_off(rt):
    assert rt.save_limits(1, {"loss_sol": 0, "max_coins": 9999, "streak": 2.9}) == {"loss_sol": 0, "max_coins": 500, "streak": 2}
    add(rt, "sell", -5)
    assert rt.view(1, NOW)["status"]["level"] == "ok"
    assert rt.limits(2) == LIMITS
    for bad in ({"loss_sol": "x"}, {"loss_sol": float("nan")}, {"max_coins": float("inf")}, {"other": 1}):
        with pytest.raises(ValueError):
            rt.save_limits(1, bad)


def test_overlapping_limit_saves_keep_both_changes(rt, monkeypatch):
    """A second save that arrives while the first one is reading must wait for it, not be overwritten by it."""
    import threading
    real, started, second = rt.limits, threading.Event(), []

    def slow_limits(uid):
        out = real(uid)
        if not started.is_set():
            started.set()
            t = threading.Thread(target=lambda: rt.save_limits(1, {"streak": 8}))
            second.append(t)
            t.start()
            t.join(0.3)
        return out
    monkeypatch.setattr(rt, "limits", slow_limits)
    rt.save_limits(1, {"max_coins": 9})
    second[0].join()
    assert real(1) == {**LIMITS, "max_coins": 9, "streak": 8}


def test_checklist_is_per_day_and_per_user(rt):
    rt.check(1, "plan", True, NOW); rt.check(1, "plan", True, NOW)
    on = lambda uid, now: [c["id"] for c in rt.view(uid, now)["checks"] if c["done"]]  # noqa: E731
    tomorrow = (datetime.fromtimestamp(NOW) + timedelta(days=1)).timestamp()
    assert on(1, NOW) == ["plan"] and on(2, NOW) == [] and on(1, tomorrow) == []
    rt.check(1, "plan", False, NOW)
    assert on(1, NOW) == []
    with pytest.raises(ValueError):
        rt.check(1, "nope", True, NOW)


def test_week_costs_and_hours(rt):
    for i in range(10):
        add(rt, "sell", -0.02, ago_h=1 + i * 0.01, source="agent", reason="sl")
    add(rt, "sell", 0.5, ago_h=26, source="agent", reason="tp1")
    add(rt, "sell", -9, ago_h=24 * 8, source="agent", reason="RUG")      # outside the week, inside 30 days
    v = rt.view(1, NOW)
    assert v["week"]["sells"] == 11 and v["week"]["pnl_sol"] == pytest.approx(0.3)
    assert sum(d["sells"] for d in v["week"]["days"]) == 11
    assert [c["reason"] for c in v["week"]["costs"]] == ["Stop loss"]
    assert [(h["from"], h["sells"]) for h in v["hours"]] == [(16, 10)]     # 7 PM; blocks with too few sells stay out


def test_api_and_page(rt):
    from fastapi.testclient import TestClient
    import app.main as main
    old = main.routine
    main.routine = rt
    main.app.dependency_overrides[main.current_user] = lambda: {"id": 1, "auth": "test"}
    try:
        c = TestClient(main.app)
        assert c.get("/api/routine").json()["status"]["level"] == "ok"
        assert c.post("/api/routine", json={"limits": {"streak": 7}}).json()["limits"]["streak"] == 7
        assert any(x["done"] for x in c.post("/api/routine", json={"check": "news"}).json()["checks"])
        assert c.post("/api/routine", json={"check": "nope"}).status_code == 400
        r = c.post("/api/routine", json={"limits": {"streak": 9}, "check": "nope"})
        assert r.status_code == 400 and rt.limits(1)["streak"] == 7        # refused as a whole, nothing half saved
        assert "javascript" in c.get("/routine.js").headers["content-type"]
    finally:
        main.routine = old
        main.app.dependency_overrides.clear()
    page = open(os.path.join(WEB, "index.html")).read()
    assert 'data-pftab="routine"' in page and 'id="pfRoutine"' in page and 'src="routine.js"' in page


def test_routine_styles_do_not_touch_other_panels():
    """.rt-row already belongs to another panel; the Routine tab uses its own rtn- classes."""
    css = open(os.path.join(WEB, "app.css")).read()
    js = open(os.path.join(WEB, "routine.js")).read()
    assert css.count(".rt-row {") == 1 and 'class="rt-' not in js and ".rtn-row" in css
