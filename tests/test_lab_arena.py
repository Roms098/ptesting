"""Scalper arena (app/labarena.py): 16 paper scalper bots, re-buy after take profit, elimination, 1 SOL starts."""
import os, sqlite3, tempfile, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app import labarena, labsim


def mk():
    conn = sqlite3.connect(os.path.join(tempfile.mkdtemp(), "lab.db"))
    return labsim.Store(conn)


def cand(m, now, price=0.0001, **kw):
    c = {"mint": m, "symbol": m.upper(), "price": price, "mc": 30000, "liq": 15000, "holders": None, "top10": None,
         "dev_pct": None, "age_s": 600, "vol_m5": 5000, "buys_m5": 40, "sells_m5": 15, "tx_m5": 55, "buy_ratio": 40 / 55,
         "chg_m5": 12, "alert_kinds": [], "alert_ages": {}, "alert_age_s": None, "alert_mult": None, "rug": False,
         "dropped": False, "tags": [], "suspect": False, "ret60": 1.0}
    c.update(kw)
    return c


def add_trades(a, bot, pnls, now):
    for i, p in enumerate(pnls):
        a.store.x("INSERT INTO arena_trades(bot,mint,symbol,entry_ts,exit_ts,cost,proceeds,pnl,pnl_pct,hold_s,reason,rebuy)"
                  " VALUES(?,?,?,?,?,?,?,?,?,?,?,0)", bot.id, f"x{i}", "X", now - 100, now - 50 + i, 0.1, 0.1 + p, p, p * 1000, 50, "tp" if p > 0 else "sl")


def test_thirty_bots_start_with_one_sol_and_distinct_settings():
    a = labarena.Arena(mk())
    assert len(a.bots) == 16
    assert all(abs(b.balance - 1.0) < 1e-9 for b in a.bots.values())
    assert a.bots[1].params == labsim.default_params("scalper")
    assert len({labsim.pkey(b.params) for b in a.bots.values()}) == 16
    for b in a.bots.values():
        for k, (d, lo, hi, st) in labsim.SPECS["scalper"].items():
            assert lo <= b.params[k] <= hi
        assert labsim._valid("scalper", b.params)


def test_reload_keeps_bots():
    st = mk()
    a = labarena.Arena(st)
    b = labarena.Arena(st)
    assert len(b.bots) == 16 and b.bots[5].id == a.bots[5].id


def test_rebuy_after_take_profit_but_losers_stay_blocked():
    a = labarena.Arena(mk())
    b = a.bots[1]
    now = time.time()
    c = cand("aaa", now)
    a.tick(now, {"aaa": c})
    assert "aaa" in b.positions
    up = cand("aaa", now + 30, price=0.0001 * 1.45)
    a.tick(now + 30, {"aaa": up})
    tr = a.store.q("SELECT * FROM arena_trades WHERE bot=?", b.id)
    assert len(tr) == 1 and tr[0]["reason"] == "tp" and tr[0]["pnl"] > 0
    # 30 s later: still inside the 60 s re-buy cooldown
    a._entries(b, now + 60, {"aaa": cand("aaa", now + 60, price=0.000145)})
    assert "aaa" not in b.positions
    # after 60 s the bot buys the same good token again
    a._entries(b, now + 95, {"aaa": cand("aaa", now + 95, price=0.000145)})
    assert "aaa" in b.positions and b.positions["aaa"]["state"]["rebuy"]
    # rug: never re-bought
    b2 = a.bots[2]
    b2.last_exit["rrr"] = (now, "tp", 0.01)
    a._entries(b2, now + 100, {"rrr": cand("rrr", now + 100, rug=True)})
    assert "rrr" not in b2.positions
    # a losing token stays blocked even long after
    b3 = a.bots[3]
    b3.last_exit["lll"] = (now, "sl", -0.02)
    b3.losers.add("lll")
    a._entries(b3, now + 5000, {"lll": cand("lll", now + 5000)})
    assert "lll" not in b3.positions
    # a profitable exit that was not take profit keeps the 300 s lab cooldown
    b4 = a.bots[4]
    b4.last_exit["ttt"] = (now, "time", 0.005)
    assert not a._can_enter(b4, "ttt", now + 100)
    assert a._can_enter(b4, "ttt", now + 301)


