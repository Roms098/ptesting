"""Paper trader lab engine, ported unchanged from /workspace/desk-lab/lab/traders.py (PAPER only, stdlib only).

Portable: feed `Engine.tick(now, candidates)` with candidate dicts built by `make_candidate()` from the desk's
public token dicts (same keys as feeds.public_token) plus an optional alert row (same shape as /api/alerts/feed rows).
Persistence goes through `Store(sqlite3.Connection)`; swap it for the desk's DB layer when porting.

Three traders, each with a champion param set and (when due) a shadow challenger:
  quality  - strict filters, TP/SL ladder
  momentum - alert driven (Early/Heaters/Smart) with traction filters, trailing exit
  scalper  - fast momentum on young coins, small TP, tight SL, short max hold
"""
from __future__ import annotations

import copy
import json
import math
import os
import random
import sqlite3
import time
from collections import deque

START_SOL = 1.0
SIZE_SOL = 0.1
MAX_OPEN = 4
FEE = 0.01          # per side
SLIP = 0.03         # per side
MUTATE_EVERY = 10   # champion closed trades between challengers
PROMOTE_MIN_TRADES = 10
PROMOTE_MIN_PF = 1.2
PROMOTE_MAX_STALE_RATE = 35.0
CHALLENGER_MAX_LIFE_S = 6 * 3600
STALE_CLOSE_S = 300
REENTRY_COOLDOWN_S = 300
HIST_KEEP_S = 1200

# ---------------------------------------------------------------- param specs: name -> (default, lo, hi, step)
SPECS = {
    "quality": {
        "mc_min": (10000, 4000, 25000, 2000), "mc_max": (80000, 40000, 150000, 10000),
        "liq_min": (8000, 4000, 20000, 2000), "holders_min": (50, 20, 150, 10),
        "buy_ratio_min": (0.60, 0.50, 0.75, 0.025), "top10_max": (35, 20, 50, 5),
        "age_min_m": (10, 3, 30, 2), "age_max_m": (360, 60, 720, 60),
        "min_tx_m5": (15, 5, 100, 5), "chg_m5_min": (-5, -15, 10, 2.5),
        "sl_pct": (25, 12, 40, 3), "tp1_pct": (50, 25, 100, 5), "tp1_frac": (0.5, 0.25, 0.75, 0.25),
        "tp2_pct": (100, 60, 300, 20), "max_hold_m": (180, 60, 360, 30),
    },
    "momentum": {
        "alert_max_age_s": (600, 120, 1800, 120), "vol_m5_min": (3000, 500, 15000, 500),
        "buys_m5_min": (15, 5, 80, 5), "buy_ratio_min": (0.55, 0.50, 0.75, 0.025),
        "rise_min_pct": (1.0, 0.0, 10, 1.0), "mc_min": (8000, 5000, 30000, 1000), "mc_max": (150000, 50000, 400000, 25000),
        "max_alert_mult": (1.5, 1.1, 3.0, 0.1), "trail_activate": (20, 8, 60, 4), "trail_pct": (20, 8, 40, 3),
        "sl_pct": (25, 12, 40, 3), "flat_exit_m": (20, 8, 60, 4), "max_hold_m": (90, 30, 240, 15),
    },
    "scalper": {
        "age_min_m": (1, 0.5, 5, 0.5), "age_max_m": (30, 10, 90, 5), "mc_min": (6000, 3000, 20000, 1000),
        "mc_max": (60000, 25000, 150000, 5000), "liq_min": (4000, 2000, 10000, 1000), "vol_m5_min": (2000, 500, 10000, 500),
        "buy_ratio_min": (0.62, 0.52, 0.78, 0.02), "min_tx_m5": (20, 8, 80, 4), "chg_m5_min": (8, 0, 30, 2),
        "tp_pct": (30, 25, 40, 2.5), "sl_pct": (15, 8, 22, 1.5), "max_hold_m": (10, 4, 20, 1),
    },
    "bot11of": {   # arena top-1 bot #11 entries + order-flow gate/exit + rug checks; exits borrowed from the scalper style
        "mc_min": (5000, 4000, 25000, 1000), "mc_max": (60000, 40000, 150000, 5000),
        "liq_min": (6000, 4000, 20000, 1000), "holders_min": (50, 20, 150, 10),
        "buy_ratio_min": (0.74, 0.50, 0.80, 0.02), "top10_max": (35, 20, 50, 5),
        "age_min_m": (4, 3, 30, 1), "age_max_m": (90, 60, 720, 10),
        "min_tx_m5": (80, 5, 100, 5), "chg_m5_min": (4, -15, 10, 2),
        "sl_pct": (14, 8, 40, 1), "tp1_pct": (50, 25, 100, 5), "tp1_frac": (0.5, 0.25, 0.75, 0.25),
        "tp2_pct": (100, 60, 300, 20), "max_hold_m": (15, 4, 360, 1),
    },
    "copy": {
        "copy_min_wallets": (1, 1, 3, 1), "copy_max_age_s": (180, 60, 600, 30), "copy_sell": (1, 0, 1, 1),
        "mc_min": (5000, 2000, 30000, 1000), "mc_max": (150000, 40000, 500000, 20000), "liq_min": (4000, 2000, 15000, 1000),
        "tp_pct": (35, 20, 80, 5), "sl_pct": (18, 8, 30, 2), "max_hold_m": (15, 5, 60, 5),
    },
    "heaters": {
        "alert_max_age_s": (300, 60, 1200, 60), "vol_m5_min": (3000, 500, 15000, 500),
        "buys_m5_min": (15, 5, 80, 5), "buy_ratio_min": (0.58, 0.50, 0.78, 0.02),
        "rise_min_pct": (2.0, 0.0, 15.0, 1.0), "mc_min": (8000, 4000, 30000, 1000),
        "mc_max": (120000, 40000, 350000, 20000), "max_alert_mult": (1.6, 1.1, 3.0, 0.1),
        "tp_pct": (35, 20, 80, 5), "sl_pct": (18, 8, 30, 2), "max_hold_m": (20, 5, 90, 5),
    },
    "early": {
        "alert_max_age_s": (240, 60, 900, 60), "vol_m5_min": (1500, 300, 10000, 300),
        "buys_m5_min": (10, 4, 60, 4), "buy_ratio_min": (0.58, 0.50, 0.78, 0.02),
        "rise_min_pct": (1.0, 0.0, 12.0, 1.0), "mc_min": (4000, 2000, 20000, 1000),
        "mc_max": (60000, 20000, 200000, 10000), "max_alert_mult": (1.5, 1.1, 3.0, 0.1),
        "tp_pct": (40, 20, 100, 5), "sl_pct": (20, 10, 35, 2), "max_hold_m": (15, 5, 60, 5),
    },
}
LABELS = {
    "quality": "Quality", "momentum": "Alert momentum", "bot11of": "bot#11 + orderflow", "scalper": "Scalper",
    "copy": "Copy Trade", "heaters": "Heaters", "early": "Early",
}
ORDER = ("quality", "bot11of", "scalper", "copy", "heaters", "early")   # "momentum" (Alert momentum) was replaced by bot11of
EXTRA_DEFAULTS = {   # params a trader needs that are not tunable SPECS entries (optional caps, gates, borrowed exits, rug rules)
    "bot11of": {"vol_m5_min": 6500, "exit_style": "scalper", "tp_pct": 30, "sl_pct": 14, "max_hold_m": 15,
                "fp_gate": True, "fp_exit": True, "fp_delta_min": 0,
                "strict_rug": True, "liq_drop_max": 30, "rug_score_max": 50},
}


def default_params(trader: str) -> dict:
    p = {k: v[0] for k, v in SPECS[trader].items()}
    p.update(EXTRA_DEFAULTS.get(trader, {}))
    return p


def _clip(trader, k, v, p=None):
    lo, hi, step = _spec(trader, k, p)
    v = min(hi, max(lo, v))
    return int(round(v)) if isinstance(step, int) and float(step).is_integer() and isinstance(lo, int) else round(v, 4)


def _valid(trader, p) -> bool:
    if "mc_min" in p and p["mc_min"] >= p["mc_max"]:
        return False
    if "age_min_m" in p and p["age_min_m"] >= p["age_max_m"]:
        return False
    if trader == "quality" and p["tp1_pct"] >= p["tp2_pct"]:
        return False
    return True


OPTIONAL = {   # optional entry caps: name -> (lo, hi, step)
    "chg_m5_max": (40, 300, 20), "buy_ratio_max": (0.80, 0.95, 0.025), "vol_m5_min": (500, 15000, 500),
    "fp_delta_min": (0, 2000, 100)}   # order-flow: min candle delta (USD) to enter; only used when fp_gate is on
