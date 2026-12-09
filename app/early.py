"""💎 Early: tokens caught at an earlier stage than 🔥 Heaters (young + low market cap + first signs of heat).

Clean-room, desk data only. Criteria (all configurable by env, defaults in brackets):
  age <= EARLY_MAX_AGE_MIN [30] min, 0 < market cap <= EARLY_MAX_MC [30000] USD,
  5m trades >= EARLY_MIN_TX [8], 5m volume >= EARLY_MIN_VOL [300] USD, buy share >= EARLY_MIN_BUY [0.60],
  price not falling over 5m, rug basics when known (mint/freeze authority off, top10 <= EARLY_MAX_TOP10 [60]).
Score 0-100 = buy share + trade activity + volume pace + smart-wallet bonus (+ small holders bonus when known).
"""
from __future__ import annotations

import os
import time


def _env(name: str, default: float) -> float:
    try:
        return float(os.environ.get(name, default))
    except ValueError:
        return default


def cfg() -> dict:
    return {"max_age_min": _env("EARLY_MAX_AGE_MIN", 30), "max_mc": _env("EARLY_MAX_MC", 30000),
            "min_tx": _env("EARLY_MIN_TX", 8), "min_vol": _env("EARLY_MIN_VOL", 300),
            "min_buy": _env("EARLY_MIN_BUY", 0.60), "max_top10": _env("EARLY_MAX_TOP10", 60)}


def _f(v):
    try:
        return None if v is None else float(v)
    except (TypeError, ValueError):
        return None


def early(t: dict, now: float | None = None, c: dict | None = None) -> dict | None:
    """Return {score, age_min, buy_pct, tx_m5} when the token qualifies as an early signal, else None."""
    now = time.time() if now is None else now
    c = c or cfg()
    if t.get("source") == "sample":
        return None
    created = _f(t.get("created_ms"))
    mc = _f(t.get("mc_usd"))
    if not created or not mc or mc <= 0 or mc > c["max_mc"]:
        return None
    age_min = (now * 1000 - created) / 60000.0
    if age_min < 0 or age_min > c["max_age_min"]:
        return None
    b, s = _f(t.get("buys_m5")), _f(t.get("sells_m5"))
    if b is None or s is None:
        return None
    tx = b + s
    v5 = _f(t.get("vol_m5")) or 0.0
    if tx < c["min_tx"] or v5 < c["min_vol"]:
        return None
    buy = b / tx
    if buy < c["min_buy"]:
        return None
    chg = _f(t.get("chg_m5"))
    if chg is not None and chg < 0:
        return None
    # rug basics (only when the data is there)
    if t.get("mint_auth") is True or t.get("freeze_auth") is True or t.get("rug_ok") is False:
        return None
    top10 = _f(t.get("top10"))
    if top10 is not None and top10 > c["max_top10"]:
        return None
    # pace: 5m trades vs the 1h per-5m average, only meaningful once the token is older than ~10 min
    pace = 0.5
    tx1 = _f(t.get("tx_h1"))
    if tx1 and age_min > 10:
        pace = min(1.0, (tx / (tx1 / 12.0)) / 3.0)
    elif v5 >= 3 * c["min_vol"]:
        pace = 0.8
    smart = 1.0 if (t.get("smart") or t.get("smart_n")) else 0.0
    holders = _f(t.get("holders"))
    hold = 1.0 if (holders and holders >= 30) else 0.0
    score = 100 * (0.35 * min(1.0, (buy - c["min_buy"]) / (1 - c["min_buy"]) + 0.3) + 0.25 * min(1.0, tx / 40.0)
                   + 0.20 * pace + 0.15 * smart + 0.05 * hold)
    return {"score": round(min(100.0, score), 1), "age_min": round(age_min, 1), "buy_pct": round(buy * 100),
            "tx_m5": int(tx)}


def early_mints(tokens: dict, now: float | None = None, limit: int = 60) -> list[str]:
    now = time.time() if now is None else now
    c = cfg()
    hits = []
    for m, t in tokens.items():
        e = early(t, now, c)
        if e:
            t["early"] = e
            hits.append((m, e["score"], e["age_min"]))
        else:
            t.pop("early", None)
    hits.sort(key=lambda x: (-x[1], x[2]))
    return [m for m, _, _ in hits[:limit]]
