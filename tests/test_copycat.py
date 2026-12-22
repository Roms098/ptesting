"""🪪 Real coin or copy, and 🕯 chart pattern: the rules, the votes and the chat questions. No network."""
import asyncio
import os
import tempfile
import time

from app import chartread, copycat as cc, deskroom as dr, leaders
from app.agent import AgentEngine
from app.chat import DeskChat
from app.store import Store
from tests.test_deskroom import NOW, F, tok

DAY = 86400_000


def pair(m, sym="PENGU", name="Pudgy Penguins", liq=100_000, vol=200_000, mc=5_000_000, days=100, chain="solana"):
    return {"chainId": chain, "baseToken": {"address": m, "symbol": sym, "name": name}, "liquidity": {"usd": liq}, "volume": {"h24": vol},
            "marketCap": mc, "pairCreatedAt": time.time() * 1000 - days * DAY}


BIG, FAKE = "TrueMint1111111111111111111111111111111", "FakeMint2222222222222222222222222222222"
PAIRS = {"pairs": [pair(FAKE, liq=8000, vol=3000, mc=90_000_000, days=.1), pair(BIG), pair(BIG, liq=20_000, vol=50_000, days=300),
                   pair("Other", sym="PENGUX"), pair("Eth", chain="ethereum", liq=9e9, vol=9e9)]}


def test_the_real_one_is_the_backed_up_one_not_the_biggest_market_cap():
    rows = cc.from_pairs(PAIRS)
    r = cc.resolve("$pengu", rows)
    assert r["pick"]["mint"] == BIG and len(r["rows"]) == 2                    # fuzzy names and other chains are left out
    assert r["pick"]["vol"] == 250_000 and r["pick"]["liq"] == 100_000
    twins = cc.from_pairs({"pairs": [pair("A", days=1), pair("B", days=1)]})
    assert cc.resolve("PENGU", twins)["pick"] is None                         # no clear leader: no guess
    assert cc.resolve("NOPE", rows)["rows"] == []


def test_copy_needs_the_same_name_and_a_much_bigger_coin():
    rows = cc.from_pairs(PAIRS)
    small = tok(mint=FAKE, symbol="PENGU", name="Pudgy Penguins", liq_usd=8000, vol_h24=3000, mc_usd=9e7)
    assert cc.check(small, rows)["state"] == "copy" and cc.check(small, rows)["of"]["mint"] == BIG
    assert cc.check({**small, "name": "Penguin Uprising"}, rows)["state"] == "ticker"        # same ticker only: a note
    real = tok(mint=BIG, symbol="PENGU", name="Pudgy Penguins", liq_usd=1e5, vol_h24=2e5, mc_usd=5e6)
    assert cc.check(real, rows) == {"state": "ok", "n": 1, "of": None}
    assert cc.check(tok(name="Abc"), [])["state"] == "ok"


def candles(closes, vol=100):
    out, prev = [], closes[0]
    for i, c in enumerate(closes):
        out.append([i * 60, prev, max(prev, c) * 1.01, min(prev, c) * .99, c, vol])
        prev = c
    return out


UP = candles([100 + i * .7 for i in range(40)])
CRASH = candles([100] * 15 + [100 - i * 3 for i in range(25)])


def test_chart_patterns():
    up, crash = chartread.read(UP), chartread.read(CRASH)
    assert up["pattern"] == "uptrend" and up["score"] > 60
    assert crash["pattern"] == "breakdown" and crash["score"] < 30
    assert chartread.read(candles([100 - i for i in range(40)]))["pattern"] == "slow bleed"
    flat = chartread.read(candles([100] * 40))
    assert flat["pattern"] == "basing at the lows" and chartread.read(candles([100] * 40, vol=0))["score"] == flat["score"]
    assert chartread.read(UP[:7]) is None and chartread.read(None) is None and chartread.read([[1, 0, 0, 0, 0, 0]] * 20) is None


def test_the_votes_use_both():
    t = tok(vol_m5=9000, vol_h1=40000, buys_m5=60, sells_m5=30, chg_m5=8, chg_h1=40, whale_sol=9)
    now = time.time()

    def vote(**kw):
        lines = dr.signal_thread(t, ["new", "whale", "volume"], now, **kw)
        return dict(lines), dr.says_buy(lines)
    says, buy = vote(chart=chartread.read(UP), copy={"state": "ok", "n": 0, "of": None})
    assert buy and "Healthy chart" in says["iris"] and "No copies found" in says["echo"]
    says, buy = vote(chart=chartread.read(CRASH))
    assert "Weak chart" in says["iris"] and "Copy check: not answered" in says["echo"]
    says, buy = vote(copy={"state": "copy", "n": 1, "of": cc.from_pairs(PAIRS)[1]})
    assert not buy and "looks like a copy" in says["echo"] and says["ori"].endswith("SKIP.")
    held = dict(dr.hold_thread({**t, "chg_m5": -2}, {"net": 5, "opened_at": now - 600}, now, chart=chartread.read(CRASH))[0])
    assert held["iris"].endswith("Exit.")
    assert dict(dr.hold_thread(t, {"net": 5, "opened_at": now - 600}, now, chart=chartread.read(CRASH))[0])["iris"].endswith("Hold.")


