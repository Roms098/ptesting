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


def ask(f, status=200, body=None, boom=None, what="theses"):
    seen = []

    def h(req):
        seen.append(req)
        if boom:
            raise boom
        return httpx.Response(status, json=body if body is not None else {}, headers={"x-credits-remaining": "248750"})

    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(h)) as c:
            return await getattr(f, what)(M, c)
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


def test_how_many_fomo_traders_hold_and_buy(monkeypatch):
    monkeypatch.setenv("FOMO_API_KEY", SECRET)
    f = live(ev("a"), ev("b"), ev("b", ago=20), ev("c", kind="sell"), ev("d", mint=M2))
    f.connected = True
    monkeypatch.setattr(fomolive.time, "time", lambda: NOW)
    body = {"holders": [{"handle": "a", "valueUsd": 1000}, {"handle": "b", "valueUsd": None}], "totalHolders": 812, "count": 2}
    d, seen = ask(f, body=body, what="crowd")
    assert (d["listed"], d["usd"], d["total"], d["more"], d["live"]) == (2, 1000, 812, False, {"buy": 2, "sell": 1})
    assert seen[0].url.path == f"/token/{M}/holders" and seen[0].url.params["network"] == "1399811149"
    assert ask(f, body=body, what="crowd")[1] == []                              # kept: no second charge
    assert ask(live(), body={**body, "holders": [{}] * 100, "totalHolders": None}, what="crowd")[0]["more"]
    for kw in (dict(status=503), dict(body={"available": False}), dict(body={"count": 0})):
        d, _ = ask(live(), what="crowd", **kw)
        assert d["listed"] is None and d["error"] and d["live"] is None             # not known is never shown as 0


def t(name, text, usd=None, dev=False):
    return {"name": name, "text": text, "usd": usd, "dev": dev}


def check(monkeypatch, rows, crowd, coin="AAA", err="", answer=None):
    calls = []

    async def run(chat, uid, q, quick=False):
        return report() if q == "AAA" else {"state": "none"}

    class G:
        has_key, last_error = answer is not None, ""

        async def advise(self, system, question):
            calls.append(json.loads(question))
            return answer

    class Fomo:
        async def theses(self, m):
            calls.append("theses")
            return {"rows": rows, "error": err}

        async def crowd(self, m):
            return crowd
    monkeypatch.setattr(skills, "run", run)
    monkeypatch.setattr(thesis, "gate", G)
    chat = types.SimpleNamespace(feed=types.SimpleNamespace(tokens={M: CALM}))
    return asyncio.run(thesis.run(chat, 1, "", coin, Fomo())), calls


def test_how_many_holders_are_bullish_or_bearish(monkeypatch):
    rows = [t("Ann", "bullish"), t("ann", "scam, dump"), t("bob", "strong, buying", 500), t("cat", "dead, avoid", 40), t("dan", "bullish moon", 0), t("eve", "hello", 10)]
    d, _ = check(monkeypatch, rows, {"listed": 3, "by": {"ann": 1000.0, "zed": 5.0, "cat": 70.0}})
    f = d["fomo"]
    assert {k: (x["n"], x["usd"]) for k, x in f["tally"].items()} == {"bullish": (2, 1500), "neutral": (1, 10), "bearish": (1, 70)}
    assert (f["n"], f["holding"]) == (5, 4) and [r["name"] for r in f["rows"]] == ["Ann", "bob", "cat", "eve", "dan"]      # dan sold: not counted
    assert d["thesis"]["verdict"] == "bullish" and "4 FOMO holders wrote why: 2 bullish, 1 neutral, 1 bearish" in d["thesis"]["reason"]
    assert d["crowd"] == {"listed": 3}


def test_gemini_judges_each_one_or_the_word_check_does(monkeypatch):
    rows, crowd = [t("a", "x", 1), t("b", "y", 1), t("c", "bullish", 1)], {"listed": None, "error": "off"}
    d, calls = check(monkeypatch, rows, crowd, answer={"each": ["bearish", "Bearish", "neutral"], "reason": "They sell.", "facts": True})
    assert d["thesis"]["verdict"] == "bearish" and d["thesis"]["by"] == "gemini" and d["thesis"]["reason"].endswith("They sell.") and calls[1] == ["x", "y", "bullish"]
    for bad in ({"each": ["bearish"]}, {"each": ["bearish", "BUY", "neutral"]}, {"each": "bearish"}, {}):
        d, _ = check(monkeypatch, rows, crowd, answer=bad)
        assert d["thesis"]["by"] == "words" and d["fomo"]["tally"]["bullish"]["n"] == 1


def test_no_thesis_no_coin_and_errors(monkeypatch):
    d, _ = check(monkeypatch, [], {"listed": 7})
    assert d["thesis"] is None and d["fomo"]["n"] == 0 and d["crowd"]["listed"] == 7 and d["coin"]["end"]["title"].startswith("No clear story")
    d, calls = check(monkeypatch, [], {"listed": 7}, coin="nope")
    assert d["coin"] == {"state": "none"} and not calls                          # no coin, no credits spent
    d, _ = check(monkeypatch, [], {"listed": None, "error": "x"}, err="FOMO did not accept the key.")
    assert d["error"] == "FOMO did not accept the key." and d["coin"] is None
    d, _ = check(monkeypatch, [], {"listed": 7}, err="FOMO did not answer.")
    assert d["fomo"]["error"] == "FOMO did not answer." and d["crowd"]["listed"] == 7
