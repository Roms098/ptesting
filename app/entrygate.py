"""Entry verification gate (paper agent). Every agent buy must pass it; it logs one line: "✅ verified" or "⛔ skipped: why".

1. Fresh, trusted price: quote <= ENTRY_MAX_AGE_S old, not suspect, DexScreener and GeckoTerminal agree within
   ENTRY_AGREE_PCT, real liquidity >= the preset minimum (GeckoTerminal pool reserve too, when known).
2. Confirmation window: after a coin passes the filters, watch it ENTRY_CONFIRM_S (default 45s) and buy only if the
   price held (>= 97% of the pick price, higher low or holding), 5m buys still beat sells, trading is still active
   (trade count rising) and no big dev/top-holder sell was seen.
3. No chasing: 5m change over chase_m5_max (+80%) or price over chase_low_x (2x) the 15-minute low -> skip.
4. Rug recheck right before the buy (done by the agent with a fresh RugFilter.inspect).
Pure functions: the agent passes the feed's token record and GeckoTerminal cross-check record.
"""
from __future__ import annotations

import os

ENTRY_CONFIRM_S = float(os.environ.get("ENTRY_CONFIRM_S", "45"))
ENTRY_MAX_AGE_S = float(os.environ.get("ENTRY_MAX_AGE_S", "20"))
ENTRY_AGREE_PCT = float(os.environ.get("ENTRY_AGREE_PCT", "25"))
ENTRY_GT_MAX_AGE_S = float(os.environ.get("ENTRY_GT_MAX_AGE_S", "120"))
ENTRY_HOLD_PCT = 97.0          # price must stay >= this % of the price when the coin was picked
ENTRY_WAIT_MAX_S = 150         # no second source by then -> skip


def _f(v):
    try:
        x = float(v)
        return x if x == x else None
    except (TypeError, ValueError):
        return None


def fmt_usd(v) -> str:
    v = _f(v) or 0.0
    return f"${v / 1e6:.2f}M" if v >= 1e6 else f"${v / 1e3:.1f}K" if v >= 1e3 else f"${v:.0f}"


def price_check(tok: dict | None, gt: dict | None, cfg: dict, now: float) -> tuple[str | None, str]:
    """-> (problem or None, detail). problem 'wait:...' means not yet decidable (no second source yet)."""
    if not tok or not _f(tok.get("price_usd")):
        return "no price", ""
    age = now - (tok.get("price_ts") or 0)
    if age > ENTRY_MAX_AGE_S:
        return f"price {age:.0f}s old (max {ENTRY_MAX_AGE_S:.0f}s)", ""
    if tok.get("suspect"):
        return f"price suspect ({tok.get('suspect_why') or 'sources disagree'})", ""
    if tok.get("dead_pool"):
        return "pool drained", ""
    px = float(tok["price_usd"])
    liq_min = float(cfg.get("liq_min") or 0)
    liq = _f(tok.get("liq_usd"))
    if liq_min and (liq is None or liq < liq_min):
        return f"liquidity {fmt_usd(liq) if liq is not None else 'unknown'} < {fmt_usd(liq_min)}", ""
    if not gt or gt.get("stale") or not _f(gt.get("price")) or now - (gt.get("ts") or 0) > ENTRY_GT_MAX_AGE_S:
        return "wait:no GeckoTerminal price yet", ""
    diff = abs(px / float(gt["price"]) - 1) * 100
    if diff > ENTRY_AGREE_PCT:
        return f"DexScreener vs GeckoTerminal differ {diff:.0f}% (max {ENTRY_AGREE_PCT:g}%)", ""
    res = _f(gt.get("reserve"))
    if liq_min and res is not None and res < liq_min:
        return f"GeckoTerminal pool reserve {fmt_usd(res)} < {fmt_usd(liq_min)}", ""
    return None, f"2 sources agree ({diff:.0f}% apart), liq {fmt_usd(liq)}" + (f" (GT {fmt_usd(res)})" if res is not None else "")


