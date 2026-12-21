"""Rug risk for every coin: level (ok / risky / rug), a 0-100 score and plain-English reasons, built ONLY from data the
desk already holds (DexScreener liquidity/flow, cached RugCheck + RPC results on the token, holder stats, the 2-source
rug detection). No network calls in here. Unknown data is never "ok": it is listed as "Not checked" and costs a few points.

Pure functions (assess / early_exit) + a tiny per-token tracker (track) + the RugRisk service that (a) spends a small
budget on RugCheck/RPC for coins without cached data and for held coins, (b) warns in Chat / Telegram, (c) feeds the
agent's early rug auto-sell. Every threshold is an env-overridable constant (RUG_*).
"""
from __future__ import annotations

import asyncio
import logging
import os
import time

from . import devhistory, shield
from . import walletage
from . import socials as soc

log = logging.getLogger("rugrisk")


def _env(name: str, default: float) -> float:
    try:
        return float(os.environ.get(name, default))
    except (TypeError, ValueError):
        return float(default)


# ---------------------------------------------------------------- thresholds (all env-overridable)
SCORE_RISKY = _env("RUG_SCORE_RISKY", 30)            # score >= this -> "risky"
SCORE_RUG = _env("RUG_SCORE_RUG", 75)                # score >= this -> "rug"
MINT_AUTH_PTS = _env("RUG_MINT_AUTH_PTS", 30)        # mint authority not revoked
FREEZE_AUTH_PTS = _env("RUG_FREEZE_AUTH_PTS", 20)    # freeze authority not revoked
LP_LOCK_MIN_PCT = _env("RUG_LP_LOCK_MIN_PCT", 50)    # LP locked/burned below this % = "LP not locked"
LP_UNLOCKED_PTS = _env("RUG_LP_UNLOCKED_PTS", 20)
RC_DANGER_PTS = _env("RUG_RC_DANGER_PTS", 12)        # per RugCheck "danger" flag (max 2 counted)
RC_WARN_PTS = _env("RUG_RC_WARN_PTS", 4)             # per RugCheck "warn" flag (max 2 counted)
RC_SCORE_HIGH = _env("RUG_RC_SCORE_HIGH", 60)        # RugCheck normalised score (higher = riskier)
RC_SCORE_HIGH_PTS = _env("RUG_RC_SCORE_HIGH_PTS", 20)
RC_SCORE_MED = _env("RUG_RC_SCORE_MED", 40)
RC_SCORE_MED_PTS = _env("RUG_RC_SCORE_MED_PTS", 8)
TOP10_HIGH = _env("RUG_TOP10_HIGH", 50)              # top-10 holders % of supply
TOP10_HIGH_PTS = _env("RUG_TOP10_HIGH_PTS", 15)
TOP10_MED = _env("RUG_TOP10_MED", 35)
TOP10_MED_PTS = _env("RUG_TOP10_MED_PTS", 8)
WHALE_HIGH = _env("RUG_WHALE_HIGH", 20)              # single largest holder %
WHALE_HIGH_PTS = _env("RUG_WHALE_HIGH_PTS", 12)
WHALE_MED = _env("RUG_WHALE_MED", 10)
WHALE_MED_PTS = _env("RUG_WHALE_MED_PTS", 5)
DEV_HIGH = _env("RUG_DEV_HIGH", 15)                  # dev/creator holding %
DEV_HIGH_PTS = _env("RUG_DEV_HIGH_PTS", 20)
DEV_MED = _env("RUG_DEV_MED", 8)
DEV_MED_PTS = _env("RUG_DEV_MED_PTS", 10)
SHARE_HIGH = _env("RUG_SHARE_HIGH", 30)              # sniper / bundler / insider % of supply
SHARE_HIGH_PTS = _env("RUG_SHARE_HIGH_PTS", 10)
SHARE_MED = _env("RUG_SHARE_MED", 15)
SHARE_MED_PTS = _env("RUG_SHARE_MED_PTS", 4)
SHARE_MAX_PTS = _env("RUG_SHARE_MAX_PTS", 20)        # cap for the three together
LIQ_DROP_PCT = _env("RUG_LIQ_DROP_PCT", 50)          # liquidity down this % ...
LIQ_DROP_WINDOW_S = _env("RUG_LIQ_DROP_WINDOW_S", 300)   # ... within this many seconds
LIQ_DROP_PTS = _env("RUG_LIQ_DROP_PTS", 40)
LIQ_DROP_HARD_PCT = _env("RUG_LIQ_DROP_HARD_PCT", 80)    # this much = rug on its own
LIQ_PRIOR_MIN_USD = _env("RUG_LIQ_PRIOR_MIN_USD", 1500)  # only judge a drop/drain if liquidity was at least this
LIQ_DRAINED_USD = _env("RUG_LIQ_DRAINED_USD", 250)       # at or under this = drained
LIQ_MC_LOW_PCT = _env("RUG_LIQ_MC_LOW_PCT", 2)           # liquidity / market cap under this % ...
LIQ_MC_LOW_PTS = _env("RUG_LIQ_MC_LOW_PTS", 15)
LIQ_MC_MED_PCT = _env("RUG_LIQ_MC_MED_PCT", 5)
LIQ_MC_MED_PTS = _env("RUG_LIQ_MC_MED_PTS", 6)
LIQ_MC_MIN_MC = _env("RUG_LIQ_MC_MIN_MC", 5000)          # ... only for coins with at least this MC
LIQ_TINY_USD = _env("RUG_LIQ_TINY_USD", 1500)
LIQ_TINY_PTS = _env("RUG_LIQ_TINY_PTS", 10)
DEV_SELL_FRAC = _env("RUG_DEV_SELL_FRAC", 50)            # dev holding fell this % from its recent peak ...
DEV_SELL_MIN_PTS = _env("RUG_DEV_SELL_MIN_PTS", 1.0)     # ... and by at least this many percentage points
DEV_SELL_PTS = _env("RUG_DEV_SELL_PTS", 30)
DEV_HIST_PTS = _env("RUG_DEV_HIST_PTS", 40)
WALLET_PER_MIN = int(_env("RUG_WALLET_PER_MIN", 20))  # Helius wallet-age lookups a minute (top holders of scanned coins)
DEV_SERIAL_PTS = _env("RUG_DEV_SERIAL_PTS", 40)        # pump.fun: 5+ past coins, none graduated, 90%+ dead (hard)
DEV_WEAK_PTS = _env("RUG_DEV_WEAK_PTS", 12)            # pump.fun: 3+ past coins, none graduated, 70%+ dead            # dev wallet rugged a coin the desk saw before (hard)
DEV_SELL_HARD_FRAC = _env("RUG_DEV_SELL_HARD_FRAC", 80)  # dev dumped this much of a >= 3% bag = rug
HONEYPOT_MIN_TX = _env("RUG_HONEYPOT_MIN_TX", 30)        # 5m trades before one-sided flow means anything
HONEYPOT_MAX_SELL_PCT = _env("RUG_HONEYPOT_MAX_SELL_PCT", 2)
HONEYPOT_PTS = _env("RUG_HONEYPOT_PTS", 25)
UNKNOWN_PTS = _env("RUG_UNKNOWN_PTS", 3)                 # per unchecked group (RugCheck/authorities, holders)
UNKNOWN_MAX_PTS = _env("RUG_UNKNOWN_MAX_PTS", 9)
CACHE_S = _env("RUG_ASSESS_CACHE_S", 3)                  # recompute a token's badge at most this often
HIST_S = _env("RUG_HIST_S", 900)                         # dev / top-10 / largest-holder sample history

