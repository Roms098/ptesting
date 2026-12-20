"""Copy buys for several top-5 Lab bots at once (paper). Local only, no network."""
import asyncio
import os
import sys
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
sys.path.insert(0, os.path.dirname(__file__))

from app import labarena
from app.agent import AgentEngine, sanitize
from test_mirror_arena import event, setup, tok

M1 = "MirrorMintAAAA1111111111111111111111111pump"
M2 = "MirrorMintBBBB2222222222222222222222222pump"
M3 = "MirrorMintCCCC3333333333333333333333333pump"


def go(eng, cfg):
    asyncio.run(eng._mirror(1, cfg))


def test_mirror_slots_setting_is_cleaned_and_capped_at_five():
    assert sanitize({})["mirror_slots"] == []
    assert sanitize({"mirror_slots": [11, "3", 3, 0, 99, "x", 5]})["mirror_slots"] == [11, 3, 5]
    assert sanitize({"mirror_slots": [1, 2, 3, 4, 5, 6, 7]})["mirror_slots"] == [1, 2, 3, 4, 5]
    assert sanitize({"mirror_slots": "11"})["mirror_slots"] == []


def test_empty_list_falls_back_to_the_single_mirror_slot():
    assert AgentEngine._mirror_slots({"mirror_slots": [], "mirror_slot": 4}) == [4]
    assert AgentEngine._mirror_slots({"mirror_slot": 7}) == [7]
    assert AgentEngine._mirror_slots({"mirror_slots": [5, 2, 5]}) == [2, 5]


def test_copies_buys_of_several_bots_and_each_bots_sell_closes_only_its_own_coin():
    st, f, eng, arena = setup()
    a, b = arena.pins[0], arena.pins[1]
    for m in (M1, M2, M3):
        f.tokens[m] = tok(m)
    cfg, _ = eng.cfg(1)
    cfg = dict(cfg, mirror_arena=True, mirror_slot=a, mirror_slots=[a, b], max_open=5, budget_sol=5.0)
    go(eng, cfg)                                              # first look: cursor only
    event(arena, "buy", mint=M1, slot=a)
    event(arena, "buy", mint=M2, slot=b)
    event(arena, "buy", mint=M3, slot=labarena.PINNED_SLOT)   # a bot we are NOT copying: ignored
    go(eng, cfg)
    assert st.position(1, M1) and st.position(1, M2) and st.position(1, M3) is None
    event(arena, "sell", mint=M1, slot=b, reason="tp")        # the OTHER bot sells M1: we copied M1 from bot a -> keep
    go(eng, cfg)
    assert st.position(1, M1) is not None
    event(arena, "sell", mint=M1, slot=a, reason="tp")
    go(eng, cfg)
    assert st.position(1, M1) is None and st.position(1, M2) is not None
    event(arena, "sell", mint=M2, slot=b, reason="sl")
    go(eng, cfg)
    assert st.position(1, M2) is None


def test_adding_another_bot_to_the_list_never_replays_its_old_trades():
    st, f, eng, arena = setup()
    a, b = arena.pins[0], arena.pins[1]
    f.tokens[M1] = tok(M1)
    cfg, _ = eng.cfg(1)
    cfg = dict(cfg, mirror_arena=True, mirror_slot=a, mirror_slots=[a], max_open=5, budget_sol=5.0)
    go(eng, cfg)
    event(arena, "buy", mint=M1, slot=b)                      # bot b bought before we started copying it
    go(eng, dict(cfg, mirror_slots=[a, b]))                   # b added: cursor restarts from now
    assert st.position(1, M1) is None
    event(arena, "buy", mint=M1, slot=b)
    go(eng, dict(cfg, mirror_slots=[a, b]))
    assert st.position(1, M1) is not None
