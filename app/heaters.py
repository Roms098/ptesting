"""🔥 Heaters: tokens whose short-window trading is heating up, ranked by our own score.

Clean-room: uses only data the desk already has (DexScreener 5m/1h windows, sparkline ticks,
smart-wallet flags). No external heaters service is called.
Score 0-100 = volume acceleration (5m vs the 1h per-5m pace) + buy pressure (5m buys share)
+ price momentum (5m change, recent sparkline) + smart-wallet buys.

⚡ Fast heat (HEAT_FAST=on|shadow|off): the 5m windows dilute a spike in the last minute, so we also keep a few
per-mint snapshots of the cumulative txn / buys / sells / volume counters between feed polls and read the last ~60s
off them (no extra HTTP: the snapshots are taken from the data the feed already fetched). A coin is "fast hot" when
its last minute has real tx and volume velocity against its own 5m pace, is buy-heavy and price is rising.
  off    = legacy score only (no snapshots kept)
  shadow = snapshots + a first-heated log (/api/heat/log), but the score and list are unchanged
  on     = fast heat is blended into the score, so a coin can enter Heaters before the 5m window catches up
"""
from __future__ import annotations

import os
import time
from collections import deque

MODE = os.environ.get("HEAT_FAST", "off").strip().lower()      # off | shadow | on
if MODE not in ("off", "shadow", "on"):
    MODE = "off"

HEAT_MIN_VOL_M5 = 500.0     # ignore dust
HEAT_MIN_ACCEL = 1.5        # 5m volume must be >= 1.5x the 1h average 5m bucket
HEAT_KEEP_S = 600           # remember when a token started heating (for "Newest" sort)

def _env(name: str, default: float) -> float:
    try:
        return float(os.environ.get(name, default))
    except (TypeError, ValueError):
        return default

FAST_MIN_LIQ = _env("HEAT_FAST_MIN_LIQ", 4000)      # $ liquidity floor (thin pools spike on one buy)
FAST_MIN_TX = _env("HEAT_FAST_MIN_TX", 6)           # txns inside the ~60s window
FAST_MIN_TX_MIN = _env("HEAT_FAST_MIN_TX_MIN", 8)   # txns per minute
FAST_MIN_BUY = _env("HEAT_FAST_MIN_BUY", 0.60)      # buy share of the last minute; sell-heavy minute = not heating
FAST_MIN_VOL_MIN = _env("HEAT_FAST_MIN_VOL_MIN", 400)   # $ volume per minute
FAST_MIN_VOL_X = _env("HEAT_FAST_MIN_VOL_X", 2.0)   # 1-minute volume pace vs the 5m pace
FAST_MIN_PX = _env("HEAT_FAST_MIN_PX", 1.0)         # % price change over ~60s; falling = not heating
FAST_LIST_MIN = _env("HEAT_FAST_LIST_MIN", 40)      # a fast-only coin needs this fast score to enter the list
FAST_BASE_MIN_S, FAST_BASE_MAX_S, FAST_STALE_S = 45.0, 150.0, 60.0
ALERT_SCORE = _env("HEAT_ALERT_MIN", 60)            # same bar the alert tracker uses
SNAP_KEEP = 20


def _f(v):
    try:
        return None if v is None else float(v)
    except (TypeError, ValueError):
        return None


def _spark_momentum(t: dict, now: float, window_s: float = 120) -> float | None:
    pts = [p for p in (t.get("spark") or []) if p and len(p) >= 2 and now - p[0] <= window_s]
    if len(pts) < 2 or not pts[0][1]:
        return None
    return (pts[-1][1] / pts[0][1] - 1) * 100


# --------------------------------------------------------------------------- per-mint snapshots (no network)
SNAPS: dict[str, deque] = {}        # mint -> deque of (ts, px, {win: (tx, buys, sells, vol)})
FIRST: dict[str, float] = {}        # mint -> ts it first started heating (blended score in "on", legacy score otherwise)
LOG: dict[str, dict] = {}           # mint -> first-heated record, old score vs fast heat (measurement)
LOG_MAX = 600
_WINS = (("h1", 3600.0), ("h6", 21600.0), ("h24", 86400.0))


def observe(t: dict, now: float | None = None) -> None:
    """Remember the cumulative counters the feed just fetched, so the last ~60s can be read off later."""
    if MODE == "off" or t.get("source") == "sample" or not t.get("mint"):
        return
    now = time.time() if now is None else now
    wins = {}
    for w, _ in _WINS:
        b, s_, v = _f(t.get(f"buys_{w}")), _f(t.get(f"sells_{w}")), _f(t.get(f"vol_{w}"))
        if b is None or s_ is None or v is None:
            continue
        wins[w] = (b + s_, b, s_, v)
    if not wins:
        return
    dq = SNAPS.get(t["mint"])
    if dq is None:
        if len(SNAPS) > 4000:
            for m in [m for m, d in SNAPS.items() if not d or now - d[-1][0] > 1200]:
                SNAPS.pop(m, None)
        dq = SNAPS[t["mint"]] = deque(maxlen=SNAP_KEEP)
    if dq and dq[-1][2] == wins and now - dq[-1][0] < 10:
        return          # nothing new from the feed and a recent point already exists
    dq.append((now, _f(t.get("price_usd")), wins))