# early rug auto-sell (held agent positions)
E_LIQ_DROP_PCT = _env("RUG_EARLY_LIQ_DROP_PCT", 30)      # liquidity down this % ...
E_LIQ_WINDOW_S = _env("RUG_EARLY_LIQ_WINDOW_S", 120)     # ... within this many seconds (DexScreener samples only)
E_DEV_SELL_FRAC = _env("RUG_EARLY_DEV_SELL_FRAC", 50)    # dev/creator holding down this % from its recent peak
E_HOLDER_SELL_PTS = _env("RUG_EARLY_HOLDER_SELL_PTS", 8)  # top-10 share down this many points ...
E_WHALE_SELL_FRAC = _env("RUG_EARLY_WHALE_SELL_FRAC", 50)  # ... or the largest holder down this % (>= 5% bag) ...
E_HOLDER_DROP_PX_PCT = _env("RUG_EARLY_HOLDER_PX_PCT", 5)  # ... while price is also down this % in 5m (corroboration)
E_WAVE_MIN_SELLS = _env("RUG_EARLY_WAVE_MIN_SELLS", 15)  # sell wave: >= this many sells in 5m ...
E_WAVE_RATIO = _env("RUG_EARLY_WAVE_RATIO", 3.0)         # ... at least this many times the buys ...
E_WAVE_DROP_PCT = _env("RUG_EARLY_WAVE_DROP_PCT", 20)    # ... and the 5m price change at or under -this %
E_RECHECK_S = _env("RUG_HELD_RECHECK_S", 90)             # RugCheck/RPC re-check of held coins (not GeckoTerminal)
SCAN_PER_MIN = _env("RUG_SCAN_PER_MIN", 10)              # RugCheck/RPC lookups per minute for coins without cached data
STEP_S = _env("RUG_STEP_S", 5)                           # service loop period
WARN_JUMP = _env("RUG_WARN_JUMP", 25)                    # risk score jump that re-warns about a coin
SCAN_LISTS = ("new", "stretch", "migrated")

LEVELS = ("ok", "risky", "rug")


def _f(v):
    try:
        x = float(v)
        return x if x == x else None
    except (TypeError, ValueError):
        return None


def _usd(v) -> str:
    v = _f(v)
    if v is None:
        return "?"
    return f"${v / 1e6:.1f}M" if v >= 1e6 else f"${v / 1e3:.1f}K" if v >= 1e3 else f"${v:,.0f}"


def thresholds() -> dict:
    keys = ("SCORE_RISKY", "SCORE_RUG", "MINT_AUTH_PTS", "FREEZE_AUTH_PTS", "LP_LOCK_MIN_PCT", "LP_UNLOCKED_PTS", "RC_DANGER_PTS",
            "RC_WARN_PTS", "RC_SCORE_HIGH", "RC_SCORE_MED", "TOP10_HIGH", "TOP10_MED", "WHALE_HIGH", "WHALE_MED", "DEV_HIGH",
            "DEV_MED", "SHARE_HIGH", "SHARE_MED", "LIQ_DROP_PCT", "LIQ_DROP_WINDOW_S", "LIQ_DROP_HARD_PCT", "LIQ_DRAINED_USD",
            "LIQ_MC_LOW_PCT", "LIQ_MC_MED_PCT", "LIQ_TINY_USD", "DEV_SELL_FRAC", "HONEYPOT_MIN_TX", "HONEYPOT_MAX_SELL_PCT",
            "E_LIQ_DROP_PCT", "E_LIQ_WINDOW_S", "E_DEV_SELL_FRAC", "E_HOLDER_SELL_PTS", "E_WAVE_MIN_SELLS", "E_WAVE_RATIO",
            "E_WAVE_DROP_PCT", "E_RECHECK_S", "SCAN_PER_MIN")
    g = globals()
    return {k: g[k] for k in keys}


