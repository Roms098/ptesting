"""Watchlist / candidate 'is this coin still worth tracking?' helpers (pure functions, no network).

- desk_min_mc: the desk's market-cap floor (ALERT_MIN_MC scaled with the SOL price, never under the preset's Min MC).
- PeakTracker: observed peak market cap per coin, how many new highs it made, and a short market-cap path.
- tradeability: adjusts the raw score so a coin that fails a hard filter, already peaked, is a rug or is dead can no
  longer show 80-90/100, and says whether a failing coin can still pass (waiting) or is hopeless (evict).
"""
from __future__ import annotations

import os
import time

from .alerts import ALERT_MIN_MC, drop_defaults

SCORE_CAP = 50            # a coin that fails a hard filter is shown at most this
HARD_FAIL_PTS = 15        # watchlist rank: each failed hard filter costs this (blocked coins rank by real score - fails)
PEAK_PENALTY_PCT = 40     # 40%+ under the observed peak (and not making new highs): score penalty
PEAK_EVICT_PCT = 50       # 50%+ under the observed peak: peaked/dying, evict unless recovering
RUNNING_NEAR_PCT = 10     # within 10% of its peak...
RUNNING_FRESH_S = 600     # ...and a new high in the last 10 min (with 2+ new highs) = "Running"
HOPELESS_AGE_MIN = 480    # candidates 8h+ old are collapsed behind "show all"
DEAD_VOL_USD = 100        # 5m volume under this = dead


def _envf(name: str, default: float) -> float:
    try:
        return float(os.environ.get(name, default))
    except ValueError:
        return default


def desk_min_mc(cfg: dict, sol_usd) -> float:
    """Desk floor for 'worth tracking': ALERT_MIN_MC scaled like the other USD limits, and the preset's own Min MC."""
    from .agent import usd_scale
    k = cfg.get("_usd_k") or (usd_scale(sol_usd) if cfg.get("usd_scale", True) else 1.0)
    return max(float(cfg.get("mc_min") or 0), ALERT_MIN_MC * float(k))


class PeakTracker:
    def __init__(self):
        self.d: dict[str, dict] = {}

    def update(self, mint: str, mc, now: float) -> dict | None:
        if not mc or mc <= 0:
            return self.d.get(mint)
        e = self.d.get(mint)
        if e is None:
            e = self.d[mint] = {"peak": mc, "peak_ts": now, "highs": 0, "low": mc, "pts": [(now, mc)], "dead": 0, "seen": now}
        else:
            if mc > e["peak"] * 1.02:          # a real new high, not tick noise
                e["highs"] += 1
                e["peak_ts"] = now
            if mc > e["peak"]:
                e["peak"] = mc
            e["low"] = min(e["low"], mc)
            if now - e["pts"][-1][0] >= 20:
                e["pts"].append((now, mc))
                e["pts"] = [p for p in e["pts"] if now - p[0] <= 1800][-60:]
        e["seen"] = now
        if len(self.d) > 3000:
            for k in sorted(self.d, key=lambda k: self.d[k]["seen"])[:500]:
                del self.d[k]
        return e


def is_running(e: dict | None, mc, now: float) -> bool:
    """Keeps making new highs: 2+ new highs since we started tracking, last one fresh, and still near the peak."""
    if not e or not mc:
        return False
    return e["highs"] >= 2 and now - e["peak_ts"] <= RUNNING_FRESH_S and mc >= e["peak"] * (1 - RUNNING_NEAR_PCT / 100)


def off_peak_pct(e: dict | None, mc) -> float:
    if not e or not mc or not e.get("peak"):
        return 0.0
    return max(0.0, (1 - mc / e["peak"]) * 100)


