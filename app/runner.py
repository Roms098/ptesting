"""🚀 Runner score: how closely an alert matches the fingerprint of coins that ran 5x+ after their alert.

Clean-room, desk data only (no external score). The score is a weighted average of 12 simple 0..1 signals taken from a
feature snapshot stored when the alert fires:
  buy share, 5m trades, 5m volume / market cap, unique buyers, holders, top10 %, dev %, liquidity / market cap,
  smart-wallet buys, token age, 5m price change and "room to run" (a lower market cap leaves more upside).
Weights start as priors (QC-style: heavy buy flow + many trades at a tiny market cap) and are re-fit daily from the alert history:
for every feature, lift = mean signal of runners - mean signal of duds, and weight = prior * (1 + 2 * shrink * lift) where
shrink = n / (n + 6) with n = runners + 0.5 * near-runners (3x-5x). With few runners the weights stay close to the priors.
Missing data counts as a neutral 0.4 and is listed in the "why" line.

🔭 Ultra early: market cap ULTRA_EARLY_MIN_MC [2500] .. EARLY_MIN_MC [8000), only when the runner score >= ULTRA_EARLY_MIN_SCORE [60]
and safety passes: no mint/freeze authority or rug flag, dev <= ULTRA_EARLY_MAX_DEV [20]%, price rising, buy share >= ULTRA_EARLY_MIN_BUY [0.60],
>= ULTRA_EARLY_MIN_TX [20] trades and >= ULTRA_EARLY_MIN_VOL [600] USD volume in 5m, liquidity >= ULTRA_EARLY_MIN_LIQ [1200] USD,
unique buyers >= ULTRA_EARLY_MIN_BUYERS [8] and top10 <= 60 % when known.
"""
from __future__ import annotations

import json
import os
import statistics
import time

RUNNER_X = float(os.environ.get("RUNNER_X", "5"))          # a runner peaked at >= 5x its alert market cap
NEAR_X = float(os.environ.get("RUNNER_NEAR_X", "3"))       # near-runner (half weight when learning)
TAG_MIN = float(os.environ.get("RUNNER_TAG_MIN", "70"))    # 🚀 Runner-like tag
REFIT_S = 24 * 3600
NEUTRAL = 0.4
SHRINK_K = 6.0
DUD_AGE_S = 2 * 3600                                       # an alert is a "dud" once it is 2h old (or dropped / rugged) and stayed < 2x
UNKNOWN_FRESH_S = 24 * 3600


def _env(name: str, default: float) -> float:
    try:
        return float(os.environ.get(name, default))
    except ValueError:
        return default


def _f(v):
    try:
        return None if v is None else float(v)
    except (TypeError, ValueError):
        return None


def ramp(x, lo, hi):
    """0 at lo, 1 at hi (works for hi < lo as an inverse ramp); None stays None."""
    if x is None:
        return None
    if lo == hi:
        return 1.0 if x >= hi else 0.0
    return max(0.0, min(1.0, (x - lo) / (hi - lo)))


def _mom(chg):
    if chg is None:
        return None
    if chg <= 0:
        return 0.0
    base = min(1.0, chg / 15.0)
    return base if chg <= 200 else max(0.5, base - (chg - 200) / 800.0)   # parabolic already = late chase


