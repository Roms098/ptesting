"""₿ BTC tab, also for the other coins in COINS: a 0-100 score on real Binance candles, the paper trades that score would have made, and news.

Rules only, no AI model: five checks, up to 20 points each, for the long or the short side. 70+ is a signal.
Reads public market data, never places an order and never touches the desk's SOL balance.
Every bar is judged only on what was known when it closed, so replay shows what you would have seen.
"""
from __future__ import annotations

import asyncio
import math
import re
import time
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime

from . import btcind
from .indicators import ema, rsi_series

HOSTS = ("https://data-api.binance.vision", "https://api.binance.com")
COINS = ("BTC", "ETH", "SOL", "XRP", "DOGE", "BNB", "SUI", "LINK", "AVAX", "ADA", "LTC", "BCH", "TRX", "DOT", "NEAR", "HBAR", "XLM", "UNI", "AAVE")
TFS = {"5m": 300, "15m": 900, "1h": 3600}
H4_S = 14400
WARMUP = 200              # bars the 200 average needs before the first score
LIMIT = 1000              # Binance's most per request
CACHE_S, H4_CACHE_S, NEWS_CACHE_S = 8, 120, 300

SIGNAL = 70
ADX_FULL = 25             # trend strength worth the full 20 points
VOL_FULL = 1.5            # so is volume 1.5x the last 20 bars
WILD_PCT, WILD_LOOK = 90, 500   # no new trade while the swings are wilder than 90% of the last 500 bars
STOP_ATR, T1_R, T2_R = 1.5, 1.5, 3.0
START, RISK, FEE = 10_000.0, 0.01, 0.001   # play dollars, share risked per trade, fee per side
MAX_SIZE = 2.0                             # a trade is never bigger than 2x the balance
SWING = 5                                  # bars on each side of a swing high / low


def wilder(vals: list[float], n: int) -> list[float]:
    out: list[float] = []
    for i, v in enumerate(vals):
        out.append(v if i == 0 else out[-1] + (v - out[-1]) / min(i + 1, n))
    return out


def atr_adx(bars: list[list[float]], n: int = 14):
    """(atr, adx, +DI minus -DI) per bar, Wilder."""
    tr, up, dn = [], [], []
    for i, (_, _, h, l, _, _) in enumerate(bars):
        if i == 0:
            tr.append(h - l), up.append(0.0), dn.append(0.0)
            continue
        ph, pl, pc = bars[i - 1][2], bars[i - 1][3], bars[i - 1][4]
        u, d = h - ph, pl - l
        tr.append(max(h - l, abs(h - pc), abs(l - pc)))
        up.append(u if u > d and u > 0 else 0.0)
        dn.append(d if d > u and d > 0 else 0.0)
    atr, up, dn = wilder(tr, n), wilder(up, n), wilder(dn, n)
    dx = [100 * abs(u - d) / (u + d) if u + d else 0.0 for u, d in zip(up, dn)]
    return atr, wilder(dx, n), [u - d for u, d in zip(up, dn)]


def h4_trend(h4: list[list[float]]) -> list[tuple[float, str]]:
    """[(time the 4h candle closed, "L" or "S")]"""
    closes = [b[4] for b in h4]
    return [(b[0] + H4_S, "L" if f > s else "S") for b, f, s in zip(h4, ema(closes, 20), ema(closes, 50))]


def structure(bars: list[list[float]]) -> list[list]:
    """Breaks of structure: a close beyond the last confirmed swing. [[bar, "L"|"S", level]]"""
    out, hi, lo = [], None, None
    for i in range(len(bars)):
        j = i - SWING                       # a swing is only known SWING bars later
        if j >= SWING:
            win = bars[j - SWING:i + 1]
            if bars[j][2] == max(b[2] for b in win):
                hi = bars[j][2]
            if bars[j][3] == min(b[3] for b in win):
                lo = bars[j][3]
        if hi and bars[i][4] > hi:
            out.append([i, "L", hi])
            hi = None
        if lo and bars[i][4] < lo:
            out.append([i, "S", lo])
            lo = None
    return out


def digits(p: float) -> int:
    """Decimals worth keeping: 2, and more for coins under $10, so a stop on DOGE is not rounded away."""
    return 2 if p >= 10 else 4 - math.floor(math.log10(p)) if p > 0 else 2


def sign(x: float) -> int:
    return (x > 0) - (x < 0)