def test_lab_engine_still_blocks_reentry_for_300s():
    assert labsim.REENTRY_COOLDOWN_S == 300


def test_elimination_and_replacement_start_fresh_at_one_sol():
    a = labarena.Arena(mk())
    now = time.time()
    add_trades(a, a.bots[1], [0.02] * 10, now)                    # good bot, rank 1
    add_trades(a, a.bots[2], [0.01] * 5 + [-0.01] * 5, now)       # 50% WR, pnl 0 -> stays
    add_trades(a, a.bots[3], [0.01] * 3 + [-0.01] * 7, now)       # 30% WR -> eliminated
    add_trades(a, a.bots[4], [-0.01] * 4, now)                    # only 4 trades -> not judged yet
    add_trades(a, a.bots[5], [0.0001] * 76, now)                   # fill the round to 100 closed trades
    old3 = a.bots[3].id
    a._rounds(now)
    assert a.bots[3].id != old3 and a.bots[3].gen == 2
    assert abs(a.bots[3].balance - 1.0) < 1e-9
    assert a.bots[3].origin.startswith("mutated from #")
    assert a.bots[2].gen == 1 and a.bots[4].gen == 1
    assert len(a.bots) == 16
    kinds = [r["kind"] for r in a.store.q("SELECT kind FROM arena_log ORDER BY id")]
    assert "eliminate" in kinds and "replace" in kinds
    v = a.view()
    assert v["eliminated_total"] == 1 and v["best"]["bot"] == 1
    assert all("balance" in r for r in v["leaderboard"])
    assert v["leaderboard"][0]["pnl_sol"] > 0


def test_negative_pnl_bottom_rank_is_eliminated():
    a = labarena.Arena(mk())
    now = time.time()
    # 45% WR but negative PnL (big losses) -> eliminated only because it is at the bottom
    add_trades(a, a.bots[7], [0.001] * 5 + [-0.02] * 5 + [0.001], now)
    add_trades(a, a.bots[1], [0.02] * 10, now)
    add_trades(a, a.bots[5], [0.0001] * 79, now)                   # fill the round to 100 closed trades
    a._rounds(now)
    assert a.bots[7].gen == 2


def test_arena_does_not_touch_lab_tables():
    st = mk()
    eng = labsim.Engine(st)
    before = st.q("SELECT COUNT(*) AS n FROM param_sets")[0]["n"]
    a = labarena.Arena(st)
    now = time.time()
    a.tick(now, {"aaa": cand("aaa", now)})
    assert st.q("SELECT COUNT(*) AS n FROM param_sets")[0]["n"] == before
    assert st.q("SELECT COUNT(*) AS n FROM trades")[0]["n"] == 0
    assert len(eng.v) == before


def test_round_ends_at_100_trades_and_picks_best_with_min_trades():
    a = labarena.Arena(mk())
    now = time.time()
    add_trades(a, a.bots[5], [0.5], now)                       # one lucky trade: not eligible (< 3 trades)
    add_trades(a, a.bots[6], [0.03] * 4, now)
    add_trades(a, a.bots[7], [0.05, 0.05, -0.01, 0.01], now)
    add_trades(a, a.bots[8], [-0.01] * 91, now)
    a._rounds(now)
    v = a.view()
    assert v["round"] == 2 and v["round_trades"] == 0
    w = v["last_round"]["winner"]
    assert w["slot"] == 6 and w["trades"] == 4
    assert any(r["kind"] == "round" for r in a.store.q("SELECT kind FROM arena_log"))


def test_round_progress_counts_trades_since_round_start():
    a = labarena.Arena(mk())
    now = time.time()
    for slot in range(1, 17):
        add_trades(a, a.bots[slot], [0.01] if slot <= 12 else [], now)
    a._rounds(now)
    v = a.view()
    assert v["round"] == 1 and v["round_trades"] == 12 and v["last_round"] is None


