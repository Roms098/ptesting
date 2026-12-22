"""🧮 Wallet Address Score: GMGN's weights, what is not known, the estimate, the chat lines. No network."""
import asyncio
import os
import tempfile

from app import devscore, skills, walletcheck as wc, walletscore as ws
from app.agent import AgentEngine
from app.chat import DeskChat
from app.store import Store
from tests.test_deskroom import F
from tests.test_walletcheck import DAY, GOOD, W, look, trade


def test_scores_follow_the_weights():
    s = look(GOOD)[0]["score"]                                     # 6 of 9 won, none lost half, +21%, 1h holds, 18 trades
    assert s["track"] == round(100 * (.34 + .28 * 6 / 9 + .16 * (.2111 + .05) / .35 + .10)) and s["coins"] == 9 and s["roi_pct"] == 21
    hold, feas = 3600 / (2 * DAY) + .15, 1 - 18 / (3 / 7) / 2500
    assert abs(s["copy"] - 100 * (.22 * min(1, 3.8 / 9 * 200 / 80) + .20 * hold + .18 * feas) / .60) < 1
    assert not s["entry_known"] and s["keep_pct"] is None and "can't be estimated" in ws.words(s) and "not scored" in ws.words(s) and "high win rate" in s["tags"] and "slow and steady" in s["tags"]


def test_early_entries_and_flips_lower_the_copy_score_and_the_estimate():
    big = look([trade(i, 1.3, tokens=1e6, mint=f"c{i}pump") for i in range(9)])[0]["score"]         # $400K market cap
    small = look([trade(i, 1.3, tokens=2e7, mint=f"c{i}pump") for i in range(9)])[0]["score"]       # $20K
    flip = look([trade(i, 1.3, tokens=2e7, mint=f"c{i}pump", hold=3) for i in range(9)])[0]["score"]
    assert big["entry_known"] and big["copy"] > small["copy"] > flip["copy"] and big["track"] == small["track"] == flip["track"]
    assert big["keep_pct"] == 11 and small["keep_pct"] == -10 and small["roi_pct"] == 30             # 20s delay, 10% slippage, $0.2
    mid = [trade(i, 1.3, tokens=5e6, mint=f"c{i}pump") for i in range(9)]                              # $80K: every gate passes
    r, g = look(mid)
    assert set(g.values()) == {"ok"} and r["verdict"] == "WATCH ONLY" and "-10%" in r["why"] and r["size_sol"] is None     # never "copy" on a loss
    assert look([trade(i, 1.3, tokens=1e6, mint=f"c{i}pump") for i in range(9)])[0]["verdict"] == "COPY SMALL"
    assert "flips in seconds" in flip["tags"] and any("sniper" in t for t in small["tags"])


def test_too_little_is_no_score_and_unsold_losers_count():
    assert look(GOOD[:3])[0]["score"] is None and ws.words(None).startswith("No score")
    assert look(GOOD, sol=0)[0]["score"] is None                                                       # no SOL price
    held = [trade(20 + i, None) for i in range(4)]
    assert look(GOOD + held)[0]["score"]["coins"] == 9                                                  # no price: not judged
    r = look(GOOD + held, prices={f"c{20 + i}": {"sol": 1e-6} for i in range(4)})[0]["score"]
    assert r["coins"] == 13 and r["track"] < look(GOOD)[0]["score"]["track"]


def test_own_launches_cut_the_scores():
    s = look(GOOD, made={f"c{i}" for i in range(6)})[0]["score"]
    assert s["dealer"] and s["track"] == round(look(GOOD)[0]["score"]["track"] * .45) or abs(s["track"] - look(GOOD)[0]["score"]["track"] * .45) < 1
    assert "Dev Score is not known" in ws.words(s) and "As a dev: 30/100" in ws.words({**s, "dev": 30})


def test_chat_lines():
    async def run(d):
        st, f = Store(os.path.join(d, "t.db")), F()
        st.user(1)
        rep = look(GOOD)[0]
        rep["score_text"] = ws.words(rep["score"])

        async def fake(chat, uid, q):
            return {"state": "wallet", "wallet": q, "report": fake.rep}
        fake.rep = rep

        async def dev(leaders, feed, w):
            return None
        old, skills.run, old_dev, devscore.run = skills.run, fake, devscore.run, dev
        try:
            ch = DeskChat(st, f, AgentEngine(st, f))
            r = await ch.ask(1, f"Score {W} on SOL")
            assert len(r) == 1 and r[0]["who"] == "vega" and "Trader " in r[0]["text"] and "Final call: COPY SMALL" in r[0]["text"]
            fake.rep = None
            assert "Not a clean result" in (await ch.ask(1, f"Score {W} on SOL"))[0]["text"]
            r = await ch.ask(1, f"Check the Dev reputation of {W} on SOL")
            assert r[0]["who"] == "echo" and "Not a clean result" in r[0]["text"]
        finally:
            skills.run, devscore.run = old, old_dev
        st.db.close()
    with tempfile.TemporaryDirectory() as d:
        asyncio.run(run(d))
    assert wc.DELAY_S == 20