FP_DEFAULT = os.environ.get("LAB_FP_GATE", "0").strip().lower() in ("1", "true", "on", "yes")   # paper trial: order-flow gate for every bot
BORROWED_EXITS = {   # exit params of a borrowed style (ranges from that style's SPECS): name -> (lo, hi, step)
    "scalper": {"tp_pct": (25, 40, 2.5), "sl_pct": (8, 22, 1.5), "max_hold_m": (4, 20, 1)}}


def borrowed(trader, p):
    st = p.get("exit_style")
    return BORROWED_EXITS.get(st, {}) if st and st != trader else {}


def _spec(trader, k, p=None):
    if p is not None and k in borrowed(trader, p):
        return borrowed(trader, p)[k]
    if k in SPECS[trader]:
        return SPECS[trader][k][1:]
    if k in OPTIONAL:
        return OPTIONAL[k]
    for d in BORROWED_EXITS.values():
        if k in d:
            return d[k]
    raise KeyError(k)


def mutate(trader: str, params: dict, rng: random.Random, tried: set | None = None) -> tuple[dict, dict]:
    """Change 1-2 params by 1-2 steps inside bounds. Returns (new_params, {name: [old, new]})."""
    tried = tried or set()
    for _ in range(40):
        p = dict(params)
        names = rng.sample(sorted([k for k in SPECS[trader] if not (k in borrowed(trader, params) or (borrowed(trader, params) and k in ("sl_pct", "max_hold_m", "tp1_pct", "tp2_pct", "tp1_frac", "trail_pct", "trail_activate", "flat_exit_m")))]
                                  + [k for k in OPTIONAL if k in params] + list(borrowed(trader, params))), rng.choice((1, 2)))
        ch = {}
        for k in names:
            lo, hi, step = _spec(trader, k, p)
            nv = _clip(trader, k, p[k] + rng.choice((-1, 1)) * rng.choice((1, 1, 2)) * step, p)
            if nv != p[k]:
                ch[k] = [p[k], nv]
                p[k] = nv
        if ch and _valid(trader, p) and pkey(p) not in tried:
            return p, ch
    return dict(params), {}


def pkey(p: dict) -> str:
    return json.dumps(p, sort_keys=True)


# ---------------------------------------------------------------- quote sanity (Lab PnL guard)
# A paper fill is priced off the feed's price_usd. A quote that is off by a decimals / unit factor (e.g. a PumpPortal
# price computed from raw token amounts, 1e6 too small, later replaced by the real DexScreener price) makes a 0.1 SOL
# entry look like a 1,000,000x winner and books millions of SOL of fake PnL. Guards:
#   * a quote whose implied supply (mc / price) is impossible is ignored,
#   * a quote flagged suspect by the desk's price resolver is ignored,
#   * a held coin whose price jumps more than MARK_JUMP_X against its last good mark without its market cap moving
#     the same way is ignored (treated like a missing price),
#   * no position is ever marked above MAX_MARK_MULT x its entry, and no sale may return more than that.
SUPPLY_MIN = 1e4          # mc / price; seed positions sit at ~1e9, one ~1e11
SUPPLY_MAX = 1e14
MAX_MARK_MULT = 50.0      # 0.1 SOL -> at most ~4.6 SOL proceeds; real lab best is ~3x
MARK_JUMP_X = 6.0         # one update moving the price more than this vs the last good mark needs MC confirmation
CONFIRM_X = 4.0           # price move may exceed the market-cap move by at most this factor


def quote_plausible(c: dict | None) -> bool:
    """False for a missing, suspect or supply-inconsistent quote."""
    if not c or c.get("suspect"):
        return False
    px, mc = _f(c.get("price")), _f(c.get("mc"))
    if not px or px <= 0 or not mc or mc <= 0:
        return False
    return SUPPLY_MIN <= mc / px <= SUPPLY_MAX


def mark_ok(pos: dict, c: dict | None) -> bool:
    """Whether quote `c` may be used to mark / sell held position `pos`."""
    if not quote_plausible(c):
        return False
    px = c["price"]
    entry = _f(pos.get("entry_mark")) or 0.0
    if entry > 0 and px / entry > MAX_MARK_MULT:
        return False
    if entry > 0 and pos.get("entry_mc") and c.get("mc"):
        mult, mc_mult = px / entry, c["mc"] / pos["entry_mc"]
        if mult > MARK_JUMP_X and mc_mult > 0 and mult > mc_mult * CONFIRM_X:
            return False
    ref = _f(pos.get("last_price")) or entry
    if ref and ref > 0 and px / ref > MARK_JUMP_X:
        last_mc = _f(pos.get("last_mc"))
        if last_mc and c.get("mc"):
            if px / ref > (c["mc"] / last_mc) * CONFIRM_X:
                return False
    return True


def trade_corrupt(t: dict) -> str | None:
    """Reason a saved closed trade is a bad-quote outlier, else None."""
    cost, proceeds = _f(t.get("cost")), _f(t.get("proceeds"))
    if not cost or cost <= 0 or proceeds is None:
        return None
    fill = proceeds / cost
    if fill > MAX_MARK_MULT:
        return f"impossible proceeds {fill:.3g}x cost"
    em, xm = _f(t.get("entry_mc")), _f(t.get("exit_mc"))
    if em and xm and em > 0 and xm > 0 and fill > MARK_JUMP_X and fill > (xm / em) * CONFIRM_X * 1.2:
        return f"fill {fill:.3g}x disagrees with market cap {xm / em:.3g}x"
    return None


def sanitize_lab(store: "Store", now: float | None = None) -> dict:
    """Startup cleanup: void saved outlier trades (moved to trades_voided, never deleted silently), repair or void
    held positions marked with a corrupt price, then rebuild every variant balance from its ledger:
    balance = 1 SOL + closed pnl - open cost + open partial proceeds. Legitimate rows are untouched."""
    now = time.time() if now is None else now
    db = store.db
    db.execute("CREATE TABLE IF NOT EXISTS trades_voided AS SELECT *, '' AS void_reason, 0.0 AS voided_ts FROM trades WHERE 0")
    db.execute("CREATE TABLE IF NOT EXISTS positions_voided AS SELECT *, '' AS void_reason, 0.0 AS voided_ts FROM positions WHERE 0")
    out = {"trades_voided": 0, "positions_voided": 0, "positions_repaired": 0, "balances_fixed": 0}
    touched: set[int] = set()
    for t in store.q("SELECT * FROM trades"):
        why = trade_corrupt(t)
        if not why:
            continue
        cols = [k for k in t.keys()]
        db.execute(f"INSERT INTO trades_voided({','.join(cols)},void_reason,voided_ts) VALUES({','.join('?' * len(cols))},?,?)",
                   [t[k] for k in cols] + [why, now])
        db.execute("DELETE FROM trades WHERE id=?", (t["id"],))
        store.event(now, t["trader"], t["pid"], f"VOID {t['symbol']} trade #{t['id']} pnl {t['pnl']:+.4f} SOL: {why}")
        out["trades_voided"] += 1
        touched.add(t["pid"])
    for pos in store.q("SELECT * FROM positions"):
        em, ep = _f(pos["entry_mark"]), _f(pos["entry_mc"])
        why = None
        if em and ep and em > 0 and ep > 0 and not (SUPPLY_MIN <= ep / em <= SUPPLY_MAX):
            why = "entry price inconsistent with entry market cap"
        realized = _f(pos["realized"]) or 0.0
        if not why and realized > (pos["cost"] or SIZE_SOL) * MAX_MARK_MULT:
            why = "partial sale proceeds impossible"
        if why:
            cols = list(pos.keys())
            db.execute(f"INSERT INTO positions_voided({','.join(cols)},void_reason,voided_ts) VALUES({','.join('?' * len(cols))},?,?)",
                       [pos[k] for k in cols] + [why, now])
            db.execute("DELETE FROM positions WHERE id=?", (pos["id"],))
            out["positions_voided"] += 1
            touched.add(pos["pid"])
            continue
        lp, lm = _f(pos["last_price"]), _f(pos["last_mc"])
        if not em or em <= 0 or not lp or lp <= 0:
            continue
        mult = lp / em
        mc_mult = (lm / ep) if lm and ep and ep > 0 and lm > 0 else None
        bad = mult > MAX_MARK_MULT or (mult > MARK_JUMP_X and mc_mult is not None and mc_mult > 0 and mult > mc_mult * CONFIRM_X)
        if lm and lm > 0 and not (SUPPLY_MIN <= lm / lp <= SUPPLY_MAX):
            bad = True
        if not bad:
            continue
        fixed = em * mc_mult if mc_mult and 0 < mc_mult <= MAX_MARK_MULT else em
        try:
            st = json.loads(pos["state"] or "{}")
        except ValueError:
            st = {}
        if (_f(st.get("peak")) or 0) / em > MAX_MARK_MULT or (_f(st.get("peak")) or 0) > max(fixed, em) * MARK_JUMP_X:
            st["peak"] = max(fixed, em)
        db.execute("UPDATE positions SET last_price=?, state=? WHERE id=?", (fixed, json.dumps(st), pos["id"]))
        out["positions_repaired"] += 1
    db.commit()
    if out["trades_voided"] or out["positions_voided"]:
        for p in store.q("SELECT pid, balance FROM param_sets"):
            pnl = store.q("SELECT COALESCE(SUM(pnl),0) AS s FROM trades WHERE pid=?", p["pid"])[0]["s"] or 0.0
            op = store.q("SELECT COALESCE(SUM(cost),0) AS c, COALESCE(SUM(realized),0) AS r FROM positions WHERE pid=?", p["pid"])[0]
            bal = START_SOL + pnl - (op["c"] or 0.0) + (op["r"] or 0.0)
            if p["balance"] is None or abs(bal - p["balance"]) > 1e-9:
                db.execute("UPDATE param_sets SET balance=? WHERE pid=?", (bal, p["pid"]))
                out["balances_fixed"] += 1
        db.commit()
    return out


