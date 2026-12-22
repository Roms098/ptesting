"""Tests for Copy Trade / Heaters / Early Lab traders, <=40% WR auto-removal, and POST /api/lab/apply."""
import json
import os
import random
import sqlite3
import tempfile
import time

os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""

from app import lablive, labpresets, labsim


def _tok(mint, price=1.0, mc=30000, liq=12000, **kw):
    now = kw.pop("now", 1_000_000.0)
    d = {
        "mint": mint, "symbol": mint[:4].upper(), "price_usd": price, "mc_usd": mc, "liq_usd": liq,
        "holders": None, "top10": None, "dev_pct": 0, "created_ms": (now - 600) * 1000,
        "vol_m5": 5000, "buys_m5": 35, "sells_m5": 15, "chg_m5": 10, "source": "live",
    }
    d.update(kw)
    return d


def test_seeding_fresh_and_existing_3_trader_db():
    # Fresh DB gets all 6 traders
    st1 = labsim.Store(sqlite3.connect(":memory:"))
    e1 = labsim.Engine(st1, random.Random(1))
    assert set(v.trader for v in e1.variants(role="champion")) == set(labsim.ORDER)
    assert len(labsim.ORDER) == 21

    # Existing 3-trader DB (like user's data/lab.db) keeps existing champions/trades and adds copy/heaters/early
    conn = sqlite3.connect(":memory:")
    st2 = labsim.Store(conn)
    for idx, tr in enumerate(("quality", "momentum", "scalper"), start=1):
        st2.x(
            "INSERT INTO param_sets(pid,trader,params,role,parent_pid,created_ts,status,changes,balance,entries,marker)"
            " VALUES(?,?,?,'champion',NULL,1000,'active','{}',1.25,1,0)",
            idx, tr, labsim.pkey(labsim.default_params(tr)),
        )
        st2.x(
            "INSERT INTO trades(pid,trader,role,mint,symbol,entry_ts,exit_ts,entry_mc,exit_mc,cost,proceeds,pnl,pnl_pct,hold_s,reason,meta)"
            " VALUES(?,?,'champion','M1','M1',900,950,20000,25000,0.1,0.125,0.025,25,50,'tp','{}')",
            idx, tr,
        )
    e2 = labsim.Engine(st2, random.Random(2))
    assert e2.champion("quality").pid == 1
    assert e2.champion("scalper").pid == 3
    assert e2.champion("quality").n_closed == 1
    # Alert momentum keeps its champion and history (the bot#11 + orderflow trader that once replaced it was dropped by the owner)
    assert e2.champion("momentum").pid == 2 and e2.champion("momentum").n_closed == 1
    for tr in ("copy", "heaters", "early"):
        ch = e2.champion(tr)
        assert ch.pid > 3
        assert ch.n_closed == 0


def test_copy_entry_gating_and_mirror_sell():
    now = 1_000_000.0
    st = labsim.Store(sqlite3.connect(":memory:"))
    e = labsim.Engine(st, random.Random(1), mutate_every=100)
    cp = e.champion("copy")

    # Stale buy (> 180s) -> rejected
    stale = labsim.make_candidate(
        _tok("M_STALE", now=now), now,
        smart_buys=[{"wallet": "W1", "label": "Alpha", "ts": now - 300}],
    )
    ok, _ = labsim.entry_check("copy", cp.params, stale)
    assert not ok

    # Low liquidity -> rejected
    low_liq = labsim.make_candidate(
        _tok("M_LIQ", liq=1000, now=now), now,
        smart_buys=[{"wallet": "W1", "label": "Alpha", "ts": now - 30}],
    )
    ok, _ = labsim.entry_check("copy", cp.params, low_liq)
    assert not ok

    # copy_min_wallets = 2 requires 2 distinct wallets
    p2 = {**cp.params, "copy_min_wallets": 2}
    one_w = labsim.make_candidate(
        _tok("M_ONE", now=now), now,
        smart_buys=[{"wallet": "W1", "label": "Alpha", "ts": now - 30}],
    )
    assert not labsim.entry_check("copy", p2, one_w)[0]
    two_w = labsim.make_candidate(
        _tok("M_TWO", now=now), now,
        smart_buys=[
            {"wallet": "W1", "label": "Alpha", "ts": now - 30},
            {"wallet": "W2", "label": "Beta", "ts": now - 20},
        ],
    )
    assert labsim.entry_check("copy", p2, two_w)[0]

    # Live entry + mirror-sell exit
    c_enter = labsim.make_candidate(
        _tok("M_COPY", price=1.0, now=now), now,
        smart_buys=[{"wallet": "W1", "label": "Alpha", "ts": now - 15}],
    )
    e.tick(now, {"M_COPY": c_enter})
    assert "M_COPY" in cp.positions
    assert "W1" in cp.positions["M_COPY"]["state"]["copy_wallets"]

    # Sell from an unrelated wallet does NOT exit
    now += 20
    c_other_sell = labsim.make_candidate(
        _tok("M_COPY", price=1.05, now=now), now,
        smart_sells=[{"wallet": "W_OTHER", "label": "Other", "ts": now - 5}],
    )
    e.tick(now, {"M_COPY": c_other_sell})
    assert "M_COPY" in cp.positions

    # Sell from copied wallet W1 after entry_ts triggers copy-sell
    now += 20
    c_sell = labsim.make_candidate(
        _tok("M_COPY", price=1.05, now=now), now,
        smart_sells=[{"wallet": "W1", "label": "Alpha", "ts": now - 5}],
    )
    e.tick(now, {"M_COPY": c_sell})
    assert "M_COPY" not in cp.positions
    tr = st.q("SELECT reason FROM trades WHERE pid=?", cp.pid)[0]
    assert tr["reason"] == "copy-sell"


