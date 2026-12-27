"""Footprint for the ₿ BTC tab: dollars sold at the bid x bought at the ask per price level, inside each live candle.

Built from Binance's public one-second candles, which split volume into taker buys and the rest. Each second's buys and
sells are placed at their own average price in that second, so totals are exact and a price is right to within one second.
It only shows what traded. It is not part of the score and the paper trades do not read it.
"""
from __future__ import annotations

import asyncio
import math
import time

from . import btcdesk as B
from .orderflow import footprint

BARS = 12
ROWS = 40                   # price levels to aim for across all candles
CHUNK, SUB = 900, 300       # seconds per request, and the smallest candle a request is split into
KEEP = 160                  # finished requests kept in memory: 12 one-hour candles of all three coins
LATE = 5                    # a chunk is final this long after its end


def compress(rows: list, start: int) -> dict:
    """One-second candles -> {candle start: [open, close, {(price, side): dollars}]}, prices in steps of about 1/50,000."""
    out: dict = {}
    for k in rows:
        t, vol, usd, bvol, busd = int(k[0]) // 1000, float(k[5]), float(k[7]), float(k[9]), float(k[10])
        if vol <= 0:
            continue
        sub = out.setdefault(start + (t - start) // SUB * SUB, [float(k[1]), 0.0, {}])
        sub[1] = float(k[4])
        for side, v, u in (("buy", bvol, busd), ("sell", vol - bvol, usd - busd)):
            if v > 1e-9 and u > 0:
                p = u / v
                fine = 10.0 ** (math.floor(math.log10(p)) - 4)
                key = (round(math.floor(p / fine + 1e-9) * fine, 8), side)
                sub[2][key] = sub[2].get(key, 0.0) + u
    return out


def build(chunks: list[dict], step: int) -> dict:
    subs = sorted((t, s) for c in chunks for t, s in c.items())
    trades = [{"ts": t, "side": side, "usd": u, "mc": p} for t, s in subs for (p, side), u in s[2].items()]
    ends: dict = {}
    for t, s in subs:
        ends.setdefault(t // step * step, [s[0], s[1]])[1] = s[1]
    total = sum(x["usd"] for x in trades)
    # an imbalance must also be worth at least 1/40 of an average candle, so a quiet price level cannot shout
    fp = footprint(trades, step, max_bars=BARS, rows=ROWS, min_usd=total / max(1, len(ends)) / 40)
    bars, run = [], 0.0
    for b in fp["bars"]:
        run += b["delta"]
        b["levels"][0]["sell_imb"] = b["levels"][-1]["buy_imb"] = False     # the ends have no neighbour to compare with
        bars.append({"t": b["t"], "o": ends[b["t"]][0], "c": ends[b["t"]][1], "buy": b["buy"], "sell": b["sell"], "delta": b["delta"],
                     "run": round(run, 2), "total": b["total"], "poc": b["poc"],
                     "levels": [[x["p"], x["sell"], x["buy"], 1 if x["buy_imb"] else 0, 1 if x["sell_imb"] else 0] for x in b["levels"]]})
    return {"tick": fp["tick"], "bars": bars}


class Flow:
    def __init__(self, client):
        self.client = client
        self._chunks: dict = {}
        self._c: dict = {}
        self._lock = asyncio.Lock()
        self._few = asyncio.Semaphore(6)

    async def _chunk(self, coin: str, start: int) -> dict:
        if (coin, start) in self._chunks:
            return self._chunks[coin, start]
        err = None
        async with self._few:
            for host in B.HOSTS:
                try:
                    asked = time.time()
                    r = await self.client.get(host + "/api/v3/klines", timeout=10, params={
                        "symbol": coin + "USDT", "interval": "1s", "limit": 1000, "startTime": start * 1000, "endTime": (start + CHUNK) * 1000 - 1})
                    r.raise_for_status()
                    got = compress(r.json(), start)
                    if got and asked >= start + CHUNK + LATE:
                        self._chunks[coin, start] = got
                    return got
                except Exception as e:  # noqa: BLE001
                    err = e
        raise RuntimeError(f"Binance: {type(err).__name__}")

    async def get(self, coin: str, tf: str) -> dict:
        step = B.TFS[tf]
        async with self._lock:
            at, val = self._c.get(coin + tf, (0, None))
            if val is None or time.time() - at >= B.CACHE_S:
                now = int(time.time())
                first = now // step * step - (BARS - 1) * step
                chunks = await asyncio.gather(*(self._chunk(coin, s) for s in range(first // CHUNK * CHUNK, now + 1, CHUNK)))
                val = await asyncio.to_thread(build, chunks, step)
                self._c[coin + tf] = (time.time(), val)
                for k in list(self._chunks)[:-KEEP]:
                    del self._chunks[k]
        return {**val, "coin": coin, "tf": tf, "tf_s": step}