# ---------------------------------------------------------------- candidates
def _f(v):
    try:
        if v is None:
            return None
        v = float(v)
        return v if math.isfinite(v) else None
    except (TypeError, ValueError):
        return None


def make_candidate(tok: dict, now: float, alert: dict | None = None, tags: list | None = None,
                   smart_buys: list[dict] | None = None, smart_sells: list[dict] | None = None,
                   fp: dict | None = None) -> dict | None:
    """Normalize a desk token dict (+ optional alerts-feed row & smart-wallet trades) into the fields the traders use."""
    price, mc = _f(tok.get("price_usd")), _f(tok.get("mc_usd"))
    if not tok.get("mint") or not price or price <= 0 or not mc or mc <= 0 or tok.get("source") == "sample":
        return None
    b, s = _f(tok.get("buys_m5")), _f(tok.get("sells_m5"))
    tx = (b or 0) + (s or 0)
    created = _f(tok.get("created_ms"))
    kinds, alert_ages, a_age, a_mult, rug, dropped = [], {}, None, None, False, False
    if alert:
        for k, ts in (("early", alert.get("early_ts")), (alert.get("reg_src"), alert.get("reg_ts"))):
            if k and ts:
                if k not in kinds:
                    kinds.append(k)
                alert_ages[k] = max(0.0, now - float(ts))
        last = max([x for x in (alert.get("early_ts"), alert.get("reg_ts"), alert.get("first_ts")) if x] or [0])
        a_age = (now - last) if last else None
        if alert.get("alert_mc"):
            a_mult = mc / alert["alert_mc"]
        rug = bool(alert.get("rug"))
        dropped = alert.get("state") == "dropped"
    if tok.get("smart") or tok.get("smart_n"):
        if "smart" not in kinds:
            kinds.append("smart")
        a_age = a_age if a_age is not None else 0
    raw_buys = smart_buys if smart_buys is not None else tok.get("smart_buys")
    norm_buys = []
    if raw_buys:
        for item in raw_buys:
            ts = _f(item.get("ts"))
            if ts is None:
                continue
            norm_buys.append({
                "wallet": item.get("wallet") or "",
                "label": item.get("label") or "",
                "ts": ts,
                "age_s": max(0.0, now - ts),
            })
    raw_sells = smart_sells if smart_sells is not None else tok.get("smart_sells")
    norm_sells = []
    if raw_sells:
        for item in raw_sells:
            ts = _f(item.get("ts"))
            if ts is None:
                continue
            norm_sells.append({"wallet": item.get("wallet") or "", "label": item.get("label") or "", "ts": ts})
    if norm_buys:
        copy_wallets = list(dict.fromkeys([x["wallet"] or x["label"] for x in norm_buys if x["wallet"] or x["label"]]))
        copy_n = len(copy_wallets)
        copy_age_s = min(x["age_s"] for x in norm_buys)
    else:
        copy_wallets = list(tok.get("smart_wallets") or [])
        copy_n = int(_f(tok.get("smart_n")) or 0)
        slast = _f(tok.get("smart_last_ts"))
        copy_age_s = max(0.0, now - slast) if slast is not None else None
    heat = tok.get("heat") or {}
    out = {
        "mint": tok["mint"], "symbol": tok.get("symbol") or "?", "price": price, "mc": mc, "liq": _f(tok.get("liq_usd")),
        "holders": _f(tok.get("holders")), "top10": _f(tok.get("top10")), "dev_pct": _f(tok.get("dev_pct")),
        "age_s": (now - created / 1000.0) if created else None, "vol_m5": _f(tok.get("vol_m5")),
        "buys_m5": b, "sells_m5": s, "tx_m5": tx or _f(tok.get("tx_m5")),
        "buy_ratio": (b / tx) if tx and b is not None else None, "chg_m5": _f(tok.get("chg_m5")),
        "heat": _f(heat.get("score")) if isinstance(heat, dict) else None,
        "alert_kinds": kinds, "alert_ages": alert_ages, "alert_age_s": a_age, "alert_mult": a_mult, "rug": rug, "dropped": dropped,
        "tags": tags or [], "suspect": bool(tok.get("suspect")),
        "smart_buys": norm_buys, "smart_sells": norm_sells,
        "copy_wallets": copy_wallets, "copy_n": copy_n, "copy_age_s": copy_age_s,
        # order flow (app/footprint.py); all None when the token has no footprint data yet
        "fp_action": (fp or {}).get("action"), "fp_delta": _f((fp or {}).get("delta")), "fp_total": _f((fp or {}).get("total")),
        "fp_buy_stack": bool((fp or {}).get("stacked_buy")), "fp_sell_stack": bool((fp or {}).get("stacked_sell")),
    }
    if not quote_plausible(out):          # suspect or price/market-cap unit mismatch: not usable by the lab
        return None
    return out


