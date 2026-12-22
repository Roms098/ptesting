"""🧠 Agent Skills check: off by default, can only say no, never holds up the Agent, unknown is never a pass. Paper only, no network."""
import asyncio
import time

import pytest

from app import skillgate as sg, skills, walletcheck
from app.rugfilter import RugFilter
from app.agent import PRESETS, SkillWait, default_cfg
from test_chat_watch import M, desk  # noqa: F401  (fixture)
from test_mirror_arena import MINT, event, setup, tok

W1, W2 = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"


def answer(score=75, weak=False, cap=None, **states):
    rows = [{"id": i, "state": states.get(i, "ok"), "text": f"{i} text."} for i, *_ in skills.SKILLS]
    return {"state": "ok", "rows": rows, "dd": {"score": score, "weak": weak, "cap": cap, "lost": [{"pts": 9, "why": "dried up"}]}}


class Gate:
    def __init__(self, r=None):
        self.r = r

    def ask(self, uid, mint):
        return self.r


OK, NO = {"no": None, "note": "due diligence 75/100", "read": True}, {"no": "Dev Score: dumps.", "note": "", "read": True}


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    async def inspect(self, mint, t=None, client=None, max_age=None):
        return {"mint_auth": False, "freeze_auth": False, "rugcheck": "ok"}
    monkeypatch.setattr(RugFilter, "inspect", inspect)


def test_judge():
    assert sg.judge(answer())["no"] is None
    assert "31/100, dried up" in sg.judge(answer(31))["no"] and "Dev Score" in sg.judge(answer(devscore="bad"))["no"]
    assert "pool text" in sg.judge(answer(pool="bad"))["no"] and "real or copy" in sg.judge(answer(copy="bad"))["no"]
    assert sg.judge(answer(59, safety="bad"))["no"] is None                               # a yellow coin stays the owner's half-size choice
    assert sg.judge(answer(0, weak=True))["no"] is None and "too little" in sg.judge(answer(0, weak=True))["note"]      # nothing read is not a no
    assert "says RUG" in sg.judge(answer(39, weak=True, cap="the desk's rug check says RUG"))["no"]
    n = sg.judge(answer(devscore="unknown", safety="unknown"))
    assert n["no"] is None and "Not known: Dev Score, safety" in n["note"]
    for r in (None, {"state": "none"}):
        assert sg.judge(r)["no"] is None and "nothing could be read" in sg.judge(r)["note"]


def test_off_by_default_and_kept_on_a_preset_switch(desk):
    assert all(default_cfg(p)["skill_check"] is False for p in PRESETS)
    d = desk()
    d.eng.skill_gate = Gate(NO)
    d.vote()
    assert d.tick("buy")                                                                  # off: not asked
    d.eng.save_cfg(1, {"skill_check": True})
    assert d.eng.save_cfg(1, {"preset": "orderflow"})["skill_check"] is True


def test_buy_now_waits_then_buys_or_is_blocked(desk):
    d = desk(skill_check=True)
    d.eng.skill_gate = Gate(None)
    d.vote()
    assert d.tick("buy") is None and "has to finish" in d.why()
    d.eng.skill_gate.r = NO
    assert d.tick("buy") is None and "Dev Score: dumps" in d.why()
    d.eng.skill_gate.r = OK
    assert d.tick("buy") and any("Agent Skills on" in x["msg"] and "75/100" in x["msg"] for x in d.eng.logs(1))


def test_the_scan_waits_without_buying(monkeypatch):
    st, f, eng, _ = setup()
    f.tokens[MINT] = tok(MINT)
    eng.save_cfg(1, {"skill_check": True})
    eng.set_running(1, True)
    c = {"mint": MINT, "symbol": "MIRR", "score": 90, "pass": True, "source": "new", "fails": [], "fail_why": []}
    monkeypatch.setattr(eng, "candidates", lambda *a, **k: [dict(c)])
    eng.save_cfg(1, {"verify_entry": False, "rug_filter": False, "confirm_s": 0, "liq_min": 0, "of_gate": False, "ind_gate": False, "guide_on": False,
                     "no_socials_mode": "off"})
    for r, held in ((None, False), (NO, False), (OK, True)):
        eng.skill_gate = Gate(r)
        eng._skip_until.clear()
        asyncio.run(eng.tick_user(1))
        assert bool(st.position(1, MINT)) is held, r
        if r is NO:
            assert any("Agent Skills check: Dev Score" in x["msg"] for x in eng.logs(1))


def test_copied_buys_wait_and_are_dropped_when_late_or_sold():
    def copy(age=0):
        st, f, eng, arena = setup()
        f.tokens[MINT] = tok(MINT)
        eng.save_cfg(1, {"mirror_arena": True, "mirror_slot": 11, "skill_check": True, "copy_check": False, "budget_sol": 5})
        eng.set_running(1, True)
        eng.skill_gate = Gate(None)
        go = lambda: asyncio.run(_both(eng))  # noqa: E731
        go()
        event(arena, "buy", age=age)
        go()
        assert st.position(1, MINT) is None and (1, MINT) in eng._copy_wait
        return st, eng, arena, go

    async def _both(eng):
        cfg = eng.cfg(1)[0]
        await eng._mirror(1, cfg)
        await eng._copy_late(1, cfg)
    st, eng, arena, go = copy()
    eng.skill_gate.r = OK
    go()
    assert st.position(1, MINT) and not eng._copy_wait
    st, eng, arena, go = copy()
    eng.skill_gate.r = NO
    go()
    assert st.position(1, MINT) is None and not eng._copy_wait
    st, eng, arena, go = copy()
    event(arena, "sell", reason="tp")
    eng.skill_gate.r = OK
    go()
    assert st.position(1, MINT) is None                                                   # its bot already sold
    st, eng, arena, go = copy()
    eng._copy_wait[(1, MINT)]["ts"] -= 100
    eng.skill_gate.r = OK
    go()
    assert st.position(1, MINT) is None and any("took too long" in x["msg"] for x in eng.logs(1))
    assert issubclass(SkillWait, Exception)


