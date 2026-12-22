"""👥 FOMO live: reading the feed, the crowd bot's view, theses of a coin, and that the key never leaks. No network."""
import asyncio
import json
import logging
import logging.config
import types

import httpx
import pytest

from app import copyview, fomolive, lablive, labsim, skills, thesis
from tests.test_lab_new_bots import good
from tests.test_rug_guard import mk
from tests.test_thesis import CALM, M, report

NOW = 1_800_000_000.0
M2 = "9Hse1kzf6xqnVzKr7rSSoVRnNKt7NyqzHMzSYMNeUkmH"
SECRET = "fapi_test_secret"


def ev(who, kind="buy", mint=M, ago=60, **kw):
    return {"type": "alert", "alertType": kind, "eventId": f"{who}{kind}{mint}{ago}", "userId": who, "trader": who + "_h", "token": "AAA",
            "tokenAddress": mint, "chain": "solana", "ts": (NOW - ago) * 1000, **kw}


def live(*evs):
    f = fomolive.FomoLive(types.SimpleNamespace(tokens={}))
    for e in evs:
        f.on_message(json.dumps(e), NOW)
    return f


def test_only_solana_trades_and_theses_once():
    f = live(ev("a"))
    for bad in (ev("a"), ev("b", chain="base"), ev("b", mint="0x39dbed3a"), ev("b", kind="perp"), ev("b", ago=9999), {**ev("b"), "userId": None, "trader": None}):
        assert not f.add(bad, NOW)
    for junk in ("", "[]", "nope", "{}", None):
        assert f.on_message(junk) == ""
    assert len(f.events) == 1 and f.add(ev("b", ago=-500), NOW) and f.events[-1]["ts"] == NOW      # a time in the future is now


def test_a_trader_counts_once_and_not_after_selling():
    f = live(ev("a", ago=300), ev("a", ago=100), ev("b"), ev("c", ago=200), ev("c", kind="sell", ago=50), ev("d", kind="sell", ago=400), ev("d", ago=90))
    b = {x["who"]: x["age_s"] for x in f.buys(NOW)[M]}
    assert b == {"a": 100, "b": 60, "d": 90}
    assert f.watch(NOW) == {M} and live(ev("a")).watch(NOW) == set() and f.watch(NOW + 1300) == set()


def test_crowd_bot_counts_traders_in_its_window():
    p = labsim.default_params("fomocrowd")
    c = good("fomocrowd", fomo_buys=[{"who": "a", "age_s": 10}, {"who": "b", "age_s": 599}, {"who": "c", "age_s": 601}])
    assert labsim.entry_check("fomocrowd", p, c) == (False, "few FOMO buyers")
    assert copyview.nearly("fomocrowd", p, c)[0] == "2 FOMO traders bought, needs 3"
    c["fomo_buys"][2]["age_s"] = 600
    assert labsim.entry_check("fomocrowd", p, c)[0] and not labsim.entry_check("fomocrowd", p, good("fomocrowd", rug_level=None))[0]


def test_a_coin_loaded_for_the_crowd_bot_is_not_seen_by_the_others():
    e = labsim.Engine(mk())
    c = good("fomocrowd", only="fomocrowd", chg_m5=12, vol_h1=30000, age_s=1200)
    e.tick(NOW, {"aaa": dict(c)})
    e.tick(NOW + 60, {"aaa": dict(c)})
    assert {v.trader for v in e.v.values() if v.positions} == {"fomocrowd"}
    e = labsim.Engine(mk())
    e.tick(NOW, {"aaa": dict(c, only=None)})
    e.tick(NOW + 60, {"aaa": dict(c, only=None)})
    assert len({v.trader for v in e.v.values() if v.positions}) > 1


def test_lab_adds_crowd_coins_only_for_the_crowd_bot():
    tok = {"price_usd": 1e-4, "mc_usd": 1e5, "source": "live"}
    ll = lablive.LabLive(types.SimpleNamespace(tokens={M: {**tok, "mint": M}, M2: {**tok, "mint": M2}}, lists={"new": [M2]}), path=":memory:")
    assert set(ll.candidates(NOW)) == {M2}                                         # without a FOMO feed nothing changes
    ll.fomo = live(ev("a"), ev("b"), ev("c"), ev("a", mint=M2))
    c = ll.candidates(NOW)
    assert c[M]["only"] == "fomocrowd" and len(c[M]["fomo_buys"]) == 3
    assert "only" not in c[M2] and len(c[M2]["fomo_buys"]) == 1