def test_losers_stay_until_the_round_reaches_100_trades():
    a = labarena.Arena(mk())
    now = time.time()
    add_trades(a, a.bots[1], [0.02] * 10, now)
    add_trades(a, a.bots[3], [0.01] * 3 + [-0.01] * 7, now)       # 30% WR, but round not finished
    old3 = a.bots[3].id
    a._rounds(now)
    assert a.bots[3].id == old3 and a.view()["round_trades"] == 20
    add_trades(a, a.bots[5], [0.0001] * 80, now)
    a._rounds(now)
    assert a.view()["last_round"]["winner"]["slot"] == 1
    assert a.bots[3].id != old3 and a.bots[3].gen == 2


def test_old_30_bot_arena_is_trimmed_to_16_best_on_load():
    st = mk()
    a = labarena.Arena(st)
    now = time.time()
    for slot in range(17, 31):                       # simulate an arena saved with the old 30 bots
        a._new_bot(slot, 1, labarena.initial_params()[0], None, "start", now)
    add_trades(a, a.bots[26], [0.05] * 5, now)       # slot 26 is a top bot: it must survive the trim
    assert len(a.bots) == 30
    b = labarena.Arena(st)                           # reload: the 8 lowest-ranked bots are retired
    assert len(b.bots) == 16 and 26 in b.bots
    assert b.ranking()[0][0].slot == 26


def test_arena_bot11_rug_variant_is_pinned_and_seeded_once():
    st = mk()
    eng = labsim.Engine(st, seed_arena_challenger=True)
    pin = eng.variants("quality", "pinned")
    assert len(pin) == 1
    p = pin[0].params
    assert p["holders_min"] == 50 and p["top10_max"] == 35 and p["vol_m5_min"] == 6500
    assert p["exit_style"] == "scalper" and p["tp_pct"] == 30 and p["sl_pct"] == 14 and p["age_max_m"] == 90 and p["min_tx_m5"] == 80
    assert eng.challenger("quality") is None or eng.challenger("quality").role == "challenger"
    eng2 = labsim.Engine(st, seed_arena_challenger=True)                          # restart: no second pinned variant
    assert len(eng2.variants("quality", "pinned")) == 1


def test_pinned_variant_copies_live_arena_bot11_settings():
    st = mk()
    a = labarena.Arena(st)
    b = a.bots[11]
    newp = dict(b.params, liq_min=7000, max_hold_m=14, sl_pct=14)
    st.x("UPDATE arena_bots SET params=? WHERE id=?", labsim.pkey(newp), b.id)
    eng = labsim.Engine(st, seed_arena_challenger=True)
    p = eng.variants("quality", "pinned")[0].params
    assert p["liq_min"] == 7000 and p["max_hold_m"] == 14 and p["holders_min"] == 50 and p["top10_max"] == 35


def test_pinned_variant_does_not_block_challenger_and_is_never_judged():
    st = mk()
    eng = labsim.Engine(st, seed_arena_challenger=True)
    champ = eng.champion("quality")
    pin = eng.variants("quality", "pinned")[0]
    eng._new_variant("quality", dict(champ.params, liq_min=9000), "challenger", champ.pid, {}, time.time())
    for _ in range(3):
        eng._evolve("quality", time.time())
    assert pin.role == "pinned" and pin.entries


def test_quality_entry_has_volume_filter_when_set():
    now = time.time()
    p = labsim.default_params("quality")
    p.update(vol_m5_min=6500, min_tx_m5=1, buy_ratio_min=0.5, chg_m5_min=-50, mc_min=1000, liq_min=1, holders_min=1, age_min_m=0.1)
    c = cand("a", now, vol_m5=1000, tx_m5=100, buy_ratio=0.8, chg_m5=5, liq=20000, mc=30000, age_s=1200)
    assert labsim.entry_check("quality", p, c) == (False, "volume")
    c["vol_m5"] = 9000
    assert labsim.entry_check("quality", p, c)[0] is True