def test_group_sell_makes_one_exit_enough(desk):
    d = desk(skill_check=True)
    d.vote()
    d.eng.skill_gate = Gate(OK)
    d.tick("buy")
    now, opened = time.time(), d.eng._apos(1)[M]["opened_at"]
    sells = [{"wallet": "a", "ts": now}, {"wallet": "b", "ts": now}]

    class Tr:
        def cfg(self):
            return {"min_wallets": 2, "window_min": 30}

        def recent_sells(self, mint, since):
            assert since >= opened
            return sells
    d.eng.smart_tracker = Tr()
    cfg = d.eng.cfg(1)[0]
    d.eng.chat_hold_vote(1, M, "hold")
    assert d.eng._hold_act(1, M, cfg, time.time()) is None                                # the sells alone never sell
    d.eng.chat_hold_vote(1, M, "exit")
    assert d.eng._hold_act(1, M, cfg, time.time()) == "exit" and "2 tracked wallets" in d.eng._hv[(1, M)]["why"]
    for off, ss in ((False, sells), (True, sells[:1])):                                   # switch off, or one wallet only: two votes as before
        d.eng.save_cfg(1, {"skill_check": off})
        Tr.recent_sells = lambda self, m, s, ss=ss: ss
        d.eng._hv.clear()
        d.eng.chat_hold_vote(1, M, "exit")
        assert d.eng._hold_act(1, M, d.eng.cfg(1)[0], time.time()) is None
        d.eng.chat_hold_vote(1, M, "exit")
        assert d.eng._hold_act(1, M, d.eng.cfg(1)[0], time.time()) == "exit" and "twice" in d.eng._hv[(1, M)]["why"]


def test_gate_runs_in_the_background_and_a_failure_is_not_a_pass(desk, monkeypatch):
    d = desk(skill_check=True)
    g = sg.SkillGate(d.chat, d.eng)
    calls = []

    async def run():
        async def slow(chat, uid, q, quick=False):
            assert quick
            calls.append(q)
            await asyncio.sleep(.02)
            if q == "boom":
                raise RuntimeError
            return answer(20)
        monkeypatch.setattr(skills, "run", slow)
        t = time.time()
        assert all(g.ask(1, m) is None for m in ("a", "a", "boom", "c", "d")) and time.time() - t < .02
        assert len(g._busy) == sg.MAX_BUSY
        await asyncio.sleep(.06)
        assert sorted(calls) == ["a", "boom", "c"] and "20/100" in g.ask(1, "a")["no"]
        assert g.ask(1, "boom")["no"] is None and g.ask(1, "boom")["read"] is False
        await g.stop()
    asyncio.run(run())


def test_quick_check_never_reads_a_wallet_or_the_order_flow(desk, monkeypatch):
    d = desk()

    async def bad(*a, **k):
        raise AssertionError("must not be called")
    d.chat._tape = d.chat._chart = bad
    monkeypatch.setattr(walletcheck, "run", bad)

    async def quote(m, max_age=10):
        return None
    d.f.quote = quote
    assert asyncio.run(skills.run(d.chat, 1, W1, quick=True)) == {"state": "none"}


def test_daily_wallet_check(desk, monkeypatch):
    d = desk(skill_check=True)

    class Smart:
        def wallets(self):
            return [{"address": W1, "label": "whale1"}, {"address": W2, "label": ""}]

    class Lead:
        left = 4000

        def budget_left(self):
            return self.left
    d.chat.leaders = lead = Lead()
    out = {W1: {"state": "bad", "verdict": "DO NOT COPY", "why": "It has stopped making money."}, W2: None}

    async def run(leaders, feed, a):
        return out[a]
    monkeypatch.setattr(walletcheck, "run", run)
    g, now = sg.SkillGate(d.chat, d.eng, Smart()), time.time()
    said = lambda: [m["text"] for m in d.chat.messages(1) if "Daily wallet check" in m["text"]]  # noqa: E731
    tick = lambda t: asyncio.run(g.wallet_tick(t))  # noqa: E731
    assert tick(now) == W1 and tick(now + 600) == W2 and tick(now + 1200) is None          # each once a day
    assert len(said()) == 1 and "whale1 is now DO NOT COPY" in said()[0]
    assert tick(now + 600 + 3700) == W2                                                    # could not be read: again in an hour
    assert tick(now + 86500) in (W1, W2)
    lead.left = 100
    assert tick(now + 9e5) is None
    lead.left = 4000
    d.eng.save_cfg(1, {"skill_check": False})
    assert tick(now + 9e5) is None and len(said()) == 1                                    # still bad: not said again


@pytest.mark.parametrize("word", ["never buys by itself", "Uses Helius credits"])
def test_the_switch_says_what_it_does(word):
    s = open("web/agent.js", encoding="utf8").read()
    assert word in s[s.index('"skill_check", "🧠'):][:1000]
