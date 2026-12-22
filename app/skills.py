"""🧠 Agent Skills tab: runs every free check the bots use on ONE coin and shows the result. Reads only; it never buys, holds or sells.

Ideas from GMGN's public skills (MIT, github.com/GMGNAI/gmgn-skills), rebuilt on the desk's own free data: no GMGN key, no wallet."""
from __future__ import annotations

import asyncio
import logging
import re
import time

from . import chartread, copycat, ddscore, deskroom, devhistory, devscore, pools, rugrisk, walletcheck

log = logging.getLogger("ddp.skills")
MINT = re.compile(r"[1-9A-HJ-NP-Za-km-z]{32,44}")
WAIT_S = 6.0
DEV_WAIT_S = 30.0        # two paced Helius calls
# id, name, bot, what it does. Order = order on the page.
SKILLS = (
    ("copy", "Real or copy", "echo", "Finds the real coin among coins with the same name."),
    ("chart", "Chart pattern", "iris", "Names the shape of the chart and scores it 0 to 100."),
    ("dev", "Dev check", "echo", "What the creator holds, and how their other coins ended."),
    ("devscore", "Dev Score", "echo", "Does the dev dump on buyers, and did they ever build something big."),
    ("safety", "Token safety", "mira", "Mint and freeze authority, liquidity lock, top holders, rug signs."),
    ("pool", "Liquidity pool", "flux", "How much money is in the pool, on which exchange, how old, and locked or not."),
    ("size", "Fake size", "mira", "A big market cap or volume with hardly any holders."),
    ("flow", "Order flow", "flow", "Real buys against real sells."),
    ("smart", "Smart wallets", "vega", "Tracked wallets that bought it lately. A bonus only."),
    ("story", "Story links", "echo", "X, website, Telegram, trending. Nobody reads the story itself."),
)
MUST = ("copy", "dev", "safety")       # not known = wait, never "looks OK"


def listing() -> list[dict]:
    return [{"id": i, "name": n, "bot": b, "about": a} for i, n, b, a in SKILLS]


def _row(r: dict) -> dict:
    return {k: r.get(k) for k in ("mint", "symbol", "name", "mc", "liq", "vol", "created_ms")}


async def _soft(coro, what: str, wait: float = WAIT_S):
    """One slow or broken source leaves its own skill unknown, never the whole page."""
    try:
        return await asyncio.wait_for(coro, wait)
    except Exception as e:  # noqa: BLE001
        log.warning("skill %s: %s", what, type(e).__name__)
        return None


async def _dev(chat, t: dict) -> dict | None:
    who = await devscore.creator_of(t, getattr(chat.coin, "report", None))
    if who:
        t["creator"] = who
    return await devscore.run(chat.leaders, chat.feed, who) if who else None


async def _c15(chat, m: str) -> list:
    return (await chat.coin.candles(m, "15")).get("candles") or []


async def _none() -> None:
    return None


