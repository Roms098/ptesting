"""Mirror mode: the paper Agent copies the Lab arena's pinned bot (#11) buys and sells. Everything is local, no network."""
import asyncio
import os
import sqlite3
import tempfile
import time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""

from app import labarena, labsim
from app.agent import AgentEngine, sanitize
from app.store import Store

MINT = "MirrorMint1111111111111111111111111111pump"


class Feed:
    def __init__(self):
        self.tokens, self.lists, self.sol_usd, self.status, self.quote_cache = {}, {"new": [], "stretch": [], "migrated": []}, 150.0, {}, {}

    async def prices(self, mints):
        return {}

    async def quote(self, mint, max_age=5.0):
        return self.tokens.get(mint)


def tok(mint, sym="MIRR"):
    return {"mint": mint, "symbol": sym, "source": "pump", "price_sol": 0.0000004, "price_usd": 0.00006, "price_ts": time.time(),
            "liq_usd": 30000, "mc_usd": 60000, "buys_m5": 40, "sells_m5": 20, "vol_m5": 3000, "chg_m5": 5}


def setup():
    st = Store(os.path.join(tempfile.mkdtemp(), "t.db"))
    st.user(1)
    f = Feed()
    eng = AgentEngine(st, f)
    arena = labarena.Arena(labsim.Store(sqlite3.connect(os.path.join(tempfile.mkdtemp(), "lab.db"))))
    eng.mirror_source = lambda: arena
    return st, f, eng, arena


def event(arena, kind, mint=MINT, age=0, **kw):
    arena.event_seq += 1
    arena.events.append({"seq": arena.event_seq, "kind": kind, "mint": mint, "symbol": "MIRR", "ts": time.time() - age, **kw})


def run(eng):
    cfg, _ = eng.cfg(1)
    asyncio.run(eng._mirror(1, cfg))


def test_mirror_flag_is_a_saved_bool_setting():
    assert sanitize({"mirror_arena": 1})["mirror_arena"] is True
    assert sanitize({})["mirror_arena"] is False


def test_mirror_copies_buy_then_sell_and_ignores_old_history():
    st, f, eng, arena = setup()
    f.tokens[MINT] = tok(MINT)
    event(arena, "buy")                       # happened before mirroring started: must not be replayed
    run(eng)                                  # first look only sets the cursor
    assert st.position(1, MINT) is None
    event(arena, "buy", mc=60000)
    run(eng)
    assert st.position(1, MINT) is not None and eng._src_of(1, MINT) == "mirror"
    event(arena, "sell", reason="tp", pnl=0.02)
    run(eng)
    assert st.position(1, MINT) is None


def test_mirror_skips_stale_buys_and_sells_only_its_own_positions():
    st, f, eng, arena = setup()
    f.tokens[MINT] = tok(MINT)
    run(eng)
    event(arena, "buy", age=300)              # too late to chase
    run(eng)
    assert st.position(1, MINT) is None
    asyncio.run(eng.grok_buy(1, MINT, "manual"))        # a position the mirror does not own
    event(arena, "sell", reason="sl", pnl=-0.01)
    run(eng)
    assert st.position(1, MINT) is not None


def test_arena_emits_events_only_for_the_pinned_bot():
    a = labarena.Arena(labsim.Store(sqlite3.connect(os.path.join(tempfile.mkdtemp(), "lab.db"))))
    now = time.time()
    c = {"mint": "m1", "symbol": "M1", "price": 0.0001, "mc": 30000}
    a._buy(a.bots[5], c, now)
    assert a.events == []
    a._buy(a.bots[labarena.PINNED_SLOT], c, now)
    assert [e["kind"] for e in a.events] == ["buy"] and a.events_since(0)[0]["mint"] == "m1"
    pos = a.bots[labarena.PINNED_SLOT].positions["m1"]
    a._sell(a.bots[labarena.PINNED_SLOT], pos, 0.00013, 40000, now + 60, "tp")
    assert [e["kind"] for e in a.events] == ["buy", "sell"] and a.events[-1]["reason"] == "tp"
    assert a.events_since(a.events[0]["seq"])[0]["kind"] == "sell"


def test_mirror_slot_setting_is_clamped_and_defaults_to_11():
    assert sanitize({})["mirror_slot"] == 11
    assert sanitize({"mirror_slot": 3})["mirror_slot"] == 3
    assert sanitize({"mirror_slot": 99})["mirror_slot"] == 16 and sanitize({"mirror_slot": 0})["mirror_slot"] == 1


def test_arena_emits_events_for_the_top_5_pins_with_their_slot():
    a = labarena.Arena(labsim.Store(sqlite3.connect(os.path.join(tempfile.mkdtemp(), "lab.db"))))
    assert len(a.pins) == labarena.EXTRA_PINS
    c = {"mint": "m1", "symbol": "M1", "price": 0.0001, "mc": 30000}
    a._buy(a.bots[a.pins[0]], c, time.time())
    assert [e["slot"] for e in a.events] == [a.pins[0]]
    assert a.events_since(0) == [] and len(a.events_since(0, a.pins[0])) == 1       # default slot is still bot #11 only
    view = a.view()
    assert [p["slot"] for p in view["pins"]] == a.pins and all(r["win_rate"] is None or r["trades"] for r in view["leaderboard"])


def test_agent_copies_buys_of_a_chosen_top5_bot_and_ignores_the_others():
    st, f, eng, arena = setup()
    pin = arena.pins[1]
    f.tokens[MINT] = tok(MINT)
    cfg, _ = eng.cfg(1)
    cfg = dict(cfg, mirror_arena=True, mirror_slot=pin)
    asyncio.run(eng._mirror(1, cfg))                          # first look: cursor only
    event(arena, "buy", slot=labarena.PINNED_SLOT)            # bot #11 trades: not the chosen bot -> ignored
    asyncio.run(eng._mirror(1, cfg))
    assert st.position(1, MINT) is None
    event(arena, "buy", slot=pin)
    asyncio.run(eng._mirror(1, cfg))
    assert st.position(1, MINT) is not None and eng._src_of(1, MINT) == "mirror"
    event(arena, "sell", slot=pin, reason="tp", pnl=0.01)
    asyncio.run(eng._mirror(1, cfg))
    assert st.position(1, MINT) is None


def test_switching_the_copied_bot_never_replays_its_old_trades():
    st, f, eng, arena = setup()
    pin = arena.pins[0]
    f.tokens[MINT] = tok(MINT)
    cfg, _ = eng.cfg(1)
    asyncio.run(eng._mirror(1, dict(cfg, mirror_slot=labarena.PINNED_SLOT)))
    event(arena, "buy", slot=pin)                             # the other bot bought before we switched to it
    asyncio.run(eng._mirror(1, dict(cfg, mirror_slot=pin)))   # switch: cursor restarts from now
    assert st.position(1, MINT) is None
