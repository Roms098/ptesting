"""Tests for Lab quality upgrades: stale-exit guard, PF >= 1.2 promotion gate, and PAPER-only Auto-sync."""
import os
import random
import sqlite3
import tempfile

os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""

from app import lablive, labpresets, labsim


def _insert_trades(st, v, rows, base_ts=1_000_000.0):
    """rows: list of (pnl, reason) tuples."""
    for i, (pnl, reason) in enumerate(rows):
        cost = 0.1
        proceeds = max(0.0, cost + pnl)
        pnl_pct = round(pnl / cost * 100, 1)
        st.x(
            "INSERT INTO trades(pid,trader,role,mint,symbol,entry_ts,exit_ts,cost,proceeds,pnl,pnl_pct,hold_s,reason,meta)"
            " VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            v.pid, v.trader, v.role, f"M{v.pid}_{i}", f"T{i}",
            base_ts + i * 10, base_ts + i * 10 + 5,
            cost, proceeds, pnl, pnl_pct, 30, reason, "{}",
        )
    v.n_closed += len(rows)


def test_stale_rate_calculation_and_promotion_rejection():
    # Empty stats
    empty = labsim.stats([])
    assert empty["stale_exits"] == 0
    assert empty["stale_rate"] is None

    # 4 stale out of 10 -> 40.0%
    sample = [{"pnl": 0.02, "hold_s": 30, "exit_ts": i, "reason": "stale" if i < 4 else "tp"} for i in range(10)]
    st_res = labsim.stats(sample)
    assert st_res["stale_exits"] == 4
    assert st_res["stale_rate"] == 40.0

    # Challenger with 100% WR and high PF, but 40% stale exits (> 35%) -> rejected, NOT promoted
    now = 1_000_000.0
    st = labsim.Store(sqlite3.connect(":memory:"))
    e = labsim.Engine(st, random.Random(11), mutate_every=100)
    champ = e.champion("quality")
    ch = e._new_variant("quality", labsim.default_params("quality"), "challenger", champ.pid, {"liq_min": [8000, 10000]}, now)
    _insert_trades(st, ch, [(0.02, "stale")] * 4 + [(0.03, "tp")] * 6, base_ts=now + 10)
    e._evolve("quality", now + 200)
    assert e.champion("quality").pid == champ.pid
    assert e.challenger("quality") is None
    row = st.q("SELECT role, note FROM param_sets WHERE pid=?", ch.pid)[0]
    assert row["role"] == "rejected"
    assert "stale" in (row["note"] or "").lower()

    # Challenger with 30% stale exits (<= 35%), high WR and PF >= 1.2 -> promoted
    ch_ok = e._new_variant("quality", labsim.default_params("quality"), "challenger", champ.pid, {"liq_min": [8000, 12000]}, now + 300)
    _insert_trades(st, ch_ok, [(0.02, "stale")] * 3 + [(0.03, "tp")] * 7, base_ts=now + 310)
    e._evolve("quality", now + 600)
    assert e.champion("quality").pid == ch_ok.pid


def test_profit_factor_promotion_gate():
    assert labsim.PROMOTE_MIN_PF == 1.2
    now = 1_000_000.0

    # 1) Challenger with WR = 60% (> 40%) and 0% stale, but PF = (6*0.01) / (4*0.015) = 1.0 (< 1.2) -> NOT promoted
    st = labsim.Store(sqlite3.connect(":memory:"))
    e = labsim.Engine(st, random.Random(21), mutate_every=100)
    champ = e.champion("scalper")
    ch_low_pf = e._new_variant("scalper", labsim.default_params("scalper"), "challenger", champ.pid, {"sl_pct": [15, 18]}, now)
    _insert_trades(st, ch_low_pf, [(0.01, "tp")] * 6 + [(-0.015, "sl")] * 4, base_ts=now + 10)
    e._evolve("scalper", now + 200)
    assert e.champion("scalper").pid == champ.pid
    assert e.challenger("scalper") is None
    row = st.q("SELECT role, note FROM param_sets WHERE pid=?", ch_low_pf.pid)[0]
    assert row["role"] == "rejected"
    assert "profit factor" in (row["note"] or "").lower()

    # 2) Challenger with WR = 60% (> 40%) and PF = (6*0.02) / (4*0.02) = 1.5 (>= 1.2) -> promoted
    ch_good_pf = e._new_variant("scalper", labsim.default_params("scalper"), "challenger", champ.pid, {"sl_pct": [15, 12]}, now + 300)
    _insert_trades(st, ch_good_pf, [(0.02, "tp")] * 6 + [(-0.02, "sl")] * 4, base_ts=now + 310)
    e._evolve("scalper", now + 600)
    assert e.champion("scalper").pid == ch_good_pf.pid

    # 3) Reset-promotion: champion hits <= 40% WR, challenger has WR 60% but PF < 1.2 -> must NOT promote challenger;
    #    spawns a fresh mutated champion instead.
    st2 = labsim.Store(sqlite3.connect(":memory:"))
    e2 = labsim.Engine(st2, random.Random(22), mutate_every=100)
    c_bad = e2.champion("heaters")
    _insert_trades(st2, c_bad, [(0.01, "tp")] * 3 + [(-0.02, "sl")] * 7, base_ts=now)
    ch_weak = e2._new_variant("heaters", labsim.default_params("heaters"), "challenger", c_bad.pid, {"tp_pct": [35, 40]}, now + 50)
    _insert_trades(st2, ch_weak, [(0.01, "tp")] * 3 + [(-0.02, "sl")] * 2, base_ts=now + 60)  # WR 60%, PF = 0.75 < 1.2
    e2._evolve("heaters", now + 300)
    new_champ = e2.champion("heaters")
    assert new_champ.pid != c_bad.pid
    assert new_champ.pid != ch_weak.pid


