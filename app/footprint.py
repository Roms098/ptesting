"""Order-flow footprint for the desk (PAPER only, read-only).

Feed it every swap via FootprintBook.on_trade(mint, swap). swap keys used:
  ts (sec), side ("buy"/"sell"), usd (size); price from price/price_usd/mc_usd/mc,
  or tokens/token_amount (price = usd/tokens), or price_fn(mint) as fallback.
buy  -> ASK volume (aggressive buyer). sell -> BID volume (aggressive seller).
A cell is shown as bid x ask, like the screenshots.
"""
from __future__ import annotations

import math
import time
from collections import deque

IMB_RATIO = 3.0      # ask(level) vs bid(level below) >= 3:1 = buy imbalance
STACK_N = 3          # consecutive imbalanced levels = stacked imbalance
MIN_CANDLE_USD = 300.0


def _f(v):
    try:
        v = float(v)
        return v if math.isfinite(v) and v > 0 else None
    except (TypeError, ValueError):
        return None


class Candle:
    __slots__ = ("t0", "levels", "open", "high", "low", "close")

    def __init__(self, t0):
        self.t0, self.levels = t0, {}
        self.open = self.high = self.low = self.close = None

    def add(self, price, side, usd):
        c = self.levels.setdefault(price, [0.0, 0.0])      # [bid, ask]
        c[1 if side == "buy" else 0] += usd
        if self.open is None:
            self.open = self.high = self.low = price
        self.high, self.low, self.close = max(self.high, price), min(self.low, price), price

    @property
    def bid(self): return sum(v[0] for v in self.levels.values())
    @property
    def ask(self): return sum(v[1] for v in self.levels.values())
    @property
    def delta(self): return self.ask - self.bid
    @property
    def total(self): return self.ask + self.bid

    def poc(self):
        return max(self.levels, key=lambda p: sum(self.levels[p])) if self.levels else None

    def imbalances(self, ratio=IMB_RATIO):
        """Diagonal test. Returns {price: 'buy'|'sell'} (ask vs bid one level below / bid vs ask one above)."""
        ps = sorted(self.levels)
        out = {}
        for i, p in enumerate(ps):
            bid, ask = self.levels[p]
            if i > 0 and ask >= ratio * max(self.levels[ps[i - 1]][0], 1e-9) and ask > 0:
                out[p] = "buy"
            if i < len(ps) - 1 and bid >= ratio * max(self.levels[ps[i + 1]][1], 1e-9) and bid > 0:
                out[p] = "sell" if p not in out else out[p]
        return out

    def stacked(self, n=STACK_N, ratio=IMB_RATIO):
        imb, ps = self.imbalances(ratio), sorted(self.levels)
        best = {"buy": 0, "sell": 0}
        run, kind = 0, None
        for p in ps:
            k = imb.get(p)
            run = run + 1 if k and k == kind else (1 if k else 0)
            kind = k
            if k:
                best[k] = max(best[k], run)
        return {k: v >= n for k, v in best.items()}

    def to_dict(self, tick):
        imb = self.imbalances()
        return {"t0": self.t0, "open": self.open, "high": self.high, "low": self.low, "close": self.close,
                "bid": round(self.bid, 2), "ask": round(self.ask, 2), "delta": round(self.delta, 2),
                "total": round(self.total, 2), "poc": self.poc(), "stacked": self.stacked(),
                "levels": [{"price": p, "bid": round(b, 2), "ask": round(a, 2), "imb": imb.get(p)}
                           for p, (b, a) in sorted(self.levels.items(), reverse=True)]}


class Book:
    def __init__(self, tf_s=60, keep=30, bins=12, price_fn=None):
        self.tf, self.keep, self.bins, self.price_fn = tf_s, keep, bins, price_fn
        self.candles: dict[str, deque] = {}
        self.dropped = 0

    def _price(self, mint, sw):
        for k in ("price", "price_usd", "mc_usd", "mc", "marketCapSol"):
            p = _f(sw.get(k))
            if p:
                return p
        tok = _f(sw.get("tokens") or sw.get("token_amount") or sw.get("tokenAmount"))
        usd = _f(sw.get("usd"))
        if tok and usd:
            return usd / tok
        return _f(self.price_fn(mint)) if self.price_fn else None

    def _bin(self, mint, price):
        """Round price to ~`bins` levels per candle range using 3 significant steps of the price."""
        mag = 10 ** (math.floor(math.log10(price)) - 2)
        return round(round(price / mag) * mag, 12)

    def on_trade(self, mint, sw):
        side, usd = sw.get("side"), _f(sw.get("usd"))
        if side not in ("buy", "sell") or not usd:
            self.dropped += 1
            return
        price = self._price(mint, sw)
        if not price:
            self.dropped += 1
            return
        ts = _f(sw.get("ts")) or time.time()
        t0 = int(ts // self.tf * self.tf)
        dq = self.candles.setdefault(mint, deque(maxlen=self.keep))
        if not dq or dq[-1].t0 != t0:
            dq.append(Candle(t0))
        dq[-1].add(self._bin(mint, price), side, usd)

    def get(self, mint, n=10):
        return [c.to_dict(None) for c in list(self.candles.get(mint, []))[-n:]]

    def summary(self, mint):
        """Compact read for the Lab agent: action + last-candle delta/total + stacked flags. None = no data yet."""
        cs = self.candidates_for(mint)
        if not cs:
            return None
        cur, sig = cs[-1], self.signal(mint)
        st = cur.stacked()
        return {"action": sig["action"], "reason": sig["reason"], "delta": round(cur.delta, 2),
                "total": round(cur.total, 2), "stacked_buy": st["buy"], "stacked_sell": st["sell"]}

    def candidates_for(self, mint):
        return list(self.candles.get(mint, []))

    def signal(self, mint, now=None):
        """Paper entry/exit read from the last two candles. -> {'action','reason'}"""
        cs = list(self.candles.get(mint, []))
        if len(cs) < 2:
            return {"action": "wait", "reason": "need 2 candles"}
        prev, cur = cs[-2], cs[-1]
        if cur.total < MIN_CANDLE_USD:
            return {"action": "wait", "reason": "thin volume"}
        st, poc = cur.stacked(), prev.poc()
        if st["buy"] and cur.delta > 0 and cur.close and poc and cur.close > poc:
            return {"action": "buy", "reason": "stacked buy imbalance, +delta, above prev POC"}
        if st["sell"] and cur.delta < 0 and cur.close and poc and cur.close < poc:
            return {"action": "sell", "reason": "stacked sell imbalance, -delta, below prev POC"}
        if cur.close and prev.close and cur.close > prev.close and cur.delta < 0:
            return {"action": "caution", "reason": "price up but delta negative (divergence)"}
        if cur.close and prev.close and cur.close < prev.close and cur.delta > 0:
            return {"action": "caution", "reason": "price down but delta positive (absorption)"}
        return {"action": "wait", "reason": "no setup"}