# ---------------------------------------------------------------- entry filters
def entry_check(trader: str, p: dict, c: dict) -> tuple[bool, str]:
    """(ok, reason-if-not). Unknown holders/top10 pass (desk only enriches a few coins) and is flagged in trade meta."""
    if c["rug"] or c["dropped"]:
        return False, "rug/dropped"
    if c["dev_pct"] is not None and c["dev_pct"] > 15:
        return False, "dev"
    if p.get("fp_gate", FP_DEFAULT):
        # order flow: no footprint data = pass (like unknown holders); a sell / divergence read blocks the entry
        if c.get("fp_action") in ("sell", "caution"):
            return False, "orderflow " + c["fp_action"]
        if p.get("fp_buy_only") and c.get("fp_action") is not None and c["fp_action"] != "buy":
            return False, "orderflow no buy setup"
        if p.get("fp_delta_min") is not None and c.get("fp_delta") is not None and c["fp_delta"] < p["fp_delta_min"]:
            return False, "orderflow delta"
    br = c["buy_ratio"]
    # optional caps (only present in sets that asked for them): don't chase vertical pumps / fake 95%+ buy share
    if p.get("chg_m5_max") is not None and c["chg_m5"] is not None and c["chg_m5"] > p["chg_m5_max"]:
        return False, "pumped too hard"
    if p.get("buy_ratio_max") is not None and br is not None and br > p["buy_ratio_max"]:
        return False, "buy share too one-sided"
    age_m = c["age_s"] / 60 if c["age_s"] is not None else None
    if trader in ("quality", "bot11of"):
        if p.get("strict_rug"):
            # strict rug mode (pinned Arena #1 + rug bot): unverified holder data is NOT assumed safe, and a coin whose liquidity
            # is draining is skipped. (The desk rug-risk badge is checked separately by Engine._rug_gate.)
            if c["holders"] is None or c["top10"] is None:
                return False, "unknown"
            if c.get("liq_drop") is not None and c["liq_drop"] >= p.get("liq_drop_max", 30):
                return False, "liq drop"
        if age_m is None or not (p["age_min_m"] <= age_m <= p["age_max_m"]):
            return False, "age"
        if not (p["mc_min"] <= c["mc"] <= p["mc_max"]):
            return False, "mc"
        if c["liq"] is None or c["liq"] < p["liq_min"]:
            return False, "liq"
        if c["holders"] is not None and c["holders"] < p["holders_min"]:
            return False, "holders"
        if c["top10"] is not None and c["top10"] > p["top10_max"]:
            return False, "top10"
        if br is None or br < p["buy_ratio_min"] or (c["tx_m5"] or 0) < p["min_tx_m5"]:
            return False, "buys"
        if p.get("vol_m5_min") is not None and (c.get("vol_m5") or 0) < p["vol_m5_min"]:
            return False, "volume"
        if c["chg_m5"] is not None and c["chg_m5"] < p["chg_m5_min"]:
            return False, "falling"
        return True, ""
    if trader == "momentum":
        if not c["alert_kinds"] or c["alert_age_s"] is None or c["alert_age_s"] > p["alert_max_age_s"]:
            return False, "no fresh alert"
        if not (p["mc_min"] <= c["mc"] <= p["mc_max"]):
            return False, "mc"
        if c["alert_mult"] is not None and c["alert_mult"] > p["max_alert_mult"]:
            return False, "chasing"
        if (c["vol_m5"] or 0) < p["vol_m5_min"] or (c["buys_m5"] or 0) < p["buys_m5_min"]:
            return False, "traction"
        if br is None or br < p["buy_ratio_min"]:
            return False, "buy ratio"
        rise = c.get("ret60")
        if (rise if rise is not None else (c["chg_m5"] or 0)) < p["rise_min_pct"]:
            return False, "not rising"
        return True, ""
    if trader == "scalper":
        if age_m is None or not (p["age_min_m"] <= age_m <= p["age_max_m"]):
            return False, "age"
        if not (p["mc_min"] <= c["mc"] <= p["mc_max"]):
            return False, "mc"
        if c["liq"] is not None and c["liq"] < p["liq_min"]:
            return False, "liq"
        if (c["vol_m5"] or 0) < p["vol_m5_min"] or (c["tx_m5"] or 0) < p["min_tx_m5"]:
            return False, "traction"
        if br is None or br < p["buy_ratio_min"]:
            return False, "buy ratio"
        if c["chg_m5"] is None or c["chg_m5"] < p["chg_m5_min"]:
            return False, "no momentum"
        r60 = c.get("ret60")
        if r60 is not None and r60 < 0:
            return False, "turning down"
        return True, ""
    if trader == "copy":
        buys = c.get("smart_buys") or []
        if buys:
            fresh = {x.get("wallet") or x.get("label") for x in buys
                     if x.get("age_s") is not None and x["age_s"] <= p["copy_max_age_s"] and (x.get("wallet") or x.get("label"))}
            n_w = len(fresh)
        else:
            n_w = int(c.get("copy_n") or 0)
            age_s = c.get("copy_age_s")
            if age_s is None or age_s > p["copy_max_age_s"]:
                n_w = 0
        if n_w < p["copy_min_wallets"]:
            return False, "no fresh copy buy"
        if not (p["mc_min"] <= c["mc"] <= p["mc_max"]):
            return False, "mc"
        if c["liq"] is None or c["liq"] < p["liq_min"]:
            return False, "liq"
        return True, ""
    if trader == "heaters":
        has_alert = any(k in ("heaters", "heater") for k in c["alert_kinds"])
        has_tag = "heaters" in c["tags"]
        if not has_alert and not has_tag:
            return False, "no heaters signal"
        if has_alert:
            ages = c.get("alert_ages") or {}
            a_age = ages.get("heaters", ages.get("heater", c["alert_age_s"]))
            if a_age is None or a_age > p["alert_max_age_s"]:
                if not has_tag:
                    return False, "stale heaters alert"
        if not (p["mc_min"] <= c["mc"] <= p["mc_max"]):
            return False, "mc"
        if c["alert_mult"] is not None and c["alert_mult"] > p["max_alert_mult"]:
            return False, "chasing"
        if (c["vol_m5"] or 0) < p["vol_m5_min"] or (c["buys_m5"] or 0) < p["buys_m5_min"]:
            return False, "traction"
        if br is None or br < p["buy_ratio_min"]:
            return False, "buy ratio"
        rise = c.get("ret60")
        if (rise if rise is not None else (c["chg_m5"] or 0)) < p["rise_min_pct"]:
            return False, "not rising"
        return True, ""
    if trader == "early":
        if "early" not in c["alert_kinds"]:
            return False, "no early alert"
        a_age = (c.get("alert_ages") or {}).get("early", c["alert_age_s"])
        if a_age is None or a_age > p["alert_max_age_s"]:
            return False, "stale early alert"
        if not (p["mc_min"] <= c["mc"] <= p["mc_max"]):
            return False, "mc"
        if c["alert_mult"] is not None and c["alert_mult"] > p["max_alert_mult"]:
            return False, "chasing"
        if (c["vol_m5"] or 0) < p["vol_m5_min"] or (c["buys_m5"] or 0) < p["buys_m5_min"]:
            return False, "traction"
        if br is None or br < p["buy_ratio_min"]:
            return False, "buy ratio"
        rise = c.get("ret60")
        if (rise if rise is not None else (c["chg_m5"] or 0)) < p["rise_min_pct"]:
            return False, "not rising"
        return True, ""
    return False, "?"


def entry_score(trader: str, c: dict) -> float:
    if trader == "scalper":
        return c["chg_m5"] or 0
    if trader == "copy":
        return (c.get("copy_n") or 0) * 100000.0 - (c.get("copy_age_s") or 0.0)
    return (c["vol_m5"] or 0)


# ---------------------------------------------------------------- exits
def exit_actions(trader: str, p: dict, pos: dict, c: dict | None, now: float) -> list[tuple[float, str]]:
    """List of (fraction of ORIGINAL position to sell now, reason). 1.0-ish remaining handled by engine (clamped)."""
    if c is None:
        return []
    gain = (c["price"] / pos["entry_mark"] - 1) * 100
    held_m = (now - pos["entry_ts"]) / 60
    st = pos["state"]
    if c["rug"] or c["dropped"]:
        return [(1.0, "rug/dropped")]
    if p.get("fp_exit", FP_DEFAULT) and held_m >= 0.5 and c.get("fp_action") == "sell" and c.get("fp_sell_stack"):
        return [(1.0, "orderflow-sell")]      # stacked sell imbalance + negative delta + below prev POC
    trader = p.get("exit_style", trader)      # a param set may borrow another style's exits (e.g. scalper exits)
    if trader == "quality":
        sl = -p["sl_pct"] if not st.get("tp1") else 0.0     # breakeven stop after first TP
        if gain <= sl:
            return [(1.0, "sl" if not st.get("tp1") else "be-stop")]
        if gain >= p["tp2_pct"]:
            return [(1.0, "tp2")]
        if gain >= p["tp1_pct"] and not st.get("tp1"):
            st["tp1"] = True
            return [(p["tp1_frac"], "tp1")]
        if held_m >= p["max_hold_m"]:
            return [(1.0, "time")]
    elif trader == "momentum":
        peak_gain = (st.get("peak", pos["entry_mark"]) / pos["entry_mark"] - 1) * 100
        if gain <= -p["sl_pct"]:
            return [(1.0, "sl")]
        if peak_gain >= p["trail_activate"]:
            st["trail"] = True
        if st.get("trail") and c["price"] <= st["peak"] * (1 - p["trail_pct"] / 100):
            return [(1.0, "trail")]
        if not st.get("trail") and held_m >= p["flat_exit_m"] and gain < 5:
            return [(1.0, "flat")]
        if held_m >= p["max_hold_m"]:
            return [(1.0, "time")]
    elif trader == "copy":
        if gain <= -p["sl_pct"]:
            return [(1.0, "sl")]
        if gain >= p["tp_pct"]:
            return [(1.0, "tp")]
        if p.get("copy_sell", 1):
            sells = c.get("smart_sells") or []
            copied = set(st.get("copy_wallets") or [])
            for s in sells:
                ts = _f(s.get("ts"))
                if ts is not None and ts > pos["entry_ts"]:
                    if not copied or s.get("wallet") in copied or s.get("label") in copied:
                        return [(1.0, "copy-sell")]
        if held_m >= p["max_hold_m"]:
            return [(1.0, "time")]
    elif trader in ("scalper", "heaters", "early"):
        if gain <= -p["sl_pct"]:
            return [(1.0, "sl")]
        if gain >= p["tp_pct"]:
            return [(1.0, "tp")]
        if held_m >= p["max_hold_m"]:
            return [(1.0, "time")]
    return []


# ---------------------------------------------------------------- stats
def stats(trades: list[dict]) -> dict:
    """trades: dicts with pnl, hold_s, exit_ts (any order)."""
    ts = sorted(trades, key=lambda t: t["exit_ts"])
    n = len(ts)
    out = {"trades": n, "wins": 0, "win_rate": None, "avg_win": None, "avg_loss": None, "pnl_sol": 0.0,
           "profit_factor": None, "max_drawdown": 0.0, "avg_hold_s": None, "best": None, "worst": None,
           "stale_exits": 0, "stale_rate": None}
    if not n:
        return out
    wins = [t["pnl"] for t in ts if t["pnl"] > 0]
    losses = [t["pnl"] for t in ts if t["pnl"] <= 0]
    stale_exits = sum(1 for t in ts if t.get("reason") == "stale")
    out["wins"] = len(wins)
    out["win_rate"] = round(len(wins) / n * 100, 1)
    out["avg_win"] = round(sum(wins) / len(wins), 5) if wins else None
    out["avg_loss"] = round(sum(losses) / len(losses), 5) if losses else None
    out["pnl_sol"] = round(sum(t["pnl"] for t in ts), 5)
    gl = -sum(losses)
    out["profit_factor"] = round(sum(wins) / gl, 2) if gl > 0 else (None if not wins else 999.0)
    out["stale_exits"] = stale_exits
    out["stale_rate"] = round(stale_exits / n * 100, 1)
    eq = peak = dd = 0.0
    for t in ts:
        eq += t["pnl"]
        peak = max(peak, eq)
        dd = max(dd, peak - eq)
    out["max_drawdown"] = round(dd, 5)
    out["avg_hold_s"] = round(sum(t["hold_s"] for t in ts) / n)
    out["best"] = round(max(t["pnl"] for t in ts), 5)
    out["worst"] = round(min(t["pnl"] for t in ts), 5)
    return out


