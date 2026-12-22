"""An empty pool pays nothing, a thin coin is not bought, and old rug / stale sales stay out of the Lab's scores. No network."""
import json
import time

import pytest

from app import labarena, labsim
from tests.test_lab_new_bots import good
from tests.test_rug_guard import cand, mk

NOW = time.time()


def held(**kw):
    e = labsim.Engine(mk())
    e.tick(NOW, {"aaa": good("runner")})
    assert "aaa" in e.champion("runner").positions
    return e


def last(e, t="runner"):
    return e.store.q("SELECT * FROM trades WHERE trader=? ORDER BY id DESC", t)[0]


def test_empty_pool_pays_nothing_even_when_the_price_is_up():
    e = held()
    e.tick(NOW + 6, {"aaa": good("runner", price=0.001, mc=1e6, liq=20)})
    t = last(e)
    assert t["reason"] == "rug-liq" and t["proceeds"] == 0 and t["pnl_pct"] == -100
    assert abs(e.champion("runner").balance - 0.9) < 1e-9 and e.rugs.banned("aaa", NOW + 7)


def test_dead_flag_wins_over_an_old_liquidity_number():
    e = held()
    e.dead_of = lambda m: True
    e.tick(NOW + labsim.STALE_CLOSE_S + 60, {})
    assert last(e)["reason"] == "stale" and last(e)["proceeds"] == 0
    assert labsim.known_liq({"dead": True, "liq": 50000}) == 0


def test_stale_sale_uses_the_last_pool_and_unknown_pools_keep_the_old_price():
    e = held()
    e.tick(NOW + labsim.STALE_CLOSE_S + 60, {})
    assert last(e)["proceeds"] == pytest.approx(0.1 / labsim.BREAK_EVEN_X)
    assert labsim.sale_proceeds({"state": {}}, 1, 1) == pytest.approx(0.97 * 0.99)


def test_small_pool_pays_less_and_a_normal_pool_the_same_as_before(monkeypatch):
    monkeypatch.setattr(labsim, "SOL_USD", 150.0)
    pay = lambda liq: labsim.sale_proceeds({"state": {"liq": liq}}, 1, 1)  # noqa: E731   1 SOL = $150
    assert pay(50000) == pytest.approx(0.97 * 0.99) and pay(249) == 0
    assert pay(1000) == pytest.approx(500 / 650 * 0.99) and pay(300) < pay(1000) < pay(50000)


def test_a_bonding_curve_zero_is_unknown_not_empty():
    assert labsim.known_liq({"liq": 0}) is None and labsim.known_liq({"liq": 0, "complete": True}) == 0
    assert labsim.known_liq({"liq": 0}, 8000) == 0 and labsim.known_liq({"liq": None}, 8000) == 8000
    assert not labsim.thin_pool({"liq": 0, "mc": 9000}) and not labsim.thin_pool({"liq": None, "mc": 9000})


def test_no_bot_buys_a_big_market_cap_on_a_small_pool():
    c = {"liq": 24000, "mc": 1.7e6}
    for t in labsim.ORDER:
        assert labsim.entry_check(t, labsim.default_params(t), cand("aaa", **c))[1] == "thin pool", t
    assert labsim.entry_check("runner", labsim.default_params("runner"), good("runner", liq=24000, mc=700000)) == (True, "")


def test_arena_bots_are_paid_the_same_way():
    a = labarena.Arena(mk())
    b = a.bots[1]
    a._buy(b, cand("aaa"), NOW)
    a.tick(NOW + 6, {"aaa": cand("aaa", price=0.0005, mc=150000, liq=5)})
    t = a._q("SELECT * FROM arena_trades WHERE bot=?", b.id)[0]
    assert t["reason"] == "rug-liq" and t["proceeds"] == 0