def test_board_shows_coins_with_two_or_more_traders(monkeypatch):
    monkeypatch.delenv("FOMO_API_KEY", raising=False)
    f = live(ev("a"), ev("b"), ev("a", kind="thesis", text="moon   soon"), ev("a", mint=M2))
    v = f.view(NOW)
    assert v["key"] is False and [r["mint"] for r in v["rows"]] == [M] and v["coins"] == 2
    r = v["rows"][0]
    assert (r["buyers"], r["sellers"], r["theses"], r["text"], r["names"]) == (2, 0, 1, "moon soon", ["a_h", "b_h"])
    f.on_message('{"type":"welcome","delaySeconds":15}')
    assert f.view(NOW)["connected"] and f.view(NOW)["delay_s"] == 15 and not f.error
    f.on_message('{"type":"welcome","delaySeconds":60}')
    assert "did not accept" in f.error


def ask(f, status=200, body=None, boom=None):
    seen = []

    def h(req):
        seen.append(req)
        if boom:
            raise boom
        return httpx.Response(status, json=body if body is not None else {}, headers={"x-credits-remaining": "248750"})

    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(h)) as c:
            return await f.theses(M, c)
    return asyncio.run(go()), seen


def test_theses_need_a_key_and_are_kept_to_save_credits(monkeypatch):
    monkeypatch.delenv("FOMO_API_KEY", raising=False)
    f = live()
    d, seen = ask(f)
    assert "No FOMO key" in d["error"] and not seen
    monkeypatch.setenv("FOMO_API_KEY", SECRET)
    body = {"theses": [{"handle": "a", "text": "x" * 900, "equity": 5000, "isDev": True}, {"handle": "b", "text": None}, "junk"]}
    d, seen = ask(f, body=body)
    assert not d["error"] and len(d["rows"]) == 1 and len(d["rows"][0]["text"]) == fomolive.THESIS_CHARS and d["rows"][0]["dev"]
    assert seen[0].headers["authorization"] == "Bearer " + SECRET and SECRET not in str(seen[0].url) and f.credits == 248750
    assert ask(f, body=body) == (d, [])                                          # the second tap costs nothing


@pytest.mark.parametrize("status,word", [(401, "did not accept"), (402, "used up"), (429, "Wait"), (503, "error 503")])
def test_errors_are_plain_and_not_kept(monkeypatch, status, word):
    monkeypatch.setenv("FOMO_API_KEY", SECRET)
    f = live()
    d, _ = ask(f, status)
    assert word in d["error"] and SECRET not in d["error"]
    assert "no answer" in ask(f, body={"available": False})[0]["error"]
    assert "ConnectError" in ask(f, boom=httpx.ConnectError("x " + SECRET))[0]["error"] and not f._theses


def test_the_key_is_never_logged(monkeypatch, caplog):
    """The key is part of the feed's address, and a failed connection may repeat that address."""
    import websockets
    monkeypatch.setenv("FOMO_API_KEY", SECRET)
    urls = []

    def connect(url, **kw):
        urls.append(url)
        kw["logger"].error("GET %s", url)
        raise OSError("cannot open " + url)
    monkeypatch.setattr(websockets, "connect", connect)
    f = live()

    async def go():
        f.start()
        await asyncio.sleep(0.05)
        await f.stop()
    logging.config.dictConfig({"version": 1, "disable_existing_loggers": False})       # what uvicorn does at start
    with caplog.at_level(logging.DEBUG):
        asyncio.run(go())
    assert SECRET in urls[0] and SECRET not in caplog.text and SECRET not in json.dumps(f.view()) and "OSError" in f.error


def test_thesis_check_reads_them_from_fomo(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    calls = []

    async def run(chat, uid, q, quick=False):
        return report() if q == "AAA" else {"state": "none"}

    async def fetch(m):
        calls.append(m)
        return {"rows": rows, "error": err}
    monkeypatch.setattr(skills, "run", run)
    chat = types.SimpleNamespace(feed=types.SimpleNamespace(tokens={M: CALM}))
    rows, err = [{"name": "a", "text": "bullish", "usd": 1, "dev": False}, {"name": "a", "text": "buying more", "usd": 1, "dev": True}], ""
    d = asyncio.run(thesis.run(chat, 1, "", "AAA", fetch))
    assert d["thesis"]["verdict"] == "bullish" and calls == [M] and (d["fomo"]["n"], d["fomo"]["traders"], d["fomo"]["dev"]) == (2, 1, 1)
    d = asyncio.run(thesis.run(chat, 1, "", "nope", fetch))
    assert d["thesis"] is None and d["coin"] == {"state": "none"} and calls == [M]        # no coin, no credits spent
    rows, err = [], ""
    assert "Nobody" in asyncio.run(thesis.run(chat, 1, "", "AAA", fetch))["error"]
    err = "FOMO did not accept the key."
    assert asyncio.run(thesis.run(chat, 1, "", "AAA", fetch))["error"] == err