# ---------------------------------------------------------------- per-token tracking (history the feeds don't keep)
def _sample(hist: list, now: float, v: float | None) -> None:
    if v is None:
        return
    if hist and hist[-1][1] == v and now - hist[-1][0] < 60:
        return
    hist.append([now, v])
    while hist and now - hist[0][0] > HIST_S:
        hist.pop(0)


def track(t: dict, now: float | None = None) -> dict:
    """Keep short dev / top-10 / largest-holder histories and the first-seen RugCheck state on the token dict
    (t["rr"]). Cheap, no I/O. Copies of the token (dict(t)) share this state."""
    now = time.time() if now is None else now
    st = t.get("rr")
    if st is None:
        st = t["rr"] = {"dev": [], "top10": [], "whale": [], "base": None}
    _sample(st["dev"], now, _f(t.get("dev_pct")))
    _sample(st["top10"], now, _f(t.get("top10")))
    _sample(st["whale"], now, _f(t.get("whale_pct")))
    base = st["base"]
    if base is None:
        base = st["base"] = {"mint_auth": None, "freeze_auth": None, "danger": None, "ts": now}
    for k in ("mint_auth", "freeze_auth"):
        if base[k] is None and t.get(k) is not None:
            base[k] = t[k]                       # first value we ever saw is the baseline (a later flip = "appeared")
    if base["danger"] is None and t.get("rc_danger") is not None:
        base["danger"] = sorted(t["rc_danger"])
    return st


def _fall(hist: list, cur: float | None) -> tuple[float | None, float | None]:
    """(peak in the history window, drop from that peak in points) or (None, None)."""
    if cur is None or not hist:
        return None, None
    peak = max(v for _, v in hist)
    return peak, peak - cur


def _liq_window(t: dict, now: float, window_s: float) -> tuple[float | None, float | None, int]:
    """DexScreener-only liquidity samples (same pool). -> (peak in window, latest, n samples)."""
    h = [(ts, v) for ts, v in (t.get("dsliq_hist") or []) if now - ts <= window_s]
    if not h:
        return None, None, 0
    return max(v for _, v in h), h[-1][1], len(h)


def _on_curve(t: dict) -> bool:
    return t.get("complete") is False or (t.get("bonding") is not None and not t.get("complete") and (t.get("bonding") or 0) < 100)