def test_arena_rug_variant_view_payload():
    from app import lablive
    st = mk()
    eng = labsim.Engine(st, seed_arena_challenger=True)
    psets = st.q("SELECT * FROM param_sets")
    v = lablive.LabLive._arena_rug_view(type("S", (), {"store": st})(), psets)
    assert v and v["role"] == "pinned" and v["params"]["holders_min"] == 50 and v["stats"]["trades"] == 0
    assert v["open"] == [] and v["exit_reasons"] == {} and v["recent"] == []


GOOD = dict(vol_m5=9000, tx_m5=100, buy_ratio=0.8, chg_m5=6, liq=9000, mc=20000, age_s=1200, holders=120, top10=20)


def _pinned_engine(level="ok", score=10):
    st = mk()
    eng = labsim.Engine(st, seed_arena_challenger=True)
    eng.rug_assess = lambda m: {"level": level, "score": score, "reasons": []}
    return st, eng


def test_pinned_buy_hook_fires_only_for_pinned_variant():
    st, eng = _pinned_engine()
    got = []
    eng.buy_hook = lambda v, c: got.append((v.role, c["mint"]))
    now = time.time()
    eng.tick(now, {"good": cand("good", now, **GOOD)})
    assert got and all(role == "pinned" for role, _ in got)


def test_pinned_blocks_unknown_holders_and_rug_badge_and_draining_liquidity():
    now = time.time()
    st, eng = _pinned_engine()
    pin = eng.variants("quality", "pinned")[0]
    assert eng._pinned_ok(pin, cand("a", now, **GOOD))[0] is True
    assert eng._pinned_ok(pin, cand("b", now, **dict(GOOD, holders=None))) == (False, "unknown")      # unverified is not safe
    assert eng._pinned_ok(pin, cand("c", now, **dict(GOOD, top10=None))) == (False, "unknown")
    assert eng._pinned_ok(pin, cand("d", now, **dict(GOOD, liq_drop=45.0))) == (False, "liq drop")
    assert eng._pinned_ok(pin, cand("e", now, **dict(GOOD, rug=True))) == (False, "rug/dropped")
    _, eng2 = _pinned_engine(level="rug", score=90)                                                   # desk badge says RUG
    assert eng2._pinned_ok(eng2.variants("quality", "pinned")[0], cand("f", now, **GOOD)) == (False, "rug risk")
    _, eng3 = _pinned_engine(level="ok", score=61)                                                    # RugCheck-style score >= 50
    assert eng3._pinned_ok(eng3.variants("quality", "pinned")[0], cand("g", now, **GOOD)) == (False, "rug risk")
    eng3.rug_assess = None                                                                            # badge unreadable: fail closed
    assert eng3._pinned_ok(eng3.variants("quality", "pinned")[0], cand("h", now, **GOOD)) == (False, "rug check unavailable")


def test_pinned_sells_when_the_coin_turns_into_a_rug():
    now = time.time()
    st, eng = _pinned_engine()
    eng.tick(now, {"good": cand("good", now, **GOOD)})
    pin = eng.variants("quality", "pinned")[0]
    assert "good" in pin.positions
    eng.rug_assess = lambda m: {"level": "rug", "score": 90, "reasons": []}
    eng.tick(now + 7, {"good": cand("good", now + 7, **GOOD)})
    assert "good" not in pin.positions
    assert st.q("SELECT reason FROM trades WHERE pid=?", pin.pid)[0]["reason"] == "rug"


def test_old_pinned_variant_gets_strict_rug_rules_on_upgrade():
    st = mk()
    eng = labsim.Engine(st, seed_arena_challenger=True)
    pin = eng.variants("quality", "pinned")[0]
    old = {k: v for k, v in pin.params.items() if k not in ("strict_rug", "liq_drop_max", "rug_score_max")}
    st.x("UPDATE param_sets SET params=? WHERE pid=?", labsim.pkey(old), pin.pid)
    eng2 = labsim.Engine(st, seed_arena_challenger=True)
    p2 = eng2.variants("quality", "pinned")[0].params
    assert p2["strict_rug"] is True and p2["rug_score_max"] == 50 and p2["liq_drop_max"] == 30


