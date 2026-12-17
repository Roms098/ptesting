"""Lab: corrupt price quotes can never book impossible PnL, and a lab DB already holding such trades self-heals."""
import json, os, shutil, sqlite3, subprocess, tempfile, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app import labsim as T, lablive

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NOW = 2_000_000.0


def cand(mint="AAAA", price=3e-5, mc=30000, **kw):
    c = {"mint": mint, "symbol": mint, "price": price, "mc": mc, "liq": 15000, "holders": None, "top10": None,
         "age_s": 300, "vol_m5": 5000, "buy_ratio": 0.7, "chg_m5": 12, "alert_kinds": [], "rug": False,
         "dropped": False, "tags": []}
    c.update(kw)
    return c


def engine():
    st = T.Store(sqlite3.connect(":memory:"))
    return st, T.Engine(st)


def open_one(e, c):
    v = next(iter(e.v.values()))
    e._buy(v, c, NOW)
    return v


def test_seed_db_is_clean():
    tmp = tempfile.mkdtemp()
    p = os.path.join(tmp, "lab.db")
    shutil.copyfile(lablive.SEED, p)
    conn = sqlite3.connect(p)
    before = {t: conn.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] for t in ("param_sets", "positions", "trades")}
    bal = [tuple(r) for r in conn.execute("SELECT pid, balance FROM param_sets ORDER BY pid")]
    res = T.sanitize_lab(T.Store(conn))
    assert res["trades_voided"] == 0 and res["positions_voided"] == 0 and res["positions_repaired"] == 0
    assert res["balances_fixed"] == 0
    assert bal == [tuple(r) for r in conn.execute("SELECT pid, balance FROM param_sets ORDER BY pid")]
    assert before == {t: conn.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] for t in before}


def test_unit_mismatch_and_suspect_quotes_rejected():
    tok = {"mint": "M", "symbol": "M", "price_usd": 3e-11, "mc_usd": 30000, "source": "live"}   # price 1e6 too small
    assert T.make_candidate(tok, NOW) is None
    tok = {"mint": "M", "symbol": "M", "price_usd": 3e-5, "mc_usd": 30000, "source": "live"}
    assert T.make_candidate(tok, NOW) is not None
    tok["suspect"] = True
    assert T.make_candidate(tok, NOW) is None


def test_price_spike_does_not_book_millions():
    st, e = engine()
    v = open_one(e, cand())
    bal_before = v.balance
    spike = cand(price=3e-5 * 2e7, mc=30000)          # price x20,000,000, market cap unchanged
    e._exits(v, NOW + 60, {"AAAA": spike})
    assert "AAAA" in v.positions                        # not sold on the corrupt spike
    assert st.q("SELECT COUNT(*) AS n FROM trades")[0]["n"] == 0
    assert abs(v.balance - bal_before) < 1e-12
    # spike persists -> stale close at the last GOOD price, small PnL only
    e._exits(v, NOW + 60 + T.STALE_CLOSE_S + 1, {"AAAA": spike})
    tr = st.q("SELECT * FROM trades")
    assert len(tr) == 1 and abs(tr[0]["pnl"]) < 0.05
    assert v.balance < 2


def test_real_confirmed_pump_still_exits():
    st, e = engine()
    v = open_one(e, cand())
    e._exits(v, NOW + 60, {"AAAA": cand(price=3e-5 * 4, mc=120000)})   # +300% with MC up too (confirmed pump)
    tr = st.q("SELECT * FROM trades")
    assert len(tr) == 1 and tr[0]["pnl"] > 0


def test_sell_guard_blocks_impossible_multiple():
    st, e = engine()
    v = open_one(e, cand())
    pos = v.positions["AAAA"]
    e._sell(v, pos, 1.0, 3e-5 * 1e6, 30000, NOW + 30, "tp")
    assert "AAAA" in v.positions and st.q("SELECT COUNT(*) AS n FROM trades")[0]["n"] == 0


