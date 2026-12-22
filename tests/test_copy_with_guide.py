"""Copy buys (Lab bots) and the 📘 GMGN Guide preset working together. Paper only, no network."""
import asyncio
import json
import os
import sys
import time

import pytest

sys.path.insert(0, os.path.dirname(__file__))
from app import agent  # noqa: E402
from app.agent import default_cfg  # noqa: E402
from test_guide import MINT, SOL, coin, desk  # noqa: E402

COPIED = "CopiedMint11111111111111111111111111111pump"


class Lab:
    def __init__(self):
        self.events, self.event_seq = [], 0

    def add(self, kind, mint=COPIED):
        self.event_seq += 1
        self.events.append({"seq": self.event_seq, "kind": kind, "trader": "scalper", "mint": mint, "symbol": "COP", "ts": time.time(), "reason": "tp"})

    def events_since(self, seq):
        return [e for e in self.events if e["seq"] > seq]


@pytest.fixture
def both(monkeypatch):
    async def ok(self, mint, tok):
        return None
    monkeypatch.setattr(agent.AgentEngine, "_mirror_gate", ok)

    def make(preset="gmgn", **cfg):
        d = desk(preset="balanced")
        d.lab = Lab()
        d.eng.lab_source = lambda: d.lab
        d.eng.save_cfg(d.uid, {"mirror_lab": ["scalper"]})
        d.eng.save_cfg(d.uid, {"preset": preset})
        d.eng.save_cfg(d.uid, {"verify_entry": False, **cfg})
        add(d, COPIED)
        return d
    return make


def add(d, mint, **kw):
    d.feed.tokens[mint] = {**coin(**kw), "mint": mint, "symbol": mint[:4], "price_sol": 1e-4 / SOL, "price_ts": time.time(), "source": "x"}


def mints(d):
    return {p["mint"] for p in d.held()}


def test_picking_a_preset_keeps_copy_buys():
    d = desk(preset="balanced")
    d.eng.save_cfg(d.uid, {"mirror_arena": True, "mirror_slots": [3, 11], "mirror_lab": ["scalper"], "copy_split": 1})
    for p in ("gmgn", "aggressive", "gmgn"):
        c = d.eng.save_cfg(d.uid, {"preset": p})
        assert c["preset"] == p and c["mirror_arena"] and c["mirror_slots"] == [3, 11] and c["mirror_lab"] == ["scalper"] and c["copy_split"] == 1
        assert {k: v for k, v in c.items() if k not in agent.COPY_KEYS} == {k: v for k, v in default_cfg(p).items() if k not in agent.COPY_KEYS}
    assert any("Copy buys stays on" in m for m in d.reasons())


def test_copy_to_agent_from_the_lab_still_replaces_everything():
    d = desk(preset="balanced")
    d.eng.save_cfg(d.uid, {"mirror_arena": True, "mirror_lab": ["scalper"]})
    c = d.eng.save_cfg(d.uid, {"preset": "orderflow", "tp1": 30})
    assert not c["mirror_arena"] and c["mirror_lab"] == []


def test_agent_copies_and_finds_its_own_coins(both):
    d = both()
    d.tick()                                                       # first look at the Lab, and its own coin already
    assert mints(d) == {MINT}
    d.lab.add("buy")
    d.tick()
    assert mints(d) == {MINT, COPIED}
    d.lab.add("sell")
    d.lab.add("sell", MINT)                                        # the Agent's own coin is not the bot's to sell
    d.tick()
    assert mints(d) == {MINT}


def test_other_presets_only_copy(both):
    d = both("balanced", rug_filter=False, min_score=0)
    d.tick()
    d.lab.add("buy")
    d.tick()
    assert mints(d) == {COPIED}


def test_shared_limit_and_the_guides_own_limit(both):
    d = both(max_open=1, cooldown_s=0)                             # 1 of its own, 2 in all
    d.tick()
    other = "OtherMint111111111111111111111111111111pump"
    add(d, other)
    d.feed.lists["trending"].append(other)
    d.tick()
    assert mints(d) == {MINT}                                      # its own limit
    d.lab.add("buy")
    d.tick()
    assert mints(d) == {MINT, COPIED}
    d.lab.add("buy", other)
    d.tick()
    assert mints(d) == {MINT, COPIED} and any("max open positions (2)" in m for m in d.reasons())


def test_copies_can_fill_every_slot_first(both):
    d = both(max_open=1)
    d.feed.lists["trending"] = []
    d.tick()
    d.lab.add("buy")
    d.lab.add("buy", MINT)
    d.tick()
    assert mints(d) == {MINT, COPIED}
    other = "OtherMint111111111111111111111111111111pump"
    add(d, other)
    d.feed.lists["trending"] = [other]
    d.tick()
    assert other not in mints(d)


def test_copied_coin_has_no_five_minute_exit(both):
    d = both()
    d.eng.save_cfg(d.uid, {"tp_ladder": [[20, 25]]})
    d.tick()
    d.lab.add("buy")
    d.tick()
    snaps = {m: json.loads(a["snap"]) for m, a in d.eng._apos(d.uid).items()}
    assert (snaps[COPIED]["bleed_pct"], snaps[COPIED]["copy_sell"], snaps[COPIED]["tp_ladder"]) == (0, False, [[20.0, 25.0]])
    assert (snaps[MINT]["bleed_pct"], snaps[MINT]["copy_sell"], snaps[MINT]["tp_ladder"]) == (15, True, [])


def test_loss_pause_stops_both(both):
    d = both()
    with d.store.lock:
        d.store.db.execute("UPDATE agent_cfg SET paused_at=? WHERE user_id=?", (time.time(), d.uid))
        d.store.db.commit()
    d.tick()
    d.lab.add("buy")
    d.tick()
    assert not d.held()
