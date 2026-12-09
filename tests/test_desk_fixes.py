"""Fixes 2-6 + agent-log fixes (Dec 9): net exits whose log % equals realized PnL, suspect prices, loss-streak pause,
effective USD limits, reject numbers in the scan line, watch-log dedupe, low-balance note, Get SOL +1."""
import asyncio, os, re, tempfile, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""
import tests.test_agent as ta
from app.agent import AgentEngine, default_cfg, scaled_cfg, effective_limits, evaluate, reject_key, reject_label, top_rejects
from app.store import Store


def _eng(d, uid, **cfg):
    store, feed = Store(os.path.join(d, "t.db")), ta.FakeFeed()
    store.user(uid)
    eng = AgentEngine(store, feed)
    eng.rugs._cache[ta.MINT] = (time.time(), {"mint_auth": False, "freeze_auth": False, "top10": 20, "whale_pct": 2, "rugcheck": "ok"})
    eng.save_cfg(uid, {**ta.EARLY, "confirm_s": 0, "tp_again": False, "verify_entry": False, **cfg})
    eng.set_running(uid, True)
    return store, feed, eng


def test_reject_numbers_display_real_values():
    assert reject_key("1h change too low") == "1h change too low"          # was '#h change too low'
    assert reject_key("score 37 < 58") == reject_key("score 41 < 58") == "score # < #"
    assert reject_label("score 37 < 58") == "score below min 58"
    mk = lambda f: {"pass": False, "fails": f, "score": 0}
    top = top_rejects([mk(["1h change too low"])] * 50 + [mk(["5m volume low"])] * 39 + [mk(["score 37 < 58"]), mk(["score 12 < 58"])] * 18)
    shown = ", ".join(f"{d} ({n})" for d, n in top)
    assert shown == "1h change too low (50), 5m volume low (39), score below min 58 (36)", shown
    assert "#" not in shown


def test_exit_log_pct_equals_realized_and_tp_is_net():
    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed, eng = _eng(d, 21, tp1=15, tp1_sell=100, tp2=30, sl=10, be_arm_pct=0)
            await eng.tick()
            pos = store.positions(21)[0]
            feed.set_price(0.00001 * 1.14)        # +14% gross is < +15% net after fees/impact: no TP yet
            await eng.tick()
            assert store.positions(21), eng.logs(21)
            feed.set_price(0.00001 * 1.25)
            await eng.tick()
            assert not store.positions(21), eng.logs(21)
            sell = [t for t in store.trades(21) if t["side"] == "sell"][0]
            realized = sell["pnl_sol"] / pos["cost_sol"] * 100
            msg = [l["msg"] for l in eng.logs(21) if l["kind"] == "tp1"][0]
            logged = float(re.search(r"([+-][\d.]+)% net", msg).group(1))
            assert abs(logged - realized) < 0.05 and realized >= 15, (msg, realized)
            assert sell["price_src"] is None or isinstance(sell["price_src"], str)
            assert sell["price_age"] is not None and sell["price_age"] < 5
    asyncio.run(run())


def test_net_stop_and_breakeven():
    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed, eng = _eng(d, 22, tp1=50, tp2=100, sl=10, be_arm_pct=5, be_floor_pct=0.5, flat_exit=False)
            await eng.tick()
            feed.set_price(0.00001 * 1.12)        # arms breakeven (net ~+8%)
            await eng.tick()
            assert store.positions(22)
            feed.set_price(0.00001 * 1.02)        # back to ~-1% net -> breakeven stop, not a -10% loss
            await eng.tick()
            assert not store.positions(22)
            sell = [t for t in store.trades(22) if t["side"] == "sell"][0]
            assert sell["reason"] == "breakeven" and sell["pnl_sol"] > -0.003, sell
        with tempfile.TemporaryDirectory() as d:
            store, feed, eng = _eng(d, 23, sl=10, be_arm_pct=0, flat_exit=False)
            await eng.tick()
            cost = store.positions(23)[0]["cost_sol"]
            feed.set_price(0.00001 * 0.93)        # -7% gross is ~-10% net
            await eng.tick()
            assert not store.positions(23), eng.logs(23)
            sell = [t for t in store.trades(23) if t["side"] == "sell"][0]
            assert -12 < sell["pnl_sol"] / cost * 100 <= -9, sell
    asyncio.run(run())


def test_suspect_price_blocks_stop_and_take_profit():
    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed, eng = _eng(d, 24, sl=10)
            await eng.tick()
            feed.set_price(0.00001 * 0.04)        # LIANG-style -96% print...
            feed.tokens[ta.MINT].update(suspect=True, suspect_why="DexScreener and GeckoTerminal differ 680x")
            for _ in range(3):
                await eng.tick()
            assert store.positions(24), eng.logs(24)  # ...is not sold on
            assert [l["kind"] for l in eng.logs(24)].count("skip") >= 1
    asyncio.run(run())


def test_loss_streak_pauses_once_and_auto_resumes():
    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed, eng = _eng(d, 25, pause_losses=2, pause_resume_min=30, sl=10, reentry=True, cooldown_s=0)
            now = time.time()
            store.db.execute("UPDATE agent_cfg SET started_at=? WHERE user_id=25", (now - 60,))
            for i, sus in enumerate((0, 1, 0)):       # the suspect loss doesn't count
                store.db.execute("INSERT INTO trades(user_id,mint,symbol,side,sol,tokens,price_sol,price_usd,fee_sol,impact_pct,pnl_sol,ts,source,reason,suspect) "
                                 "VALUES(25,?,?,'sell',0.09,1,1,1,0,0,-0.01,?,'agent','sl',?)", (f"M{i}", f"S{i}", now - 10 + i, sus))
            store.db.commit()
            assert eng.loss_streak(25) == 2
            for _ in range(4):
                await eng.tick()
            kinds = [l["kind"] for l in eng.logs(25)]
            assert kinds.count("pause") == 1 and "stop" not in kinds[:-1], kinds   # once, and not a Telegram 'stop'
            v = eng.view(25)
            assert v["paused"] and v["paused"]["resume_at"] - v["paused"]["since"] == 1800
            store.db.execute("UPDATE agent_cfg SET paused_at=? WHERE user_id=25", (time.time() - 1801,)); store.db.commit()
            await eng.tick()
            assert "resume" in [l["kind"] for l in eng.logs(25)] and eng.loss_streak(25) == 0
            assert not eng.view(25)["paused"]
    asyncio.run(run())