async def run(chat, uid: int, q: str, quick: bool = False) -> dict:
    """{"state": "none" | "choose" | "wallet" | "ok", ...}. quick = for the Agent: no pattern and order flow reads (it has its own). choose = several coins share the name and none is clearly the real one."""
    q = q.strip().lstrip("$").strip()
    feed, note, rows = chat.feed, "", None
    if MINT.fullmatch(q):
        t = feed.tokens.get(q) or await feed.quote(q)
        t = {**t, "mint": q} if t and not t.get("mint") else t
        if not t and quick:
            return {"state": "none"}
        if not t:                                        # not a coin: a wallet
            r = None if walletcheck.check_address(q) else await _soft(walletcheck.run(chat.leaders, feed, q), "wallet", DEV_WAIT_S)
            return {"state": "wallet", "wallet": q, "report": r}
    else:
        rows = await _soft(chat.finder.rows(q), "search")
        known = {r["mint"] for r in rows or []}
        rows = (rows or []) + [copycat.from_token(x) for x in feed.tokens.values() if x.get("source") != "sample" and x.get("mint") and x["mint"] not in known]
        res = copycat.resolve(q, rows)
        if not res["rows"]:
            return {"state": "none"}
        if res["pick"] is None:
            return {"state": "choose", "rows": [_row(r) for r in res["rows"][:8]], "n": len(res["rows"])}
        t = feed.tokens.get(res["pick"]["mint"]) or await feed.quote(res["pick"]["mint"])
        t = {**t, "mint": res["pick"]["mint"], "symbol": t.get("symbol") or res["pick"]["symbol"], "name": t.get("name") or res["pick"]["name"]} if t else None
        if len(res["rows"]) > 1:
            note = f"{len(res['rows'])} coins use this name. Picked {res['why']}."
    if not t:
        return {"state": "none"}
    m, now = t["mint"], time.time()
    t = dict(t)                                          # the checks below fill this copy, not the desk feed
    _, copy, chart, flow, pl, c15, ds = await asyncio.gather(
        _soft(chat.engine.rugs.inspect(m, t, max_age=120), "safety"), _soft(chat._copy(t), "copy"), _none() if quick else _soft(chat._chart(t, asked=True), "chart"),
        _none() if quick else _soft(chat._tape(t, now, uid), "flow"),
        _soft(pools.look(feed, m), "pools"), _soft(_c15(chat, m), "15m candles"), _soft(_dev(chat, t), "dev score", DEV_WAIT_S))
    out = {}

    def put(k, state, text):
        out[k] = {"id": k, "state": state, "text": text}
    if copy is None:
        put("copy", "unknown", "The coin search did not answer.")
    elif copy["state"] == "copy":
        put("copy", "bad", "Looks like a copy: a much bigger coin has the same name.")
        out["copy"]["of"] = _row(copy["of"])
    else:
        put("copy", "ok", f"Same ticker as a bigger coin, {copy['of']['name']}, but another name." if copy["state"] == "ticker"
            else "No bigger coin with this name.")
    if chart:
        put("chart", "bad" if chart["pattern"] in chartread.BAD else "ok" if chart["pattern"] in chartread.GOOD else "meh",
            f"{chart['pattern'].capitalize()}, {chart['score']}/100. " + "; ".join(chart["why"]) + ".")
    else:
        put("chart", "unknown", "Not enough candles yet.")
    rr = rugrisk.assess_tok(t, now)
    line, ok = deskroom._dev_vote(rr)
    past = devhistory.pf_summary(t.get("creator"), m) if t.get("creator") else None
    put("dev", "ok" if ok else "unknown" if "unchecked" in line else "bad", re.sub(r",? ?(?:Not safe, skip|Dev looks fine, buy|I can't vouch for the dev, skip)\.$", "", line).strip()
        + (f" The {past['line']}." if past and past["n"] else ""))
    if ds is None:
        put("devscore", "unknown", "The dev's own trades could not be read. It needs the Helius key, with daily credits left.")
    elif ds["tier"] == "none":
        put("devscore", "unknown", f"No Pump.fun launch in the dev's newest {ds['read']} transactions.")
    else:
        put("devscore", ds["verdict"], devscore.words(ds))
    unk = [u for u in rr.get("not_checked") or [] if u in ("RugCheck / authorities", "holders", "all")]
    why = [r for r in rr.get("reasons") or [] if not r.startswith(("Not checked", "No red flags", "Socials look"))][:3]
    if rr.get("level") != "ok":
        put("safety", "bad", "; ".join(why) or f"Several small flags, risk score {rr.get('score')}.")
    elif unk:
        put("safety", "unknown", "Not checked yet: " + ", ".join(unk) + ".")
    else:
        put("safety", "ok", f"No red flags, risk score {rr.get('score')} of 100.")
    put("pool", *pools.judge(pl, pools._n(t.get("lp_locked_pct")), now))
    fake = deskroom.fake_size(t)
    put("size", "bad" if fake else "unknown" if not t.get("holders") else "ok",
        fake[0].upper() + fake[1:] + "." if fake else "Holder count not known." if not t.get("holders") else f"{t['holders']:,.0f} holders fit its size.")
    if flow is None or "SELL" not in flow[0] and not flow[1]:
        put("flow", "unknown" if flow is None else "meh", flow[0] if flow else "The swaps could not be read.")
    else:
        put("flow", "ok" if flow[1] else "bad", flow[0])
    n = int(t.get("smart_n") or t.get("smart") or 0)
    put("smart", "ok" if n else "meh", f"{n} tracked wallet(s) bought it." if n else "No tracked wallet bought it.")
    story, words = deskroom.narrative(t, chat._trending(m), now)
    put("story", "ok" if story >= deskroom.NARRATIVE_GOOD else "meh", f"{story}/4: {words}.")
    rows = [out[i] for i, *_ in SKILLS]
    bad, unknown = [r["id"] for r in rows if r["state"] == "bad"], [r["id"] for r in rows if r["state"] == "unknown" and r["id"] in MUST]
    if t.get("liq_usd") is None and pl:
        t["liq_usd"] = sum(r["usd"] or 0 for r in pl) or None
    if not c15 and now - (pools._n(t.get("created_ms")) or 0) / 1000 > 6 * 3600:
        c15 = None                                       # an old coin without candles: not read, not "new"
    must = [i for i in bad if i in MUST]
    cap = (59, "the " + must[0] + " check failed") if must else (79, "the " + unknown[0] + " check could not be read") if unknown else None
    dd = ddscore.score({**t, "snipers": deskroom._pct_of(t, "snipers")}, c15, (ds or {}).get("n"), rr.get("level"), cap)
    return {"state": "ok", "dd": {**dd, "text": ddscore.words(dd)}, "coin": _row({**copycat.from_token(t)}), "note": note, "rows": rows,
            "verdict": "skip" if bad else "wait" if unknown else "ok", "bad": bad, "missing": unknown}
