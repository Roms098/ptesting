"""Short-term momentum indicators for the paper agent. Pure Python, no network, no extra dependencies.

The feeds only give snapshot stats, so the agent records the price it sees on every tick (about every 3s)
and rolls those ticks into small candles (default 15s). On top of the candle closes we compute:
  * EMA fast/slow cross  - "is the token still going up right now" (entry confirmation)
  * RSI (short length)   - "don't chase": veto entries when the move is already overheated or rolling over
The gate is OFF by default (cfg "ind_gate"). It never buys by itself; it can only veto an entry that already
passed every other filter, and it waits (no entry) until enough candles exist.
"""
from __future__ import annotations

from collections import deque

MAX_TICKS = 1200          # per token: ~1h of 3s ticks
HISTORY_TTL_S = 900       # forget a token this long after we last saw it
RSI_ROLLOVER_PTS = 10     # RSI this far under its recent peak while the peak was overheated = rolling over


def ema(values: list[float], n: int) -> list[float]:
    """Exponential moving average series (same length as values), seeded with the first value."""
    if not values:
        return []
    k = 2.0 / (max(1, int(n)) + 1)
    out = [values[0]]
    for v in values[1:]:
        out.append(v * k + out[-1] * (1 - k))
    return out


def rsi_series(values: list[float], n: int) -> list[float | None]:
    """Wilder RSI per point. None until n+1 closes exist."""
    n = max(2, int(n))
    out: list[float | None] = [None] * len(values)
    if len(values) <= n:
        return out
    gains = losses = 0.0
    for i in range(1, n + 1):
        d = values[i] - values[i - 1]
        gains += max(d, 0.0)
        losses += max(-d, 0.0)
    ag, al = gains / n, losses / n

    def val(g, l):
        if l == 0:
            return 100.0 if g > 0 else 50.0
        return 100.0 - 100.0 / (1 + g / l)

    out[n] = val(ag, al)
    for i in range(n + 1, len(values)):
        d = values[i] - values[i - 1]
        ag = (ag * (n - 1) + max(d, 0.0)) / n
        al = (al * (n - 1) + max(-d, 0.0)) / n
        out[i] = val(ag, al)
    return out


def candle_closes(ticks, candle_s: float) -> list[float]:
    """Last price of each candle_s bucket (oldest first). The forming bucket counts as the latest close."""
    closes: list[float] = []
    cur = None
    for ts, px in ticks:
        b = int(ts // candle_s)
        if b != cur:
            closes.append(px)
            cur = b
        else:
            closes[-1] = px
    return closes


class TickBook:
    """Per-mint price history, filled by the agent each tick (only while the gate is on)."""

    def __init__(self):
        self._t: dict[str, deque] = {}
        self._seen: dict[str, float] = {}

    def record(self, mint: str, px: float | None, ts: float) -> None:
        if not px or px <= 0:
            return
        d = self._t.get(mint)
        if d is None:
            d = self._t[mint] = deque(maxlen=MAX_TICKS)
        if d and ts < d[-1][0]:
            return                      # ignore out-of-order timestamps
        d.append((ts, float(px)))
        self._seen[mint] = ts

    def prune(self, now: float) -> None:
        for m in [m for m, s in self._seen.items() if now - s > HISTORY_TTL_S]:
            self._t.pop(m, None)
            self._seen.pop(m, None)

    def closes(self, mint: str, candle_s: float) -> list[float]:
        return candle_closes(self._t.get(mint) or [], max(1.0, float(candle_s)))

    def clear(self) -> None:
        self._t.clear()
        self._seen.clear()


def momentum_gate(closes: list[float], cfg: dict) -> tuple[bool | None, str]:
    """Entry gate on candle closes. Returns (ok, reason): True = go, False = veto, None = not enough candles yet."""
    fast, slow = int(cfg.get("ind_ema_fast") or 5), int(cfg.get("ind_ema_slow") or 13)
    if fast >= slow:
        fast = max(1, slow - 1)
    rlen = int(cfg.get("ind_rsi_len") or 7)
    need = max(slow, rlen + 3) + 1
    if len(closes) < need:
        return None, f"building candles {len(closes)}/{need}"
    ef, es = ema(closes, fast), ema(closes, slow)
    if not (ef[-1] > es[-1]):
        return False, f"EMA{fast} not above EMA{slow}"
    if closes[-1] < es[-1]:
        return False, f"price under EMA{slow}"
    rmax = float(cfg.get("ind_rsi_max") or 0)
    rs = [r for r in rsi_series(closes, rlen) if r is not None]
    if rmax and rs:
        now_r = rs[-1]
        if now_r > rmax:
            return False, f"RSI{rlen} {now_r:.0f} overheated (> {rmax:g})"
        peak = max(rs[-3:])
        if peak > rmax and now_r < peak - RSI_ROLLOVER_PTS:
            return False, f"RSI{rlen} rolling over ({peak:.0f} -> {now_r:.0f})"
    return True, "momentum ok"