def part(x: float, full: float) -> int:
    """x as points out of 20, full marks from `full` up (same below zero)."""
    return round(max(-1.0, min(1.0, x / full)) * 20)


def analyse(bars: list[list[float]], h4: list[list[float]], tf_s: int, now: float) -> dict:
    """bars: [open time s, o, h, l, c, volume], oldest first. The last one may still be forming: it gets a score, never a trade."""
    closes = [b[4] for b in bars]
    e20, e50, e200, rsi = ema(closes, 20), ema(closes, 50), ema(closes, 200), rsi_series(closes, 14)
    atr, adx, di = atr_adx(bars)
    trend4, k = h4_trend(h4), -1
    pts, vol, longs, shorts, wild, size = [], [], [], [], [], []
    for i, (t, o, _, _, c, v) in enumerate(bars):
        while k + 1 < len(trend4) and trend4[k + 1][0] <= min(t + tf_s, now):
            k += 1
        prev = [b[5] for b in bars[max(0, i - 20):i]]
        avg = sum(prev) / len(prev) if prev else 0
        vol.append(v / avg if avg else 0.0)
        up = sum(w for w, e in ((8, e20[i]), (5, e50[i]), (7, e200[i])) if c > e)
        dn = sum(w for w, e in ((8, e20[i]), (5, e50[i]), (7, e200[i])) if c < e)
        mom = part((rsi[i] or 50) - 50, 10)
        p = [up, dn, mom, part(adx[i], ADX_FULL) * sign(di[i]), part(vol[i], VOL_FULL) * sign(c - o),
             0 if k < 0 else 20 if trend4[k][1] == "L" else -20]          # above 0 = points for long, below = for short
        pts.append(p)
        longs.append(up + sum(x for x in p[2:] if x > 0))
        shorts.append(dn - sum(x for x in p[2:] if x < 0))
        size.append(atr[i] / c)
        past = size[-WILD_LOOK:]
        wild.append(round(100 * sum(x < size[-1] for x in past) / len(past)))
    start, dec = min(WARMUP, len(bars)), digits(closes[-1]) if closes else 2
    closed = len(bars) - (not bars or bars[-1][0] + tf_s > now)
    trades, bal = simulate(bars, atr, longs, shorts, wild, start, tf_s, now)

    def cut(a, d=2):
        return [round(x, d) for x in a[start:]]
    for tr in trades:
        for f in ("i", "out_i"):
            if tr[f] is not None:
                tr[f] -= start
    done = [t for t in trades if t["out_i"] is not None]
    return {
        "bars": bars[start:], "e20": cut(e20, dec), "e50": cut(e50, dec), "e200": cut(e200, dec),
        "rsi": cut([50 if x is None else x for x in rsi], 1), "adx": cut(adx, 1), "atr": cut(atr, dec + 1), "vol": cut(vol, 1),
        "pts": pts[start:], "wild": wild[start:], "bal": bal[start:], "trades": trades,
        "bos": [[i - start, s, p] for i, s, p in structure(bars) if i >= start],
        "ind": btcind.indicators(bars, {"atr": atr, "adx": adx, "di": di, "rsi": rsi, "vol": vol}, start, closed, dec, tf_s),
        "closed": bool(bars) and bars[-1][0] + tf_s <= now,
        "stats": {"n": len(done), "won": sum(t["pnl"] > 0 for t in done),
                  "avg_r": round(sum(t["r"] for t in done) / len(done), 2) if done else None},
        "rules": {"signal": SIGNAL, "start": START, "risk": RISK, "fee": FEE, "wild": WILD_PCT},
    }