def _age_s(t: dict, now: float) -> float | None:
    c = _f(t.get("created_ms"))
    return now - c / 1000.0 if c else None


def fast_heat(t: dict, now: float | None = None) -> dict | None:
    """The last ~60s of a token as {fast_score, tx_min, vol_min, vol_x, buy, px60, dt}, or None when it is not hot.

    Reads only the snapshots above and the 5m/spark data the desk already holds. The window is exact only while it
    still covers the pair's whole life (h1 < 1h old, h6 < 6h, h24 < 24h); older pairs are skipped rather than
    guessed, because a rolling window also drops old trades and would blur the delta."""
    now = time.time() if now is None else now
    dq = SNAPS.get(t.get("mint") or "")
    if not dq or len(dq) < 2 or t.get("suspect") or t.get("dead_pool") or t.get("source") == "sample":
        return None
    cur = dq[-1]
    if now - cur[0] > FAST_STALE_S:
        return None
    base = next((x for x in reversed(dq) if FAST_BASE_MIN_S <= cur[0] - x[0] <= FAST_BASE_MAX_S), None)
    if base is None:
        return None
    age = _age_s(t, now)
    win = None
    if age is not None:
        win = next((w for w, span in _WINS if age < span * 0.97 and w in cur[2] and w in base[2]), None)
    if win is None:
        return None
    dt = cur[0] - base[0]
    d = [cur[2][win][k] - base[2][win][k] for k in range(4)]
    if min(d) < 0:
        return None     # counters went backwards (pair swap / rolled window): don't trust
    d_tx, d_b, d_s, d_v = d
    tx_min, vol_min = d_tx * 60.0 / dt, d_v * 60.0 / dt
    buy = d_b / (d_b + d_s) if (d_b + d_s) else None
    v5 = _f(t.get("vol_m5")) or 0.0
    vol_x = vol_min / max(v5 / 5.0, 1.0)
    spark = _spark_momentum(t, now, 90)
    if spark is not None:
        px60 = spark
    elif cur[1] and base[1]:
        px60 = (cur[1] / base[1] - 1) * 100
    else:
        return None
    chg5 = _f(t.get("chg_m5"))
    liq = _f(t.get("liq_usd")) or 0.0
    mc = _f(t.get("mc_usd"))
    if mc and vol_min > 3.0 * mc:
        return None     # a minute trading 3x the whole market cap is a counter jump / pair swap, not heat
    if (liq < FAST_MIN_LIQ or d_tx < FAST_MIN_TX or tx_min < FAST_MIN_TX_MIN or buy is None or buy < FAST_MIN_BUY
            or vol_min < FAST_MIN_VOL_MIN or vol_x < FAST_MIN_VOL_X or px60 < FAST_MIN_PX
            or (chg5 is not None and chg5 < -10)):
        return None
    c_vol = min(1.0, (vol_x - 1.0) / 3.0)
    c_buy = max(0.0, min(1.0, (buy - 0.5) / 0.35))
    c_tx = min(1.0, tx_min / 30.0)
    c_px = min(1.0, px60 / 8.0)
    score = 100 * (0.35 * c_vol + 0.25 * c_buy + 0.20 * c_tx + 0.20 * c_px)
    return {"fast_score": int(round(score)), "tx_min": round(tx_min, 1), "vol_min": round(vol_min),
            "vol_x": round(vol_x, 2), "buy": round(100 * buy), "px60": round(px60, 1), "dt": round(dt)}


def _legacy(t: dict, now: float) -> dict | None:
    """The original score: 5m volume vs the 1h pace, 5m buys share, 5m/sparkline momentum, smart wallets."""
    if t.get("source") == "sample":
        return None
    v5, v1 = _f(t.get("vol_m5")), _f(t.get("vol_h1"))
    if v5 is None or v5 < HEAT_MIN_VOL_M5 or not v1:
        return None
    accel = v5 / (v1 / 12.0)
    if accel < HEAT_MIN_ACCEL:
        return None
    chg = _f(t.get("chg_m5"))
    if chg is not None and chg < 0:
        return None  # heating means volume up while price is not falling
    b, s = _f(t.get("buys_m5")) or 0.0, _f(t.get("sells_m5")) or 0.0
    buy_pct = 100.0 * b / (b + s) if (b + s) else None
    spark = _spark_momentum(t, now)
    # components 0..1
    c_vol = min(1.0, (accel - 1.0) / 4.0)                    # 5x pace = full
    c_buy = 0.5 if buy_pct is None else max(0.0, min(1.0, (buy_pct - 40) / 40))
    mom = max([x for x in (chg, spark) if x is not None] or [0.0])
    c_mom = max(0.0, min(1.0, mom / 30.0))
    c_smart = 1.0 if (t.get("smart") or t.get("smart_n")) else 0.0
    score = 100 * (0.45 * c_vol + 0.25 * c_buy + 0.20 * c_mom + 0.10 * c_smart)
    return {"score": int(round(score)), "accel": round(accel, 2),
            "buy_pct": None if buy_pct is None else round(buy_pct), "mom": round(mom, 1)}