# ---------------------------------------------------------------- storage
SCHEMA = """
CREATE TABLE IF NOT EXISTS param_sets(pid INTEGER PRIMARY KEY AUTOINCREMENT, trader TEXT, params TEXT, role TEXT,
  parent_pid INTEGER, created_ts REAL, closed_ts REAL, status TEXT, changes TEXT, balance REAL, entries INTEGER,
  marker INTEGER DEFAULT 0, note TEXT);
CREATE TABLE IF NOT EXISTS positions(id INTEGER PRIMARY KEY AUTOINCREMENT, pid INTEGER, mint TEXT, symbol TEXT,
  entry_ts REAL, entry_mark REAL, entry_mc REAL, tokens REAL, cost REAL, realized REAL, state TEXT, last_seen REAL, last_price REAL, last_mc REAL);
CREATE TABLE IF NOT EXISTS trades(id INTEGER PRIMARY KEY AUTOINCREMENT, pid INTEGER, trader TEXT, role TEXT, mint TEXT, symbol TEXT,
  entry_ts REAL, exit_ts REAL, entry_mc REAL, exit_mc REAL, cost REAL, proceeds REAL, pnl REAL, pnl_pct REAL,
  hold_s REAL, reason TEXT, meta TEXT);
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY AUTOINCREMENT, ts REAL, trader TEXT, pid INTEGER, msg TEXT);
CREATE INDEX IF NOT EXISTS ix_trades_pid ON trades(pid);
"""


class Store:
    def __init__(self, conn: sqlite3.Connection):
        self.db = conn
        conn.row_factory = sqlite3.Row
        conn.executescript(SCHEMA)
        conn.commit()

    def q(self, sql, *a):
        return [dict(r) for r in self.db.execute(sql, a).fetchall()]

    def x(self, sql, *a):
        cur = self.db.execute(sql, a)
        self.db.commit()
        return cur.lastrowid

    def event(self, now, trader, pid, msg):
        self.x("INSERT INTO events(ts,trader,pid,msg) VALUES(?,?,?,?)", now, trader, pid, msg)


class Variant:
    """One param set with its own 1 SOL paper account."""

    def __init__(self, row: dict):
        self.pid = row["pid"]
        self.trader = row["trader"]
        self.params = json.loads(row["params"])
        self.role = row["role"]
        self.balance = row["balance"]
        self.entries = bool(row["entries"])
        self.marker = row["marker"] or 0
        self.created_ts = row["created_ts"]
        self.positions: dict[str, dict] = {}   # mint -> pos
        self.losers: set[str] = set()
        self.last_exit: dict[str, float] = {}
        self.n_closed = 0


ARENA_RUG_PARAMS = dict(age_min_m=4, age_max_m=90, mc_min=5000, mc_max=60000, liq_min=6000, holders_min=50, top10_max=35,
                        buy_ratio_min=0.74, min_tx_m5=80, chg_m5_min=4, vol_m5_min=6500,
                        exit_style="scalper", tp_pct=30, sl_pct=14, max_hold_m=15,
                        strict_rug=True, liq_drop_max=30, rug_score_max=50)
RUG_WHYS = ("rug/dropped", "dev", "holders", "top10", "unknown", "liq drop", "rug risk", "rug check unavailable")