# key, label, prior weight, signal(features) -> 0..1 | None, formatter(features) for the "why" line
FEATS = (
    ("buy", "buy flow", 18, lambda f: ramp(f.get("buy_pct"), 50, 78), lambda f: f"{f['buy_pct']:.0f}% buys"),
    ("tx", "trade pace", 16, lambda f: ramp(f.get("tx_m5"), 15, 90), lambda f: f"{f['tx_m5']:.0f} trades/5m"),
    ("turn", "volume vs MC", 10, lambda f: ramp(f.get("vol_mc"), 0.15, 1.2), lambda f: f"{f['vol_mc']:.1f}x MC traded in 5m"),
    ("buyers", "unique buyers", 10, lambda f: ramp(f.get("buyers_m5"), 8, 40), lambda f: f"{f['buyers_m5']:.0f} unique buyers"),
    ("holders", "holders", 6, lambda f: ramp(f.get("holders"), 20, 150), lambda f: f"{f['holders']:.0f} holders"),
    ("top10", "top10 share", 8, lambda f: ramp(f.get("top10"), 60, 25), lambda f: f"top10 {f['top10']:.0f}%"),
    ("dev", "dev share", 8, lambda f: ramp(f.get("dev_pct"), 25, 0), lambda f: f"dev {f['dev_pct']:.0f}%"),
    ("liq", "liquidity depth", 7, lambda f: ramp(f.get("liq_mc"), 0.15, 0.55), lambda f: f"liq {f['liq_mc'] * 100:.0f}% of MC"),
    ("smart", "smart wallets", 8, lambda f: None if "smart_n" not in f else (1.0 if (f.get("smart_n") or 0) > 0 else 0.0), lambda f: f"{f['smart_n']:.0f} smart wallet buys"),
    ("age", "fresh", 5, lambda f: ramp(f.get("age_min"), 40, 5), lambda f: f"{f['age_min']:.0f}m old"),
    ("mom", "momentum", 8, lambda f: _mom(f.get("chg_m5")), lambda f: f"{f['chg_m5']:+.0f}% in 5m"),
    ("room", "room to run", 10, lambda f: ramp(f.get("mc"), 40000, 4000), lambda f: f"MC ${f['mc'] / 1000:.1f}K (room to run)"),
)
KEYS = tuple(k for k, *_ in FEATS)
PRIOR = {k: float(w) for k, _, w, _, _ in FEATS}


def snapshot(t: dict, now: float | None = None, mc=None, liq=None) -> dict:
    """Raw alert-time feature snapshot from a feed token (None where the feed doesn't know)."""
    now = time.time() if now is None else now
    mc = _f(mc) or _f(t.get("mc_usd"))
    liq = _f(liq) if _f(liq) is not None else _f(t.get("liq_usd"))
    b, s = _f(t.get("buys_m5")), _f(t.get("sells_m5"))
    tx = (b + s) if b is not None and s is not None else None
    v5 = _f(t.get("vol_m5"))
    created = _f(t.get("created_ms"))
    smart_n = _f(t.get("smart_n"))
    if t.get("smart") and not smart_n:
        smart_n = 1.0
    f = {"mc": mc, "age_min": round((now * 1000 - created) / 60000.0, 1) if created else None,
         "vol_m5": v5, "buys_m5": b, "sells_m5": s, "tx_m5": tx,
         "buy_pct": round(100.0 * b / tx, 1) if tx else None,
         "buyers_m5": _f(t.get("buyers_m5")), "holders": _f(t.get("holders")), "top10": _f(t.get("top10")),
         "dev_pct": _f(t.get("dev_pct")), "liq": liq,
         "liq_mc": round(liq / mc, 3) if (liq is not None and mc) else None,
         "vol_mc": round(v5 / mc, 3) if (v5 is not None and mc) else None,
         "smart_n": smart_n if smart_n is not None else 0.0,   # the desk always knows its own smart-wallet buys: none = 0
         "chg_m5": _f(t.get("chg_m5")), "chg_h1": _f(t.get("chg_h1")), "tx_h1": _f(t.get("tx_h1")), "vol_h1": _f(t.get("vol_h1")),
         "rug_ok": t.get("rug_ok"), "mint_auth": t.get("mint_auth"), "freeze_auth": t.get("freeze_auth"),
         "source": t.get("source")}
    return f


def legacy_features(r: dict) -> dict:
    """Feature snapshot rebuilt from the columns old alert rows already have (mc, 5m buys/sells, liquidity)."""
    b, s = _f(r.get("alert_buys")), _f(r.get("alert_sells"))
    mc, liq = _f(r.get("alert_mc")), _f(r.get("alert_liq"))
    tx = (b + s) if b is not None and s is not None else None
    return {"mc": mc, "tx_m5": tx, "buys_m5": b, "sells_m5": s, "buy_pct": round(100.0 * b / tx, 1) if tx else None,
            "liq": liq, "liq_mc": round(liq / mc, 3) if (liq is not None and mc) else None, "legacy": True}


def signals(f: dict) -> dict:
    out = {}
    for k, _l, _w, fn, _fmt in FEATS:
        try:
            out[k] = fn(f)
        except (TypeError, KeyError):
            out[k] = None
    return out