def test_chat_questions_and_no_answer_is_never_clean():
    class Coin:
        async def candles(self, mint, tf):
            return {"candles": UP}

    async def run(d):
        st, f = Store(os.path.join(d, "t.db")), F()
        st.user(1)
        calls, answer = [], {"j": PAIRS}

        async def get(name, url, params=None):
            calls.append(params["q"])
            return answer["j"]

        async def quote(mint, max_age=5.0):
            return tok(mint=mint, symbol="PENGU", name="Pudgy Penguins", liq_usd=1e5, vol_h24=2e5, chg_m5=4) if mint == BIG else None
        f._get_json, f.quote = get, quote
        ch = DeskChat(st, f, AgentEngine(st, f))
        ch.coin = Coin()
        for q in ("is $PENGU the real one?", "real $pengu", "is PENGU a copy", "which $PENGU is real"):
            r = await ch.ask(1, q)
            assert len(r) == 1 and r[0]["who"] == "echo" and r[0]["mint"] == BIG and "1 other coin" in r[0]["text"], (q, r)
        assert len(calls) == 1                                                 # remembered
        r = await ch.ask(1, "chart $PENGU")
        assert r[0]["who"] == "iris" and "uptrend" in r[0]["text"] and r[0]["mint"] == BIG
        r = await ch.ask(1, "Can I buy $PENGU right now?")                     # not on the feed: the real one is looked up
        assert r[-1]["who"] == "ori" and r[-1]["mint"] == BIG and any(x["who"] == "iris" and "uptrend" in x["text"] for x in r)
        assert not st.positions(1)                                            # asking never buys
        assert (await ch.ask(1, "is it real?"))[0]["who"] != "echo"
        f.tokens["small"] = tok(mint="small", symbol="TWIN", liq_usd=900, vol_h24=100)
        f.tokens["big"] = tok(mint="big", symbol="TWIN", liq_usd=90000, vol_h24=90000)
        assert ch._find("$twin")["mint"] == "big"
        answer["j"] = None
        r = await ch.ask(1, "real $OTHER")
        assert "did not answer" in r[0]["text"] and await ch._copy(tok(symbol="NEW")) is None

        class Limit:
            def background_ok(self, n):
                return False
        f.gt_limit = Limit()
        ch._charts.clear()
        assert await ch._chart(tok()) is None and (await ch._chart(tok(), asked=True))["pattern"] == "uptrend"
        st.db.close()
    with tempfile.TemporaryDirectory() as d:
        asyncio.run(run(d))


def test_fake_size_and_one_lucky_win():
    assert "empty shell" in dr.fake_size(tok(holders=21, mc_usd=2e6))
    assert "fake volume" in dr.fake_size(tok(holders=90, liq_usd=20000, vol_h24=400000))
    assert dr.fake_size(tok(holders=900, liq_usd=20000, vol_h24=400000)) is None and dr.fake_size(tok(mc_usd=2e6)) is None
    says = dict(dr.signal_thread(tok(holders=21, mc_usd=2e6, liq_usd=2e5, chg_m5=5, buys_m5=20, sells_m5=5), ["new"], NOW))
    assert "empty shell" in says["mira"] and says["mira"].endswith("Skip.")

    def st(pnls):
        cs = [{"mint": f"m{i}", "ts": NOW - 60, "pnl_sol": p, "cost_sol": 1, "hold_s": 600} for i, p in enumerate(pnls)]
        return leaders.period_stats(cs, [], NOW, None, 100)
    lucky, steady = st([50, 1, 1, 1, -1, -1, -1, 1]), st([5, 4, 4, 3, -1, -1, 3, 4])
    assert leaders.quality(lucky, NOW, False, NOW)["flags"] == ["one lucky win"]
    assert leaders.quality(steady, NOW, False, NOW)["flags"] == []
    assert leaders.quality(st([50, 1, 1]), NOW, False, NOW)["flags"] == []          # too few coins to judge