def _corrupt_db(path):
    shutil.copyfile(lablive.SEED, path)
    c = sqlite3.connect(path)
    pid, trader = c.execute("SELECT pid, trader FROM param_sets WHERE trader='scalper' AND role='champion'").fetchone()
    pnl_before = c.execute("SELECT COALESCE(SUM(pnl),0) FROM trades WHERE pid=?", (pid,)).fetchone()[0]
    n_before = c.execute("SELECT COUNT(*) FROM trades").fetchone()[0]
    c.execute("INSERT INTO trades(pid,trader,role,mint,symbol,entry_ts,exit_ts,entry_mc,exit_mc,cost,proceeds,pnl,pnl_pct,hold_s,reason,meta)"
              " VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
              (pid, trader, "champion", "BAD", "BADPX", NOW, NOW + 120, 30000, 31000, 0.1, 2087467.116, 2087467.016,
               2.08e9, 120, "tp", "{}"))
    bal = 1 + pnl_before + 2087467.016
    c.execute("UPDATE param_sets SET balance=? WHERE pid=?", (bal, pid))
    # a held position whose last price spiked without MC
    c.execute("INSERT INTO positions(pid,mint,symbol,entry_ts,entry_mark,entry_mc,tokens,cost,realized,state,last_seen,last_price,last_mc)"
              " VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
              (pid, "SPK", "SPK", NOW, 3e-5, 30000, 3200, 0.1, 0.0, json.dumps({"peak": 900.0}), NOW, 900.0, 30500))
    c.execute("UPDATE param_sets SET balance=balance-0.1 WHERE pid=?", (pid,))
    c.commit()
    c.close()
    return pid, pnl_before, n_before


def test_startup_sanitizes_corrupt_rows_and_recalculates_balance():
    tmp = tempfile.mkdtemp()
    p = os.path.join(tmp, "lab.db")
    pid, pnl_before, n_before = _corrupt_db(p)
    conn = sqlite3.connect(p)
    e = T.Engine(T.Store(conn))
    assert e.sanitized["trades_voided"] == 1
    assert e.sanitized["positions_repaired"] == 1
    assert conn.execute("SELECT COUNT(*) FROM trades").fetchone()[0] == n_before
    assert conn.execute("SELECT COUNT(*) FROM trades WHERE symbol='BADPX'").fetchone()[0] == 0
    assert conn.execute("SELECT COUNT(*) FROM trades_voided WHERE symbol='BADPX'").fetchone()[0] == 1
    bal = conn.execute("SELECT balance FROM param_sets WHERE pid=?", (pid,)).fetchone()[0]
    opens = conn.execute("SELECT COALESCE(SUM(cost),0) FROM positions WHERE pid=?", (pid,)).fetchone()[0]
    assert abs(bal - (1 + pnl_before - opens)) < 1e-9
    assert bal < 5
    lp, stt = conn.execute("SELECT last_price, state FROM positions WHERE mint='SPK'").fetchone()
    assert lp < 1e-4 and json.loads(stt)["peak"] < 1e-4
    # idempotent
    res = T.sanitize_lab(T.Store(conn))
    assert res["trades_voided"] == 0 and res["positions_repaired"] == 0


def test_lablive_open_heals_existing_db():
    tmp = tempfile.mkdtemp()
    p = os.path.join(tmp, "lab.db")
    pid, pnl_before, _ = _corrupt_db(p)
    lab = lablive.LabLive(type("F", (), {"tokens": {}, "lists": {}})(), None, None, path=p)
    lab.open()
    view = lab.view()
    sc = next(t for t in view["traders"] if t["trader"] == "scalper")
    assert sc["champion_balance"] < 5
    assert sc["stats"]["pnl_sol"] < 5 and sc["stats_all_variants"]["pnl_sol"] < 5


def test_lab_js_compact_sol_and_css_no_overflow():
    js = open(os.path.join(ROOT, "web", "lab.js")).read()
    css = open(os.path.join(ROOT, "web", "app.css")).read()
    assert "overflow: hidden" in css.split(".lab-stats b")[1].split("}")[0]
    assert "text-overflow: ellipsis" in css.split(".lab-stats b")[1].split("}")[0]
    assert "repeat(2, minmax(0, 1fr))" in css
    start = js.index("function sol(")
    end = js.index("function pct(")
    script = js[start:end] + """
const out = [sol(2087467.016, true), sol(2087467.717), sol(4345642.49, true), sol(12345.6, true), sol(0.123, true), sol(-0.5, true), sol(null)];
console.log(JSON.stringify(out));
"""
    out = json.loads(subprocess.check_output(["node", "-e", script], text=True))
    assert out == ["+2.09M SOL", "2.09M SOL", "+4.35M SOL", "+12.3K SOL", "+0.123 SOL", "−0.500 SOL", "—"], out
