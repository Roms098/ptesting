"""📊 Copy buys for the Lab's Orderflow bots: the Agent copies a champion's buys and sells (paper). No network."""
import asyncio
import os
import random
import sqlite3
import tempfile
import time

from app import agent, labsim
from app.agent import sanitize
from tests.test_mirror_arena import MINT, setup, tok


class FakeLab:
    def __init__(self):
        self.events, self.event_seq = [], 0

    def add(self, kind, trader, mint=MINT, reason=None, ts=None):
        self.event_seq += 1
        self.events.append({"seq": self.event_seq, "kind": kind, "trader": trader, "mint": mint, "symbol": "MIR",
                            "ts": ts or time.time(), "reason": reason})

    def events_since(self, seq):
        return [e for e in self.events if e["seq"] > seq]


def mk(monkeypatch):
    async def ok(self, mint, tok):
        return None
    monkeypatch.setattr(agent.AgentEngine, "_mirror_gate", ok)
    st, f, eng, _ = setup()
    lab = FakeLab()
    eng.lab_source = lambda: lab
    eng.save_cfg(1, {"mirror_lab": ["of1h"]})
    f.tokens[MINT] = tok(MINT)
    return st, eng, lab


def go(eng, **over):
    cfg, _ = eng.cfg(1)
    asyncio.run(eng._mirror_lab(1, dict(cfg, max_open=5, budget_sol=5.0, **over)))


def test_setting_keeps_only_orderflow_bots():
    assert sanitize({})["mirror_lab"] == []
    assert sanitize({"mirror_lab": ["of1h", "x", "of1m", "of1h"]})["mirror_lab"] == ["of1m", "of1h"]


def test_copies_buy_and_sell_of_the_chosen_bot_only(monkeypatch):
    st, eng, lab = mk(monkeypatch)
    lab.add("buy", "of1h")                          # before the first look: never replayed
    go(eng)
    assert st.position(1, MINT) is None
    lab.add("buy", "of1m")                          # a bot we don't copy
    go(eng)
    assert st.position(1, MINT) is None
    lab.add("buy", "of1h")
    go(eng)
    assert st.position(1, MINT) is not None
    assert any("Copied Lab Orderflow 1h: bought" in l["msg"] for l in eng.logs(1))
    lab.add("sell", "of1m", reason="tp")            # another bot's sell does not close ours
    go(eng)
    assert st.position(1, MINT) is not None
    lab.add("sell", "of1h", reason="of-sell")
    go(eng)
    assert st.position(1, MINT) is None


def test_old_buy_is_not_chased(monkeypatch):
    st, eng, lab = mk(monkeypatch)
    go(eng)
    lab.add("buy", "of1h", ts=time.time() - 600)
    go(eng)
    assert st.position(1, MINT) is None


def test_lab_engine_records_champion_trades_only():
    now = time.time()
    eng = labsim.Engine(labsim.Store(sqlite3.connect(os.path.join(tempfile.mkdtemp(), "lab.db"))), random.Random(1))
    v = eng.champion("of1m")
    c = labsim.make_candidate({"mint": MINT, "symbol": "MIR", "price_usd": 0.0001, "mc_usd": 40000, "liq_usd": 20000,
                               "source": "live", "created_ms": (now - 600) * 1000, "vol_m5": 9000, "buys_m5": 90,
                               "sells_m5": 20, "chg_m5": 12, "of_now": "buy", "of_ts": now}, now)
    eng._buy(v, c, now)
    eng._buy(eng.champion("scalper"), c, now)       # every Lab champion can be copied now
    assert [(e["kind"], e["trader"]) for e in eng.events_since(0)] == [("buy", "of1m"), ("buy", "scalper")]
    pos = v.positions[MINT]
    eng._sell(v, pos, 1.0, 0.00013, 52000, now + 60, "tp")
    assert [(e["kind"], e["reason"]) for e in eng.events_since(2)] == [("sell", "tp")]



def test_arena_rug_and_other_lab_traders_feed_copy_buys():
    """🏁🛡 Arena #1 + rug (seeded Quality variant, champion or challenger) -> "arenarug"; any Lab champion -> its trader."""
    from types import SimpleNamespace as NS
    eng = NS(events=[], event_seq=0)
    emit = lambda v: labsim.Engine._copy_event(eng, v, "buy", "MintA", "AAA", 1.0, "x")
    emit(NS(trader="quality", seeded=True, role="challenger"))
    emit(NS(trader="heaters", seeded=False, role="champion"))
    emit(NS(trader="quality", seeded=False, role="challenger"))      # plain challenger: not copied
    assert [e["trader"] for e in eng.events] == ["arenarug", "heaters"]
    assert sanitize({"mirror_lab": ["arenarug", "early", "bad"]})["mirror_lab"] == ["arenarug", "early"]