class Engine:
    def __init__(self, store: Store, rng: random.Random | None = None, mutate_every: int = MUTATE_EVERY,
                 lookup=None, log=None, seed_arena_challenger: bool = False):
        self.seed_arena = seed_arena_challenger
        self.rug_assess = None          # optional fn(mint) -> {"level","score","reasons"}: the desk rug-risk badge (set by LabLive)
        self.liqh: dict[str, deque] = {}
        self.buy_hook = None            # optional fn(variant, candidate), called after a PINNED variant opens a position
        self.diag: dict[int, dict] = {}
        self.store, self.rng = store, rng or random.Random()
        self.mutate_every = mutate_every
        self.lookup = lookup            # optional fn(mint)->candidate for held coins missing from the feed
        self.log = log or (lambda m: None)
        self.hist: dict[str, deque] = {}
        self.v: dict[int, Variant] = {}
        self.sanitized = sanitize_lab(store)
        self._load()

    # -- persistence
    def _load(self):
        for r in self.store.q("SELECT * FROM param_sets WHERE status IN ('active','retiring')"):
            self.v[r["pid"]] = Variant(r)
        for v in list(self.v.values()):      # traders no longer in ORDER (old Alert momentum): stop entries, let open positions close
            if v.trader not in ORDER and v.role not in ("retired", "rejected", "reset"):
                self._set(v, role="retired", entries=False)
        for t in ORDER:
            if not any(x.trader == t and x.role == "champion" for x in self.v.values()):
                p, changes = default_params(t), {}
                if t == "bot11of":
                    live, src = self._arena_live()
                    p.update(live)
                    # NB: must not contain "arena bot #11" - _seed_arena_challenger treats that text as "pinned bot already seeded"
                    changes = {"seed": ["-", "bot#11 + orderflow: " + src.replace("arena bot #11", "arena seat 11") + " + order flow + rug checks"]}
                self._new_variant(t, p, "champion", None, changes, time.time())
        for v in self.v.values():
            for r in self.store.q("SELECT * FROM positions WHERE pid=?", v.pid):
                r["state"] = json.loads(r["state"])
                r["tokens0"] = r["state"].get("tokens0", r["tokens"])
                r["role"] = r["state"].get("role", "champion" if v.role not in ("champion", "challenger", "pinned") else v.role)
                v.positions[r["mint"]] = r
            for r in self.store.q("SELECT mint,pnl,exit_ts FROM trades WHERE pid=?", v.pid):
                v.n_closed += 1
                v.last_exit[r["mint"]] = r["exit_ts"]
                if r["pnl"] < 0:
                    v.losers.add(r["mint"])
        if self.seed_arena:
            self._seed_arena_challenger()

    ARENA_KEYS = ("age_min_m", "age_max_m", "mc_min", "mc_max", "liq_min", "vol_m5_min", "buy_ratio_min", "min_tx_m5",
                  "chg_m5_min", "tp_pct", "sl_pct", "max_hold_m")

    def _arena_live(self) -> tuple[dict, str]:
        """The LIVE entry/exit settings of arena bot #11 (latest active bot in seat 11) -> ({param: value}, source text).
        ({}, 'fallback settings') when the arena tables do not exist yet or seat 11 is empty."""
        try:
            rows = self.store.q("SELECT params, gen FROM arena_bots WHERE slot=11 AND status='active' ORDER BY id DESC LIMIT 1")
            if rows:
                live = json.loads(rows[0]["params"])
                return {k: live[k] for k in self.ARENA_KEYS if k in live}, f"live arena bot #11 (gen {rows[0]['gen']})"
        except Exception:                        # noqa: BLE001  (arena tables not created yet on a brand-new database)
            pass
        return {}, "fallback settings"

    def _seed_arena_challenger(self):
        """Once per database: add arena top-1 bot #11's entries + the Quality rug checks (holders >= 50, top 10 <= 35%, dev <= 15%,
        rug/dropped never) with scalper exits as a PINNED paper variant of the Quality trader. Pinned = it trades on its own
        1 SOL paper balance all the time, but it is never judged, rejected, promoted or mutated, and it does not take the
        challenger slot, so it keeps running next to the normal champion/challenger. Seeded only once per database."""
        if self.store.q("SELECT pid FROM param_sets WHERE role='pinned' OR changes LIKE '%arena bot #11%' LIMIT 1"):
            for v in self.variants("quality", "pinned"):        # older pinned bot: switch the strict rug rules on
                if "strict_rug" not in v.params:
                    v.params = dict(v.params, strict_rug=True, liq_drop_max=30, rug_score_max=50)
                    self.store.x("UPDATE param_sets SET params=? WHERE pid=?", pkey(v.params), v.pid)
                    self.store.event(time.time(), "quality", v.pid, f"PINNED #{v.pid}: strict rug rules ON (rug badge, known holders/top-10, liquidity drain)")
            return
        p = default_params("quality")
        p.update(ARENA_RUG_PARAMS)               # fallback values, used only if arena bot #11 can't be read
        live, src = self._arena_live()
        p.update(live)
        p.update(exit_style="scalper", holders_min=50, top10_max=35, strict_rug=True, liq_drop_max=30, rug_score_max=50)  # rug checks, always on
        now = time.time()
        v = self._new_variant("quality", p, "pinned", None, {"seed": ["-", "arena bot #11 + rug checks (pinned)"]}, now)
        self.store.x("UPDATE param_sets SET note=? WHERE pid=?", f"pinned: {src} + rug checks, runs on its own, not judged", v.pid)
        self.store.event(now, "quality", v.pid, f"PINNED #{v.pid}: arena top-1 bot #11 entries + rug checks (holders>=50, top10<=35%, dev<=15%)")
        self.log(f"[quality] seeded pinned #{v.pid}: arena bot #11 + rug checks")

    def _rug_gate(self, v: Variant, c) -> tuple[bool, str]:
        """The desk's own rug-risk badge (rugrisk.assess_tok: RugCheck flags, holders, liquidity, alert history) as an entry gate.
        Checked last, only for coins that passed every other filter. If the badge can't be read the coin is NOT bought."""
        fn = self.rug_assess
        if fn is None:
            return False, "rug check unavailable"
        try:
            ra = fn(c["mint"])
        except Exception:  # noqa: BLE001
            ra = None
        if not ra:
            return False, "rug check unavailable"
        if ra.get("level") == "rug" or (ra.get("score") or 0) >= v.params.get("rug_score_max", 50):
            return False, "rug risk"
        return True, ""

    def _pinned_ok(self, v: Variant, c) -> tuple[bool, str]:
        ok, why = entry_check(v.trader, v.params, c)
        if not ok or not v.params.get("strict_rug"):
            return ok, why
        return self._rug_gate(v, c)

    def _pinned_rug_exit(self, v: Variant, c) -> bool:
        """Held coin turned into a rug: liquidity down >= 50% from its 10-min peak, or the desk badge says rug -> sell now."""
        if c.get("liq_drop") is not None and c["liq_drop"] >= 50:
            return True
        try:
            ra = self.rug_assess(c["mint"]) if self.rug_assess else None
        except Exception:  # noqa: BLE001
            ra = None
        return bool(ra and ra.get("level") == "rug")

    def _diag_pinned(self, v: Variant, cands):
        """Why a pinned variant does / does not trade: right now vs. bot #11's entry rules, and how many coins matching bot #11
        were stopped only by the rug checks (counted once per coin since the app started)."""
        d = self.diag.setdefault(v.pid, {"rug_blocked": set(), "rug_reasons": {}, "now": {}})
        loose = dict(v.params, holders_min=0, top10_max=10 ** 6, strict_rug=False)
        seen = passed = rugb = 0
        blocked: dict[str, int] = {}
        for m, c in cands.items():
            seen += 1
            ok, why = self._pinned_ok(v, c)
            if ok:
                passed += 1
                continue
            if why in RUG_WHYS:
                c2 = dict(c, rug=False, dropped=False, dev_pct=None)
                if entry_check(v.trader, loose, c2)[0]:
                    rugb += 1
                    blocked[why] = blocked.get(why, 0) + 1
                    if m not in d["rug_blocked"]:
                        d["rug_blocked"].add(m)
                        d["rug_reasons"][why] = d["rug_reasons"].get(why, 0) + 1
        d["now"] = {"feed": seen, "pass": passed, "rug_blocked": rugb, "blocked": blocked}

    def _new_variant(self, trader, params, role, parent, changes, now, marker=0):
        pid = self.store.x("INSERT INTO param_sets(trader,params,role,parent_pid,created_ts,status,changes,balance,entries,marker)"
                           " VALUES(?,?,?,?,?,'active',?,?,1,?)", trader, pkey(params), role, parent, now,
                           json.dumps(changes), START_SOL, marker)
        v = Variant(self.store.q("SELECT * FROM param_sets WHERE pid=?", pid)[0])
        self.v[pid] = v
        return v

    def variants(self, trader=None, role=None):
        return [v for v in self.v.values() if (trader is None or v.trader == trader) and (role is None or v.role == role)]

    def champion(self, trader):
        return self.variants(trader, "champion")[0]

    def challenger(self, trader):
        x = self.variants(trader, "challenger")
        return x[0] if x else None

    def _set(self, v: Variant, **kw):
        for k, val in kw.items():
            setattr(v, k, val)
        cols = {"role": "role", "entries": "entries", "marker": "marker", "balance": "balance"}
        for k, col in cols.items():
            if k in kw:
                self.store.x(f"UPDATE param_sets SET {col}=? WHERE pid=?", int(kw[k]) if k == "entries" else kw[k], v.pid)

    # -- main step
    def tick(self, now: float, cands: dict[str, dict]):
        self._hist(now, cands)
        for v in list(self.v.values()):
            self._exits(v, now, cands)
        for v in list(self.v.values()):
            if v.entries:
                self._entries(v, now, cands)
        for v in list(self.v.values()):
            if v.role in ("retired", "rejected", "reset") and not v.positions:
                self.store.x("UPDATE param_sets SET status='closed', closed_ts=? WHERE pid=? AND status!='closed'", now, v.pid)
                self.v.pop(v.pid, None)
        for t in ORDER:
            self._evolve(t, now)

    def _hist(self, now, cands):
        for m, c in cands.items():
            h = self.hist.setdefault(m, deque())
            if not h or h[-1][1] != c["price"] or now - h[-1][0] > 30:
                h.append((now, c["price"]))
            while h and now - h[0][0] > HIST_KEEP_S:
                h.popleft()
            h60 = None
            for ts, px in h:                # newest sample at least 45s old
                if now - ts >= 45:
                    h60 = px
            c["ret60"] = (c["price"] / h60 - 1) * 100 if h60 else None
            liq = c.get("liq")
            if liq:                                  # liquidity trend (10 min): how far below its recent peak is it now?
                lh = self.liqh.setdefault(m, deque())
                if not lh or now - lh[-1][0] >= 15:
                    lh.append((now, liq))
                while lh and now - lh[0][0] > 600:
                    lh.popleft()
                mx = max([x[1] for x in lh] + [liq])
                c["liq_drop"] = (1 - liq / mx) * 100 if mx else None
            else:
                c["liq_drop"] = None
        for m in [m for m, h in self.liqh.items() if not h or now - h[-1][0] > 900]:
            self.liqh.pop(m, None)
        for m in [m for m, h in self.hist.items() if not h or now - h[-1][0] > HIST_KEEP_S]:
            self.hist.pop(m, None)

    def _exits(self, v: Variant, now, cands):
        for mint, pos in list(v.positions.items()):
            c = cands.get(mint)
            if c is None and self.lookup and now - pos.get("_lk", 0) > 20:
                pos["_lk"] = now
                try:
                    c = self.lookup(mint)
                except Exception:
                    c = None
                if c:
                    c.setdefault("ret60", None)
            if c is not None and not mark_ok(pos, c):
                c = None                  # corrupt / unconfirmed price spike: behave as if there is no fresh price
            if c is not None:
                pos["last_seen"], pos["last_price"], pos["last_mc"] = now, c["price"], c["mc"]
                pos["state"]["peak"] = max(pos["state"].get("peak", pos["entry_mark"]), c["price"])
                self.store.x("UPDATE positions SET last_seen=?,last_price=?,last_mc=?,state=? WHERE id=?",
                             now, c["price"], c["mc"], json.dumps(pos["state"]), pos["id"])
            if c is not None and v.params.get("strict_rug") and self._pinned_rug_exit(v, c):
                self._sell(v, pos, 1.0, c["price"], c["mc"], now, "rug")
                if mint not in v.positions:
                    continue
            acts = exit_actions(v.trader, v.params, pos, c, now)
            if c is None and now - (pos.get("last_seen") or pos["entry_ts"]) > STALE_CLOSE_S:
                acts = [(1.0, "stale")]
            for frac, reason in acts:
                px = c["price"] if c else pos["last_price"]
                mc = c["mc"] if c else pos["last_mc"]
                self._sell(v, pos, frac, px, mc, now, reason)
                if mint not in v.positions:
                    break

    def _sell(self, v, pos, frac, px, mc, now, reason):
        remaining = pos["tokens"]
        sell_tokens = remaining if frac >= 0.999 else min(remaining, pos["tokens0"] * frac)
        if remaining - sell_tokens < pos["tokens0"] * 0.02:
            sell_tokens = remaining
        if not px or not math.isfinite(px) or px <= 0:
            return
        if pos["entry_mark"] and px / pos["entry_mark"] > MAX_MARK_MULT:
            return                        # last line of defence: never book an impossible multiple
        proceeds = sell_tokens * px * (1 - SLIP) * (1 - FEE)
        if proceeds > (pos["cost"] or SIZE_SOL) * MAX_MARK_MULT:
            return
        pos["tokens"] -= sell_tokens
        pos["realized"] += proceeds
        self._set(v, balance=v.balance + proceeds)
        if pos["tokens"] > 1e-12:
            self.store.x("UPDATE positions SET tokens=?, realized=? WHERE id=?", pos["tokens"], pos["realized"], pos["id"])
            self.store.event(now, v.trader, v.pid, f"PARTIAL {pos['symbol']} {reason} {frac:.0%}")
            return
        pnl = pos["realized"] - pos["cost"]
        role = v.role if v.role in ("champion", "challenger", "pinned") else pos.get("role", "champion")
        self.store.x("INSERT INTO trades(pid,trader,role,mint,symbol,entry_ts,exit_ts,entry_mc,exit_mc,cost,proceeds,pnl,pnl_pct,hold_s,reason,meta)"
                     " VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", v.pid, v.trader, role, pos["mint"], pos["symbol"],
                     pos["entry_ts"], now, pos["entry_mc"], mc, pos["cost"], pos["realized"], pnl, pnl / pos["cost"] * 100,
                     now - pos["entry_ts"], reason, json.dumps(pos["state"].get("meta", {})))
        self.store.x("DELETE FROM positions WHERE id=?", pos["id"])
        v.positions.pop(pos["mint"], None)
        v.n_closed += 1
        v.last_exit[pos["mint"]] = now
        if pnl < 0:
            v.losers.add(pos["mint"])
        self.store.event(now, v.trader, v.pid, f"CLOSE {pos['symbol']} {reason} pnl {pnl:+.4f} SOL ({pnl / pos['cost'] * 100:+.1f}%)")
        self.log(f"[{v.trader}#{v.pid}] CLOSE {pos['symbol']} {reason} {pnl:+.4f} SOL")

    def _entries(self, v: Variant, now, cands):
        if v.role == "pinned":
            self._diag_pinned(v, cands)
        if len(v.positions) >= MAX_OPEN or v.balance < SIZE_SOL:
            return
        ok = []
        for m, c in cands.items():
            if m in v.positions or m in v.losers or now - v.last_exit.get(m, 0) < REENTRY_COOLDOWN_S:
                continue
            if not quote_plausible(c):
                continue
            good, _ = self._pinned_ok(v, c) if (v.role == "pinned" or v.params.get("strict_rug")) else entry_check(v.trader, v.params, c)
            if good:
                ok.append(c)
        ok.sort(key=lambda c: -entry_score(v.trader, c))
        for c in ok:
            if len(v.positions) >= MAX_OPEN or v.balance < SIZE_SOL:
                break
            self._buy(v, c, now)

    def _buy(self, v, c, now):
        if not quote_plausible(c):
            return
        mark = c["price"]
        px = mark * (1 + SLIP)
        tokens = SIZE_SOL * (1 - FEE) / px
        meta = {"mc": round(c["mc"]), "liq": c["liq"], "holders": c["holders"], "top10": c["top10"],
                "known_holders": c["holders"] is not None, "buy_ratio": c["buy_ratio"] and round(c["buy_ratio"], 3),
                "vol_m5": c["vol_m5"], "chg_m5": c["chg_m5"], "alerts": c["alert_kinds"],
                "age_m": c["age_s"] and round(c["age_s"] / 60, 1), "tags": c["tags"]}
        st = {"peak": mark, "meta": meta, "tokens0": tokens, "role": v.role}
        if v.trader == "copy":
            buys = c.get("smart_buys") or []
            if buys:
                max_age = v.params.get("copy_max_age_s", 180)
                cw = []
                for x in buys:
                    if x.get("age_s") is not None and x["age_s"] <= max_age:
                        if x.get("wallet"):
                            cw.append(x["wallet"])
                        if x.get("label"):
                            cw.append(x["label"])
                st["copy_wallets"] = list(dict.fromkeys(cw))
            else:
                st["copy_wallets"] = list(c.get("copy_wallets") or [])
        pos = {"pid": v.pid, "mint": c["mint"], "symbol": c["symbol"], "entry_ts": now, "entry_mark": mark,
               "entry_mc": c["mc"], "tokens": tokens, "tokens0": tokens, "cost": SIZE_SOL, "realized": 0.0,
               "state": st, "last_seen": now, "last_price": mark, "last_mc": c["mc"], "role": v.role}
        pos["id"] = self.store.x("INSERT INTO positions(pid,mint,symbol,entry_ts,entry_mark,entry_mc,tokens,cost,realized,state,last_seen,last_price,last_mc)"
                                 " VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)", v.pid, c["mint"], c["symbol"], now, mark, c["mc"],
                                 tokens, SIZE_SOL, 0.0, json.dumps(pos["state"]), now, mark, c["mc"])
        v.positions[c["mint"]] = pos
        self._set(v, balance=v.balance - SIZE_SOL)
        self.store.event(now, v.trader, v.pid, f"OPEN {c['symbol']} mc ${c['mc']:,.0f}")
        self.log(f"[{v.trader}#{v.pid}] OPEN {c['symbol']} mc ${c['mc']:,.0f}")
        if v.role == "pinned" and self.buy_hook is not None:
            try:
                self.buy_hook(v, c)
            except Exception:  # noqa: BLE001  (a copy-buy problem must never break the lab)
                pass

    # -- bad streak reset
    def _window(self, pid, n=None):
        return list(reversed(self.store.q("SELECT pnl,hold_s,exit_ts,reason FROM trades WHERE pid=? ORDER BY exit_ts DESC, id DESC LIMIT ?",
                                          pid, n or BAD_STREAK_N)))

    def _best_set(self, trader):
        """Best-performing param set anywhere in the lab (>= BEST_MIN_TRADES trades, pnl > 0); same trader if possible."""
        rows = []
        for r in self.store.q("SELECT pid,trader,params FROM param_sets"):
            s = stats(self.store.q("SELECT pnl,hold_s,exit_ts,reason FROM trades WHERE pid=?", r["pid"]))
            if s["trades"] >= BEST_MIN_TRADES and s["pnl_sol"] > 0:
                rows.append(((r["trader"] == trader), s["win_rate"] or 0, s["pnl_sol"], r))
        if not rows:
            return None, None
        best = max(rows, key=lambda x: (x[1], x[2], x[0]))[3]
        return best["pid"], json.loads(best["params"])

    def _streak_reset(self, trader, now) -> bool:
        champ = self.champion(trader)
        w = self._window(champ.pid)
        if len(w) < BAD_STREAK_N:
            return False
        ws = stats(w)
        if ws["win_rate"] > BAD_STREAK_WR:
            return False
        tag = f"reset: {BAD_STREAK_N} trades {ws['win_rate']:g}% WR (<= {BAD_STREAK_WR:g}% WR)"
        ch = self.challenger(trader)
        if ch and ch.n_closed >= 3:
            cw = self._window(ch.pid)
            cs = stats(cw)
            if ((cs["win_rate"] or 0.0) > BAD_STREAK_WR
                    and (cs["profit_factor"] or 0.0) >= PROMOTE_MIN_PF
                    and (cs["stale_rate"] or 0.0) <= PROMOTE_MAX_STALE_RATE
                    and (cs["win_rate"] or 0.0) > ws["win_rate"]
                    and cs["pnl_sol"] >= ws["pnl_sol"]):
                self._promote(trader, champ, ch, now, ws, cs, note=tag)
                self.store.event(now, trader, ch.pid, f"{tag} -> promoted challenger #{ch.pid} (WR {cs['win_rate']}%, PF {cs['profit_factor']}, pnl {cs['pnl_sol']})")
                self.log(f"[{trader}] {tag} -> promoted challenger #{ch.pid}")
                return True
        best_pid, best = self._best_set(trader)
        use_best = best if (best_pid is not None and best_pid != champ.pid) else None
        tried = self._tried(trader) | {pkey(champ.params)}
        newp, changes = reset_params(trader, champ.params, self.rng, use_best, tried)
        if not changes:
            return False
        self._set(champ, role="reset", entries=False)
        self.store.x("UPDATE param_sets SET status='retiring', note=? WHERE pid=?", tag, champ.pid)
        if ch:
            self._set(ch, role="rejected", entries=False)
            self.store.x("UPDATE param_sets SET status='retiring', note=? WHERE pid=?", f"dropped by {tag}", ch.pid)
        v = self._new_variant(trader, newp, "champion", champ.pid, changes, now)
        info = ", ".join(f"{k} {a}->{b}" for k, (a, b) in changes.items())
        via = f" (toward best #{best_pid})" if use_best else ""
        self.store.x("UPDATE param_sets SET note=? WHERE pid=?", f"new champion after {tag}{via}", v.pid)
        self.store.event(now, trader, v.pid, f"{tag}: retired champion #{champ.pid}, new champion #{v.pid}: {info}{via}")
        self.log(f"[{trader}] {tag}: retired #{champ.pid}, new champion #{v.pid}: {info}{via}")
        return True

    # -- self-tuning
    def _tried(self, trader):
        return {r["params"] for r in self.store.q("SELECT params FROM param_sets WHERE trader=?", trader)}

    def _evolve(self, trader, now):
        if self._streak_reset(trader, now):
            return
        champ = self.champion(trader)
        ch = self.challenger(trader)
        if ch:
            n = ch.n_closed
            if n >= PROMOTE_MIN_TRADES:
                hs = stats(self.store.q("SELECT pnl,hold_s,exit_ts,reason FROM trades WHERE pid=?", ch.pid))
                if (hs["win_rate"] or 0.0) <= BAD_STREAK_WR:
                    self._reject(ch, now, f"auto-removed: {n} trades {hs['win_rate']}% WR (<= {BAD_STREAK_WR:g}% WR)")
                    return
                sr = hs["stale_rate"] or 0.0
                if sr > PROMOTE_MAX_STALE_RATE:
                    self._reject(ch, now, f"too many stale exits: {sr}% (> {PROMOTE_MAX_STALE_RATE:g}%)")
                    return
                pf = hs["profit_factor"] or 0.0
                if pf < PROMOTE_MIN_PF:
                    self._reject(ch, now, f"profit factor {pf} (< {PROMOTE_MIN_PF:g})")
                    return
                ct = [t for t in self.store.q("SELECT pnl,hold_s,exit_ts,reason FROM trades WHERE pid=? AND exit_ts>=?", champ.pid, ch.created_ts)]
                cs = stats(ct)
                cwr = cs["win_rate"] or 0.0
                if hs["win_rate"] > cwr and hs["pnl_sol"] >= cs["pnl_sol"]:
                    self._promote(trader, champ, ch, now, cs, hs)
                else:
                    self._reject(ch, now, f"challenger WR {hs['win_rate']}% PF {pf} pnl {hs['pnl_sol']} vs champion WR {cwr}% pnl {cs['pnl_sol']} (window)")
            elif now - ch.created_ts > CHALLENGER_MAX_LIFE_S:
                self._reject(ch, now, f"inconclusive: only {n} trades in {CHALLENGER_MAX_LIFE_S // 3600}h")
            return
        if champ.n_closed - champ.marker >= self.mutate_every:
            newp, changes = mutate(trader, champ.params, self.rng, self._tried(trader))
            if not changes:
                self._set(champ, marker=champ.n_closed)
                return
            self._set(champ, marker=champ.n_closed)
            v = self._new_variant(trader, newp, "challenger", champ.pid, changes, now)
            self.store.event(now, trader, v.pid, f"CHALLENGER #{v.pid} vs #{champ.pid}: " + ", ".join(f"{k} {a}->{b}" for k, (a, b) in changes.items()))
            self.log(f"[{trader}] new challenger #{v.pid}: {changes}")

    def _promote(self, trader, champ, ch, now, cs, hs, note=""):
        self._set(champ, role="retired", entries=False)
        self.store.x("UPDATE param_sets SET status='retiring', note=? WHERE pid=?", f"dethroned by #{ch.pid}" + (f" ({note})" if note else ""), champ.pid)
        self._set(ch, role="champion", marker=ch.n_closed)
        self.store.x("UPDATE param_sets SET note=? WHERE pid=?", f"promoted {time.strftime('%F %T', time.localtime(now))}: WR {hs['win_rate']}% pnl {hs['pnl_sol']} vs {cs['win_rate']}% / {cs['pnl_sol']}", ch.pid)
        self.store.event(now, trader, ch.pid, f"PROMOTED #{ch.pid} over #{champ.pid} (WR {hs['win_rate']}% vs {cs['win_rate']}%, pnl {hs['pnl_sol']} vs {cs['pnl_sol']})")
        self.log(f"[{trader}] PROMOTED #{ch.pid} over #{champ.pid}")

    def _reject(self, ch, now, why):
        self._set(ch, role="rejected", entries=False)
        self.store.x("UPDATE param_sets SET status='retiring', note=? WHERE pid=?", why, ch.pid)
        self.store.event(now, ch.trader, ch.pid, f"REJECTED #{ch.pid}: {why}")
        self.log(f"[{ch.trader}] rejected challenger #{ch.pid}: {why}")


