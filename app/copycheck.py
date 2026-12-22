"""Investigate a coin before the Paper Agent copies a Lab bot's buy (PAPER only, pure functions, no network).

Verdict: "clean" = full copy size, "careful" = smaller size and the cost is taken back at the first take profit,
"bad" = not copied. Only a proven problem is "bad"; missing data never blocks (at most "careful").
The two hard limits come from the lab's 143 recorded trades (app/lab_seed.db, 48 coins, so a small sample):
up over 100% in 5 minutes won 1 of 21, liquidity under $5K won 0 of 11, everything else won about 7 of 10.
RugCheck / holder points alone never block: they once stopped every copy (owner's call), they only make it "careful".
"""
from __future__ import annotations

from . import rugrisk
from .alerts import fmt_usd
from .rugrisk import _f

PUMP_M5_MAX = 100.0       # % in 5 minutes
LIQ_MIN = 5000.0
LIQ_THIN = 10000.0
LIQ_FALL_BAD = 25.0       # % off its 10-minute high
LIQ_FALL_WARN = 10.0
MAX_WARN = 2              # more warnings than this = bad


def _flow(tok: dict) -> tuple[float | None, float | None]:
    return _f(tok.get("buys_m5")), _f(tok.get("sells_m5"))


def _liq_fall(tok: dict, now: float) -> float:
    peak, cur, n = rugrisk._liq_window(tok, now, 600)
    return 100.0 * (1 - cur / peak) if peak and cur is not None and n >= 2 else 0.0


def fading(tok: dict, now: float) -> str | None:
    """Reason a held copy is losing its buyers right now, else None."""
    b, s = _flow(tok)
    if b is not None and s is not None and b + s >= 10 and s > b:
        return f"more sells than buys ({s:.0f} vs {b:.0f} in 5 min)"
    fall = _liq_fall(tok, now)
    return f"liquidity down {fall:.0f}%" if fall >= LIQ_FALL_WARN else None


def check(tok: dict, now: float) -> dict:
    """-> {"verdict": "clean" | "careful" | "bad", "bad": [...], "warn": [...], "text": one line for the log}"""
    bad, warn = [], []
    c5, liq, (b, s) = _f(tok.get("chg_m5")), _f(tok.get("liq_usd")), _flow(tok)
    if tok.get("suspect"):
        bad.append("the price is not confirmed")
    if tok.get("dead_pool"):
        bad.append("the pool is drained")
    if c5 is not None and c5 > PUMP_M5_MAX:
        bad.append(f"already up {c5:.0f}% in 5 min")
    if liq is None:
        warn.append("liquidity unknown")
    elif liq < LIQ_MIN:
        bad.append(f"liquidity only {fmt_usd(liq)}")
    elif liq < LIQ_THIN:
        warn.append(f"thin liquidity {fmt_usd(liq)}")
    if b is not None and s is not None and s >= 20 and s >= 2 * b and (c5 or 0) <= -10:
        bad.append(f"sell-off ({s:.0f} sells vs {b:.0f} buys, {c5:.0f}% in 5 min)")
    fall = _liq_fall(tok, now)
    if fall >= LIQ_FALL_BAD:
        bad.append(f"liquidity fell {fall:.0f}%")
    elif not bad:
        weak = fading(tok, now)
        if weak:
            warn.append(weak)
    risk = rugrisk.assess_tok({k: v for k, v in tok.items() if k != "_rr"}, now)     # rate it again WITH the fresh holder data
    if risk.get("hard"):
        bad.append(risk["hard"][0])
    else:
        held = [x["reason"] for x in risk.get("signals") or [] if x["k"] in ("top10", "whale_pct", "dev_pct") and x["status"] == "bad"]
        if held:                                   # the score alone can call 70% in ten wallets "ok"
            warn.append(held[0])
        elif risk.get("level") in ("risky", "rug"):
            why = (risk.get("reasons") or [""])[0]
            warn.append(f"rug risk {risk.get('score', 0)}/100" + (f": {why}" if why else ""))
    verdict = "bad" if bad or len(warn) > MAX_WARN else "careful" if warn else "clean"
    return {"verdict": verdict, "bad": bad, "warn": warn, "text": "; ".join(bad or warn)}