def test_lab_autosync_api_and_automatic_paper_agent_update():
    from fastapi.testclient import TestClient
    import app.main as main

    tmp = tempfile.mkdtemp()
    lab = lablive.LabLive(main.feed, main.smart, main.alerts, path=os.path.join(tmp, "lab.db"),
                          on_step=main._sync_lab_autosync)
    lab.open()
    old_lab = main.lab_live
    main.lab_live = lab
    uid = 7654321
    try:
        main.store.set_lab_autosync(uid, None, None)
        main.app.dependency_overrides[main.current_user] = lambda: {"id": uid, "auth": "test"}
        client = TestClient(main.app)

        # Initially OFF
        r0 = client.get("/api/lab/autosync")
        assert r0.status_code == 200
        assert r0.json()["trader"] is None and r0.json()["paper_only"] is True
        assert client.get("/api/lab").json()["autosync_trader"] is None

        # Unknown trader -> 400
        assert client.post("/api/lab/autosync", json={"trader": "bogus"}).status_code == 400

        # Enable for 'copy'
        r1 = client.post("/api/lab/autosync", json={"trader": "copy"})
        assert r1.status_code == 200
        b1 = r1.json()
        assert b1["ok"] is True and b1["paper_only"] is True and b1["trader"] == "copy"
        copy_champ0 = lab.engine.champion("copy")
        assert b1["last_pid"] == copy_champ0.pid
        assert client.get("/api/lab").json()["autosync_trader"] == "copy"

        # Switching to 'heaters' replaces 'copy' (single-active-trader per user)
        r2 = client.post("/api/lab/autosync", json={"trader": "heaters"})
        assert r2.status_code == 200
        assert r2.json()["trader"] == "heaters"
        assert client.get("/api/lab/autosync").json()["trader"] == "heaters"

        # Open a paper position for this user to verify auto-sync never touches open positions
        main.store.user(uid)
        with main.store.lock:
            main.store.db.execute(
                "INSERT OR REPLACE INTO positions(user_id,mint,symbol,name,image,tokens,cost_sol,realized_sol,opened_at,source)"
                " VALUES(?,?,?,?,?,?,?,?,?,?)",
                (uid, "KEEP_OPEN_MINT", "KEEP", "KeepCoin", "", 1000.0, 0.2, 0.0, 1_000_000.0, "agent"),
            )
            main.store.db.commit()

        # Promote a new champion on 'heaters' with distinct mc_max, then run lab.step()
        now = 1_000_000.0
        h_champ = lab.engine.champion("heaters")
        new_params = dict(h_champ.params)
        new_params["mc_max"] = 180000 if h_champ.params.get("mc_max") != 180000 else 160000
        ch = lab.engine._new_variant("heaters", new_params, "challenger", h_champ.pid, {"mc_max": [h_champ.params["mc_max"], new_params["mc_max"]]}, now)
        _insert_trades(lab.store, ch, [(0.03, "tp")] * 8 + [(-0.01, "sl")] * 2, base_ts=now + 10)  # WR 80%, PF 12.0, stale 0%

        lab.step(now + 200)
        assert lab.engine.champion("heaters").pid == ch.pid

        # Paper Agent config updated automatically to the promoted champion
        cfg_now, _ = main.engine.cfg(uid)
        assert cfg_now["alert_mode"] is True
        assert cfg_now["alert_sources"] == ["heaters"]
        assert cfg_now["mc_max"] == new_params["mc_max"]

        # last_pid updated in store
        sub = main.store.get_lab_autosync(uid)
        assert sub is not None and sub["last_pid"] == ch.pid

        # Activity log recorded the auto-sync message
        logs = [r["msg"] for r in main.store.db.execute("SELECT msg FROM agent_log WHERE user_id=? ORDER BY id DESC LIMIT 20", (uid,)).fetchall()]
        assert any(f"Auto-synced Lab Heaters champion #{ch.pid} to Paper Agent" in m for m in logs), logs

        # Open paper position untouched
        pos = main.store.positions(uid)
        assert any(p["mint"] == "KEEP_OPEN_MINT" and p["tokens"] == 1000.0 for p in pos)

        # Turn off auto-sync
        r_off = client.post("/api/lab/autosync", json={"trader": None})
        assert r_off.status_code == 200 and r_off.json()["trader"] is None
        assert client.get("/api/lab/autosync").json()["trader"] is None
    finally:
        main.store.set_lab_autosync(uid, None, None)
        with main.store.lock:
            main.store.db.execute("DELETE FROM positions WHERE user_id=? AND mint=?", (uid, "KEEP_OPEN_MINT"))
            main.store.db.commit()
        main.lab_live = old_lab
        main.app.dependency_overrides.clear()