def old_db():
    st = mk()
    e = labsim.Engine(st)
    a = labarena.Arena(st)
    st.x("DELETE FROM lab_fixes")          # as a database from before this change
    pid, bot = e.champion("runner").pid, a.bots[1].id
    for i, (why, pnl) in enumerate((("rug-liq", 1.0), ("stale", 0.5), ("rug-dump", -0.02), ("trail", 0.03), ("sl", -0.02))):
        st.x("INSERT INTO trades(pid,trader,role,mint,symbol,entry_ts,exit_ts,cost,proceeds,pnl,pnl_pct,hold_s,reason,meta) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
             pid, "runner", "champion", f"m{i}", "X", NOW - 99, NOW - 9, 0.1, 0.1 + pnl, pnl, pnl * 1000, 90, why, "{}")
        st.x("INSERT INTO arena_trades(bot,mint,symbol,entry_ts,exit_ts,cost,proceeds,pnl,pnl_pct,hold_s,reason) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
             bot, f"a{i}", "X", NOW - 99, NOW - 9, 0.1, 0.1 + pnl, pnl, pnl * 1000, 90, why)
    st.x("UPDATE param_sets SET balance=2.49, marker=5 WHERE pid=?", pid)
    st.x("UPDATE arena_bots SET balance=2.49 WHERE id=?", bot)
    return st, pid


def test_old_doubtful_trades_leave_the_scores_once_and_are_kept():
    st, pid = old_db()
    for _ in range(2):                     # a second start changes nothing
        e, a = labsim.Engine(st), labarena.Arena(st)
        assert [t["reason"] for t in st.q("SELECT reason FROM trades")] == ["trail", "sl"]
        assert e.champion("runner").balance == pytest.approx(1.01) and a.bots[1].balance == pytest.approx(1.01)
        assert st.q("SELECT marker FROM param_sets WHERE pid=?", pid)[0]["marker"] == 2 and e.champion("runner").n_closed == 2
        assert a.bot_stats(a.bots[1])["pnl_sol"] == pytest.approx(0.01)
        assert e.left_out == {"trades": 6, "pnl_sol": 2.96}
    assert len(st.q("SELECT * FROM trades_voided")) == 3 and len(st.q("SELECT * FROM arena_trades_voided")) == 3


def test_coins_of_moved_trades_stay_banned_and_new_rug_sales_count():
    st, _ = old_db()
    e = labsim.Engine(st)
    assert e.rugs.banned("m0", NOW) and e.rugs.banned("a1", NOW) and not e.rugs.banned("m3", NOW)
    e.tick(NOW, {"aaa": good("runner")})
    e.tick(NOW + 6, {"aaa": good("runner", liq=100)})
    e = labsim.Engine(st)
    assert last(e)["reason"] == "rug-liq" and last(e)["pnl"] == pytest.approx(-0.1)
    assert json.loads(last(e)["meta"])["exit_liq"] == 100


def test_a_failure_changes_nothing(monkeypatch):
    st, _ = old_db()
    st.x("CREATE TRIGGER boom BEFORE UPDATE ON arena_bots BEGIN SELECT RAISE(ABORT, 'x'); END")
    with pytest.raises(Exception):
        labsim.void_doubtful(st, NOW)
    assert len(st.q("SELECT * FROM trades")) == 5 and not st.q("SELECT * FROM lab_fixes")


def test_the_checker_reads_the_arena_worst_case_and_new_trades():
    from tools import lab_check
    st, _ = old_db()
    assert "Update and restart" in lab_check.arena(st.db)
    labsim.Engine(st)
    a = labarena.Arena(st)
    a._buy(a.bots[1], cand("aaa"), NOW)
    a.tick(time.time() + 6, {"aaa": cand("aaa", price=0.0005, mc=150000, liq=5)})
    out = lab_check.arena(st.db, 16)
    assert "Scalper #1: 3 trades" in out and "Left out: 3 trades, 67% win, +1.480 SOL" in out
    assert "had all paid 0: -0.390 SOL" in out and "NEW, honest sales only: 1 trades, 0% win, -0.100 SOL" in out