def score(f: dict, weights: dict | None = None) -> dict:
    """{score 0-100, why, known (share of weight with data), tag}."""
    w = weights or PRIOR
    sig = signals(f)
    tot = sum(w.get(k, PRIOR[k]) for k in KEYS) or 1.0
    acc, known, contrib, missing = 0.0, 0.0, [], []
    for k, label, _pw, _fn, fmt in FEATS:
        wk = w.get(k, PRIOR[k])
        s = sig[k]
        if s is None:
            acc += wk * NEUTRAL
            missing.append(label)
            continue
        known += wk
        acc += wk * s
        if s >= 0.7:
            try:
                contrib.append((wk * s, fmt(f)))
            except (TypeError, KeyError):
                pass
    sc = round(100.0 * acc / tot, 1)
    contrib.sort(key=lambda x: -x[0])
    parts = [c for _, c in contrib[:3]]
    why = " · ".join(parts) if parts else "no strong runner signs"
    if known / tot < 0.6:
        why += " · partial data"
    return {"score": sc, "why": why, "known": round(known / tot, 2), "tag": sc >= TAG_MIN, "missing": missing}


# ----------------------------------------------------------------------------- ultra early
def ultra_cfg() -> dict:
    return {"min_mc": _env("ULTRA_EARLY_MIN_MC", 2500), "max_mc": _env("EARLY_MIN_MC", 8000),
            "min_score": _env("ULTRA_EARLY_MIN_SCORE", 60), "max_dev": _env("ULTRA_EARLY_MAX_DEV", 20),
            "min_buy": _env("ULTRA_EARLY_MIN_BUY", 0.60), "min_tx": _env("ULTRA_EARLY_MIN_TX", 20),
            "min_vol": _env("ULTRA_EARLY_MIN_VOL", 600), "min_liq": _env("ULTRA_EARLY_MIN_LIQ", 1200),
            "min_buyers": _env("ULTRA_EARLY_MIN_BUYERS", 8), "max_top10": _env("ULTRA_EARLY_MAX_TOP10", 60),
            "max_age_min": _env("ULTRA_EARLY_MAX_AGE_MIN", _env("EARLY_MAX_AGE_MIN", 30))}


def ultra_early(t: dict, now: float | None = None, weights: dict | None = None, c: dict | None = None) -> dict | None:
    """Return {score, why, ...} when a sub-$8K token matches the runner fingerprint and is safe, else None."""
    now = time.time() if now is None else now
    c = c or ultra_cfg()
    if t.get("source") == "sample":
        return None
    f = snapshot(t, now)
    mc = f["mc"]
    if not mc or mc < c["min_mc"] or mc >= c["max_mc"]:
        return None
    if f["age_min"] is None or f["age_min"] < 0 or f["age_min"] > c["max_age_min"]:
        return None
    if f["tx_m5"] is None or f["tx_m5"] < c["min_tx"] or (f["vol_m5"] or 0) < c["min_vol"]:
        return None
    if f["buy_pct"] is None or f["buy_pct"] < 100 * c["min_buy"]:
        return None
    if f["chg_m5"] is not None and f["chg_m5"] <= 0:
        return None   # buys rising: price must be going up
    if f["mint_auth"] is True or f["freeze_auth"] is True or f["rug_ok"] is False:
        return None
    if f["liq"] is not None and f["liq"] < c["min_liq"]:
        return None
    if f["buyers_m5"] is not None and f["buyers_m5"] < c["min_buyers"]:
        return None
    if f["dev_pct"] is not None and f["dev_pct"] > c["max_dev"]:
        return None
    if f["top10"] is not None and f["top10"] > c["max_top10"]:
        return None
    sc = score(f, weights)
    if sc["score"] < c["min_score"]:
        return None
    return {"score": sc["score"], "why": sc["why"], "age_min": f["age_min"], "tier": "ultra"}


def ultra_mints(tokens: dict, now: float | None = None, weights: dict | None = None, limit: int = 20) -> list[str]:
    now = time.time() if now is None else now
    c = ultra_cfg()
    hits = []
    for m, t in tokens.items():
        u = ultra_early(t, now, weights, c)
        if u:
            t["ultra"] = u
            hits.append((m, u["score"]))
        else:
            t.pop("ultra", None)
    hits.sort(key=lambda x: -x[1])
    return [m for m, _ in hits[:limit]]


