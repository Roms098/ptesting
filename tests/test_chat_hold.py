"""💼 The desk chat votes HOLD / BUY MORE / EXIT on held coins, and may take a yellow coin at half size. Paper only, no network."""
import asyncio
import re
import time
from pathlib import Path

import pytest

from app import deskroom as dr, rugrisk
from test_chat_watch import M, desk  # noqa: F401  (fixture)

BUYF, SELLF, WAITF = ("Tape on $ABC: BUY. Buy.", True), ("Tape on $ABC: SELL. Skip.", False), ("Tape on $ABC: WAIT. Skip for now.", False)
LINKS = {"twitter": "https://x.com/abccoin", "website": "https://abccoin.xyz", "telegram": "https://t.me/abccoin"}


def coin(**kw):
    now = time.time()
    return {"mint": M, "symbol": "ABC", "source": "live", "created_ms": (now - 600) * 1000, "mc_usd": 50000, "liq_usd": 20000, "holders": 400, "top10": 15,
            "dev_pct": 1.0, "mint_auth": False, "freeze_auth": False, "buys_m5": 60, "sells_m5": 30, "chg_m5": 8, "chg_h1": 40,
            "vol_m5": 9000, "vol_h1": 40000, **LINKS, **kw}


def hold(t=None, net=25, high=60, flow=WAITF, **kw):
    now = time.time()
    lines, result = dr.hold_thread(t or coin(), {"net": net, "opened_at": now - 3000, "high_ts": now - high}, now, flow=flow, **kw)
    return dict(lines), result


BAD = dict(chg_m5=-20, buys_m5=10, sells_m5=60)


def test_votes_on_a_held_coin():
    says, r = hold(flow=BUYF)
    assert r == "more" and says["ori"].endswith("BUY MORE.") and "Narrative 3/4" in says["echo"]
    assert hold(flow=WAITF)[1] == "hold" and hold(flow=BUYF, net=-3)[1] == "hold"                # no buy signal / not in profit
    says, r = hold(flow=BUYF, add_block="the budget is in use")
    assert r == "hold" and "budget is in use" in says["ori"]
    says, r = hold(coin(**BAD), high=600, flow=SELLF)
    assert r == "exit" and says["ori"].endswith("EXIT (1 of 2).") and says["bolt"].endswith("Hold.")    # 3 of the 4 market bots
    assert hold(coin(**BAD), high=600, flow=SELLF, exits=1)[0]["ori"].endswith("your Agent sells. EXIT.")
    says, r = hold(coin(**BAD), high=3000, net=-5, flow=BUYF)
    assert r == "hold" and "still says BUY" in says["ori"]                                        # order flow blocks the exit


def test_each_bot_sees_its_own_danger_and_missing_data_is_silent():
    assert hold(net=2, high=1800)[0]["bolt"].endswith("Exit.")
    assert "leaving the pool" in hold(coin(liq_hist=[(time.time() - 300, 40000), (time.time(), 20000)]))[0]["flux"]
    assert hold(smart_sells=2)[0]["vega"].endswith("Exit.")
    assert hold(coin(dev_sold=True))[0]["echo"] == "The dev is selling. Exit."
    assert hold(coin(mint_auth=None, freeze_auth=None))[0]["mira"].endswith("Hold.")
    says, r = hold(coin(chg_m5=None, buys_m5=None, sells_m5=None), flow=None)
    assert set(says) == {"bolt", "echo", "mira", "ori"} and r == "hold"
    assert hold(coin(chg_m5=-20, buys_m5=None, sells_m5=None), flow=None)[1] == "hold"            # one bot alone never exits


def yellow(monkeypatch, level="risky"):
    real = rugrisk.assess
    monkeypatch.setattr(rugrisk, "assess", lambda t, now=None: {**real(t, now), "level": level, "reasons": ["Liquidity is thin"]})


def test_yellow_coin_needs_a_strong_vote_and_a_good_narrative(monkeypatch):
    def vote(flow=None, **kw):
        lines = dr.signal_thread(coin(**kw), ["new", "volume"], time.time(), flow=flow)
        return dr.says_buy(lines), dr.says_half(lines)
    assert vote() == (True, False)
    yellow(monkeypatch)
    assert vote() == (True, True) and vote(flow=BUYF) == (True, True)
    for kw in (dict(website=None, telegram=None), dict(chg_m5=-20, sells_m5=200), dict(dev_sold=True), dict(mint_auth=None, freeze_auth=None), dict(flow=SELLF)):
        assert vote(**kw) == (False, False), kw
    yellow(monkeypatch, "rug")
    assert vote() == (False, False)                                # red: never, whatever the narrative


