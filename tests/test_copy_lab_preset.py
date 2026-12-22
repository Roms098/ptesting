"""🪞 Copy Lab preset: only the Lab bots with Copy buys on; every other setting is ignored (paper). No network."""
import asyncio
import json
import time

from app import agent, labarena
from app.agent import default_cfg
from tests.test_mirror_arena import MINT, event, setup, tok
from tests.test_mirror_lab import FakeLab

SLOT = labarena.PINNED_SLOT


def desk(**cfg):
    st, f, eng, arena = setup()
    f.tokens[MINT] = tok(MINT)
    eng.save_cfg(1, {"mirror_arena": True, "mirror_slot": SLOT, "mirror_slots": [SLOT]})
    eng.save_cfg(1, {"preset": "copylab"})
    if cfg:
        eng.save_cfg(1, cfg)
    eng.set_running(1, True)
    tick(eng)
    return st, f, eng, arena


def tick(eng):
    for t in eng.feed.tokens.values():
        t["price_ts"] = time.time()
    eng.feed.quote_cache.clear()
    asyncio.run(eng.tick_user(1))


def bot_buys(arena, mint=MINT, slot=SLOT):
    arena.bots[slot].positions[mint] = {"mint": mint}
    event(arena, "buy", mint=mint, slot=slot)


def bot_sells(arena, mint=MINT, slot=SLOT, tell=True):
    arena.bots[slot].positions.pop(mint, None)
    if tell:
        event(arena, "sell", mint=mint, slot=slot, reason="tp")


def msgs(eng):
    return " | ".join(x["msg"] for x in eng.logs(1))


def test_choosing_it_keeps_the_lab_bots_and_leaving_it_brings_the_rules_back():
    st, f, eng, arena = desk()
    c = eng.cfg(1)[0]
    assert c["mirror_only"] and c["mirror_slots"] == [SLOT] and c["budget_sol"] == 1.0
    assert eng.save_cfg(1, {"preset": "orderflow"})["mirror_only"] is False
    assert [p for p in agent.PRESETS if default_cfg(p)["mirror_only"]] == ["copylab"]


def test_nothing_but_the_bot_decides_the_buy(monkeypatch):
    async def no(self, mint, tok):
        raise AssertionError("the copy gate must not run")
    monkeypatch.setattr(agent.AgentEngine, "_mirror_gate", no)
    monkeypatch.setattr(agent.AgentEngine, "rugged_mints", lambda self: {MINT})
    monkeypatch.setattr(agent.AgentEngine, "_rug_exit_age", lambda self, *a, **k: 60.0)
    monkeypatch.setattr(agent.AgentEngine, "loss_streak", lambda self, uid: 99)
    monkeypatch.setattr(agent.AgentEngine, "day_pnl", lambda self, uid: -5.0)
    st, f, eng, arena = desk(skill_check=True, mirror_gate=True, copy_check=True)
    f.tokens[MINT].update(chg_m5=900, liq_usd=4000, sell_tax_pct=50, mint_auth=True)       # every check would say no
    eng.skill_gate = type("G", (), {"ask": lambda self, *a: {"no": "bad coin", "note": ""}})()
    bot_buys(arena)
    tick(eng)
    p = st.position(1, MINT)
    assert p and abs(p["cost_sol"] - 0.1) < 0.02, msgs(eng)          # full size, not the split or the careful half
    assert eng.cfg(1)[1] is True                                     # the day loss limit did not stop the Agent


