"""💬 A BUY vote in the desk chat puts the coin on the Agent's 🔔 BUY NOW list; it never buys by itself. Paper only, no network."""
import asyncio
import os
import sys
import time

import pytest

os.environ.setdefault("DESK_SKIP_DOTENV", "1")
sys.path.insert(0, os.path.dirname(__file__))

from app import deskroom, orderflow, rugrisk  # noqa: E402
from app.agent import PRESETS  # noqa: E402
from app.chat import DeskChat  # noqa: E402
from test_mirror_arena import setup, tok  # noqa: E402

M = "ChatMint1111111111111111111111111111111pump"


class Desk:
    def __init__(self, monkeypatch, **cfg):
        self.st, self.f, self.eng, _ = setup()
        self.f.tokens[M] = dict(tok(M), created_ms=(time.time() - 600) * 1000)
        self.eng.save_cfg(1, {"budget_sol": 1.0, "max_open": 3, "rug_filter": False, "preset": "balanced", **cfg})
        self.eng.save_cfg(1, {"min_score": 0, **cfg})
        self.eng.set_running(1, True)
        self.chat = DeskChat(self.st, self.f, self.eng)
        self.call, self.level, self.info = "wait", "ok", {"mint_auth": False, "rugcheck": "ok"}

        async def fp(mint, tf, bars):
            return {"bars": [1]}

        async def inspect(mint, t=None, client=None, max_age=None):
            return self.info
        self.eng.orderflow_fp, self.eng.rugs.inspect = fp, inspect
        monkeypatch.setattr(orderflow, "now_call", lambda *a, **k: {"action": self.call, "why": "aggressive buying"})
        monkeypatch.setattr(rugrisk, "assess_tok", lambda *a, **k: {"level": self.level, "score": 0, "reasons": [], "signals": [], "not_checked": []})

    def vote(self, buy=True, mint=M):
        tail = "looks safe to buy on the rug filter data. " + deskroom.BUY_TAIL if buy else "not convinced. SKIP."
        return self.chat._vote(1, mint, self.f.tokens.get(mint) or {}, [("ori", "Vote: " + tail)])

    def tick(self, call=None):
        self.call = call or self.call
        for e in self.eng._bn.get(1, {}).values():
            e["last"] = 0
        asyncio.run(self.eng._buynow(1, self.eng.cfg(1)[0], time.time()))
        return self.st.position(1, M)

    def why(self):
        return self.eng.buynow_view(1)[0]["why"]


@pytest.fixture
def desk(monkeypatch):
    return lambda **cfg: Desk(monkeypatch, **cfg)


def test_buy_vote_only_watches_and_order_flow_decides(desk):
    d = desk()
    out = d.vote()
    assert len(out) == 1 and "now watches" in out[0]["text"] and d.eng.buynow_view(1)[0]["chat"] is True
    assert d.st.position(1, M) is None and d.tick("wait") is None and d.tick("sell") is None
    p = d.tick("buy")
    assert p and p["cost_sol"] == pytest.approx(d.eng.cfg(1)[0]["size"], abs=.02) and d.eng.buynow_view(1) == []
    assert any("Chat said BUY, then" in x["msg"] for x in d.eng.logs(1))
    with d.st.lock:
        d.st.db.execute("DELETE FROM positions")
        d.st.db.commit()
    assert d.vote() == []                                         # bought in the last day: not again


def test_the_presets_filters_come_first(desk):
    d = desk(mc_min=500000)
    assert d.vote() == [] and d.eng.buynow_view(1) == [] and any("filters say no: MC" in x["msg"] for x in d.eng.logs(1))
    said = d.chat._vote(1, M, d.f.tokens[M], [("ori", deskroom.BUY_TAIL)], asked=True)
    assert "filters say no" in said[0]["text"]                    # asked in the chat: the answer says why
    d = desk()
    d.vote()
    d.f.tokens[M]["liq_usd"] = 100                                # fails them later: waits, even on BUY NOW
    assert d.tick("buy") is None and "filters: liquidity" in d.why()
    d.f.tokens[M]["liq_usd"] = 30000
    assert d.tick("buy")


def test_guide_preset_waits_for_its_safety_data(desk):
    d = desk()
    d.eng.save_cfg(1, {"preset": "gmgn"})
    fetched = []

    async def fetch(mint, cfg=None, early_s=60):
        fetched.append(mint)
    d.eng.guide_fetch = fetch
    assert d.eng.chat_filters(1, M)[0] == "wait" and d.vote()
    assert d.tick("buy") is None and "filters" in d.why()


def test_works_while_copy_buys_is_on(desk):
    d = desk(mirror_arena=True, mirror_slots=[11])
    d.vote()
    d.call = "buy"
    asyncio.run(d.eng.tick_user(1))
    assert d.st.position(1, M) and d.eng._src_of(1, M) == "buynow", d.eng.logs(1)


