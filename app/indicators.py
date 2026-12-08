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
DIP_RSI_MAX = 90          # dip mode: a clean bounce legitimately pushes RSI up, so only veto a true spike
DIP_MIN_RECOVERY = 0.5    # dip mode: price must win back at least this share of the drop
PB_MIN_LEG_PCT = 3.0      # pullback mode: the run-up into the high must be at least this big to count as an uptrend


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

    def seed(self, mint: str, points) -> None:
        """Start a token's history from the feed's own recent [ts, price] points (its Discover sparkline),
        so the gate can judge it right away. Only used while we hold no history for that mint."""
        if mint in self._t:
            return
        try:
            for ts, px in sorted((float(a), float(b)) for a, b in (points or [])):
                self.record(mint, px, ts)
        except (TypeError, ValueError):
            self._t.pop(mint, None)
            self._seen.pop(mint, None)

    def ticks(self, mint: str) -> list:
        return list(self._t.get(mint) or [])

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
    veto = _rsi_veto(closes, cfg, float(cfg.get("ind_rsi_max") or 0), rollover=True)
    if veto:
        return False, veto
    return True, "momentum ok"


def pullback_gate(ticks: list, closes: list[float], cfg: dict) -> tuple[bool | None, str]:
    """Pullback-in-an-uptrend entry on raw (ts, price) ticks. Go only when, inside the last dip_window_min minutes:
      1. price ran up at least 3% into a high (an uptrend), and the slow EMA is rising with price above it,
      2. it pulled back pb_min_pct..pb_max_pct from that high (deeper than pb_max_pct is dip mode's job),
      3. it bounced at least pb_bounce_pct off the low, the low is at least pb_hold_s old and the bounce holds,
      4. the last candle close is back above the fast EMA, and RSI is not a straight-line spike.
    Returns (ok, reason): True = go, False = no, None = still waiting."""
    pb_min = float(cfg.get("pb_min_pct") or 3)
    pb_max = float(cfg.get("pb_max_pct") or 7)
    bounce_min = float(cfg.get("pb_bounce_pct") or 1.5)
    hold_s = float(cfg.get("pb_hold_s") or 30)
    win = float(cfg.get("dip_window_min") or 5) * 60
    fast, slow = int(cfg.get("ind_ema_fast") or 5), int(cfg.get("ind_ema_slow") or 13)
    if fast >= slow:
        fast = max(1, slow - 1)
    if len(ticks) < 4:
        return None, "building history"
    end = ticks[-1][0]
    w = [(t, p) for t, p in ticks if end - t <= win]
    span = (w[-1][0] - w[0][0]) if len(w) >= 2 else 0
    if len(w) < 4 or span < hold_s + 10:
        return None, f"building history {span:.0f}/{hold_s + 10:.0f}s"
    if len(closes) < slow + 2:
        return None, f"building candles {len(closes)}/{slow + 2}"
    n = len(w)
    hi_i = max(range(n), key=lambda i: (w[i][1], i))
    if hi_i == n - 1:
        return False, "no pullback (price at its high)"
    pre = min(p for _, p in w[:hi_i + 1])
    leg = (w[hi_i][1] / pre - 1) * 100
    if leg < PB_MIN_LEG_PCT:
        return False, f"no uptrend (run-up {leg:.1f}%)"
    lo_i = min(range(hi_i, n), key=lambda i: (w[i][1], i))
    hi, lo, last = w[hi_i][1], w[lo_i][1], w[-1][1]
    pull = (1 - lo / hi) * 100
    if pull < pb_min:
        return False, f"no pullback yet ({pull:.1f}% < {pb_min:g}%)"
    if pull > pb_max:
        return False, f"pullback -{pull:.0f}% too deep (> {pb_max:g}%)"
    es = ema(closes, slow)
    if closes[-1] <= es[-1] or es[-1] <= es[-4]:
        return False, "no uptrend (price under a falling slow EMA)"
    bounce = (last / lo - 1) * 100
    if bounce < bounce_min:
        return False, f"pullback -{pull:.1f}%, waiting for bounce ({bounce:.1f}% < {bounce_min:g}%)"
    age = end - w[lo_i][0]
    if age < hold_s:
        return None, f"pullback -{pull:.1f}%, bounce {age:.0f}/{hold_s:.0f}s"
    floor = lo * (1 + bounce_min / 200)
    recent = [p for t, p in w if end - t <= min(30.0, hold_s / 2)]
    if recent and min(recent) < floor:
        return False, "bounce not holding above the low"
    if closes[-1] < ema(closes, fast)[-1]:
        return False, f"price under EMA{fast}"
    veto = _rsi_veto(closes, cfg, DIP_RSI_MAX, rollover=False)
    if veto:
        return False, veto
    return True, f"pullback -{pull:.1f}% bounced {bounce:.1f}%"


