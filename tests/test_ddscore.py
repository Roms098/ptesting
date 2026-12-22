"""🔬 Token Due-Diligence Score: deductions, caps, chat lines. No network."""
import asyncio
import os
import tempfile

from app import ddscore as dd, skills
from app.agent import AgentEngine
from app.chat import DeskChat
from app.store import Store
from tests.test_deskroom import F, tok

CLEAN = {"mint_auth": False, "freeze_auth": False, "sell_tax_pct": 0.0, "lp_locked_pct": 100, "liq_usd": 90000, "top10": 12, "holders": 2000, "dev_pct": 0,
         "bundlers": 1, "snipers": 1, "insiders": 0, "chg_h24": 5}
FLAT = [[i * 900, 100, 101, 99, 100, 50] for i in range(60)]


def pts(r):
    return {x["why"]: x["pts"] for x in r["lost"]}


def test_a_clean_coin_and_each_lost_point():
    r = dd.score(CLEAN, FLAT, 1, "ok")
    assert r["score"] == 100 and r["band"] == "buyable" and r["lost"] == [] and r["read"] == r["of"] == 16
    r = dd.score({**CLEAN, "mint_auth": True, "liq_usd": 8000}, FLAT, 60, "ok")
    assert r["parts"]["contract"] == 50 and r["score"] == round(50 * .45 + 35 + 20) and sorted(pts(r).values()) == [10, 15, 25]
    r = dd.score({**CLEAN, "top10": 55, "holders": 100, "dev_pct": 6, "bundlers": 31, "snipers": 16, "insiders": 6}, FLAT, 1, "ok")
    assert r["parts"]["holders"] == 0                                                    # 104 points lost, never under zero
    crash = FLAT[:40] + [[(40 + i) * 900, 100, 100, 25, 25, 2] for i in range(20)]
    r = dd.score({**CLEAN, "chg_h24": -75}, crash, 1, "ok")
    assert r["parts"]["price"] == 100 - 30 - 14 - 10 - 18


def test_unknown_is_never_a_pass_and_caps_hold():
    r = dd.score({}, [], None, None)
    assert r["read"] == 0 and r["weak"] and r["score"] == 0
    r = dd.score({**CLEAN, "mint_auth": None}, FLAT, 1, "ok")
    assert r["score"] == 79 and "could not be read" in r["cap"] and "mint authority" in r["missing"]
    assert dd.score({**CLEAN, "top10": 0}, FLAT, 1, "ok")["score"] == 79                  # 0% top 10 does not exist
    assert dd.score(CLEAN, FLAT, 1, "rug")["score"] == 39 and dd.score(CLEAN, FLAT, 1, "risky")["score"] == 79
    assert dd.score({**CLEAN, "no_sell": "frozen"}, FLAT, 1, "ok")["score"] == 0
    assert dd.score(CLEAN, FLAT, 1, "ok", (59, "the copy check failed"))["band"] == "not advised"
    r = dd.score({"liq_usd": 90000}, None, None, "ok")
    assert r["weak"] and dd.words(r).startswith("No score: only 1 of 16 checks could be read.") and "/100" not in dd.words(r)
    r = dd.score(CLEAN, None, 1, "ok")
    assert r["score"] == 79 and r["lost"] == [] and "price history could not be read" in r["cap"]          # a failed read is not "a new coin"
    r = dd.score(CLEAN, FLAT[:5], 1, "ok")
    assert "price" not in r["parts"] and "almost no price history yet" in pts(r) and r["score"] < 100 and r["of"] == 16


def test_chat_lines():
    async def run(d):
        st, f = Store(os.path.join(d, "t.db")), F()
        st.user(1)
        f.tokens["M1"] = tok()

        async def fake(chat, uid, q):
            if q.lower() == "nope":
                return {"state": "none"}
            r = dd.score(CLEAN, FLAT, 1, "ok")
            return {"state": "ok", "coin": {"mint": "M1", "symbol": "ABC"}, "dd": {**r, "text": dd.words(r)}}
        old, skills.run = skills.run, fake
        try:
            ch = DeskChat(st, f, AgentEngine(st, f))
            for q in ("Score $ABC on SOL and tell me whether it is safe to buy", "Run due diligence on $ABC"):
                r = await ch.ask(1, q)
                assert len(r) == 1 and r[0]["who"] == "mira" and "$ABC due diligence: 100/100, buyable." in r[0]["text"], (q, r)
            assert "can't find" in (await ch.ask(1, "score nope"))[0]["text"]
            assert "Solana only" in (await ch.ask(1, "Run due diligence on 0x2170Ed0880ac9A755fd29B2688956BD959F933F8 on BSC — honeypot and rug check"))[0]["text"]
            assert (await ch.ask(1, "Score the dev behind $ABC. Is the next launch safe to buy?"))[0]["who"] == "echo"
        finally:
            skills.run = old
        st.db.close()
    with tempfile.TemporaryDirectory() as d:
        asyncio.run(run(d))


def test_the_longest_score_fits_in_one_chat_message():
    bad = {"mint_auth": True, "freeze_auth": True, "sell_tax_pct": 12, "lp_locked_pct": 0, "liq_usd": 900, "top10": 55, "holders": 100, "dev_pct": 6, "bundlers": 31,
           "snipers": 16, "insiders": 6}
    long = max(len(dd.words(dd.score(t, c, n, "rug"))) for t in (bad, {}, {**bad, "mint_auth": None}) for c in (FLAT, [], None) for n in (600, None))
    assert long < 1000                                   # chat keeps 1200 letters; the note about the price must not be cut