def test_effective_limits_and_alert_lets_qc_through():
    c = default_cfg("alert")
    lim = effective_limits(c, 62.0)
    assert lim["keys"]["mc_max"]["set"] == 150000 and lim["keys"]["mc_max"]["now"] < 70000
    s = scaled_cfg(c, 62.0)
    assert s["liq_min"] >= 1500                                  # sane floor
    qc = {"mc_usd": 3000, "liq_usd": 1700, "vol_m5": 1500, "buys_m5": 59, "sells_m5": 33, "chg_m5": 40, "holders": 20,
          "created_ms": time.time() * 1000 - 600000, "price_usd": 3e-6}
    from app.agent import ALERT_RELAX
    assert evaluate(qc, {**s, **ALERT_RELAX})["pass"], evaluate(qc, {**s, **ALERT_RELAX})["fails"]
    b = scaled_cfg(default_cfg("balanced"), 1.0)
    assert b["liq_min"] == 2500                                  # x0.25 of 10K, above the 1.5K floor


def test_low_balance_note_for_0_097_sol():
    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed, eng = _eng(d, 26, size=0.1)
            store.db.execute("UPDATE users SET balance_sol=0.097 WHERE id=26"); store.db.commit()
            await eng.tick(); await eng.tick()
            notes = [l["msg"] for l in eng.logs(26) if l["kind"] == "balance"]
            assert len(notes) == 1 and "Get SOL" in notes[0] and "0.097" in notes[0], notes
            assert eng.view(26)["low_balance"]["size"] == 0.1
    asyncio.run(run())


def test_watch_log_collapses_flapping_coin():
    with tempfile.TemporaryDirectory() as d:
        store, feed, eng = _eng(d, 27)
        for i in range(5):
            eng._watch_note(27, "add", "X", "Watching X (score 60)")
            eng._watch_note(27, "rm", "X", "Removed X from the watchlist: ranked out")
        assert len([l for l in eng.logs(27) if l["kind"] == "watch"]) == 1


def test_get_sol_adds_exactly_one():
    from fastapi.testclient import TestClient
    import app.main as main
    from app.store import REFILL_SOL, MAX_BALANCE
    assert REFILL_SOL == 1.0 and MAX_BALANCE == 100.0
    with tempfile.TemporaryDirectory() as d:
        st = Store(os.path.join(d, "t.db"))
        st.user(1)
        st.db.execute("UPDATE users SET balance_sol=0.097 WHERE id=1"); st.db.commit()
        old = main.store
        main.store = st
        try:
            main.app.dependency_overrides[main.current_user] = lambda: {"id": 1, "auth": "test"}
            c = TestClient(main.app)
            r = c.post("/api/refill", json={"amount": 10}).json()       # old clients asking for 10 still get +1
            assert abs(r["balance_sol"] - 1.097) < 1e-9 and abs(r["added"] - 1) < 1e-9, r
            r = c.post("/api/refill", json={}).json()
            assert abs(r["balance_sol"] - 2.097) < 1e-9
        finally:
            main.store = old
            main.app.dependency_overrides.clear()


def test_alert_hit_rate_counts_each_coin_once_and_labels_collisions():
    from tests.fakefeed import FakeFeed
    from app.alerts import AlertTracker, mint_labels
    st = Store(os.path.join(tempfile.mkdtemp(), "t.db"))
    feed = FakeFeed()
    tr = AlertTracker(st, feed)
    now = time.time()
    rows = [("AAAA1pump", "heaters", 10000, 30000), ("AAAA1pump", "smart", 12000, 30000), ("AAAA1pump", "agent_entry", 15000, 30000),
            ("9bjzQpump", "early", 3000, 3500), ("7xkeQpump", "early", 3000, 3200), ("Fq2mQpump", "heaters", 5000, 4000), ("Lm9kQpump", "heaters", 5000, 4000)]
    for i, (m, src, amc, pk) in enumerate(rows):
        st.db.execute("INSERT INTO alerts(mint, symbol, source, alert_ts, alert_mc, peak_mc, last_mc, status) VALUES(?,?,?,?,?,?,?,'tracking')",
                      (m, "QC" if m.endswith("Qpump") else "AAA", src, now - 600 + i, amc, pk, pk))
    st.db.commit()
    s = tr.stats(now)
    allc = s["sources"]["all"]["24h"]
    assert allc["n"] == 5 and allc["x2"] == 20.0, allc            # AAA once (3x from its FIRST alert), 4 QCs
    aaa = [r for r in s["recent"] if r["mint"] == "AAAA1pump"]
    assert len(aaa) == 1 and aaa[0]["sources"] == ["heaters", "smart", "agent_entry"] and aaa[0]["mult"] == 3.0, aaa
    labels = {r["label"] for r in s["recent"] if r["symbol"] == "QC"}
    assert labels == {"QC ·9bjz", "QC ·7xke", "QC ·Fq2m", "QC ·Lm9k"}, labels
    assert mint_labels({"a1": "P", "b2": "X"}) == {"a1": "P", "b2": "X"}