def test_copied_links_are_not_a_good_narrative(monkeypatch):
    assert dr.narrative(coin(), trending=True)[0] == 4 and dr.narrative(coin(website=None))[0] == 2
    real = dr.socials.summary
    monkeypatch.setattr(dr.socials, "summary", lambda t, now=None: {**real(t, now), "recycled": [{"others": 2}]})
    assert dr.narrative(coin(), trending=True)[0] == 1


def test_agent_buys_yellow_at_half_size_and_never_red(desk):  # noqa: F811
    d = desk()
    size = d.eng.cfg(1)[0]["size"]
    d.level = "risky"
    assert d.eng.chat_vote(1, M, True) and d.tick("buy") is None and "not clean" in d.why()      # a normal BUY: yellow stays blocked
    d.eng.chat_vote(1, M, True, half=True)
    d.level = "rug"
    assert d.tick("buy") is None
    d.level = "risky"
    d.info = {"mint_auth": True, "rugcheck": "ok"}
    assert d.tick("buy") is None and "mint authority" in d.why()                                  # the rug filter still has its say
    d.info = {"mint_auth": False, "rugcheck": "ok"}
    p = d.tick("buy")
    assert p["cost_sol"] == pytest.approx(size / 2, abs=.01) and any("half size" in x["msg"] for x in d.eng.logs(1) if x["kind"] == "enter")


def held(desk, **cfg):  # noqa: F811
    d = desk(tp1=900, tp2=950, sl=90, trail=0, max_hold_min=0, flat_exit=False, be_arm_pct=0, rug_ready=False, tp_ladder=[], **cfg)
    d.vote()
    assert d.tick("buy")
    age(d, 600)

    async def nothing(*a, **k):
        return None
    d.f.prices = nothing
    d.eng.candidates = lambda *a, **k: []
    return d


def age(d, s):
    with d.st.lock:
        d.st.db.execute("UPDATE agent_pos SET opened_at=opened_at-?", (s,))
        d.st.db.commit()


def price(d, x):
    t = d.f.tokens[M]
    t.update(price_sol=t["price_sol"] * x, price_usd=t["price_usd"] * x, mc_usd=t["mc_usd"] * x, price_ts=time.time())


def run(d):
    d.f.tokens[M]["price_ts"] = time.time()
    asyncio.run(d.eng.tick_user(1))


def test_two_exit_votes_in_a_row_sell(desk):  # noqa: F811
    d = held(desk)
    now = time.time()
    d.eng.chat_hold_vote(1, M, "exit", now - 200)
    run(d)
    assert d.st.position(1, M)                                     # one vote is not enough
    d.eng.chat_hold_vote(1, M, "hold", now - 100)
    d.eng.chat_hold_vote(1, M, "exit", now - 1)
    run(d)
    assert d.st.position(1, M)                                     # not in a row
    d.eng.chat_hold_vote(1, M, "exit", now)
    run(d)
    assert d.st.position(1, M) is None and any(x["kind"] == "chat_exit" for x in d.eng.logs(1))


def test_old_exit_votes_and_the_switch_do_not_sell(desk):  # noqa: F811
    d = held(desk)
    now = time.time()
    d.eng.chat_hold_vote(1, M, "exit", now - 5000)
    d.eng.chat_hold_vote(1, M, "exit", now)
    run(d)
    assert d.st.position(1, M)                                     # the first one was forgotten
    d.eng.chat_hold_vote(1, M, "exit", now)
    d.eng.save_cfg(1, {"chat_manage": False})
    run(d)
    assert d.st.position(1, M) and d.eng.chat_held(1) == []
    assert d.eng.save_cfg(1, {"preset": "orderflow"})["chat_manage"] is False       # kept on a preset switch


def test_stop_loss_does_not_wait_for_the_chat(desk):  # noqa: F811
    d = held(desk)
    d.eng.chat_hold_vote(1, M, "hold")
    price(d, 0.05)
    run(d)
    assert d.st.position(1, M) is None and not any(x["kind"] == "chat_exit" for x in d.eng.logs(1))