# ---------------------------------------------------------------- bad streak reset
BAD_STREAK_N = 10
BAD_STREAK_WR = 40.0     # >= 10 closed trades with WR <= 40% -> auto-remove challenger / reset champion
BEST_MIN_TRADES = 5      # a param set needs this many trades to count as "best performing"
# +1: higher value = stricter entry filter, -1: lower = stricter, 0: exit setting (no strictness)
STRICT_DIR = {
    "quality": {"mc_min": 1, "mc_max": -1, "liq_min": 1, "holders_min": 1, "buy_ratio_min": 1, "top10_max": -1,
                "age_min_m": 1, "age_max_m": -1, "min_tx_m5": 1, "chg_m5_min": 1, "sl_pct": 0, "tp1_pct": 0,
                "tp1_frac": 0, "tp2_pct": 0, "max_hold_m": 0},
    "bot11of": {"mc_min": 1, "mc_max": -1, "liq_min": 1, "holders_min": 1, "buy_ratio_min": 1, "top10_max": -1,
                "age_min_m": 1, "age_max_m": -1, "min_tx_m5": 1, "chg_m5_min": 1, "vol_m5_min": 1, "fp_delta_min": 1,
                "sl_pct": 0, "tp_pct": 0, "tp1_pct": 0, "tp1_frac": 0, "tp2_pct": 0, "max_hold_m": 0},
    "momentum": {"alert_max_age_s": -1, "vol_m5_min": 1, "buys_m5_min": 1, "buy_ratio_min": 1, "rise_min_pct": 1,
                 "mc_min": 1, "mc_max": -1, "max_alert_mult": -1, "trail_activate": 0, "trail_pct": 0, "sl_pct": 0,
                 "flat_exit_m": 0, "max_hold_m": 0},
    "scalper": {"age_min_m": 1, "age_max_m": -1, "mc_min": 1, "mc_max": -1, "liq_min": 1, "vol_m5_min": 1,
                "buy_ratio_min": 1, "min_tx_m5": 1, "chg_m5_min": 1, "tp_pct": 0, "sl_pct": 0, "max_hold_m": 0},
    "copy": {"copy_min_wallets": 1, "copy_max_age_s": -1, "copy_sell": 0, "mc_min": 1, "mc_max": -1,
             "liq_min": 1, "tp_pct": 0, "sl_pct": 0, "max_hold_m": 0},
    "heaters": {"alert_max_age_s": -1, "vol_m5_min": 1, "buys_m5_min": 1, "buy_ratio_min": 1, "rise_min_pct": 1,
                "mc_min": 1, "mc_max": -1, "max_alert_mult": -1, "tp_pct": 0, "sl_pct": 0, "max_hold_m": 0},
    "early": {"alert_max_age_s": -1, "vol_m5_min": 1, "buys_m5_min": 1, "buy_ratio_min": 1, "rise_min_pct": 1,
              "mc_min": 1, "mc_max": -1, "max_alert_mult": -1, "tp_pct": 0, "sl_pct": 0, "max_hold_m": 0},
}