def _rsi_veto(closes: list[float], cfg: dict, rmax: float, rollover: bool) -> str | None:
    rlen = int(cfg.get("ind_rsi_len") or 7)
    rs = [r for r in rsi_series(closes, rlen) if r is not None]
    if not (rmax and rs):
        return None
    now_r = rs[-1]
    if now_r > rmax:
        return f"RSI{rlen} {now_r:.0f} overheated (> {rmax:g})"
    peak = max(rs[-3:])
    if rollover and peak > rmax and now_r < peak - RSI_ROLLOVER_PTS:
        return f"RSI{rlen} rolling over ({peak:.0f} -> {now_r:.0f})"
    return None


def dip_gate(ticks: list, closes: list[float], cfg: dict) -> tuple[bool | None, str]:
    """Dip-recovery entry on raw (ts, price) ticks. Go only when, inside the last dip_window_min minutes:
      1. price fell at least dip_drop_pct from its high,
      2. it has bounced at least dip_bounce_pct off the low, and the low is at least dip_bounce_s old,
      3. it won back at least half of the drop and the bounce is holding above the floor,
      4. the last candle close is back above the fast EMA, and RSI is not a straight-line spike.
    Returns (ok, reason): True = go, False = no (not a dip / falling knife / dead-cat), None = still waiting."""
    drop_min = float(cfg.get("dip_drop_pct") or 8)
    bounce_min = float(cfg.get("dip_bounce_pct") or 3)
    bounce_s = float(cfg.get("dip_bounce_s") or 60)
    win = float(cfg.get("dip_window_min") or 5) * 60
    if len(ticks) < 4:
        return None, "building history"
    end = ticks[-1][0]
    w = [(t, p) for t, p in ticks if end - t <= win]
    span = (w[-1][0] - w[0][0]) if len(w) >= 2 else 0
    if len(w) < 4 or span < bounce_s + 10:
        return None, f"building history {span:.0f}/{bounce_s + 10:.0f}s"
    n = len(w)
    hi_i = max(range(n), key=lambda i: (w[i][1], i))
    if hi_i == n - 1:
        return False, "no dip (price at its high)"
    lo_i = min(range(hi_i, n), key=lambda i: (w[i][1], i))
    hi, lo, last = w[hi_i][1], w[lo_i][1], w[-1][1]
    drop = (1 - lo / hi) * 100
    if drop < drop_min:
        return False, f"no dip (max drop {drop:.1f}% < {drop_min:g}%)"
    bounce = (last / lo - 1) * 100
    if bounce < bounce_min:
        return False, f"dip -{drop:.0f}%, waiting for bounce ({bounce:.1f}% < {bounce_min:g}%)"
    age = end - w[lo_i][0]
    if age < bounce_s:
        return None, f"dip -{drop:.0f}%, bounce {age:.0f}/{bounce_s:.0f}s"
    rec = (last - lo) / (hi - lo) if hi > lo else 0.0
    if rec < DIP_MIN_RECOVERY:
        return False, f"dip -{drop:.0f}%, recovered only {rec * 100:.0f}% (need {DIP_MIN_RECOVERY * 100:.0f}%)"
    floor = lo * (1 + bounce_min / 200)
    recent = [p for t, p in w if end - t <= min(30.0, bounce_s / 2)]
    if recent and min(recent) < floor:
        return False, "bounce not holding above the low"
    fast = int(cfg.get("ind_ema_fast") or 5)
    if len(closes) > fast and closes[-1] < ema(closes, fast)[-1]:
        return False, f"price under EMA{fast}"
    veto = _rsi_veto(closes, cfg, DIP_RSI_MAX, rollover=False)
    if veto:
        return False, veto
    return True, f"dip -{drop:.0f}% recovered {rec * 100:.0f}%"
