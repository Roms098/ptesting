"""🔨 Dev Score rules, the chat lines and the prompts on the Skills cards. No network."""
import asyncio
import json
import os
import re
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

import pytest

from app import devscore as ds, skills
from app.agent import AgentEngine
from app.chat import DeskChat
from app.store import Store
from tests.test_deskroom import F, tok

DEV = "DevWa11etDevWa11etDevWa11etDevWa11etDev1"
PUMP = "Program 6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P invoke [1]"
DAY = 86400
SKILLS_JS = Path(__file__).resolve().parent.parent / "web" / "skills.js"


def tx(ts, mint, sol, tokens, create=False, pre=0.0):
    """sol > 0 = the dev received SOL (a sale)."""
    def bal(n):
        return [{"owner": DEV, "mint": mint, "uiTokenAmount": {"uiAmount": n, "uiAmountString": str(n), "amount": str(int(n * 1e6)), "decimals": 6}}]
    return {"blockTime": ts, "transaction": {"signatures": [f"s{ts}{mint}"], "message": {"accountKeys": [{"pubkey": DEV, "signer": True}]}},
            "meta": {"err": None, "fee": 0, "logMessages": [PUMP, "Program log: Instruction: Create"] if create else [PUMP, "Program log: Instruction: Sell"],
                     "preBalances": [100 * 10**9], "postBalances": [int((100 + sol) * 10**9)],
                     "preTokenBalances": [] if create else bal(pre), "postTokenBalances": bal(tokens)}}


def life(i, now, out, delay, age_d=40):
    t0 = now - age_d * DAY + i * 3600
    return [tx(t0, f"m{i}", -1, 1000, create=True)] + ([tx(t0 + delay, f"m{i}", out, 0, pre=1000)] if out else [])


def mk(n, mc=5000, liq=0, grad=False):
    return {f"m{i}": {"mc": mc, "liq": liq, "grad": grad} for i in range(n)}


def test_conduct_reads_the_devs_own_sales():
    now = time.time()
    dumper = ds.launches([x for i in range(6) for x in life(i, now, 3, 10)], DEV)
    assert len(dumper) == 6 and round(dumper["m0"]["bought"]) == 1 and round(dumper["m0"]["sold"]) == 3 and dumper["m0"]["first_sell_s"] == 10
    r = ds.score(dumper, mk(6), False, now)
    assert r["tier"] == "dumper" and r["verdict"] == "bad" and r["dumps"] == 6 and r["total"] <= 49 and "Do not buy" in ds.words(r)
    rich = ds.score(dumper, mk(6, mc=5e7, liq=1e6, grad=True), False, now)
    assert rich["power"] > 60 and rich["total"] <= 49                                   # a big coin never rescues a dumper
    clean = ds.score(ds.launches([x for i in range(6) for x in life(i, now, 3, 7200)], DEV), mk(6, mc=5e6, liq=1e5, grad=True), False, now)
    assert clean["tier"] == "clean" and clean["verdict"] == "ok" and clean["conduct"] == 100 and clean["fastest_s"] == 7200
    thin = ds.score(ds.launches(life(0, now, 0, 0, 1), DEV), mk(1), False, now)
    assert thin["tier"] == "unproven" and thin["conduct"] <= 65 and thin["verdict"] != "ok"
    assert ds.score(dumper, None, False, now)["power"] is None                          # no prices: power is left out, not zero


def test_only_own_launches_inside_the_window_count():
    now = time.time()
    assert ds.launches([tx(now, "old", 5, 0, pre=1000)], DEV) == {} and ds.score({}, {}, False) is None
    other = tx(now, "x", -1, 1000, create=True)
    other["transaction"]["message"]["accountKeys"] = [{"pubkey": "Someone"}]
    assert ds.launches([other], DEV) == {}