def simulate(bars, atr, longs, shorts, wild, start: int, tf_s: int, now: float):
    """One paper trade at a time: in at the close of the first bar that reaches SIGNAL in a calm enough market, all out at
    target 2 or the stop. If one bar touches both, the stop wins. bal = balance with the open trade at that bar's close."""
    cash, trades, bal, tr, was = START, [], [], None, "-"
    for i, (t, o, h, l, c, _) in enumerate(bars):
        if i < start:
            bal.append(cash)
            continue
        final = t + tf_s <= now
        side = "L" if longs[i] >= SIGNAL else "S" if shorts[i] >= SIGNAL else "-"
        if wild[i] > WILD_PCT:
            side = "-"
        if tr:
            up, px = tr["side"] == "L", None
            if (l <= tr["stop"]) if up else (h >= tr["stop"]):
                px, why = (min if up else max)(tr["stop"], o), "stopped"     # a gap through the stop fills at the open
            elif (h >= tr["t2"]) if up else (l <= tr["t2"]):
                px, why = tr["t2"], "target"
            if px is not None:
                got = tr["qty"] * (px - tr["entry"]) * (1 if up else -1) - tr["qty"] * px * FEE
                cash += got
                pnl = got - tr["fee"]
                tr.update(out_i=i, out=px, why=why, pnl=round(pnl, 2), r=round(pnl / tr["risk"], 2))
                tr = None
        if final and tr is None and side != "-" and side != was and atr[i] > 0 and cash > 0:
            d, gap = (1 if side == "L" else -1), atr[i] * STOP_ATR
            qty = min(cash * RISK / gap, cash * MAX_SIZE / c)
            tr = {"i": i, "side": side, "score": max(longs[i], shorts[i]), "entry": c, "stop": round(c - d * gap, digits(c)),
                  "t1": round(c + d * gap * T1_R, digits(c)), "t2": round(c + d * gap * T2_R, digits(c)), "qty": qty, "risk": qty * gap,
                  "fee": qty * c * FEE, "out_i": None, "out": None, "why": "", "pnl": None, "r": None}
            cash -= tr["fee"]
            trades.append(tr)
        if final:
            was = side
        bal.append(round(cash + (tr["qty"] * (c - tr["entry"]) * (1 if tr["side"] == "L" else -1) if tr else 0), 2))
    return trades, bal


# ---------------------------------------------------------------- news
NEWS = (("CoinDesk", "https://www.coindesk.com/arc/outboundfeeds/rss/"), ("Cointelegraph", "https://cointelegraph.com/rss"))
NAMES = {"BTC": re.compile(r"\b(bitcoin(?! cash)|btc)\b", re.I), "ETH": re.compile(r"\b(ethereum|ether|eth)\b", re.I), "SOL": re.compile(r"\bsolana\b|\bSOL\b|\$sol\b", re.I),
    "XRP": re.compile(r"\b(xrp|ripple)\b", re.I),
    "DOGE": re.compile(r"\b(dogecoin|doge)\b", re.I),
    "BNB": re.compile(r"\b(bnb|binance coin)\b", re.I),
    "SUI": re.compile(r"\bSUI\b|\bSui\b"),
    "LINK": re.compile(r"(?i:\bchainlink\b)|\bLINK\b"),
    "AVAX": re.compile(r"\b(avalanche|avax)\b", re.I),
    "ADA": re.compile(r"(?i:\bcardano\b)|\bADA\b"),
    "LTC": re.compile(r"\b(litecoin|ltc)\b", re.I),
    "BCH": re.compile(r"\b(bitcoin cash|bch)\b", re.I),
    "TRX": re.compile(r"\b(tron|trx)\b", re.I),
    "DOT": re.compile(r"(?i:\bpolkadot\b)|\bDOT\b"),
    "NEAR": re.compile(r"(?i:\bnear protocol\b)|\bNEAR\b"),
    "HBAR": re.compile(r"\b(hedera|hbar)\b", re.I),
    "XLM": re.compile(r"\b(stellar lumens?|xlm)\b", re.I),
    "UNI": re.compile(r"(?i:\buniswap\b)|\bUNI\b"),
    "AAVE": re.compile(r"\baave\b", re.I),
}
ABOUT = re.compile(r"\b(fed|fomc|etfs?|crypto|inflation|cpi|rate (?:cut|hike|decision)s?)\b", re.I)
TAGS = (  # first match wins: (what the headline says, tag, plain words)
    (re.compile(r"\b(fed|fomc|cpi|inflation|payrolls|jobs report|rate (?:cut|hike|decision)s?)\b", re.I), "Risk event",
     "Rates and inflation news can move the price fast, both ways."),
    (re.compile(r"\b(hack(?:ed|er|ers)?|exploit(?:ed)?|stolen|drained|bankrupt(?:cy)?|sues|sued|lawsuit|liquidat\w+)\b", re.I), "Careful",
     "Bad news for someone. Check if it touches this coin."),
)


ETF = re.compile(r"\betfs?\b", re.I)
FLOW = re.compile(r"\b(?:(inflows?|pull in|draws?|attracts?|adds?)|(outflows?|loses?|bleeds?|sheds?))\b", re.I)