def test_heaters_and_early_entry_isolation():
    now = 1_000_000.0
    hp = labsim.default_params("heaters")
    ep = labsim.default_params("early")

    # Early-only alert: early accepts, heaters rejects
    c_early = labsim.make_candidate(
        _tok("M_EARLY", mc=20000, now=now), now,
        alert={"early_ts": now - 60, "reg_src": None, "reg_ts": None, "first_ts": now - 60, "alert_mc": 18000, "rug": False, "state": "active"},
        tags=["new"],
    )
    assert labsim.entry_check("early", ep, c_early)[0]
    assert not labsim.entry_check("heaters", hp, c_early)[0]

    # Heaters-only alert: heaters accepts, early rejects
    c_heat = labsim.make_candidate(
        _tok("M_HEAT", mc=30000, now=now), now,
        alert={"early_ts": None, "reg_src": "heaters", "reg_ts": now - 60, "first_ts": now - 60, "alert_mc": 28000, "rug": False, "state": "active"},
        tags=["heaters"],
    )
    assert labsim.entry_check("heaters", hp, c_heat)[0]
    assert not labsim.entry_check("early", ep, c_heat)[0]

    # Stale early alert even when heaters is fresh -> early rejects, heaters accepts
    c_both = labsim.make_candidate(
        _tok("M_BOTH", mc=25000, now=now), now,
        alert={"early_ts": now - 600, "reg_src": "heaters", "reg_ts": now - 30, "first_ts": now - 600, "alert_mc": 24000, "rug": False, "state": "active"},
        tags=["heaters"],
    )
    assert not labsim.entry_check("early", ep, c_both)[0]
    assert labsim.entry_check("heaters", hp, c_both)[0]


def test_mutate_and_promote_for_new_traders():
    rng = random.Random(42)
    for tr in ("copy", "heaters", "early"):
        base = labsim.default_params(tr)
        newp, ch = labsim.mutate(tr, base, rng)
        assert ch, tr
        for k, v in newp.items():
            lo, hi = labsim.SPECS[tr][k][1:3]
            assert lo <= v <= hi, (tr, k, v)

    # Challenger promotion on heaters
    st = labsim.Store(sqlite3.connect(":memory:"))
    e = labsim.Engine(st, random.Random(7), mutate_every=100)
    champ = e.champion("heaters")
    now = 1_000_000.0
    ch = e._new_variant("heaters", labsim.default_params("heaters"), "challenger", champ.pid, {"tp_pct": [35, 40]}, now)
    for i in range(10):
        st.x(
            "INSERT INTO trades(pid,trader,role,mint,symbol,entry_ts,exit_ts,cost,proceeds,pnl,pnl_pct,hold_s,reason,meta)"
            " VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            ch.pid, "heaters", "challenger", f"H{i}", f"H{i}", now, now + i + 1, 0.1, 0.13, 0.03, 30, 60, "tp", "{}",
        )
    ch.n_closed = 10
    e._evolve("heaters", now + 20)
    assert e.champion("heaters").pid == ch.pid


def _seed_trades(st, v, wins, losses, base_ts=1_000_000.0):
    for i in range(wins):
        st.x(
            "INSERT INTO trades(pid,trader,role,mint,symbol,entry_ts,exit_ts,cost,proceeds,pnl,pnl_pct,hold_s,reason,meta)"
            " VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            v.pid, v.trader, v.role, f"W{v.pid}_{i}", "WIN", base_ts + i, base_ts + i + 1, 0.1, 0.13, 0.03, 30, 30, "tp", "{}",
        )
    for i in range(losses):
        st.x(
            "INSERT INTO trades(pid,trader,role,mint,symbol,entry_ts,exit_ts,cost,proceeds,pnl,pnl_pct,hold_s,reason,meta)"
            " VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            v.pid, v.trader, v.role, f"L{v.pid}_{i}", "LOSS", base_ts + 100 + i, base_ts + 100 + i + 1, 0.1, 0.08, -0.02, -20, 30, "sl", "{}",
        )
    v.n_closed += wins + losses


