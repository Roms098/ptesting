"""🎓 Migrated Token Quality Screener: the coins on Pulse's Migrated column that fit five limits. Reads only, never buys.
Limits from GMGN's public skill (cap $50K-$200K, liquidity over $10K, top 10 / bundles / new wallets each under 20%). A number the desk
does not know never counts as a pass: the coin is shown as "not fully checked"."""
from __future__ import annotations

import asyncio
import logging
import re

from . import coin as coindata
from . import walletage

log = logging.getLogger("ddp.screen")
DEFAULT = {"mc_min": 50_000, "mc_max": 200_000, "liq": 10_000, "top10": 20, "bundlers": 20, "fresh": 20}
SHARES = (("top10", "top 10"), ("bundlers", "bundles"), ("fresh", "new wallets"))
LOOK = 4            # coins that get a free RugCheck report and a new-wallet read per question
WAIT_S = 12.0
_NUM = r"\$?\s*(\d+(?:\.\d+)?)\s*([kmb])?\b"


def _money(n: str, unit: str | None) -> float:
    return float(n) * {"k": 1e3, "m": 1e6, "b": 1e9}.get((unit or "").lower(), 1)


def limits(text: str) -> dict:
    """The five limits, with any number the user wrote instead of the default."""
    out, t = dict(DEFAULT), text.replace(",000", "k")
    m = re.search(r"(?:market ?cap|\bcap|\bmc)\D{0,12}?" + _NUM + r"\s*(?:-|–|—|to|and)\s*" + _NUM, t, re.I)
    if m:
        lo, hi = _money(m[1], m[2] or m[4]), _money(m[3], m[4])
        out["mc_min"], out["mc_max"] = min(lo, hi), max(lo, hi)
    m = re.search(r"liquidity\D{0,20}?" + _NUM, t, re.I)
    if m:
        out["liq"] = _money(m[1], m[2])
    for k, name in (("top10", r"top[- ]?10"), ("bundlers", r"bundle"), ("fresh", r"(?:fresh|new) wallet")):
        m = re.search(name + r"[^,;%]*?(\d+(?:\.\d+)?)\s*%", t, re.I)
        if m:
            out[k] = float(m[1])
    return out


def _f(v) -> float | None:
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def shares(t: dict, extra: dict | None = None) -> dict:
    extra = extra or {}
    return {"top10": extra["top10"] if extra.get("top10") is not None else _f(t.get("top10")), "bundlers": _f(t.get("bundlers")), "fresh": extra.get("fresh")}


def fits(t: dict, lim: dict) -> bool:
    mc, liq = _f(t.get("mc_usd")), _f(t.get("liq_usd"))
    return mc is not None and liq is not None and lim["mc_min"] <= mc <= lim["mc_max"] and liq >= lim["liq"] and t.get("source") != "sample"


def over(sh: dict, lim: dict) -> bool:
    return any(sh[k] is not None and sh[k] >= lim[k] for k, _ in SHARES)


async def _more(coin, t: dict) -> dict:
    """Top 10 without the pools, and the % held by brand-new wallets among the biggest holders (only wallets that could be read)."""
    rep = await coin.report(t["mint"])
    if not rep:
        return {}
    pools = coindata.report_pools(rep, t)
    hs = [h for h in rep.get("topHolders") or [] if isinstance(h, dict) and h.get("owner") and h["owner"] not in pools and h.get("address") not in pools][:10]
    out = {"top10": coindata.report_facts(rep, t)["top10"]}
    if hs:
        await coin.check_fresh([h["owner"] for h in hs])          # reads a few wallets per call, the rest on the second
        new = await coin.check_fresh([h["owner"] for h in hs])
        if all(walletage.info(h["owner"]) for h in hs):
            out["fresh"] = round(sum(_f(h.get("pct")) or 0 for h in hs if h["owner"] in new), 1)
    return out


async def run(feed, coin, lim: dict) -> dict:
    """{"seen", "fit": coins inside cap and liquidity, "rows": [{"t", "shares", "missing"}]}: rows never break a known limit, full passes first."""
    toks = [t for t in (feed.tokens.get(m) for m in feed.lists.get("migrated") or []) if t]
    fit = [t for t in toks if fits(t, lim)]
    left = [t for t in fit if not over(shares(t), lim)]
    left.sort(key=lambda t: (sum(v is None for v in shares(t).values()), -(_f(t.get("liq_usd")) or 0)))
    got: dict[str, dict] = {}

    async def one(t):
        try:
            got[t["mint"]] = await asyncio.wait_for(_more(coin, t), WAIT_S)
        except Exception:  # noqa: BLE001
            log.warning("screen: holders of %s not read", t.get("mint"))
    if coin is not None and hasattr(coin, "report"):
        await asyncio.gather(*(one(t) for t in left[:LOOK]))
    rows = []
    for t in left:
        sh = shares(t, got.get(t["mint"]))
        if not over(sh, lim):
            rows.append({"t": t, "shares": sh, "missing": [n for k, n in SHARES if sh[k] is None]})
    rows.sort(key=lambda r: len(r["missing"]))
    return {"seen": len(toks), "fit": len(fit), "rows": rows}