def _eval(t: dict, now: float) -> tuple[dict | None, dict | None, dict | None]:
    """(legacy heat, fast heat, blended heat). The blend only differs from legacy when a coin is fast hot."""
    if MODE != "off":
        observe(t, now)
    old = _legacy(t, now)
    fast = fast_heat(t, now) if MODE != "off" else None
    new = old
    if fast:
        fs = fast["fast_score"]
        if old is not None:
            new = dict(old, score=min(100, max(old["score"], int(round(0.9 * fs))) + 5))
        elif fs >= FAST_LIST_MIN:
            b = fast["buy"]
            new = {"score": int(round(0.9 * fs)), "accel": fast["vol_x"], "buy_pct": b, "mom": fast["px60"]}
        if new is not None:
            new = dict(new, fast=True, fast_score=fs, tx_min=fast["tx_min"], vol_x=fast["vol_x"],
                       fast_buy=fast["buy"], px60=fast["px60"])
    return old, fast, new


def heat(t: dict, now: float | None = None) -> dict | None:
    """Return {score, accel, buy_pct, mom, fast, ...} if the token is heating, else None.
    HEAT_FAST=on blends the 1-minute velocity in; otherwise this is the legacy 5m score."""
    now = time.time() if now is None else now
    old, _, new = _eval(t, now)
    h = new if MODE == "on" else old
    if h is None:
        return None
    h = dict(h)
    h.setdefault("fast", False)
    h["old_score"] = old["score"] if old else None
    return h


def _track(m: str, t: dict, now: float, old: dict | None, fast: dict | None, new: dict | None) -> None:
    """Record when a coin first heated under the legacy score vs the fast-heat blend, with the MC at each point."""
    mc = _f(t.get("mc_usd"))
    ev = LOG.get(m)
    hit_old = old is not None
    hit_new = new is not None
    if ev is None:
        if not (hit_old or hit_new):
            return
        if len(LOG) >= LOG_MAX:
            LOG.pop(next(iter(LOG)), None)
        ev = LOG[m] = {"mint": m, "symbol": t.get("symbol"), "first_ts": now, "first_mc": mc, "age_s": _age_s(t, now)}
    if mc is None:
        return
    for key, hit, score in (("old", hit_old, old["score"] if old else None), ("new", hit_new, new["score"] if new else None)):
        if hit and f"{key}_ts" not in ev:
            ev[f"{key}_ts"], ev[f"{key}_mc"], ev[f"{key}_score"] = now, mc, score
        if hit and score is not None and score >= ALERT_SCORE and f"{key}_alert_ts" not in ev:
            ev[f"{key}_alert_ts"], ev[f"{key}_alert_mc"] = now, mc
    if fast and "fast_ts" not in ev:
        ev["fast_ts"], ev["fast_mc"], ev["fast_stats"] = now, mc, fast
    ev["last_ts"], ev["last_mc"] = now, mc
    ev["peak_mc"] = max(ev.get("peak_mc") or 0, mc)
    ev["fast_now"], ev["old_now"] = bool(fast), hit_old


def rank_heaters(tokens: dict, since: dict | None = None, now: float | None = None, limit: int = 60) -> list[str]:
    """Hottest first. `since` (mint -> first-seen-heating ts) is updated in place when given."""
    now = time.time() if now is None else now
    from .feeds import restore_windows
    hits = []
    for m, t in tokens.items():
        if any(t.get(k) is None for k in ("vol_m5", "vol_h1")):
            restore_windows(t, now)          # a failed DexScreener/GT refresh must not drop a coin that was heating
        old, fast, new = _eval(t, now)
        if MODE != "off":
            _track(m, t, now, old, fast, new)
        h = new if MODE == "on" else old
        if not h:
            t.pop("heat", None)
            continue
        h = dict(h)
        h.setdefault("fast", False)
        h["old_score"] = old["score"] if old else None
        FIRST.setdefault(m, now)
        h["heat_age_s"] = int(now - FIRST[m])
        if since is not None:
            since.setdefault(m, now)
            h["since"] = since[m]
        t["heat"] = h
        hits.append((m, h["score"], h["accel"] or 0))
    live = {m for m, _, _ in hits}
    for m in [m for m in FIRST if m not in live]:
        if now - FIRST[m] > HEAT_KEEP_S:
            FIRST.pop(m, None)
    if since is not None:
        for m in [m for m in since if m not in live]:
            if now - since[m] > HEAT_KEEP_S:
                since.pop(m, None)
    hits.sort(key=lambda x: (-x[1], -x[2]))
    return [m for m, _, _ in hits[:limit]]


def heat_log(limit: int = 400) -> dict:
    """Read-only measurement view for /api/heat/log."""
    rows = sorted(LOG.values(), key=lambda e: -e["first_ts"])[:limit]
    return {"mode": MODE, "now": time.time(), "tracked": len(SNAPS), "count": len(LOG), "rows": rows,
            "alert_score": ALERT_SCORE}