# ---------------------------------------------------------------- the assessment
def assess(t: dict, now: float | None = None) -> dict:
    """-> {level, score, reasons, not_checked, partial, signals, ts}. Pure: reads fields already on the token."""
    now = time.time() if now is None else now
    st = t.get("rr") or {}
    sig: list[dict] = []
    pts_total = 0.0
    hard: list[str] = []
    unknown: list[str] = []

    def add(k, label, status, value, pts=0.0, reason=None):
        nonlocal pts_total
        pts_total += pts
        sig.append({"k": k, "label": label, "status": status, "value": value, "pts": round(pts, 1), "reason": reason})

    suspect = bool(t.get("suspect"))
    curve = _on_curve(t)

    # --- RugCheck + RPC: authorities, LP, flags, score
    got_auth = False
    for k, label, pts, why in (("mint_auth", "Mint authority", MINT_AUTH_PTS, "Mint authority is still enabled: the creator can print more tokens and dump them"),
                               ("freeze_auth", "Freeze authority", FREEZE_AUTH_PTS, "Freeze authority is still enabled: the creator can freeze your tokens")):
        v = t.get(k)
        if v is None:
            add(k, label, "unknown", None)
        else:
            got_auth = True
            add(k, label, "bad" if v else "ok", "enabled" if v else "revoked", pts if v else 0, why if v else None)
    lp = _f(t.get("lp_locked_pct"))
    if curve:
        add("lp", "LP lock", "na", "still on the bonding curve")
    elif lp is None:
        add("lp", "LP lock", "unknown", None)
    elif lp < LP_LOCK_MIN_PCT:
        add("lp", "LP lock", "bad", f"{lp:.0f}% locked/burned", LP_UNLOCKED_PTS, f"Liquidity is not locked or burned (only {lp:.0f}% locked): the pool can be pulled")
    else:
        add("lp", "LP lock", "ok", f"{lp:.0f}% locked/burned")
    rc_flags = t.get("rc_flags") or []
    rc_score = _f(t.get("rc_score"))
    danger = [f for f in rc_flags if f.get("level") == "danger"]
    warn = [f for f in rc_flags if f.get("level") == "warn"]
    if rc_score is None and not rc_flags and t.get("rc_checked") is None:
        add("rugcheck", "RugCheck", "unknown", None)
    else:
        got_auth = got_auth or rc_score is not None or bool(rc_flags) or t.get("rc_checked") is not None
        p = min(2, len(danger)) * RC_DANGER_PTS + min(2, len(warn)) * RC_WARN_PTS
        if rc_score is not None and rc_score >= RC_SCORE_HIGH:
            p += RC_SCORE_HIGH_PTS
        elif rc_score is not None and rc_score >= RC_SCORE_MED:
            p += RC_SCORE_MED_PTS
        names = [f.get("name") for f in (danger + warn)[:3] if f.get("name")]
        bits = ([f"score {rc_score:.0f}/100"] if rc_score is not None else []) + ([", ".join(names)] if names else [])
        why = None
        if p:
            why = "RugCheck flags: " + "; ".join(bits)
        add("rugcheck", "RugCheck", "bad" if (danger or (rc_score or 0) >= RC_SCORE_HIGH) else "warn" if p else "ok",
            "; ".join(bits) or "no flags", p, why)
    if not got_auth:
        unknown.append("RugCheck / authorities")

    # --- holders (when known)
    holders_known = False
    for k, label, hi, hi_pts, md, md_pts, tmpl in (
            ("top10", "Top-10 holders", TOP10_HIGH, TOP10_HIGH_PTS, TOP10_MED, TOP10_MED_PTS, "Top 10 holders own {v:.0f}% of the supply"),
            ("whale_pct", "Largest holder", WHALE_HIGH, WHALE_HIGH_PTS, WHALE_MED, WHALE_MED_PTS, "One wallet holds {v:.0f}% of the supply"),
            ("dev_pct", "Dev / creator", DEV_HIGH, DEV_HIGH_PTS, DEV_MED, DEV_MED_PTS, "The dev/creator still holds {v:.0f}% of the supply")):
        v = _f(t.get(k))
        if v is None:
            add(k, label, "unknown", None)
            continue
        holders_known = True
        if v >= hi:
            add(k, label, "bad", f"{v:.0f}%", hi_pts, tmpl.format(v=v))
        elif v >= md:
            add(k, label, "warn", f"{v:.0f}%", md_pts, tmpl.format(v=v))
        else:
            add(k, label, "ok", f"{v:.0f}%")
    share_pts, share_bits = 0.0, []
    for k, label in (("snipers", "Snipers"), ("bundlers", "Bundlers"), ("insiders", "Insiders")):
        v = _f(t.get(k))
        if v is None:
            add(k, label, "unknown", None)
            continue
        holders_known = True
        p = SHARE_HIGH_PTS if v >= SHARE_HIGH else SHARE_MED_PTS if v >= SHARE_MED else 0
        share_pts += p
        if p:
            share_bits.append(f"{label.lower()} {v:.0f}%")
        add(k, label, "bad" if v >= SHARE_HIGH else "warn" if p else "ok", f"{v:.0f}%", 0)
    if share_pts:
        share_pts = min(share_pts, SHARE_MAX_PTS)
        pts_total += share_pts
        sig.append({"k": "shares", "label": "Snipers / bundlers / insiders", "status": "warn", "value": ", ".join(share_bits),
                    "pts": share_pts, "reason": "Coordinated early buyers hold a lot: " + ", ".join(share_bits)})
    if not holders_known:
        unknown.append("holders")

    # --- liquidity (DexScreener-based; skipped on an unconfirmed price)
    liq, mc = _f(t.get("liq_usd")), _f(t.get("mc_usd"))
    dead = bool(t.get("dead_pool")) and not suspect
    if dead:
        hard.append("both DexScreener and GeckoTerminal show the pool drained")
        add("dead_pool", "Pool drained (2 sources)", "bad", "yes", 0, "Both DexScreener and GeckoTerminal show the pool drained")
    if t.get("alert_rug"):
        hard.append("the alert tracker marked it as rugged")
        add("alert_rug", "Alert tracker", "bad", "rug", 0, "The alert tracker saw its market cap collapse after the alert")
    if suspect:
        add("liquidity", "Liquidity", "unknown", None, 0, None)
        unknown.append("liquidity (price unconfirmed)")
    elif curve and liq is None:
        add("liquidity", "Liquidity", "na", "bonding curve, no pool yet")
    elif liq is None:
        add("liquidity", "Liquidity", "unknown", None)
        unknown.append("liquidity")
    else:
        peak, cur, n = _liq_window(t, now, LIQ_DROP_WINDOW_S)
        if peak and peak >= LIQ_PRIOR_MIN_USD and cur is not None and n >= 2:
            drop = 100.0 * (1 - cur / peak)
            if cur <= LIQ_DRAINED_USD:
                hard.append(f"liquidity drained to {_usd(cur)}")
                add("liq_drop", "Liquidity trend", "bad", f"{_usd(peak)} -> {_usd(cur)}", 0, f"Liquidity was drained: {_usd(peak)} to {_usd(cur)} in {LIQ_DROP_WINDOW_S / 60:.0f} min")
            elif drop >= LIQ_DROP_HARD_PCT:
                hard.append(f"liquidity fell {drop:.0f}%")
                add("liq_drop", "Liquidity trend", "bad", f"-{drop:.0f}%", 0, f"Liquidity fell {drop:.0f}% in {LIQ_DROP_WINDOW_S / 60:.0f} min ({_usd(peak)} to {_usd(cur)})")
            elif drop >= LIQ_DROP_PCT:
                add("liq_drop", "Liquidity trend", "bad", f"-{drop:.0f}%", LIQ_DROP_PTS, f"Liquidity fell {drop:.0f}% in {LIQ_DROP_WINDOW_S / 60:.0f} min ({_usd(peak)} to {_usd(cur)})")
            else:
                add("liq_drop", "Liquidity trend", "ok", f"{-drop:+.0f}%")
        if not curve and mc and mc >= LIQ_MC_MIN_MC and liq >= 0:
            ratio = 100.0 * liq / mc
            if ratio < LIQ_MC_LOW_PCT:
                add("liq_mc", "Liquidity vs MC", "bad", f"{ratio:.1f}%", LIQ_MC_LOW_PTS, f"Liquidity is only {ratio:.1f}% of the market cap ({_usd(liq)} vs {_usd(mc)}): hard to sell")
            elif ratio < LIQ_MC_MED_PCT:
                add("liq_mc", "Liquidity vs MC", "warn", f"{ratio:.1f}%", LIQ_MC_MED_PTS, f"Liquidity is thin: {ratio:.1f}% of the market cap")
            else:
                add("liq_mc", "Liquidity vs MC", "ok", f"{ratio:.0f}%")
        if not curve and liq < LIQ_TINY_USD and not dead:
            add("liq_tiny", "Pool size", "bad", _usd(liq), LIQ_TINY_PTS, f"The pool is tiny ({_usd(liq)}): any sell moves the price a lot")

    # --- dev / creator selling
    dev_peak, dev_fall = _fall(st.get("dev") or [], _f(t.get("dev_pct")))
    if t.get("dev_sold"):
        add("dev_sell", "Dev selling", "bad", "sell seen", DEV_SELL_PTS, "The dev/creator wallet was seen selling")
    elif dev_peak and dev_fall is not None and dev_fall >= DEV_SELL_MIN_PTS and 100.0 * dev_fall / dev_peak >= DEV_SELL_FRAC:
        frac = 100.0 * dev_fall / dev_peak
        if frac >= DEV_SELL_HARD_FRAC and dev_peak >= 3:
            hard.append(f"dev sold {frac:.0f}% of its bag")
        add("dev_sell", "Dev selling", "bad", f"{dev_peak:.1f}% -> {_f(t.get('dev_pct')):.1f}%", DEV_SELL_PTS,
            f"The dev/creator cut its holding from {dev_peak:.1f}% to {_f(t.get('dev_pct')):.1f}% (selling)")
    elif _f(t.get("dev_pct")) is None and not t.get("dev_sold"):
        add("dev_sell", "Dev selling", "unknown", None)
    else:
        add("dev_sell", "Dev selling", "ok", "no sell seen")

    # --- dev history: this dev wallet rugged coins the desk saw before (devhistory.py)
    if t.get("creator"):
        prior = devhistory.prior_rugs(t.get("creator"), t.get("mint"))
        if prior:
            n = len(prior)
            names = ", ".join("$" + s_ for _, s_ in prior[:3])
            hard.append(f"dev {devhistory.HISTORY_REASON} {n} coin{'s' if n != 1 else ''} before")
            add("dev_history", "Dev history", "bad", f"{n} rug{'s' if n != 1 else ''}", DEV_HIST_PTS,
                f"This dev wallet already rugged {n} coin{'s' if n != 1 else ''} the desk saw ({names})")
        else:
            add("dev_history", "Dev history", "ok", "no rugs seen")
    else:
        add("dev_history", "Dev history", "unknown", None)
    # --- dev past coins from pump.fun (devhistory.lookup): serial launcher = hard, weak dev = warning, graduates = plus
    pf = devhistory.pf_summary(t.get("creator"), t.get("mint"), now) if t.get("creator") else None
    if pf is None:
        add("dev_past", "Dev's past coins", "unknown", None)
    elif pf["verdict"] == "serial":
        hard.append(f"dev serial launcher: {pf['line']}")
        add("dev_past", "Dev's past coins", "bad", f"{pf['n']} made, 0 graduated", DEV_SERIAL_PTS,
            f"Serial launcher: the {pf['line']} (none graduated)")
    elif pf["verdict"] == "weak":
        add("dev_past", "Dev's past coins", "warn", f"{pf['n']} made, 0 graduated", DEV_WEAK_PTS,
            f"Weak dev record: the {pf['line']}")
    else:
        add("dev_past", "Dev's past coins", "ok", pf["line"].replace("dev made ", ""))

    # --- buy-only flow (possible honeypot)
    b, s = _f(t.get("buys_m5")), _f(t.get("sells_m5"))
    if b is None or s is None or t.get("suspect"):
        add("flow", "Buy/sell flow", "unknown", None)
    elif b + s >= HONEYPOT_MIN_TX and 100.0 * s / (b + s) <= HONEYPOT_MAX_SELL_PCT:
        add("flow", "Buy/sell flow", "bad", f"{b:.0f} buys / {s:.0f} sells", HONEYPOT_PTS,
            f"Almost only buys ({b:.0f} buys, {s:.0f} sells in 5m): holders may be unable to sell (possible honeypot)")
    else:
        add("flow", "Buy/sell flow", "ok", f"{b:.0f} buys / {s:.0f} sells")

    # --- socials (links the desk already has: DexScreener / GeckoTerminal / pump metadata)
    good_notes: list[str] = []
    sm = soc.summary(t, now)
    px_, tg_, wb_ = sm["parsed"]["x"], sm["parsed"]["tg"], sm["parsed"]["web"]
    if sm["known"] and not sm["has_any"]:
        add("soc_none", "Socials", "warn", "none", soc.NONE_PTS, "No X, Telegram or website: nobody to hold accountable")
    elif not sm["has_any"]:
        add("soc_none", "Socials", "unknown", None)
        unknown.append("socials (links not published yet)")
    else:
        bad_soc = False
        if sm["recycled"]:
            bad_soc = True
            worst = max(sm["recycled"], key=lambda r: r["others"])
            n_other = sum(r["others"] for r in sm["recycled"])
            what = ", ".join((("@" + r["label"]) if r["link"].startswith("x:") else r["label"]) for r in sm["recycled"][:2])
            add("soc_recycled", "Recycled socials", "bad", what,
                soc.RECYCLED_PTS + (soc.RECYCLED_EXTRA_PTS if worst["others"] >= 3 else 0),
                f"Recycled socials: {what} also appears on {n_other} other coin{'s' if n_other != 1 else ''} the desk has seen (serial-rugger pattern)")
        if px_ and px_["kind"] != "profile":
            bad_soc = True
            kind = {"community": "an X community", "status": "an X post", "search": "an X search", "other": "not an X profile"}[px_["kind"]]
            add("soc_fake_x", "X link", "warn", px_["kind"], soc.FAKE_X_PTS, f"The X link is {kind}, not a profile handle")
        if wb_ and wb_["domain"] is None:
            bad_soc = True
            add("soc_web_bad", "Website", "warn", "invalid", soc.WEB_DEAD_PTS, "The website link is not a valid address")
        elif wb_ and sm["web_ok"] is False:
            bad_soc = True
            add("soc_web_dead", "Website", "bad", wb_["domain"], soc.WEB_DEAD_PTS, f"The website ({wb_['domain']}) does not load")
        elif wb_ and sm["web_ok"] is None:
            unknown.append("website reachability")
        for c in sm["changed"]:
            bad_soc = True
            add("soc_changed", "Links changed", "warn", c, soc.CHANGED_PTS, c[0].upper() + c[1:])
        if not bad_soc:
            real_x = px_ and px_["kind"] == "profile"
            web_ok = wb_ and sm["web_ok"] is True
            if real_x or web_ok:
                bits = ([f"X @{px_['handle']}"] if real_x else []) + ([f"website {wb_['domain']} loads"] if web_ok else []) + (["Telegram"] if tg_ and tg_.get("key") else [])
                note = "Socials look real and unique to this coin (" + ", ".join(bits) + ")"
                good_notes.append(note)
                add("soc_good", "Socials", "ok", ", ".join(bits), -soc.GOOD_PTS)
            else:
                add("soc_good", "Socials", "ok", "present, not verified")

    # --- unknown data is never "ok": small, capped penalty + a plain "not checked" line
    unk_pts = min(UNKNOWN_MAX_PTS, UNKNOWN_PTS * sum(1 for u in unknown if u in ("RugCheck / authorities", "holders")))
    score = pts_total + unk_pts
    score = max(score, 90.0) if hard else score
    score = int(round(min(100.0, max(0.0, score))))
    level = "rug" if (hard or score >= SCORE_RUG) else "risky" if score >= SCORE_RISKY else "ok"
    bad = sorted([x for x in sig if x.get("reason") and x["status"] in ("bad", "warn")], key=lambda x: -(x["pts"] or 0))
    reasons = [x["reason"] for x in bad]
    for h in hard:
        if not any(h.split()[0].lower() in r.lower() for r in reasons):
            reasons.insert(0, h[0].upper() + h[1:])
    if not reasons:
        reasons.append("No red flags in the data we have")
    reasons += good_notes
    if unknown:
        reasons.append("Not checked: " + ", ".join(unknown))
    return {"level": level, "score": score, "reasons": reasons, "not_checked": unknown, "partial": bool(unknown),
            "signals": sig, "hard": hard, "ts": now, "socials": {"known": sm["known"], "has_any": sm["has_any"], "recycled": sm["recycled"], "web_ok": sm["web_ok"]}}