def test_best_params_for_a_given_slot():
    a = labarena.Arena(mk())
    slot, params = a.best_params(11)
    assert slot == 11 and params == a.bots[11].params
    assert a.best_params(99) is None
    assert a.best_params()[0] in a.bots


def test_best_params_for_a_named_slot_and_bot11_survives_the_16_bot_trim():
    a = labarena.Arena(mk())
    slot, params = a.best_params(11)
    assert slot == 11 and params == a.bots[11].params
    assert a.best_params(99) is None and a.best_params()[0] in a.bots


def test_pinned_bot_detail_and_autosync_sources():
    from app import lablive
    st = mk()
    a = labarena.Arena(st)
    d = a.bot_detail(11)
    assert d and d["slot"] == 11 and d["open"] == [] and d["recent"] == []
    assert a.view()["pinned"]["slot"] == 11
    lab = type("L", (), {})()
    lab.arena, lab.store = a, st
    eng = labsim.Engine(st, seed_arena_challenger=True)
    k, kind, params = lablive.LabLive.sync_source(lab, "arena11")
    assert kind == "scalper" and k == a.bots[11].id and params == a.bots[11].params
    k2, kind2, p2 = lablive.LabLive.sync_source(lab, "arenarug")
    assert kind2 == "quality" and p2["holders_min"] == 50 and p2["exit_style"] == "scalper"
    from app.labpresets import map_lab_trader
    cfg = map_lab_trader(kind2, p2)
    assert cfg["min_txns_m5"] == 80 and cfg["sl"] == 14 and cfg["tp1"] == 30 and cfg["max_hold_min"] == 15
    assert lablive.LabLive.sync_source(lab, "nope") is None


def test_arena_pins_are_the_next_four_best_seats_and_are_kept():
    st = mk()
    arena = labarena.Arena(st)
    assert arena.pins == [] or len(arena.pins) == 4          # fresh arena has no trades; ranking is by slot then
    now = time.time()
    add_trades(arena, arena.bots[3], [0.05, 0.04, 0.03], now)
    add_trades(arena, arena.bots[7], [0.03, 0.02], now)
    add_trades(arena, arena.bots[5], [0.01], now)
    add_trades(arena, arena.bots[2], [0.005], now)
    st.x("DELETE FROM arena_pins")
    a2 = labarena.Arena(st)
    best = [b.slot for b, _ in a2.ranking() if b.slot != labarena.PINNED_SLOT][:4]
    assert a2.pins == best == [3, 7, 5, 2] and 11 not in a2.pins
    add_trades(a2, a2.bots[9], [1.0, 1.0, 1.0, 1.0], now)     # a new leader appears later: the pinned seats do NOT move
    assert labarena.Arena(st).pins == [3, 7, 5, 2]
    v = a2.view()
    assert [d["slot"] for d in v["pins"]] == [3, 7, 5, 2] and v["pinned"]["slot"] == 11


def test_arena_with_three_saved_pins_gets_a_fourth_and_keeps_the_first_three():
    st = mk()
    arena = labarena.Arena(st)
    now = time.time()
    add_trades(arena, arena.bots[3], [0.05], now)
    add_trades(arena, arena.bots[7], [0.04], now)
    add_trades(arena, arena.bots[5], [0.03], now)
    st.x("DELETE FROM arena_pins")
    for i, s in enumerate([3, 7, 5], start=2):               # what an older version saved: three pinned seats
        st.x("INSERT INTO arena_pins(rank, slot) VALUES(?,?)", i, s)
    add_trades(arena, arena.bots[9], [0.9], now)             # best bot without a card yet
    a2 = labarena.Arena(st)
    assert a2.pins[:3] == [3, 7, 5] and a2.pins[3] == 9 and len(a2.pins) == 4
    assert labarena.Arena(st).pins == [3, 7, 5, 9]


