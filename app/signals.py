"""Chart BUY / SELL signals from real data. PAPER desk only, display only (never places trades).

Two sources, both strictly causal: the signal on bar i only uses candles and swaps up to the end of bar i, and only
CLOSED bars are evaluated, so a drawn signal never moves or disappears when later bars arrive.
- orderflow: when the bar has real swaps on the desk's tape, the bar is judged with the 📊 Orderflow preset rules
  (orderflow.entry_signal -> BUY, orderflow.exit_signal -> SELL). The footprint window is rebuilt for each bar from
  swaps up to that bar only, with its own price tick, so later swaps cannot change it.
- candle: bars without saved swaps use EMA 9/21 crosses on the OHLCV candles, confirmed by RSI(14) and volume.

Debouncing keeps the chart readable on a phone: signals alternate (BUY, SELL, BUY, ...), and two signals are at least
MIN_GAP_BARS bars apart.
"""
from __future__ import annotations

from . import indicators as ind
from . import orderflow as of

EMA_FAST, EMA_SLOW, RSI_N, VOL_N = 9, 21, 14, 20
WARMUP = EMA_SLOW + 1          # closed bars needed before a candle signal can fire
MIN_GAP_BARS = 3               # at least this many bars between two drawn signals
OF_LOOKBACK = 12               # bars of swaps handed to the footprint per evaluated bar
SELL_RSI_MAX = 50.0
BUY_RSI_LO, BUY_RSI_HI = 50.0, 78.0


def _candle_signals(cs: list) -> dict[int, tuple[str, str]]:
    """index -> (side, reason) from EMA 9/21 cross + RSI + volume, using closed bars cs only."""
    out: dict[int, tuple[str, str]] = {}
    if len(cs) < WARMUP + 1:
        return out
    closes = [float(c[4]) for c in cs]
    ef, es = ind.ema(closes, EMA_FAST), ind.ema(closes, EMA_SLOW)
    rsi = ind.rsi_series(closes, RSI_N)
    vols = [float(c[5] or 0) for c in cs]
    for i in range(WARMUP, len(cs)):
        r = rsi[i]
        if r is None:
            continue
        prev = vols[max(0, i - VOL_N):i]
        avg = sum(prev) / len(prev) if prev else 0.0
        vol_ok = avg <= 0 or vols[i] >= avg
        up = ef[i - 1] <= es[i - 1] and ef[i] > es[i]
        dn = ef[i - 1] >= es[i - 1] and ef[i] < es[i]
        green, red = cs[i][4] >= cs[i][1], cs[i][4] < cs[i][1]
        if up and green and BUY_RSI_LO <= r <= BUY_RSI_HI and vol_ok:
            out[i] = ("buy", f"EMA 9/21 bull cross + RSI {r:.0f}" + (" + vol" if avg > 0 else ""))
        elif (dn and r <= SELL_RSI_MAX) or (ef[i] < es[i] and red and closes[i] < min(float(c[3]) for c in cs[i - 3:i]) and r < 45):
            why = "EMA 9/21 bear cross" if dn else "close under the last 3 lows below EMA 21"
            out[i] = ("sell", f"{why} + RSI {r:.0f}")
    return out


def _orderflow_at(tape: list[dict], cs_by_t: dict, t: int, step: int, cfg: dict) -> tuple[str, str] | None:
    """Orderflow verdict for the closed bar starting at t, from swaps strictly before t + step."""
    end = t + step
    lo_t = t - OF_LOOKBACK * step
    rows = [x for x in tape if lo_t <= x["ts"] < end]
    if not any(t <= x["ts"] < end for x in rows):
        return None
    cands = [c for tt, c in cs_by_t.items() if lo_t <= tt <= t]
    fp = of.footprint(rows, step, candles=cands, max_bars=OF_LOOKBACK + 1)
    fp["bars"] = [b for b in fp["bars"] if b["t"] <= t]       # never look past bar t
    bars = [b for b in fp["bars"] if not b.get("no_ticks")]
    if not bars or bars[-1]["t"] != t:
        return None
    sell = of.exit_signal(fp, cfg)
    if sell:
        return ("sell", sell)
    ok, why = of.entry_signal(fp, cfg, bars[-1].get("c"))
    if ok:
        return ("buy", why.replace("orderflow: ", ""))
    return None


def chart_signals(candles: list, tape: list[dict] | None, step: int, now: float, cfg: dict | None = None) -> list[dict]:
    """[{time, price, side, source, reason, low, high}] oldest first. candles: [[t,o,h,l,c,v]] (MC), oldest first."""
    cs = [c for c in (candles or []) if c and len(c) >= 5 and c[0] + step <= now]    # closed bars only
    cs.sort(key=lambda c: c[0])
    if not cs:
        return []
    tape = [x for x in (tape or []) if x.get("ts") is not None]
    cfg = cfg or {}
    cs_by_t = {int(c[0]): c for c in cs}
    tech = _candle_signals(cs)
    raw = []
    for i, c in enumerate(cs):
        t = int(c[0])
        ofs = _orderflow_at(tape, cs_by_t, t, step, cfg) if tape else None
        if ofs:
            raw.append((i, ofs[0], "orderflow", ofs[1]))
        elif i in tech and not any(t <= x["ts"] < t + step for x in tape):
            raw.append((i, tech[i][0], "candle", tech[i][1]))
    out: list[dict] = []
    last_side, last_i = None, -10 ** 9
    for i, side, src, why in raw:
        if side == last_side or i - last_i < MIN_GAP_BARS:
            continue
        c = cs[i]
        out.append({"time": int(c[0]), "price": c[4], "side": side, "source": src, "reason": why,
                    "low": c[3], "high": c[2]})
        last_side, last_i = side, i
    return out