def test_no_stop_loss_or_guard_and_it_sells_with_the_bot(monkeypatch):
    st, f, eng, arena = desk(guard_all=True)
    bot_buys(arena)
    tick(eng)
    monkeypatch.setattr(agent.AgentEngine, "_post_guard", lambda self, *a, **k: "dump")
    monkeypatch.setattr(agent.AgentEngine, "_slow_rug", lambda self, *a, **k: "slow")
    monkeypatch.setattr(agent.rugrisk, "early_exit", lambda *a, **k: ("dev", "sold"))
    for x in (0.3, 5):                                               # far under the stop loss, then far over the take profit
        f.tokens[MINT].update(price_usd=0.00006 * x, price_sol=0.0000004 * x)
        tick(eng)
        assert st.position(1, MINT), msgs(eng)
    assert eng.chat_held(1, time.time() + 900) == [] and "exactly" in eng.chat_add_block(1, MINT)
    bot_sells(arena)                                                 # strong and in profit: still sold, never "kept"
    tick(eng)
    assert st.position(1, MINT) is None and "Mirrored bot #11 sell" in msgs(eng)


def test_a_missed_sell_is_caught_even_after_a_restart_or_stop(monkeypatch):
    st, f, eng, arena = desk()
    bot_buys(arena)
    tick(eng)
    eng2 = agent.AgentEngine(st, f)                                  # restart: nothing remembered in memory
    eng2.mirror_source = lambda: arena
    eng2.set_running(1, False)
    tick(eng2)
    assert st.position(1, MINT)
    bot_sells(arena, tell=False)
    tick(eng2)
    assert st.position(1, MINT)                                      # its own sell message gets 15 s to arrive first
    monkeypatch.setattr(agent.AgentEngine, "BOT_GONE_S", 0)
    tick(eng2)
    assert st.position(1, MINT) is None and "no longer holds it" in msgs(eng2)


def test_lab_off_waits_then_sells(monkeypatch):
    st, f, eng, arena = desk()
    bot_buys(arena)
    tick(eng)
    eng.mirror_source = lambda: None
    tick(eng)
    assert st.position(1, MINT)
    monkeypatch.setattr(agent.AgentEngine, "NO_LAB_S", 0)
    tick(eng)
    assert st.position(1, MINT) is None


def test_no_bot_on_means_no_trades_and_it_says_so(monkeypatch):
    st, f, eng, arena = desk(mirror_arena=False)
    monkeypatch.setattr(agent.AgentEngine, "candidates", lambda self, *a, **k: 1 / 0)      # its own scan never runs
    bot_buys(arena)
    tick(eng)
    tick(eng)
    assert st.position(1, MINT) is None and msgs(eng).count("no Lab bot has Copy buys on") == 1


def test_only_the_budget_limits_how_many_coins():
    st, f, eng, arena = desk(budget_sol=0.45, max_open=1)
    ms = [f"Many{i}".ljust(40, "1") + "pump" for i in range(6)]
    for m in ms:
        f.tokens[m] = tok(m)
        bot_buys(arena, m)
    tick(eng)
    assert sum(1 for m in ms if st.position(1, m)) >= 4 and "budget or balance too low" in msgs(eng)


def test_lab_traders_and_older_positions():
    st, f, eng, arena = desk(mirror_arena=False, mirror_lab=["of1h"])
    lab = FakeLab()
    lab.copy_holds = lambda t, m: True
    eng.lab_source = lambda: lab
    tick(eng)
    lab.add("buy", "of1h")
    tick(eng)
    a = eng._apos(1)[MINT]
    assert eng._follows(a) == "of1h" and eng._follows({"snap": json.dumps({"sl": 5})}) is None and eng._follows(None) is None
    lab.add("sell", "of1h", reason="tp")
    tick(eng)
    assert st.position(1, MINT) is None


def test_lab_engine_knows_what_each_bot_holds():
    import random
    import sqlite3
    from app import labsim
    e = labsim.Engine(labsim.Store(sqlite3.connect(":memory:")), rng=random.Random(1))
    v = e.champion("of1h")
    v.positions["X"] = {"mint": "X", "role": "champion"}
    assert e.copy_holds("of1h", "X") and not e.copy_holds("of1m", "X") and not e.copy_holds("of1h", "Y")
    v.positions["X"]["role"] = "challenger"
    assert not e.copy_holds("of1h", "X")