def test_chat_lines_and_the_skills_row():
    async def run(d):
        ds.reset()
        st, f = Store(os.path.join(d, "t.db")), F()
        st.user(1)
        now, calls = time.time(), []
        page = [x for i in range(6) for x in life(i, now, 3, 10)]

        class Lead:
            spent, data = 0, page

            async def _post(self, method, params, cost):
                calls.append(params[0])
                return (None, "budget") if self.data is None else ({"data": self.data}, "ok")

            def _spend(self, n):
                self.spent += n

        async def get(name, url, params=None):
            return []

        async def report(mint):
            return {"creator": DEV} if mint == "M1" else None
        f._get_json, f.tokens["M1"] = get, tok()
        ch = DeskChat(st, f, AgentEngine(st, f))
        ch.leaders, ch.coin = Lead(), type("C", (), {"report": staticmethod(report)})()
        for q in ("Score the dev behind $ABC. Is the next launch safe to buy?", "Has the dev of $ABC dumped on holders before?", f"Score the dev behind {DEV} on SOL — is his next launch safe to buy?",
                  f"Has {DEV} on SOL dumped on holders before?"):
            r = await ch.ask(1, q)
            assert len(r) == 1 and r[0]["who"] == "echo" and "Do not buy" in r[0]["text"] and "dumped 6" in r[0]["text"], (q, r)
        assert calls == [DEV] and ch.leaders.spent == 10                                # one paid read, then remembered
        assert (await skills._dev(ch, dict(tok())))["tier"] == "dumper"
        ds.reset()
        ch.leaders.data = None
        assert "Not a clean result" in (await ch.ask(1, "dev score $ABC"))[0]["text"]
        ch.leaders.data = []
        assert "not known, not clean" in (await ch.ask(1, "dev score $ABC"))[0]["text"]
        st.db.close()
    with tempfile.TemporaryDirectory() as d:
        asyncio.run(run(d))


@pytest.mark.skipif(not shutil.which("node"), reason="needs node")
def test_every_card_has_a_prompt_or_says_why_not():
    js = SKILLS_JS.read_text()
    body = js[js.index("  var GROUPS"):js.index("  function extras")]
    out = subprocess.run(["node", "-e", body + "console.log(JSON.stringify(MARKET.map(function(m){return [m[1],m[2],m[3],prompt(m[1])]})))"], capture_output=True, text=True, check=True)
    rows = json.loads(out.stdout)
    for name, group, status, p in rows:
        if name == "Twitter Following Posts":
            assert "gmgn-cli" not in p and p.startswith("Learn the Get X Following Posts skill.\n\n**Step 1") and p.endswith("needed afterwards.")
        elif name == "Launch on Pump.fun":                                              # pasted by the owner, shown with a real-money warning
            assert "cooking create --chain sol --dex pump" in p
        elif name == "Buy with TP/SL":                                                   # pasted by the owner, shown with a real-money warning
            assert "gmgn-cli swap --chain sol" in p and p.endswith("100 = sell all)")
        elif name == "Trailing Stop Loss":
            assert "order strategy create" in p and p.endswith("100 = sell all)")
        elif name == "OpenTwitter":
            assert p.startswith("Learn the OpenTwitter MCP skill.") and p.endswith("get a free API Token.")
        elif name == "Multi-Wallet Buy":
            assert "gmgn-cli multi-swap --chain sol" in p and p.endswith("100000000 lamports)")
        elif name == "OpenNews":
            assert p.startswith("Learn the OpenNews MCP skill.\n\nFirst") and p.endswith("get a free API Token.")
        elif p:
            assert "gmgn-cli " in p.split("GMGN_API_KEY exists, immediately")[1], name
            assert not re.search(r"gmgn-cli (swap|order|cooking create|multi)", p), name                # never a command that spends money
        else:
            assert group in ("Trading", "News", "Cooking"), name
    dev = next(p for n, _, _, p in rows if n == "Dev Score")
    assert dev.startswith("Learn the Dev Score skill.\n\nFirst, install the GMGN Skill:\n```\nnpm install -g gmgn-cli") and "--order-by token_ath_mc\n" in dev
    print(sum(1 for r in rows if r[3]))