def test_auto_remove_at_40_pct_wr_for_challenger_and_champion():
    now = 1_000_000.0

    # 1) Challenger with 10 trades at 40% WR (4W, 6L) -> auto-rejected even if champion has 0 trades
    st = labsim.Store(sqlite3.connect(":memory:"))
    e = labsim.Engine(st, random.Random(3), mutate_every=100)
    champ = e.champion("copy")
    ch = e._new_variant("copy", labsim.default_params("copy"), "challenger", champ.pid, {"sl_pct": [18, 16]}, now)
    _seed_trades(st, ch, wins=4, losses=6, base_ts=now + 10)
    e._evolve("copy", now + 200)
    assert e.challenger("copy") is None
    row = st.q("SELECT role, note FROM param_sets WHERE pid=?", ch.pid)[0]
    assert row["role"] == "rejected"
    assert "<= 40% WR" in (row["note"] or "")

    # 2) Challenger with 9 trades at 0% WR (< 10 trades) -> NOT prematurely removed
    ch9 = e._new_variant("copy", labsim.default_params("copy"), "challenger", champ.pid, {"sl_pct": [18, 14]}, now + 300)
    _seed_trades(st, ch9, wins=0, losses=9, base_ts=now + 310)
    e._evolve("copy", now + 500)
    assert e.challenger("copy") is not None and e.challenger("copy").pid == ch9.pid

    # 3) Champion with 10 trades at 50% WR (5W, 5L) -> NOT removed
    st2 = labsim.Store(sqlite3.connect(":memory:"))
    e2 = labsim.Engine(st2, random.Random(4), mutate_every=100)
    c_early = e2.champion("early")
    _seed_trades(st2, c_early, wins=5, losses=5, base_ts=now)
    e2._evolve("early", now + 200)
    assert e2.champion("early").pid == c_early.pid

    # 4) Champion with 10 trades at 40% WR (4W, 6L) -> auto-retired and replaced by fresh champion
    st3 = labsim.Store(sqlite3.connect(":memory:"))
    e3 = labsim.Engine(st3, random.Random(5), mutate_every=100)
    c_heat = e3.champion("heaters")
    _seed_trades(st3, c_heat, wins=4, losses=6, base_ts=now)
    e3._evolve("heaters", now + 200)
    new_champ = e3.champion("heaters")
    assert new_champ.pid != c_heat.pid
    old_row = st3.q("SELECT role, note FROM param_sets WHERE pid=?", c_heat.pid)[0]
    assert old_row["role"] == "reset"
    assert "<= 40% WR" in (old_row["note"] or "")


def test_api_lab_apply_copies_all_6_traders_without_auto_reset(monkeypatch):
    from fastapi.testclient import TestClient
    import app.main as main

    tmp = tempfile.mkdtemp()
    lab = lablive.LabLive(main.feed, main.smart, main.alerts, path=os.path.join(tmp, "lab.db"))
    lab.open()
    old = main.lab_live
    main.lab_live = lab
    uid = 987654
    try:
        main.app.dependency_overrides[main.current_user] = lambda: {"id": uid, "auth": "test"}
        client = TestClient(main.app)

        # Unknown trader -> 400
        assert client.post("/api/lab/apply", json={"trader": "unknown"}).status_code == 400

        # Apply each of the 6 traders and verify engine.cfg(uid) keeps the copied values
        for tr in labsim.ORDER:
            champ = lab.engine.champion(tr)
            r = client.post("/api/lab/apply", json={"trader": tr})
            if tr in labsim.COPY_ONLY:      # the Agent has no filter for these signals: only Copy buys can follow the bot
                assert r.status_code == 400 and "Copy buys" in r.text
                assert client.post("/api/lab/autosync", json={"trader": tr}).status_code == 400
                continue
            assert r.status_code == 200, (tr, r.text)
            body = r.json()
            assert body["ok"] is True and body["paper_only"] is True
            assert body["trader"] == tr and body["pid"] == champ.pid
            cfg_now, _ = main.engine.cfg(uid)
            # Must NOT be a LAB_PRESETS name that gets auto-reset to lab_presets.json
            assert cfg_now["preset"] not in labpresets.LAB_PRESETS
            if tr == "copy":
                assert cfg_now["copy_mode"] is True
                assert cfg_now["smart_only"] is True
                assert cfg_now["copy_min_wallets"] == champ.params["copy_min_wallets"]
                assert cfg_now["copy_max_age_s"] == champ.params["copy_max_age_s"]
                assert cfg_now["copy_sell"] is bool(champ.params["copy_sell"])
            elif tr == "heaters":
                assert cfg_now["alert_mode"] is True
                assert cfg_now["alert_sources"] == ["heaters"]
                assert cfg_now["mc_max"] == champ.params["mc_max"]
            elif tr == "early":
                assert cfg_now["alert_mode"] is True
                assert cfg_now["alert_sources"] == ["early"]
                assert cfg_now["mc_max"] == champ.params["mc_max"]
            elif tr == "scalper":
                assert cfg_now["mc_min"] == champ.params["mc_min"]
                assert cfg_now["sl"] == champ.params["sl_pct"]
                assert cfg_now["max_hold_min"] == champ.params["max_hold_m"]
    finally:
        main.lab_live = old
        main.app.dependency_overrides.clear()
