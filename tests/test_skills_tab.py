"""🧠 Agent Skills tab: runs every check on one coin, reads only. No network."""
import asyncio
import os
import re
import tempfile
from pathlib import Path

from app import devhistory, skills
from app.agent import AgentEngine
from app.chat import DeskChat
from app.store import Store
from tests.test_copycat import BIG, FAKE, PAIRS, UP, pair
from tests.test_deskroom import F, tok

WEB = Path(__file__).resolve().parent.parent / "web"


def test_checks_one_coin_and_never_trades():
    async def run(d):
        st, f = Store(os.path.join(d, "t.db")), F()
        st.user(1)
        ans, full = {"j": PAIRS}, dict(symbol="PENGU", name="Pudgy Penguins", liq_usd=1e5, vol_h24=2e5, holders=900, rugcheck="ok", chg_m5=4, complete=True)

        async def get(name, url, params=None):
            return ans["j"]

        async def quote(mint, max_age=5.0):
            return tok(mint=mint, **full) if mint in (BIG, FAKE) else None
        f._get_json, f.quote = get, quote
        eng = AgentEngine(st, f)

        async def inspect(mint, t=None, client=None, max_age=None):
            t["touched"] = True
            return {}
        eng.rugs.inspect = inspect
        ch = DeskChat(st, f, eng)

        class Coin:
            async def candles(self, mint, tf):
                return {"candles": UP}
        ch.coin = Coin()
        r = await skills.run(ch, 1, "$pengu")
        by = {x["id"]: x for x in r["rows"]}
        assert r["state"] == "ok" and r["coin"]["mint"] == BIG and "2 coins use this name" in r["note"]
        assert [x["id"] for x in r["rows"]] == [x["id"] for x in skills.listing()]
        assert by["copy"]["state"] == "ok" and by["chart"]["state"] == "ok" and by["size"]["state"] == "ok", by
        full.update(liq_usd=8000, vol_h24=3000, holders=21, mc_usd=9e7)
        r = await skills.run(ch, 1, FAKE)                                          # a pasted address checks that exact coin
        assert r["verdict"] == "skip" and {"copy", "size"} <= set(r["bad"])
        assert next(x for x in r["rows"] if x["id"] == "copy")["of"]["mint"] == BIG
        ans["j"], ch.finder._cache = None, {}
        full.update(liq_usd=1e5, vol_h24=2e5, holders=900, mc_usd=5e6)
        r = await skills.run(ch, 1, BIG)                                           # a search that does not answer is never "clean"
        assert r["verdict"] != "ok" and "copy" in r["missing"]
        ans["j"], ch.finder._cache = {"pairs": [pair("A", days=1), pair("B", days=1)]}, {}
        r = await skills.run(ch, 1, "PENGU")
        assert r["state"] == "choose" and r["n"] == 2
        assert (await skills.run(ch, 1, "NOPE"))["state"] == "none"
        assert not st.positions(1) and not f.tokens
        st.db.close()
    devhistory.reset()
    with tempfile.TemporaryDirectory() as d:
        asyncio.run(run(d))


def test_the_tab_is_wired_and_every_card_has_a_known_status():
    html, js = (WEB / "index.html").read_text(), (WEB / "skills.js").read_text()
    assert html.count('data-go="skills"') == 2 and 'id="view-skills"' in html and "skills.js" in html
    rows = re.findall(r'^    \["[^"]+", "([^"]+)", "(\w+)", "(\w+)"', js, re.M)
    assert len(rows) == 66 and len({r[0] for r in rows}) == 66
    assert {r[1] for r in rows} == {"Trading", "Data", "Monitor", "News", "Cooking"}
    assert {r[2] for r in rows} == {"check", "desk", "part", "key", "real", "chain"}