def recovery_signs(t: dict, e: dict | None, now: float) -> list[str]:
    """Same idea as the alert auto-drop: buys returning, volume rising, up off the low, new buyers, smart wallets."""
    c, out = drop_defaults(), []
    b, s = t.get("buys_m5"), t.get("sells_m5")
    if b is not None and s is not None and (b + s) >= 5 and 100.0 * b / (b + s) >= c["recover_buy_pct"]:
        out.append("buys returning")
    v5, v1 = t.get("vol_m5"), t.get("vol_h1")
    if v5 and v1 and v5 >= 100 and v5 >= 1.2 * max(0.0, v1 - v5) / 11.0:
        out.append("volume rising")
    mcs = [p[1] for p in (e or {}).get("pts", []) if p and p[1]]
    mc = t.get("mc_usd")
    if len(mcs) >= 3 and mc:
        low = min(mcs[:-1])
        if low > 0 and mc >= low * (1 + c["bounce_pct"] / 100.0) and mcs.index(low) < len(mcs) - 1:
            out.append("up off the low")
    if (t.get("buyers_m5") or 0) >= 5:
        out.append("new buyers")
    if t.get("smart_n") or (t.get("smart_last_ts") and now - t["smart_last_ts"] <= 900):
        out.append("smart wallets buying")
    return out if len(out) >= c["recover_min"] else []


UNFIXABLE = ("too old", "MC out of range")


def tradeability(c: dict, t: dict, cfg: dict, e: dict | None, floor_mc: float, now: float, rugged_alert: bool = False) -> dict:
    """Returns score fields for a candidate: score (adjusted), raw_score, blocked, running, off_peak_pct,
    hopeless (cannot qualify any more -> evict / collapse), can_pass (0..100 ranking for the watchlist)."""
    raw = int(c.get("score") or 0)
    score = float(raw)
    mc = t.get("mc_usd") if t else c.get("mc_usd")
    fails = list(c.get("fails") or [])
    hard = [f for f in fails if not str(f).startswith("score ")]
    rug = rugged_alert or any(k.get("k") == "rug" and k.get("ok") is False for k in c.get("checks") or [])
    age = None
    if t and t.get("created_ms"):
        age = (now * 1000 - t["created_ms"]) / 60000
    running = is_running(e, mc, now)
    off = off_peak_pct(e, mc)
    notes = []
    pen = 0.0                 # volume / off-peak penalties, also applied to the real score for ranking blocked coins
    min_score = int(cfg.get("min_score") or 0)
    cap = min(SCORE_CAP, min_score - 1) if min_score > 0 else SCORE_CAP

    if hard:
        score = min(score, cap)
    if mc is not None and floor_mc and mc < floor_mc:
        score = min(score, cap)
        notes.append("below desk min MC")
    max_age = cfg.get("max_age_min") or 0
    if age is not None and ((max_age and age > 2 * max_age) or age >= HOPELESS_AGE_MIN):
        score = min(score, cap - 10)
        notes.append("far too old")
    vol5 = t.get("vol_m5") if t else None
    min_vol = cfg.get("min_vol_m5") or 0
    if vol5 is not None and ((min_vol and vol5 < 0.5 * min_vol) or (not min_vol and vol5 < DEAD_VOL_USD)):
        score -= 10
        pen += 10
        notes.append("5m volume low")
    if off >= PEAK_PENALTY_PCT and not running:
        score -= 10 + min(15, (off - PEAK_PENALTY_PCT) * 0.5)
        pen += 10 + min(15, (off - PEAK_PENALTY_PCT) * 0.5)
        notes.append(f"{off:.0f}% off peak")
    if rug:
        score = 0
        notes.append("rug")
    score = int(max(0, min(100, round(score))))

    unfixable = rug or any(f in UNFIXABLE for f in hard) or (mc is not None and floor_mc and mc < floor_mc) \
        or "far too old" in notes or (age is not None and age >= HOPELESS_AGE_MIN)
    peaked = off >= PEAK_EVICT_PCT and not running
    blocked = bool(hard) or rug or bool(notes)
    # "can still pass": passing coins first, then running coins, then near misses by adjusted score
    # Blocked coins all sit at the cap, so rank them by their real score minus HARD_FAIL_PTS per failed hard filter.
    base = score if not hard or rug else round(raw - pen - HARD_FAIL_PTS * len(hard))
    can_pass = base + (20 if c.get("pass") else 0) + (15 if running else 0) - (40 if unfixable or peaked else 0)
    return {"raw_score": raw, "score": score, "blocked": blocked and score < raw, "running": running,
            "off_peak_pct": round(off, 1), "peak_mc": (e or {}).get("peak"), "unfixable": bool(unfixable),
            "peaked": bool(peaked), "rug": bool(rug), "notes": notes, "can_pass": can_pass, "age_min": age}
