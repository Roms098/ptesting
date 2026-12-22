"""🧭 Wallet Analysis: the four gates, the verdict order, the chat lines and the Skills box. No network."""
import asyncio
import os
import tempfile
import time

from app import skills, walletcheck as wc
from app.agent import AgentEngine
from app.chat import DeskChat
from app.store import Store
from tests.test_deskroom import F, tok

W = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM"
NOW = time.time()
DAY = 86400


def trade(i, out, hold=3600, ago=3 * DAY, sol=2.0, tokens=1000.0, mint=None):
    m, t = mint or f"c{i}", NOW - ago + i * 60
    return [{"ts": t, "side": "buy", "mint": m, "sol": sol, "tokens": tokens}] + (
        [{"ts": t + hold, "side": "sell", "mint": m, "sol": sol * out, "tokens": tokens}] if out is not None else [])


def look(rows, made=(), prices=None, sol=200):
    r = wc.analyze([s for x in rows for s in x], set(made), {} if prices is None else prices, sol, NOW)
    return r, {g["id"]: g["state"] for g in r["gates"]}


GOOD = [trade(i, x) for i, x in enumerate((1.5, 1.4, 1.6, .8, 1.3, .7, 1.5, 1.2, .9))]


def test_a_steady_wallet_passes_and_gets_a_size_limit():
    r, g = look(GOOD)
    assert set(g.values()) == {"ok"} and r["verdict"] == "COPY SMALL" and r["size_sol"] == 1.0 and r["window_s"] == 3600


def test_each_gate_can_fail_with_its_own_reason():
    r, g = look([trade(i, x) for i, x in enumerate((30, 1.1, 1.1, 1.1, .8, .9, .9, .9))])
    assert g["real"] == "bad" and "one coin" in r["why"].lower()
    r, _ = look(GOOD, made={"c0", "c1", "c2", "c6"})
    assert r["verdict"] == "DO NOT COPY" and "own coins" in r["why"]
    r, g = look([trade(i, .8) for i in range(9)])
    assert g["now"] == "bad" and "stopped making money" in r["why"]
    r, g = look([trade(i, 1.3, hold=15) for i in range(9)])
    assert g["reach"] == "bad" and r["verdict"] == "WATCH ONLY" and r["size_sol"] is None
    r, g = look([trade(i, 1.3, sol=.1) for i in range(9)])
    assert g["reach"] == "bad"                                                          # $20 buys
    r, g = look([trade(i, 1.3, tokens=2e7, mint=f"c{i}pump") for i in range(9)])        # 2 SOL for 2% of a 1B supply = $20K market cap
    assert g["reach"] == "bad" and "market cap" in next(x["text"] for x in r["gates"] if x["id"] == "reach")
    dead = GOOD + [trade(20 + i, None) for i in range(3)]
    r, g = look(dead, prices={f"c{20 + i}": {"sol": 1e-6, "symbol": "DED"} for i in range(3)})
    assert g["cuts"] == "bad" and r["verdict"] == "COPY BUYS, NOT EXITS" and len(r["holding"]) == 3


def test_not_measured_is_never_a_pass():
    r, g = look(GOOD[:3])
    assert g["real"] == "unknown" and r["verdict"] == "NO READ" and r["state"] == "none"
    r, g = look(GOOD + [trade(20 + i, None) for i in range(6)])                          # held coins without a price
    assert g["cuts"] == "unknown" and r["verdict"] == "HOLD OFF"
    r, g = look([trade(i, 1.3, ago=DAY / 2) for i in range(9)])
    assert g["now"] == "unknown" and r["verdict"] == "HOLD OFF" and len(r["buying"]) == 5
    assert look([trade(i, 1.3, ago=20 * DAY) for i in range(9)])[0]["verdict"] == "NO READ"
    assert look([[{"ts": NOW - 60, "side": "sell", "mint": "old", "sol": 9, "tokens": 5}]])[1]["real"] == "unknown"


def test_record_win_rate_multiple_style_and_holdings():
    r, _ = look(GOOD + [trade(20, None), trade(21, None)], prices={"c20": {"sol": .003, "symbol": "X"}})
    s = r["record"]
    assert s["sold"] == 9 and s["win_pct"] == 67 and s["mult"] == 1.21 and s["style"] == "short-term" and s["held"] == 2 and s["held_priced"] == 1
    t = wc.record_words(s)
    assert "Win rate 67% on 9 coins sold, got back 1.21x" in t and "holds about 60m" in t and "Still holds 2 of these coins, worth 3 SOL (1 priced)" in t
    assert wc.style_of(5, 1) == "high-frequency" and wc.style_of(3 * DAY, 1) == "long-term" and wc.style_of(None, 1) == "not known" and wc.style_of(9000, 500) == "high-frequency"
    s = look([trade(i, None) for i in range(6)])[0]["record"]
    assert s["win_pct"] is None and "not known" in wc.record_words(s)                    # nothing sold is not a 0% win rate


def test_chat_lines_and_the_skills_box():
    async def run(d):
        wc.reset()
        st, f = Store(os.path.join(d, "t.db")), F()
        st.user(1)
        st.db.execute("CREATE TABLE leaders_swaps(address TEXT, sig TEXT, ts REAL, side TEXT, mint TEXT, sol REAL, tokens REAL)")
        for n, s in enumerate(s for x in GOOD for s in x):
            st.db.execute("INSERT INTO leaders_swaps VALUES(?,?,?,?,?,?,?)", (W, f"s{n}", s["ts"], s["side"], s["mint"], s["sol"], s["tokens"]))

        class Lead:
            store, n, data = st, 0, []
            smart = type("S", (), {"wallets": staticmethod(lambda: [{"address": W, "label": "Whale1"}])})()

            async def _post(self, *a):
                self.n += 1
                return (None, "budget") if self.data is None else ({"data": self.data}, "ok")

            def _spend(self, n):
                pass

        async def get(name, url, params=None):
            return []

        async def quote(mint, max_age=5.0):
            return None
        f._get_json, f.quote, f.sol_usd = get, quote, 200.0
        ch = DeskChat(st, f, AgentEngine(st, f))
        ch.leaders = Lead()
        for q in (f"Can I copy {W} on SOL, and what is it buying right now?", f"Is {W} on SOL still working this week, or is it done?", "can I copy whale1",
                  f"Analyze whether {W} on SOL is worth copy-trading, including win rate, trading style, and holdings", "is whale1 worth copying?", f"Is {W} on SOL worth copy-trading?"):
            r = await ch.ask(1, q)
            assert len(r) == 1 and r[0]["who"] == "vega" and "COPY SMALL" in r[0]["text"] and "Size limit: 1 SOL" in r[0]["text"] and "Win rate 67%" in r[0]["text"] and "Trader " in r[0]["text"] and len(r[0]["text"]) < 1200, (q, r)
        assert ch.leaders.n == 1
        r = await skills.run(ch, 1, W)
        assert r["state"] == "wallet" and r["report"]["verdict"] == "COPY SMALL"
        wc.reset()
        ch.leaders.data = None
        assert "Not a clean result" in (await ch.ask(1, f"can i copy {W}"))[0]["text"]
        assert (await skills.run(ch, 1, W))["report"] is None
        assert "don't track" in (await ch.ask(1, "can I copy nobody"))[0]["text"]
        f.tokens["M1"] = tok()
        assert (await ch.ask(1, "can i buy $ABC"))[-1]["who"] == "ori"                  # the coin question still works
        assert not st.positions(1)
        st.db.close()
    with tempfile.TemporaryDirectory() as d:
        asyncio.run(run(d))