def test_switch_off_means_opinion_only(desk):
    d = desk(chat_watch=False)
    assert d.vote() == [] and d.eng.buynow_view(1) == []
    d = desk()
    d.vote()
    d.eng.buynow_watch(1, "Own", True)
    d.eng.save_cfg(1, {"chat_watch": False})
    assert [x["mint"] for x in d.eng.buynow_view(1)] == ["Own"]   # the owner's own watch stays


def test_switch_survives_a_preset_change_and_is_on_by_default(desk):
    d = desk()
    assert d.eng.cfg(1)[0]["chat_watch"] is True
    d.eng.save_cfg(1, {"chat_watch": False})
    for p in PRESETS:
        assert d.eng.save_cfg(1, {"preset": p})["chat_watch"] is False


def test_stopped_agent_does_not_watch(desk):
    d = desk()
    d.eng.set_running(1, False)
    assert d.vote() == [] and d.eng.running_uids() == []


def test_a_later_skip_takes_the_chat_coin_off_but_not_the_owners(desk):
    d = desk()
    d.vote()
    d.vote(False)
    assert d.eng.buynow_view(1) == []
    d.vote()
    d.eng.buynow_watch(1, M, True)                                # the owner taps 🔔 on it too
    d.vote(False)
    assert [x["mint"] for x in d.eng.buynow_view(1)] == [M]


@pytest.mark.parametrize("case,text", [("risky", "not clean"), ("rug", "red"), ("filter", "mint authority"), ("silent", "did not answer"),
                                       ("budget", "budget"), ("paused", "paused")])
def test_what_blocks_the_buy(desk, case, text):
    d = desk(**({"budget_sol": 0.01} if case == "budget" else {}))
    d.vote()
    if case in ("risky", "rug"):
        d.level = case
    if case == "filter":
        d.info = {"mint_auth": True}
    if case == "silent":
        d.info = {"mint_auth": None, "rugcheck": None}
    if case == "paused":
        with d.st.lock:
            d.st.db.execute("UPDATE agent_cfg SET paused_at=? WHERE user_id=1", (time.time(),))
            d.st.db.commit()
    assert d.tick("buy") is None and text in d.why(), d.why()


def test_at_most_five_and_each_keeps_its_ten_minutes(desk):
    d = desk()
    d.eng.chat_filters = lambda *a: ("ok", "")
    for i in range(6):
        d.eng.chat_vote(1, f"C{i}", True)
    assert [x["mint"] for x in d.eng.buynow_view(1)] == [f"C{i}" for i in range(5)]
    d.eng._bn[1]["C0"]["added"] -= d.eng.CHAT_KEEP_S + 1
    assert d.eng.chat_vote(1, "C6", True) and "C0" not in d.eng._bn[1] and len(d.eng._bn[1]) == 5


def test_automatic_and_asked_votes_both_reach_the_agent(desk, monkeypatch):
    d = desk()
    monkeypatch.setattr("app.chat.signal_thread", lambda t, k, n, flow=None: [("ori", deskroom.BUY_TAIL)])
    monkeypatch.setattr("app.chat.signal_kinds", lambda *a: ["whale"])
    monkeypatch.setattr("app.chat.noteworthy", lambda k: True)
    for m in [m for m in d.f.tokens if m != M]:
        d.f.tokens.pop(m)
    d.chat._auto_tape = lambda t: asyncio.sleep(0)              # swaps not read: no Flow vote
    asyncio.run(d.chat._tick_feed())
    assert [x["mint"] for x in d.eng.buynow_view(1)] == [M]
    d.eng.buynow_watch(1, M, False)
    monkeypatch.setattr(deskroom, "signal_thread", lambda *a, **k: [("ori", deskroom.BUY_TAIL)])

    async def tape(*a):
        return "Tape: WAIT.", False
    d.chat._tape = tape
    out = asyncio.run(d.chat.ask(1, f"should we buy ${d.f.tokens[M]['symbol']}?"))
    assert [x["mint"] for x in d.eng.buynow_view(1)] == [M] and "now watches" in out[-1]["text"]


def test_real_debate_ends_with_a_vote_the_agent_can_read():
    now = time.time()
    t = {"mint": M, "symbol": "ABC", "whale_sol": 8.0, "created_ms": (now - 300) * 1000, "dev_pct": 0.0, "top10": 15, "liq_usd": 30000, "holders": 400}
    lines = deskroom.signal_thread(t, ["new", "whale"], now)
    assert deskroom.says_buy(lines) == ("BUY (paper" in lines[-1][1]) and not deskroom.says_buy([])
    assert not deskroom.says_buy(deskroom.signal_thread({**t, "dev_sold": True, "top10": 90}, ["new", "whale"], now))