def assess_tok(t: dict, now: float | None = None) -> dict:
    """Cached per-token assessment (also updates the token's dev/holder history)."""
    now = time.time() if now is None else now
    hit = t.get("_rr")
    if hit and now - hit["ts"] < CACHE_S:
        return hit
    try:
        track(t, now)
        out = assess(t, now)
        if out.get("hard"):
            devhistory.note_rug(t, out["hard"])     # remember the dev wallet of a coin that actually rugged
            shield.note_rug(t.get("mint"))          # Scam shield: was this a coin the Agent skipped?
    except Exception:  # noqa: BLE001  never break a feed over a badge
        log.exception("rug assess")
        out = {"level": "ok", "score": 0, "reasons": ["Not checked: assessment error"], "not_checked": ["all"], "partial": True,
               "signals": [], "hard": [], "ts": now}
    t["_rr"] = out
    return out


def badge(t: dict, now: float | None = None) -> dict:
    """Compact form for the pulse / discover / alerts / token payloads."""
    a = assess_tok(t, now)
    return {"level": a["level"], "score": a["score"], "reasons": a["reasons"][:6], "partial": a["partial"]}


# ---------------------------------------------------------------- early rug auto-sell
def early_exit(tok: dict, a: dict, now: float | None = None, assessment: dict | None = None) -> tuple[str, str] | None:
    """Fast rug triggers for a HELD coin -> (code, plain-English detail) or None. `tok` is the exit snapshot (shares the
    live token's rr state / DexScreener liquidity samples); `a` the agent_pos row. Uses only cached data."""
    now = time.time() if now is None else now
    st = tok.get("rr") or {}
    suspect = bool(tok.get("suspect"))
    ass = assessment or assess(tok, now)
    # 1) liquidity falls >= E_LIQ_DROP_PCT within E_LIQ_WINDOW_S, or is drained (DexScreener samples, same pool)
    peak, cur, n = _liq_window(tok, now, E_LIQ_WINDOW_S)
    wide_peak, wide_cur, wn = _liq_window(tok, now, 600)
    if wide_peak and wide_peak >= LIQ_PRIOR_MIN_USD and wn >= 2:
        lows = [v for _, v in (tok.get("dsliq_hist") or [])[-2:]]
        if len(lows) == 2 and all(v <= LIQ_DRAINED_USD for v in lows):
            return "liq_drained", f"liquidity drained to {_usd(wide_cur)} (was {_usd(wide_peak)})"
    if peak and peak >= LIQ_PRIOR_MIN_USD and cur is not None and n >= 2:
        drop = 100.0 * (1 - cur / peak)
        if drop >= E_LIQ_DROP_PCT:
            return "liq_drop", f"liquidity fell {drop:.0f}% in {E_LIQ_WINDOW_S / 60:.0f} min ({_usd(peak)} to {_usd(cur)})"
    # 2) dev/creator or a top holder sells a large share (as far as the data shows)
    if tok.get("dev_sold"):
        return "dev_sell", "the dev/creator wallet sold"
    dpeak, dfall = _fall(st.get("dev") or [], _f(tok.get("dev_pct")))
    if dpeak and dfall is not None and dfall >= DEV_SELL_MIN_PTS and 100.0 * dfall / dpeak >= E_DEV_SELL_FRAC:
        return "dev_sell", f"dev/creator holding fell from {dpeak:.1f}% to {_f(tok.get('dev_pct')):.1f}%"
    chg5 = _f(tok.get("chg_m5"))
    px_down = chg5 is not None and chg5 <= -E_HOLDER_DROP_PX_PCT
    tpeak, tfall = _fall(st.get("top10") or [], _f(tok.get("top10")))
    if px_down and tpeak and tfall is not None and tfall >= E_HOLDER_SELL_PTS:
        return "holder_sell", f"top-10 holders cut their share from {tpeak:.0f}% to {_f(tok.get('top10')):.0f}% while price fell {abs(chg5):.0f}%"
    wpeak, wfall = _fall(st.get("whale") or [], _f(tok.get("whale_pct")))
    if px_down and wpeak and wpeak >= 5 and wfall is not None and 100.0 * wfall / wpeak >= E_WHALE_SELL_FRAC:
        return "holder_sell", f"the largest holder cut from {wpeak:.0f}% to {_f(tok.get('whale_pct')):.0f}% while price fell {abs(chg5):.0f}%"
    # 3) sell wave + sharp drop (price-based: not on an unconfirmed price)
    b, s = _f(tok.get("buys_m5")), _f(tok.get("sells_m5"))
    if not suspect and b is not None and s is not None and s >= E_WAVE_MIN_SELLS and s >= E_WAVE_RATIO * max(b, 1) \
            and chg5 is not None and chg5 <= -E_WAVE_DROP_PCT:
        return "sell_wave", f"sell wave: {s:.0f} sells vs {b:.0f} buys in 5m and price {chg5:+.0f}%"
    # 4) RugCheck flipped bad since we first saw it (authority appeared, or a new danger flag)
    base = st.get("base")
    if base:
        if tok.get("mint_auth") is True and base.get("mint_auth") is False:
            return "authority", "mint authority appeared (it was revoked)"
        if tok.get("freeze_auth") is True and base.get("freeze_auth") is False:
            return "authority", "freeze authority appeared (it was revoked)"
        new = sorted(set(tok.get("rc_danger") or []) - set(base.get("danger") or []) - {"Low Liquidity"})
        if new and tok.get("rc_danger") is not None and base.get("danger") is not None:
            return "rugcheck", "RugCheck raised a new danger flag: " + ", ".join(new[:2])
    # 5) the rug badge itself reached "rug"
    if ass["level"] == "rug":
        why = (ass.get("hard") or ass["reasons"])[0]
        return "badge_rug", f"rug badge: {why}"
    return None