def low_15m(tok: dict, now: float, extra: list | None = None) -> float | None:
    pts = [p for p in (tok.get("spark") or []) if p and len(p) >= 2 and now - p[0] <= 900 and _f(p[1])]
    vals = [float(p[1]) for p in pts] + [float(x) for x in (extra or []) if _f(x)]
    return min(vals) if vals else None


def chase_check(tok: dict, cfg: dict, now: float, extra_lows: list | None = None) -> str | None:
    c5 = _f(tok.get("chg_m5"))
    cap = float(cfg.get("chase_m5_max") if cfg.get("chase_m5_max") is not None else 80)
    if cap and c5 is not None and c5 > cap:
        return f"chasing: 5m change {c5:+.0f}% > +{cap:g}%"
    x = float(cfg.get("chase_low_x") if cfg.get("chase_low_x") is not None else 2.0)
    lo, px = low_15m(tok, now, extra_lows), _f(tok.get("price_usd"))
    if x and lo and px and px > lo * x:
        return f"chasing: price {px / lo:.1f}x the 15m low (max {x:g}x)"
    return None


def start_window(tok: dict, now: float) -> dict:
    return {"t0": now, "px0": float(tok["price_usd"]), "low": float(tok["price_usd"]), "last_px": float(tok["price_usd"]),
            "tx0": _tx(tok), "tx24_0": _tx24(tok), "big_sell0": tok.get("big_sell_ts") or 0}


def _tx(tok):
    b, s = _f(tok.get("buys_m5")), _f(tok.get("sells_m5"))
    return (b or 0) + (s or 0) if (b is not None or s is not None) else None


def _tx24(tok):
    b, s = _f(tok.get("buys")), _f(tok.get("sells"))
    return (b or 0) + (s or 0) if (b is not None or s is not None) else None


def observe(w: dict, tok: dict) -> None:
    px = _f(tok.get("price_usd"))
    if px:
        w["low"] = min(w["low"], px)
        w["last_px"] = px


def window_check(w: dict, tok: dict, cfg: dict, now: float) -> tuple[str | None, str]:
    """After the confirmation window: (problem or None, detail). 'wait' while the window runs."""
    need = float(cfg.get("entry_confirm_s") if cfg.get("entry_confirm_s") is not None else ENTRY_CONFIRM_S)
    held_s = now - w["t0"]
    if held_s < need:
        return "wait", ""
    px = float(tok["price_usd"])
    keep = px / w["px0"] * 100
    if keep < ENTRY_HOLD_PCT:
        return f"price fell to {keep:.0f}% of the pick price in {held_s:.0f}s", ""
    lowp = w["low"] / w["px0"] * 100
    holding = lowp >= ENTRY_HOLD_PCT
    higher_low = w["low"] >= w["px0"] * 0.90 and px >= w["low"] * 1.03
    if not (holding or higher_low):
        return f"no higher low (dipped to {lowp:.0f}% and did not bounce)", ""
    b, s = _f(tok.get("buys_m5")), _f(tok.get("sells_m5"))
    if b is None or s is None or b <= s:
        return f"5m buys no longer beat sells ({b if b is not None else '?'} vs {s if s is not None else '?'})", ""
    tx24, tx = _tx24(tok), _tx(tok)
    if w.get("tx24_0") is not None and tx24 is not None:
        if tx24 <= w["tx24_0"]:
            return "trading stalled (no new trades in the window)", ""
        rise = f"+{tx24 - w['tx24_0']:.0f} trades"
    elif w.get("tx0") is not None and tx is not None:
        if tx < w["tx0"] * 0.8:
            return f"trading slowing (5m trades {tx:.0f} < {w['tx0']:.0f})", ""
        rise = f"5m trades {tx:.0f}"
    else:
        rise = "trades n/a"
    if (tok.get("big_sell_ts") or 0) > max(w.get("big_sell0") or 0, w["t0"] - 1):
        return "big dev/top-holder sell during the window", ""
    return None, f"held {keep:.0f}% for {held_s:.0f}s, buys {b:.0f}>{s:.0f}, {rise}"