def test_stopped_agent_still_exits_but_never_adds(desk):  # noqa: F811
    d = held(desk)
    price(d, 1.25)
    d.eng.set_running(1, False)
    assert "stopped" in d.eng.chat_add_block(1, M)
    for _ in range(2):
        d.eng.chat_hold_vote(1, M, "exit")
    run(d)
    assert d.st.position(1, M) is None


def test_buy_more_adds_once_with_every_limit(desk):  # noqa: F811
    d = held(desk)
    cost = d.st.position(1, M)["cost_sol"]

    def more():
        d.eng.chat_hold_vote(1, M, "more")
        run(d)
        return d.st.position(1, M)["cost_sol"]
    assert more() == cost and "I add only between" in d.eng.chat_add_block(1, M)       # not up enough
    price(d, 1.25)
    d.level = "risky"
    assert d.eng.chat_add_block(1, M) is None and more() == cost
    d.level, d.info = "ok", {"mint_auth": None, "rugcheck": None}
    assert more() == cost                                         # the rug check gave no answer
    d.info = {"mint_auth": False, "rugcheck": "ok"}
    d.eng.save_cfg(1, {"budget_sol": 0.1})
    assert "budget" in d.eng.chat_add_block(1, M) and more() == cost
    d.eng.save_cfg(1, {"budget_sol": 1})
    d.f.gt_px = {}
    assert more() == cost and d.eng._hv[(1, M)]["act"] == "more"     # no second price yet: waits, the vote is kept
    d.f.gt_px = {M: {"price": d.f.tokens[M]["price_usd"], "ts": time.time()}}
    got = more()
    assert got > cost, d.eng.logs(1)[:4]
    assert any(x["kind"] == "chat_add" for x in d.eng.logs(1))
    price(d, 1.25)
    again = d.st.position(1, M)["cost_sol"]
    assert more() == again and "already" in d.eng.chat_add_block(1, M)


def test_chat_asks_again_after_a_first_exit_and_posts_changes_only(desk, monkeypatch):  # noqa: F811
    d = held(desk)
    said = {"r": "hold", "exits": []}

    def thread(t, pos, now, **kw):
        said["exits"].append(kw["exits"])
        return [("ori", said["r"].upper() + ".")], said["r"]
    monkeypatch.setattr(dr, "hold_thread", thread)
    d.chat._auto_tape = lambda t, live_only=False: asyncio.sleep(0, None if live_only else WAITF)

    def ask(back=0):
        d.f.tokens[M]["price_ts"] = time.time()
        d.eng._hv.get((1, M), {"ts": 0})["ts"] -= back
        n = len(d.chat.messages(1))
        asyncio.run(d.chat._tick_positions())
        return len(said["exits"]), len(d.chat.messages(1)) - n
    assert ask() == (1, 1) and ask() == (1, 0) and ask(70) == (1, 0)          # not due yet
    assert ask(200) == (2, 0)                                                # HOLD again: no new post
    said["r"] = "exit"
    assert ask(200) == (3, 1) and ask(30) == (3, 0) and ask(40) == (4, 1)      # after a first EXIT: again in a minute
    assert said["exits"] == [0, 0, 0, 1] and d.eng._hv[(1, M)]["act"] == "exit"
    said["r"] = "hold"
    ask(200)
    d.chat._auto_tape = lambda t, live_only=False: asyncio.sleep(0, SELLF)
    assert ask(70)[0] == 6                                                   # live swaps say SELL: asked at once


def test_real_thread_runs_on_a_real_position(desk, monkeypatch):  # noqa: F811
    d = held(desk)
    d.f.tokens[M].update(price_ts=time.time())
    d.chat._auto_tape = lambda t, live_only=False: asyncio.sleep(0, WAITF)
    asyncio.run(d.chat._tick_positions())
    last = d.chat.messages(1)[-1]
    rx = re.search(r"var TALLY = /(.+)/;", (Path(dr.__file__).parents[1] / "web/chat.js").read_text()).group(1)
    assert last["who"] == "ori" and re.search(rx, last["text"]), last
    for end in ("EXIT (1 of 2).", "BUY MORE.", "HOLD.", "EXIT."):
        assert re.search(rx, "x " + end)