# ---------------------------------------------------------------- service: scanning, warnings
class RugRisk:
    def __init__(self, store, feed, rugs, engine=None, chat=None):
        self.store, self.feed, self.rugs, self.engine, self.chat = store, feed, rugs, engine, chat
        self._last: dict[tuple, tuple] = {}        # (uid, mint) -> (level, score) last warned/seen
        self._scan_at: dict[str, float] = {}
        self._tokens_scanned: list[float] = []
        self._task = None
        self.status = {"scanned": 0, "warned": 0, "last_step": 0}

    # --- budgeted RugCheck/RPC lookups (never GeckoTerminal)
    def _held(self) -> dict[int, set[str]]:
        out: dict[int, set[str]] = {}
        with self.store.lock:
            for r in self.store.db.execute("SELECT user_id, mint FROM positions"):
                out.setdefault(r["user_id"], set()).add(r["mint"])
        return out

    def _watching(self) -> dict[int, set[str]]:
        out: dict[int, set[str]] = {}
        if self.engine is not None:
            for uid, wl in (getattr(self.engine, "_wl", None) or {}).items():
                out[uid] = set(wl.keys())
        return out

    def _targets(self, now: float, held: set[str]) -> list[str]:
        """Held coins first (re-check every E_RECHECK_S), then coins in the new/stretch/migrated lists that have no
        cached RugCheck/RPC data yet (newest first), within SCAN_PER_MIN lookups per minute."""
        out = [m for m in held if now - self._scan_at.get(m, 0) >= E_RECHECK_S and m in self.feed.tokens]
        self._tokens_scanned = [x for x in self._tokens_scanned if now - x < 60]
        room = max(0, int(SCAN_PER_MIN) - len(self._tokens_scanned))
        seen = set(out) | held
        for lst in SCAN_LISTS:
            for m in self.feed.lists.get(lst, [])[:30]:
                if room <= 0:
                    return out
                t = self.feed.tokens.get(m)
                if m in seen or not t or t.get("source") == "sample" or self.rugs.peek(m):
                    continue
                if now - self._scan_at.get(m, 0) < 600:
                    continue
                seen.add(m)
                out.append(m)
                room -= 1
        return out

    async def scan_once(self, now: float | None = None) -> list[str]:
        now = time.time() if now is None else now
        held_all: set[str] = set()
        for ms in self._held().values():
            held_all |= ms
        done = []
        for m in self._targets(now, held_all)[:2]:        # at most 2 lookups per loop step
            t = self.feed.tokens.get(m)
            if not t:
                continue
            self._scan_at[m] = now
            if m not in held_all:
                self._tokens_scanned.append(now)
            await self.rugs.inspect(m, t, max_age=E_RECHECK_S if m in held_all else None)
            t.pop("_rr", None)
            done.append(m)
        self.status["scanned"] += len(done)
        try:                                   # dev past coins (pump.fun), held + watched coins first, budgeted
            watched = set().union(*self._watching().values()) if self._watching() else set()
            order = [m for m in held_all if m in self.feed.tokens] + [m for m in watched if m in self.feed.tokens and m not in held_all]
            for lst in SCAN_LISTS:
                order += [m for m in self.feed.lists.get(lst, [])[:30] if m in self.feed.tokens]
            seen_m, toks = set(), []
            for m in order:
                if m not in seen_m:
                    seen_m.add(m)
                    toks.append(self.feed.tokens[m])
            self.status["dev_lookups"] = self.status.get("dev_lookups", 0) + await devhistory.lookup_some(toks[:60], now)
            await self._fresh_holders(toks[:60], now)
            if now - getattr(self, "_dev_rec_at", 0) >= 60:       # the desk's own launch record per dev, once a minute
                self._dev_rec_at = now
                self.status["dev_coins"] = devhistory.record_tokens(list(self.feed.tokens.values()), getattr(self.feed, "sol_usd", None), now)
        except Exception:  # noqa: BLE001
            log.exception("dev past coins")
        return done

    async def _fresh_holders(self, toks: list[dict], now: float) -> None:
        """Count brand-new wallets among each coin's top holders (RugCheck owners), WALLET_PER_MIN Helius calls a minute."""
        self._wa_calls = [x for x in getattr(self, "_wa_calls", []) if now - x < 60]
        room = WALLET_PER_MIN - len(self._wa_calls)
        for t in toks:
            owners = t.get("top_owners") or []
            if not owners:
                continue
            if room > 0:
                n = await walletage.look(owners, getattr(self.feed, "helius", None), room, now)
                self._wa_calls += [now] * n
                room -= n
            fresh, checked = walletage.fresh_count(owners, now)
            if checked:
                t["fresh_holders"], t["fresh_checked"] = fresh, checked

    # --- warnings (Chat + Telegram)
    def _msg(self, sym: str, a: dict, prev: tuple | None, held: bool) -> str:
        head = {"rug": "☠️ Rug warning", "risky": "⚠️ Risk warning", "ok": "✅"}[a["level"]]
        why = "; ".join(r for r in a["reasons"] if not r.startswith("Not checked"))[:220]
        was = f" (was {prev[0]} {prev[1]})" if prev else ""
        return f"{head}: {sym} is {a['level'].upper()} · risk {a['score']}/100{was}. {why}" + (" You hold it." if held else " On your watchlist.")

    async def warn_once(self, now: float | None = None) -> list[dict]:
        now = time.time() if now is None else now
        sent = []
        held, watching = self._held(), self._watching()
        for uid in set(held) | set(watching):
            for mint in held.get(uid, set()) | watching.get(uid, set()):
                t = self.feed.tokens.get(mint)
                if not t or t.get("source") == "sample":
                    continue
                a = assess_tok(t, now)
                key = (uid, mint)
                prev = self._last.get(key)
                lvl_rank = LEVELS.index(a["level"])
                warn = False
                if a["level"] != "ok":
                    if prev is None or LEVELS.index(prev[0]) < lvl_rank:
                        warn = True                                    # new / worse level
                    elif prev and a["score"] - prev[1] >= WARN_JUMP and prev[0] == a["level"]:
                        warn = True                                    # big jump inside the same level
                if warn and self.chat is not None:
                    # persistent once-per-level dedupe (survives restarts); score jumps are in-memory only
                    k = f"rugw:{uid}:{mint}:{a['level']}"
                    if prev is None or LEVELS.index(prev[0]) < lvl_rank:
                        if self.chat._posted(k):
                            warn = False
                if warn:
                    sym = t.get("symbol") or mint[:6]
                    text = self._msg(sym, a, prev, mint in held.get(uid, set()))
                    if self.chat is not None:
                        self.chat.post(uid, "mira", text, mint=mint, symbol=sym, data={"rug": {"level": a["level"], "score": a["score"]}})
                    notifier = getattr(self.engine, "notifier", None)
                    if notifier:
                        try:
                            await notifier(uid, text)
                        except Exception:  # noqa: BLE001
                            pass
                    sent.append({"uid": uid, "mint": mint, "level": a["level"], "score": a["score"]})
                    self.status["warned"] += 1
                if warn:
                    self._last[key] = (a["level"], a["score"])
                elif prev is None or prev[0] != a["level"]:
                    self._last[key] = (a["level"], a["score"])
        return sent

    async def check_socials(self, now: float | None = None) -> list[str]:
        """Website reachability, cached per domain for hours, at most WEB_PER_MIN checks a minute and 2 per step.
        Held coins first, then the newest coins on the lists. Also flushes the link book to SQLite."""
        now = time.time() if now is None else now
        book = soc.BOOK
        if book is None:
            return []
        book.flush()
        room = min(2, book.web_due(now))
        done: list[str] = []
        if room <= 0:
            return done
        order = [m for ms in self._held().values() for m in ms]
        for lst in SCAN_LISTS:
            order += self.feed.lists.get(lst, [])[:30]
        seen: set[str] = set()
        for m in order:
            if room <= 0:
                break
            t = self.feed.tokens.get(m)
            if not t or m in seen or t.get("source") == "sample":
                continue
            seen.add(m)
            dom = (soc.classify_web(t.get("website")) or {}).get("domain")
            if not dom or book.web_status(dom, now) is not None or dom in done:
                continue
            await book.check_web(dom, self.feed.client, now)
            t.pop("_rr", None)
            done.append(dom)
            room -= 1
        return done

    async def step(self):
        await self.scan_once()
        await self.check_socials()
        await self.warn_once()
        self.status["last_step"] = int(time.time())

    async def run(self):
        await asyncio.sleep(15)
        while True:
            try:
                await self.step()
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001
                log.exception("rugrisk step")
            await asyncio.sleep(STEP_S)

    def start(self):
        if not self._task:
            self._task = asyncio.create_task(self.run(), name="rugrisk")

    async def stop(self):
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):  # noqa: BLE001
                pass
            self._task = None