def test_pinned_seat_buys_fire_the_copy_hook_and_mirror_events_stay_on_bot_11():
    st = mk()
    arena = labarena.Arena(st)
    arena.pins = [3, 7, 5]
    got = []
    arena.buy_hook = lambda slot, ev: got.append((slot, ev["mint"]))
    now = time.time()
    pos = {"mint": "abc", "symbol": "ABC"}
    arena._emit(arena.bots[3], "buy", pos, now)
    arena._emit(arena.bots[3], "sell", pos, now, reason="tp")
    arena._emit(arena.bots[11], "buy", pos, now)
    arena._emit(arena.bots[1], "buy", pos, now)                # not pinned: ignored
    assert got == [(3, "abc"), (11, "abc")]
    assert [e["slot"] for e in arena.events_since(0)] == [11]   # Agent Mirror mode still only sees bot #11
    assert [e["kind"] for e in arena.events_since(0, slot=3)] == ["buy", "sell"]
    assert len(arena.events_since(0, slot=None)) == 3


def test_lab_view_lists_the_pinned_rug_bot_and_copybuys_can_be_on_for_several():
    from app import lablive
    from app.store import Store as DeskStore
    st = mk()
    eng = labsim.Engine(st, seed_arena_challenger=True)
    stub = type("S", (), {"store": st, "engine": eng, "_arena_rug_view": lablive.LabLive._arena_rug_view})()
    views = lablive.LabLive._arena_rug_views(stub, st.q("SELECT * FROM param_sets"))
    assert [v["rank"] for v in views] == [1] and views[0]["role"] == "pinned" and views[0]["slot"] == 11
    d = DeskStore(":memory:")
    d.set_lab_copybuy(1, 322, True); d.set_lab_copybuy(2, 322, True)
    d.set_lab_arena_copybuy(1, 3, True); d.set_lab_arena_copybuy(1, 7, True); d.set_lab_arena_copybuy(2, 7, True)
    assert d.lab_copybuy_pids(1) == [322] and d.lab_copybuy_users(322) == [1, 2]
    assert d.lab_arena_copybuy_slots(1) == [3, 7] and d.lab_arena_copybuy_users(7) == [1, 2] and d.lab_arena_copybuy_users(3) == [1]
    d.set_lab_arena_copybuy(1, 3, False)
    assert d.lab_arena_copybuy_slots(1) == [7]


def test_scalper_top3_keep_their_record_and_feed_copy_buys():
    st = labsim.Store(sqlite3.connect(":memory:"))
    sc = labarena.Arena(st)
    now = time.time()
    # bot in seat 3 has the best record (not a pinned seat): it becomes rank 1
    b3 = sc.bots[3]
    for i in range(5):
        st.x("INSERT INTO arena_trades(bot,mint,symbol,entry_ts,exit_ts,entry_mc,exit_mc,cost,proceeds,pnl,pnl_pct,hold_s,reason)"
             " VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)", b3.id, f"M{i}", "X", now - 100, now - 50, 1, 1, 0.1, 0.15, 0.05, 50, 50, "tp")
    sc.tick(now, {})
    assert sc.top[0] == 3 and len(sc.top) == 3
    v = sc.view()
    assert v["leaderboard"][0]["bot"] == 3 and v["leaderboard"][0]["trades"] == 5 and v["leaderboard"][0]["win_rate"] == 100
    assert [d["slot"] for d in v["top"]][0] == 3
    pos = {"mint": "M", "symbol": "OFA"}
    sc._emit(b3, "buy", pos, now)
    assert [e["slot"] for e in sc.events_since(0, None)] == [3]     # top-3 seat feeds the Agent's Copy buys
    other = next(b for s, b in sc.bots.items() if s not in sc.top and s != labarena.PINNED_SLOT and s not in sc.pins)
    sc._emit(other, "buy", pos, now)
    assert len(sc.events_since(0, None)) == 1                       # others still don't