def read_tag(title: str) -> tuple[str, str]:
    m = FLOW.search(title) if ETF.search(title) else None     # the first flow word is the news ("draw $282M, reversing outflows")
    if m:
        return ("Helps longs", "Big funds are buying.") if m[1] else ("Helps shorts", "Big funds are selling.")
    return next(((t, n) for rx, t, n in TAGS if rx.search(title)), ("", ""))


def read_news(source: str, xml: str) -> list[dict]:
    out = []
    for it in ET.fromstring(xml).iter("item"):
        title, link = (it.findtext("title") or "").strip(), (it.findtext("link") or "").strip()
        try:
            ts = int(parsedate_to_datetime(it.findtext("pubDate") or "").timestamp())
        except (TypeError, ValueError):
            continue
        if not title or not link.startswith("https://"):
            continue
        coins = [c for c, rx in NAMES.items() if rx.search(title)] or (list(COINS) if ABOUT.search(title) else [])   # no coin named: market news
        if not coins:
            continue
        tag, note = read_tag(title)
        out.append({"title": title[:200], "link": link, "source": source, "ts": ts, "tag": tag, "note": note, "coins": coins})
    return out


class BtcDesk:
    def __init__(self, client):
        self.client = client
        self._c: dict = {}
        self._lock = asyncio.Lock()

    async def _klines(self, tf: str, limit: int, coin: str = "BTC", since: int = 0) -> list[list[float]]:
        err = None
        for host in HOSTS:
            try:
                r = await self.client.get(host + "/api/v3/klines", timeout=8, params={
                    "symbol": coin + "USDT", "interval": tf, "limit": limit, **({"startTime": since * 1000} if since else {})})
                r.raise_for_status()
                return [[int(k[0]) // 1000] + [float(x) for x in k[1:6]] for k in r.json()]
            except Exception as e:  # noqa: BLE001
                err = e
        raise RuntimeError(f"Binance: {type(err).__name__}")

    async def _cached(self, key: str, ttl: float, make):
        """Fresh for ttl seconds; if the source fails, the last good answer with its age."""
        at, val = self._c.get(key, (0, None))
        if val is None or time.time() - at >= ttl:
            try:
                val, at = await make(), time.time()
                self._c[key] = (at, val)
            except Exception:  # noqa: BLE001
                if val is None:
                    raise
        return val, time.time() - at

    async def four_hours(self, coin: str = "BTC") -> list:
        return (await self._cached(coin + "4h", H4_CACHE_S, lambda: self._klines("4h", 500, coin)))[0]

    async def candles(self, tf: str, coin: str, since: int, tf_s: int) -> list:
        """Every candle from `since` on, page by page."""
        bars = []
        while True:
            page = await self._klines(tf, LIMIT, coin, since)
            bars += page
            if len(page) < LIMIT:
                return bars
            since = page[-1][0] + tf_s

    async def chart(self, tf: str, coin: str = "BTC") -> dict:
        async with self._lock:              # two open pages = one request
            h4 = await self.four_hours(coin)

            async def make():
                return await asyncio.to_thread(analyse, await self._klines(tf, LIMIT, coin), h4, TFS[tf], time.time())
            d, age = await self._cached(coin + tf, CACHE_S, make)
        return {**d, "coin": coin, "tf": tf, "tf_s": TFS[tf], "age_s": round(age)}

    async def breakout(self) -> dict:
        from . import breakout as bo

        async def make():
            got = await asyncio.gather(*(self.candles("4h", c, bo.BEGIN - bo.WARM * bo.TF_S, bo.TF_S) for c in bo.COINS))
            return await asyncio.to_thread(bo.report, dict(zip(bo.COINS, got)), time.time())
        async with self._lock:
            d, age = await self._cached("breakout", H4_CACHE_S, make)
        return {**d, "age_s": round(age)}

    async def news(self, coin: str = "BTC") -> dict:
        async def one(source, url):
            async def make():
                r = await self.client.get(url, timeout=8, follow_redirects=True, headers={"User-Agent": "Mozilla/5.0 (paper desk)"})
                r.raise_for_status()
                return read_news(source, r.text[:2_000_000])
            return (await self._cached(source, NEWS_CACHE_S, make))[0]
        got = await asyncio.gather(*(one(*n) for n in NEWS), return_exceptions=True)
        items = [x for g in got if isinstance(g, list) for x in g if coin in x["coins"]]
        return {"items": sorted(items, key=lambda x: -x["ts"])[:40],
                "failed": [n[0] for n, g in zip(NEWS, got) if not isinstance(g, list)]}