def reset_params(trader: str, params: dict, rng: random.Random, best: dict | None, tried: set | None = None) -> tuple[dict, dict]:
    """Change 2-3 params by bigger steps (2-4 step sizes). Entry filters are biased stricter; if `best` (the best-performing
    param set anywhere in the lab, possibly another trader) differs on a param this trader also has, head toward it."""
    tried = tried or set()
    names = sorted(set(SPECS[trader]) | set(k for k in OPTIONAL if k in params))
    filters = [k for k in names if STRICT_DIR[trader].get(k)] or names
    for _ in range(60):
        p = dict(params)
        ch = {}
        k_n = rng.choice((2, 2, 3))
        first = rng.choice(filters)
        pick = [first] + rng.sample([k for k in names if k != first], k_n - 1)
        for k in pick:
            lo, hi, step = _spec(trader, k, p)
            n = rng.choice((2, 3, 4))
            if best and k in best and best[k] != p[k]:
                direction = 1 if best[k] > p[k] else -1
                nv = _clip(trader, k, p[k] + direction * n * step, p)
                if (best[k] - p[k]) * direction > 0 and abs(best[k] - p[k]) < abs(nv - p[k]):
                    nv = _clip(trader, k, best[k], p)          # don't overshoot the best set's value
            else:
                sd = STRICT_DIR[trader].get(k, 0)
                direction = sd if sd and rng.random() < 0.85 else (rng.choice((-1, 1)) if not sd else -sd)
                nv = _clip(trader, k, p[k] + direction * n * step, p)
            if nv != p[k]:
                ch[k] = [p[k], nv]
                p[k] = nv
        if len(ch) >= 2 and _valid(trader, p) and pkey(p) not in tried:
            return p, ch
    return dict(params), {}


