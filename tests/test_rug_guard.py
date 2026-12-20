"""Rug guard: exit at the first sign of a rug AFTER a buy, then ban the coin for every bot. No network."""
import os, sqlite3, tempfile, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app import labarena, labsim


def mk():
    return labsim.Store(sqlite3.connect(os.path.join(tempfile.mkdtemp(), "lab.db")))


def cand(m, price=0.0001, **kw):
    c = {"mint": m, "symbol": m.upper(), "price": price, "mc": 30000, "liq": 15000, "holders": None, "top10": None,
         "dev_pct": None, "age_s": 600, "vol_m5": 5000, "buys_m5": 40, "sells_m5": 15, "tx_m5": 55, "buy_ratio": 40 / 55,
         "chg_m5": 12, "alert_kinds": [], "alert_ages": {}, "alert_age_s": None, "alert_mult": None, "rug": False,
         "dropped": False, "tags": [], "suspect": False, "ret60": 1.0}
    c.update(kw)
    return c


def pos(now, mark=0.0001):
    return {"mint": "aaa", "symbol": "AAA", "entry_ts": now, "entry_mark": mark, "state": {"peak": mark}}


P = labsim.default_params("scalper")


def ex(p, ps, c, now):
    return labsim.exit_actions("scalper", p, ps, c, now)


def test_liquidity_drain_sells_everything():
    now = time.time(); ps = pos(now)
    assert ex(P, ps, cand("aaa"), now) == []
    assert ex(P, ps, cand("aaa", liq=12500), now + 5) == []                       # -17%: not enough
    assert ex(P, ps, cand("aaa", liq=9000), now + 10) == [(1.0, "rug-liq")]      # -40%


def test_fast_dump_inside_the_window_but_not_a_slow_slide():
    now = time.time(); ps = pos(now)
    ex(P, ps, cand("aaa", mc=30000), now)
    assert ex(P, ps, cand("aaa", mc=21000), now + 12) == [(1.0, "rug-dump")]      # -30% in 12 s
    ps2 = pos(now)
    ex(P, ps2, cand("aaa", mc=30000), now)
    assert ex(P, ps2, cand("aaa", mc=21000), now + 120) == []                     # same drop over 2 min: not a dump


def test_sell_flood_needs_price_to_be_down_too():
    now = time.time(); ps = pos(now)
    ex(P, ps, cand("aaa"), now)
    assert ex(P, ps, cand("aaa", buy_ratio=0.2), now + 40) == []                  # low buy ratio but price flat
    assert ex(P, ps, cand("aaa", buy_ratio=0.2, mc=27000), now + 80) == [(1.0, "rug-sells")]


def test_holders_exodus():
    now = time.time(); ps = pos(now)
    ex(P, ps, cand("aaa", holders=200), now)
    assert ex(P, ps, cand("aaa", holders=170), now + 40) == []
    assert ex(P, ps, cand("aaa", holders=150), now + 80) == [(1.0, "rug-holders")]


def test_guard_can_be_switched_off_per_param_set():
    now = time.time(); ps = pos(now)
    p = dict(P, rug_guard=False)
    ex(p, ps, cand("aaa"), now)
    assert ex(p, ps, cand("aaa", liq=1000), now + 10) == []
    assert "rg" not in ps["state"]


def test_rug_book_bans_groups_events_and_ignores_normal_losses():
    rb = labsim.RugBook(); now = time.time()
    p1 = {"mint": "m1", "symbol": "M1", "entry_ts": now - 100, "state": {"rebuy": True, "rg": [[now - 5, 30000, 15000, .7, 100]]}}
    rb.close(p1, "sl", -12.0, now, "arena #1")
    assert not rb.banned("m1", now) and not rb.events
    rb.close(p1, "sl", -99.9, now, "arena #1")
    rb.close(p1, "sl", -99.8, now + 1, "arena #2")
    assert rb.banned("m1", now + 5) and not rb.banned("m1", now + labsim.RUG_BAN_S + 10)
    assert len(rb.events) == 1 and rb.events[0]["bots"] == 2 and rb.events[0]["rebuy"] is True and rb.rug_losses == 2
    rb2 = labsim.RugBook(); rb2.load([{"mint": "m1", "exit_ts": now}])
    assert rb2.banned("m1", now + 1)


def test_arena_exits_on_liquidity_drain_banks_the_coin_and_no_bot_buys_it_again():
    a = labarena.Arena(mk()); b = a.bots[1]; now = time.time()
    a.tick(now, {"aaa": cand("aaa")})
    assert "aaa" in b.positions
    a.tick(now + 6, {"aaa": cand("aaa", liq=6000)})                               # price unchanged, liquidity gone
    tr = a.store.q("SELECT reason, pnl_pct FROM arena_trades WHERE bot=?", b.id)
    assert tr and tr[0]["reason"] == "rug-liq" and tr[0]["pnl_pct"] > -15           # got out before any price crash
    assert a.rugs.guard_exits >= 1 and a.rugs.banned("aaa", now + 7)
    a.tick(now + 400, {"aaa": cand("aaa")})
    assert all("aaa" not in x.positions for x in a.bots.values())


def test_arena_without_the_guard_keeps_holding_through_the_drain():
    a = labarena.Arena(mk()); b = a.bots[1]; b.params["rug_guard"] = False; now = time.time()
    a.tick(now, {"aaa": cand("aaa")})
    a.tick(now + 6, {"aaa": cand("aaa", liq=6000)})
    assert "aaa" in b.positions


def test_lab_engine_does_not_buy_a_banned_coin():
    e = labsim.Engine(mk()); now = time.time()
    e.tick(now, {"aaa": cand("aaa")})
    assert any("aaa" in v.positions for v in e.v.values())                        # control: it normally buys this coin
    e2 = labsim.Engine(mk()); e2.rugs.ban["aaa"] = now
    e2.tick(now, {"aaa": cand("aaa")})
    assert not any("aaa" in v.positions for v in e2.v.values())
    assert "rug_guard" not in e2.rugs.view(now) and e2.rugs.view(now)["banned"] == 1


def test_arena_logs_what_the_coin_looked_like_before_a_rug_size_loss():
    a = labarena.Arena(mk()); b = a.bots[1]; b.params["rug_guard"] = False; now = time.time()
    a.tick(now, {"aaa": cand("aaa")})
    p = b.positions["aaa"]
    p["state"]["rg"] = [[now, 30000, 15000, .7, 100], [now + 6, 12000, 4000, .3, 90]]
    a._sell(b, p, 0.00001, 300, now + 8, "sl")                                   # -90%: rug-size
    r = a.store.q("SELECT * FROM arena_rugs")
    assert len(r) == 1 and r[0]["symbol"] == "AAA" and r[0]["pnl_pct"] < -60
    import json
    tr = json.loads(r[0]["trace"])
    assert tr[-1]["liq"] == 4000 and tr[0]["mc"] == 30000
    a.tick(now + 100, {"bbb": cand("bbb")})
    b2 = a.bots[2]; q = {"mint": "bbb", "symbol": "BBB", "entry_ts": now, "entry_mark": 1, "state": {}, "id": 1, "tokens": 1, "cost": 0.1, "realized": 0, "entry_mc": 1}
    assert a.store.q("SELECT COUNT(*) AS n FROM arena_rugs")[0]["n"] == 1         # a normal loss is not logged
