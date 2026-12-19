"""bot#11 + orderflow lab trader (replaces Alert momentum): arena bot #11 entries + order-flow gate/exit, no RugCheck badge. PAPER only."""
import json
import os
import random
import sqlite3

os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""

from app import labpresets, labsim

NOW = 1_000_000.0


def _tok(mint="MINTA", **kw):
    d = {"mint": mint, "symbol": "AAA", "price_usd": 1.0, "mc_usd": 30000, "liq_usd": 12000, "holders": 120, "top10": 20,
         "dev_pct": 0, "created_ms": (NOW - 600) * 1000, "vol_m5": 9000, "buys_m5": 70, "sells_m5": 15, "chg_m5": 10,
         "source": "live"}
    d.update(kw)
    return d


def _cand(fp=None, **kw):
    return labsim.make_candidate(_tok(**kw), NOW, fp=fp)


def _engine():
    e = labsim.Engine(labsim.Store(sqlite3.connect(":memory:")), random.Random(1))
    e.rug_assess = lambda mint: {"level": "ok", "score": 0, "reasons": []}
    return e


def test_replaces_momentum_in_lab():
    assert "bot11of" in labsim.ORDER and "momentum" not in labsim.ORDER and len(labsim.ORDER) == 6
    assert labsim.LABELS["bot11of"] == "Bot#11 + orderflow"
    p = labsim.default_params("bot11of")
    assert p["fp_gate"] and p["fp_exit"] and p["exit_style"] == "scalper" and "strict_rug" not in p
    assert p["buy_ratio_min"] == 0.74 and p["min_tx_m5"] == 80 and p["tp_pct"] == 30 and p["sl_pct"] == 14


def test_entry_rules_and_orderflow_gate():
    p = labsim.default_params("bot11of")
    ok, why = labsim.entry_check("bot11of", p, _cand())
    assert ok, why                                                    # no footprint data yet = pass
    assert labsim.entry_check("bot11of", p, _cand(fp={"action": "buy", "delta": 500}))[0]
    ok, why = labsim.entry_check("bot11of", p, _cand(fp={"action": "sell", "delta": -500}))
    assert not ok and why == "orderflow sell"
    ok, why = labsim.entry_check("bot11of", p, _cand(fp={"action": "wait", "delta": -50}))
    assert not ok and why == "orderflow delta"
    assert labsim.entry_check("bot11of", p, _cand(buys_m5=30, sells_m5=30))[1] == "buys"   # bot #11 buy-share / tx rules
    assert labsim.entry_check("bot11of", p, _cand(holders=None))[0]                        # no strict rug mode: unknown holders pass


def test_seeded_from_live_arena_bot_11_and_old_momentum_retired():
    conn = sqlite3.connect(":memory:")
    st = labsim.Store(conn)
    st.x("INSERT INTO param_sets(pid,trader,params,role,parent_pid,created_ts,status,changes,balance,entries,marker)"
         " VALUES(1,'momentum',?,'champion',NULL,1000,'active','{}',1.0,1,0)", labsim.pkey(labsim.default_params("momentum")))
    conn.execute("CREATE TABLE arena_bots(id INTEGER PRIMARY KEY, slot INT, status TEXT, gen INT, params TEXT)")
    conn.execute("INSERT INTO arena_bots(slot,status,gen,params) VALUES(11,'active',7,?)",
                 (json.dumps({"mc_max": 45000, "buy_ratio_min": 0.7, "tp_pct": 27.5, "bogus": 1}),))
    conn.commit()
    e = labsim.Engine(st, random.Random(2))
    ch = e.champion("bot11of")
    assert ch.params["mc_max"] == 45000 and ch.params["buy_ratio_min"] == 0.7 and ch.params["tp_pct"] == 27.5
    assert "bogus" not in ch.params and ch.params["fp_gate"] is True
    assert e.v[1].role == "retired" and not e.v[1].entries


def test_trades_with_rug_gate_and_orderflow_exit():
    e = _engine()
    ch = e.champion("bot11of")
    e.tick(NOW, {"MINTA": _cand()})
    assert "MINTA" in ch.positions
    sell = {"action": "sell", "delta": -900, "stacked_sell": True}
    e.tick(NOW + 60, {"MINTA": _cand(fp=sell)})
    assert "MINTA" not in ch.positions
    assert e.store.q("SELECT reason FROM trades WHERE pid=?", ch.pid)[0]["reason"] == "orderflow-sell"


def test_no_rugcheck_badge_gate():
    e = _engine()
    e.rug_assess = None                      # RugCheck badge unreadable: bot#11 + orderflow does not care
    e.tick(NOW, {"MINTA": _cand()})
    assert "MINTA" in e.champion("bot11of").positions
    e.rug_assess = lambda mint: {"level": "rug", "score": 90, "reasons": []}
    e.tick(NOW + 5, {"MINTA": _cand()})      # badge says rug: still held (flagged rug/dropped coins are still blocked/sold)
    assert "MINTA" in e.champion("bot11of").positions


def test_mutation_keeps_scalper_exits_and_gate():
    p = labsim.default_params("bot11of")
    rng = random.Random(3)
    for _ in range(30):
        q, ch = labsim.mutate("bot11of", p, rng)
        assert ch and labsim._valid("bot11of", q) and q["fp_gate"] and q["exit_style"] == "scalper"
        assert not {"tp1_pct", "tp2_pct", "tp1_frac"} & set(ch)


def test_apply_to_paper_agent_turns_orderflow_on():
    m = labpresets.map_lab_trader("bot11of", labsim.default_params("bot11of"))
    assert m["of_gate"] is True and m["of_exit"] is True and m["tp1"] == 30 and m["sl"] == 14
    assert m["min_holders"] == 50 and m["max_top10"] == 35 and m["min_buy_ratio"] == 74