# ----------------------------------------------------------------------------- learning
def mult_of(r: dict):
    a, p = _f(r.get("alert_mc")), _f(r.get("peak_mc"))
    return p / a if a and p else None


def classify(r: dict, now: float) -> str | None:
    """runner / near / dud / None (still pending: too young to call)."""
    m = mult_of(r)
    if m is None:
        return None
    if m >= RUNNER_X:
        return "runner"
    if m >= NEAR_X:
        return "near"
    if m < 2 and (now - (_f(r.get("alert_ts")) or now) >= DUD_AGE_S or r.get("dropped") or r.get("status") in ("rug", "dropped", "done")):
        return "dud"
    return None


def row_features(r: dict) -> dict:
    try:
        f = json.loads(r.get("feat") or "null")
    except ValueError:
        f = None
    return f if isinstance(f, dict) and f else legacy_features(r)


def fit(rows: list[dict], now: float | None = None) -> dict:
    """Learn weights + a plain report from alert rows (earliest alert per mint). Returns the model dict."""
    now = time.time() if now is None else now
    first: dict[str, dict] = {}
    for r in sorted(rows, key=lambda x: x.get("alert_ts") or 0):
        if r.get("source") in ("early", "heaters", "smart") and _f(r.get("alert_mc")) and r["mint"] not in first:
            first[r["mint"]] = r
    groups = {"runner": [], "near": [], "dud": []}
    for r in first.values():
        g = classify(r, now)
        if g:
            groups[g].append(r)
    n_run, n_near, n_dud = len(groups["runner"]), len(groups["near"]), len(groups["dud"])
    n_eff = n_run + 0.5 * n_near
    shrink = n_eff / (n_eff + SHRINK_K) if n_dud else 0.0

    def sig_stats(rs):
        acc = {k: [] for k in KEYS}
        for r in rs:
            s = signals(row_features(r))
            for k in KEYS:
                if s[k] is not None:
                    acc[k].append(s[k])
        return acc

    pos = {"runner": sig_stats(groups["runner"]), "near": sig_stats(groups["near"])}
    neg = sig_stats(groups["dud"])
    weights, lifts = {}, {}
    for k in KEYS:
        num = den = 0.0
        for g, wt in (("runner", 1.0), ("near", 0.5)):
            xs = pos[g][k]
            num += wt * sum(xs)
            den += wt * len(xs)
        d = neg[k]
        if den and d:
            lift = max(-0.5, min(1.0, num / den - sum(d) / len(d)))
        else:
            lift = 0.0
        lifts[k] = round(lift, 3)
        weights[k] = round(max(0.25 * PRIOR[k], PRIOR[k] * (1 + 2 * shrink * lift)), 2)

    def raw_med(rs, key):
        xs = [row_features(r).get(key) for r in rs]
        xs = [x for x in xs if x is not None]
        return round(statistics.median(xs), 3) if xs else None

    sep = []
    for k, label, _w, _fn, _fmt in FEATS:
        raw_key = {"buy": "buy_pct", "tx": "tx_m5", "turn": "vol_mc", "buyers": "buyers_m5", "holders": "holders", "top10": "top10",
                   "dev": "dev_pct", "liq": "liq_mc", "smart": "smart_n", "age": "age_min", "mom": "chg_m5", "room": "mc"}[k]
        sep.append({"key": k, "label": label, "raw_key": raw_key, "runner_median": raw_med(groups["runner"] + groups["near"], raw_key),
                    "dud_median": raw_med(groups["dud"], raw_key), "lift": lifts[k], "weight": weights[k], "prior": PRIOR[k],
                    "n_known_runner": len(pos["runner"][k]) + len(pos["near"][k]), "n_known_dud": len(neg[k])})
    sep.sort(key=lambda x: -x["lift"])
    return {"fit_ts": int(now), "weights": weights, "n_mints": len(first), "n_runners": n_run, "n_near": n_near, "n_duds": n_dud,
            "shrink": round(shrink, 3), "runners": [{"symbol": r["symbol"], "mint": r["mint"], "mult": round(mult_of(r), 1), "alert_mc": r["alert_mc"]}
                                                    for r in sorted(groups["runner"], key=lambda x: -(mult_of(x) or 0))],
            "separators": sep, "runner_x": RUNNER_X, "near_x": NEAR_X}
