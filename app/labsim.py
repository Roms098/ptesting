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
import threading
import logging
import time
from collections import deque

from .pricing import on_curve, pool_empty

log = logging.getLogger("labsim")

START_SOL = 1.0
SIZE_SOL = 0.1
MAX_OPEN = 4         # the arena (Bot #11) and Arena #1 + rug
LAB_OPEN = 8         # the other Lab bots (owner asked for more trades, Dec 24)
FEE = 0.01          # per side
SLIP = 0.03         # per side
MUTATE_EVERY = 10   # champion closed trades between challengers
PROMOTE_MIN_TRADES = 10
PROMOTE_MIN_PF = 1.2
PROMOTE_MAX_STALE_RATE = 35.0
CHALLENGER_MAX_LIFE_S = 6 * 3600
OWN_MIN_TRADES, OWN_MAX_LIFE_S = 20, 24 * 3600      # a 🎯 learned filter (own_filter) gets a longer test: 10 trades are mostly luck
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
    # 📊 Orderflow x3 = arena Bot #11 (the long-running rank-1 scalper) + the desk's BUY NOW call, one per coin-age band
    # (OF_BANDS). A coin must first pass Bot #11's scalper rules (5m volume, trades, buy share, 5m move, not turning down;
    # the 1m band also uses Bot #11's MC / liquidity, the older bands their own size filters), then the 📊 Orderflow BUY
    # NOW call on the real swap footprint at the band's timeframe. Sells on SELL NOW or SL / TP / time. On start the lab
    # copies Bot #11's current settings into all three once (Engine.seed_of_from_bot11); the tuner moves them from there.
    "of1m": {
        "mc_min": (6000, 3000, 20000, 1000), "mc_max": (60000, 25000, 150000, 5000), "liq_min": (4000, 2000, 10000, 1000),
        "of_max_age_s": (30, 10, 90, 10), "of_exit": (1, 0, 1, 1), "max_hold_m": (10, 4, 20, 1),
    },
    "of15m": {
        "mc_min": (15000, 5000, 60000, 5000), "mc_max": (2000000, 300000, 5000000, 100000),
        "liq_min": (10000, 5000, 40000, 2500),
        "of_max_age_s": (120, 30, 300, 30), "of_exit": (1, 0, 1, 1), "max_hold_m": (60, 20, 180, 10),
    },
    "of1h": {
        "mc_min": (50000, 20000, 300000, 10000), "mc_max": (20000000, 2000000, 100000000, 2000000),
        "liq_min": (20000, 10000, 100000, 5000),
        "of_max_age_s": (300, 60, 900, 60), "of_exit": (1, 0, 1, 1), "max_hold_m": (240, 60, 720, 30),
    },
}
# Bot #11's flow + exit rules, same names and ranges as the scalper (so its values copy over unchanged)
OF_B11_FLOW = ("vol_m5_min", "buy_ratio_min", "min_tx_m5", "chg_m5_min", "tp_pct", "sl_pct")
OF_B11_SIZE = ("mc_min", "mc_max", "liq_min", "max_hold_m")      # copied into the 1m band only
for _t in ("of1m", "of15m", "of1h"):
    SPECS[_t].update({k: SPECS["scalper"][k] for k in OF_B11_FLOW})
    # 👛 copy buy: also buy (after Bot #11's rules) when a smart wallet bought within copy_max_age_s
    SPECS[_t].update({"copy_buy": (1, 0, 1, 1), "copy_max_age_s": (180, 60, 600, 30)})
# 1h band (coins older than 6 h): Bot #11's 5m filters are tuned for brand-new coins (80+ trades, a 4%+ move in 5 min)
# and older coins almost never pass them. This band filters on the coin's last HOUR instead (volume, trades, 1h move),
# keeps a loose 5m buy share, takes only Bot #11's TP/SL, and may trade the same coin again (OF1H re-entry below).
# BUY NOW (or copy buy) stays the real gate.
for _k in ("vol_m5_min", "min_tx_m5", "chg_m5_min"):
    SPECS["of1h"].pop(_k, None)
OF1H_LOOSE = {"vol_h1_min": (10000, 2000, 100000, 1000), "tx_h1_min": (100, 30, 1000, 10),
              "chg_h1_min": (-5, -30, 50, 5), "buy_ratio_min": (0.52, 0.45, 0.75, 0.01),
              "mc_min": (30000, 10000, 300000, 5000), "liq_min": (10000, 5000, 100000, 2500),
              "reentry_m": (10, 5, 60, 5)}
SPECS["of1h"].update(OF1H_LOOSE)
OF1H_MAX_LOSSES = 2       # the 1h bot re-buys a coin after reentry_m minutes, but not after 2 losing trades on it
# Four different styles (owner asked, Dec 22). A number these bots need but the desk does not know = no buy.
SPECS.update({
    "dip": {          # 🪂 strong coin that fell and turns up again
        "chg_h1_min": (20, 5, 80, 5), "drop_min": (8, 4, 15, 1), "drop_max": (25, 16, 40, 3), "rise_min_pct": (0.5, 0.0, 5.0, 0.5),
        "buy_ratio_min": (0.52, 0.46, 0.70, 0.02), "min_tx_m5": (20, 5, 80, 5), "liq_min": (10000, 5000, 40000, 2500),
        "mc_min": (20000, 8000, 100000, 5000), "mc_max": (1000000, 200000, 5000000, 100000),
        "tp_pct": (20, 15, 40, 2.5), "sl_pct": (12, 6, 25, 2), "max_hold_m": (20, 5, 60, 5),
    },
    "runner": {       # 🚀 no fixed profit target: trailing stop from the top
        "chg_h1_min": (10, 0, 60, 5), "chg_m5_min": (1, 0, 15, 1), "buy_ratio_min": (0.56, 0.50, 0.72, 0.02),
        "vol_m5_min": (5000, 1000, 30000, 1000), "liq_min": (15000, 8000, 60000, 2500),
        "mc_min": (40000, 15000, 200000, 5000), "mc_max": (5000000, 500000, 20000000, 500000),
        "trail_activate": (25, 10, 60, 5), "trail_pct": (20, 10, 35, 2.5), "sl_pct": (15, 8, 30, 2),
        "flat_exit_m": (60, 20, 120, 10), "max_hold_m": (360, 120, 720, 60),
    },
    "grad": {         # 🎓 just moved from pump.fun to a real pool (age since the move, not since the launch)
        "mig_min_m": (2, 1, 10, 1), "mig_max_m": (60, 15, 180, 15), "buy_ratio_min": (0.56, 0.50, 0.72, 0.02),
        "vol_m5_min": (5000, 1000, 30000, 1000), "min_tx_m5": (40, 10, 150, 10), "liq_min": (10000, 5000, 40000, 2500),
        "chg_m5_min": (0, -5, 15, 2.5), "tp_pct": (30, 20, 60, 5), "sl_pct": (15, 8, 25, 2), "max_hold_m": (20, 5, 60, 5),
    },
    "safe": {         # 🛡 old, deep, widely held coins; fewer and slower trades
        "age_min_m": (1440, 720, 10080, 360), "liq_min": (50000, 25000, 300000, 12500), "holders_min": (500, 200, 3000, 100),
        "top10_max": (30, 15, 40, 2.5), "chg_h1_min": (1, 0, 15, 1), "buy_ratio_min": (0.52, 0.48, 0.65, 0.01),
        "min_tx_m5": (10, 5, 60, 5), "tp_pct": (20, 15, 50, 5), "sl_pct": (10, 6, 20, 2), "max_hold_m": (360, 120, 1440, 60),
    },
})
# 🔥 FOMO (owner asked, Dec 22): a sudden rush into a coin, out again within minutes. vol_surge_min = 5m volume against the pace before it.
SPECS["fomo"] = {
    "chg_m5_min": (10, 5, 20, 2.5), "chg_m5_max": (60, 40, 120, 10), "vol_surge_min": (2.0, 1.5, 5.0, 0.5), "vol_m5_min": (3000, 1000, 20000, 1000),
    "buy_ratio_min": (0.60, 0.54, 0.75, 0.02), "liq_min": (15000, 8000, 60000, 2500), "mc_min": (30000, 10000, 100000, 5000),
    "mc_max": (2000000, 300000, 5000000, 100000), "tp_pct": (25, 20, 60, 5), "sl_pct": (12, 6, 25, 2), "max_hold_m": (10, 3, 30, 2),
}
# 👥 FOMO Crowd (owner asked, Dec 22): several traders of the FOMO app buy the same coin (app/fomolive.py). No feed = no buys.
SPECS["fomocrowd"] = {
    "buyers_min": (3, 2, 8, 1), "window_m": (10, 5, 20, 5), "buy_ratio_min": (0.50, 0.45, 0.65, 0.01), "chg_m5_max": (80, 30, 150, 10),
    "liq_min": (15000, 8000, 60000, 2500), "mc_min": (30000, 10000, 200000, 5000), "mc_max": (20000000, 1000000, 100000000, 1000000),
    "tp_pct": (25, 20, 60, 5), "sl_pct": (12, 6, 25, 2), "max_hold_m": (15, 5, 60, 5),
}
# 👀 Next Up (owner asked, Dec 23): buys what the other Lab bots might buy next, before they do. near = copyview.near_map, set in Engine.tick:
# the bots one small step from buying the coin. bots_min of them must pass already, or be within gap_max of their last rule and closing in.
SPECS["nextup"] = {
    "bots_min": (2, 1, 5, 1), "gap_max": (0.15, 0.05, 0.40, 0.05), "chg_m5_max": (60, 30, 120, 10), "min_tx_m5": (20, 5, 80, 5),
    "buy_ratio_min": (0.52, 0.46, 0.70, 0.02), "liq_min": (15000, 8000, 60000, 2500), "mc_min": (15000, 8000, 100000, 5000),
    "mc_max": (5000000, 300000, 20000000, 500000), "tp_pct": (25, 20, 60, 5), "sl_pct": (12, 6, 25, 2), "max_hold_m": (15, 5, 60, 5),
}
# 🚀 Runner 2 (owner asked, Dec 23): Runner's own rules, always kept the same as Runner's champion (FOLLOW), with another trailing stop. A top
# of +25% sold 20% lower is a loss after fees, so it trails tight_pct until +wide_from %, then trail_pct, and the stop never moves down.
SPECS["runner2"] = {**SPECS["runner"], "tight_pct": (12, 6, 20, 2), "wide_from": (60, 40, 120, 10)}
# 🪜 Runner 3 (Dec 23): Runner's rules again, but it sells half at half_at %, and the rest never below break-even (the stop still trails).
# On an hour of recorded prices this won more often than Runner's own exit for every kind of buy tried. Half a win, half a runner.
SPECS["runner3"] = {**SPECS["runner"], "half_at": (20, 15, 50, 5)}
FOLLOW = {"runner2": "runner", "runner3": "runner"}      # never tuned: everything but its trailing stop comes from the other bot
OWN_TRAIL = ("trail_activate", "trail_pct", "tight_pct", "wide_from", "half_at")
# 🎣 Quick Dip (Dec 23): 8-25% under the coin's own 10-minute high and up again. The kind of buy that lost least on the same recording.
SPECS["quickdip"] = {
    "drop_min": (8, 5, 15, 1), "drop_max": (25, 16, 40, 3), "rise_min_pct": (1.0, 0.5, 5.0, 0.5), "buy_ratio_min": (0.52, 0.46, 0.70, 0.02),
    "min_tx_m5": (15, 5, 80, 5), "liq_min": (15000, 8000, 60000, 2500), "mc_min": (15000, 8000, 100000, 5000), "mc_max": (20000000, 1000000, 20000000, 500000),
    "tp_pct": (30, 20, 60, 5), "sl_pct": (15, 6, 25, 1.5), "max_hold_m": (10, 5, 30, 5),
}
BREAK_EVEN_X = (1 + SLIP) / ((1 - SLIP) * (1 - FEE) ** 2)       # the price must rise this much to pay the Lab's fees and slippage
# 🧬 DexLab: the settings in the owner's DualDex screenshots (Dec 22). Read there: TP / SL / trail / hold, score, MC, liquidity, top 10,
# dev, socials, 7 open, cooldown, loss limits. Folded shut there: age, holders, 5m volume, buyers, 5m move, snipers, insiders and
# bundlers = the owner's later DualDex screenshots (Apex page), which match every visible filter. Never tuned (LOCKED).
SPECS["dexlab"] = {
    "mc_min": (30000, 30000, 30000, 1), "mc_max": (3000000, 3000000, 3000000, 1), "liq_min": (15000, 15000, 15000, 1),
    "top10_max": (32, 32, 32, 1), "dev_max": (6, 6, 6, 1), "score_min": (62, 62, 62, 1),
    "age_min_m": (0.5, 0.5, 0.5, 1), "age_max_m": (360, 360, 360, 1), "holders_min": (80, 80, 80, 1), "vol_m5_min": (2500, 2500, 2500, 1),
    "buy_ratio_min": (0.52, 0.52, 0.52, 1), "chg_m5_min": (-5, -5, -5, 1), "chg_m5_max": (120, 120, 120, 1),
    "tp1_pct": (36, 36, 36, 1), "tp1_frac": (0.5, 0.5, 0.5, 1), "tp2_pct": (100, 100, 100, 1), "sl_pct": (18, 18, 18, 1),
    "trail_pct": (15, 15, 15, 1), "max_hold_m": (320, 320, 320, 1),
}


def _fixed(**kw) -> dict:
    return {k: (v, v, v, 1) for k, v in kw.items()}


# The Early / Final stretch / Migration pages of the same app, every number as shown there (Dec 22).
SPECS["dexearly"] = _fixed(mc_min=5520, mc_max=45000, liq_min=6000, top10_max=38, dev_max=9, score_min=60, age_min_m=8 / 60, age_max_m=12,
                           holders_min=12, vol_m5_min=700, buy_ratio_min=0.56, chg_m5_min=0, chg_m5_max=250,
                           tp1_pct=60, tp1_frac=0.5, tp2_pct=160, sl_pct=25, trail_pct=22, max_hold_m=8)
SPECS["dexfinal"] = _fixed(mc_min=37500, mc_max=74250, liq_min=15000, top10_max=30, dev_max=6, score_min=62, age_min_m=1, age_max_m=120,
                           holders_min=90, vol_m5_min=3000, buy_ratio_min=0.54, chg_m5_min=-3, chg_m5_max=90,
                           tp1_pct=35, tp1_frac=0.5, tp2_pct=90, sl_pct=16, trail_pct=14, max_hold_m=20)
SPECS["dexmig"] = _fixed(mc_min=75000, mc_max=2500000, liq_min=25000, top10_max=28, dev_max=5, score_min=64, age_min_m=2, age_max_m=600,
                         holders_min=250, vol_m5_min=5000, buy_ratio_min=0.52, chg_m5_min=1, chg_m5_max=60,
                         tp1_pct=25, tp1_frac=0.5, tp2_pct=70, sl_pct=12, trail_pct=10, max_hold_m=45)
# scan = the desk list the coin must be in ("" = any). caps in %: rarely known here, so unknown does not block.
DEX = {
    "dexlab": {"scan": "", "open": 7, "cooldown_s": 15, "socials": True, "caps": {"snipers": 12, "insiders": 14, "bundlers": 18}},
    "dexearly": {"scan": "new", "open": 5, "cooldown_s": 8, "socials": False, "caps": {"snipers": 16, "insiders": 18, "bundlers": 22}},
    "dexfinal": {"scan": "stretch", "open": 4, "cooldown_s": 15, "socials": True, "caps": {"snipers": 12, "insiders": 14, "bundlers": 18}},
    "dexmig": {"scan": "migrated", "open": 4, "cooldown_s": 20, "socials": True, "caps": {"snipers": 10, "insiders": 12, "bundlers": 15}},
}
LOCKED = tuple(DEX)
DEX_DAY_LOSS, DEX_LOSSES, DEX_PAUSE_S = 0.20 * START_SOL, 4, 1800   # pause length = the desk's own 30 min


def max_open(trader: str) -> int:
    return DEX[trader]["open"] if trader in DEX else MAX_OPEN if trader == "quality" else LAB_OPEN


def desk_score(soc, ratio, top, dev, h, c5, vol, bond, complete) -> float:
    """The desk's 0-100 coin score before its bonuses (ratio = buyers in %). Unknown numbers add nothing."""
    score = 50.0
    if soc:
        score += 8
    if ratio is not None:
        score += max(-10, min(15, (ratio - 50) * 0.5))
    if top is not None:
        score += 10 if top < 25 else 4 if top < 35 else -12
    if dev is not None:
        score += 4 if dev < 3 else -6 if dev > 8 else 0
    if h is not None:
        score += 6 if h >= 50 else 3 if h >= 20 else -4
    if c5 is not None:
        score += 8 if 0 < c5 < 80 else -10 if c5 < -15 else 0
    if vol:
        score += 5 if vol >= 2000 else 0
    if bond is not None and not complete:
        score += 4 if 10 <= bond <= 90 else 0
    return score


def cand_score(c: dict) -> float:
    br = c.get("buy_ratio")
    return desk_score(c.get("socials"), None if br is None else br * 100, c.get("top10"), c.get("dev_pct"), c.get("holders"), c.get("chg_m5"),
                      c.get("vol_usd"), c.get("bonding"), c.get("complete"))


STYLE_BOTS = ("dip", "runner", "grad", "safe") + LOCKED + ("fomo", "fomocrowd", "nextup", "runner2", "runner3", "quickdip", "ofall", "deeppool", "claudedip")     # these learn only from their own param sets, and no older bot learns from them
# 🧭 Owner asked, Dec 23: only order flow + anti-rug, 1m + 15m + 1h in one bot, nothing random. The buy signal is orderflow.combined_call; the
# numbers here are the anti-rug part (1 h also because a 1h view needs an hour) and the exits. Never tuned.
SPECS["ofall"] = _fixed(age_min_m=60, liq_min=15000, of_max_age_s=60, tp_pct=30, sl_pct=15, max_hold_m=60)
# 💧 Deep Pool (owner asked, Dec 24): a pool that is big for the coin's market cap, so selling moves the price less. Scalper #11's exits. A test
# with fixed settings: compare it with Scalper #11 after 50+ coins.
SPECS["deeppool"] = _fixed(liq_mc_min=0.15, age_min_m=60, top10_max=30, buy_ratio_min=0.55, liq_min=10000, min_tx_m5=15, chg_m5_min=0,
                           tp_pct=30, sl_pct=14, max_hold_m=15)
# 🤖 Claude's Dip (owner asked, Dec 24: "your own strategy"): a deeper dip than Quick Dip, a small profit target, and room to come back. Fixed settings.
SPECS["claudedip"] = _fixed(drop_min=12, drop_max=25, rise_min_pct=1, buy_ratio_min=0.5, min_tx_m5=15, liq_min=15000, mc_min=15000, mc_max=20000000,
                            tp_pct=20, sl_pct=40, max_hold_m=20)
FIXED = ("ofall", "deeppool", "claudedip")
COPY_ONLY = {"fomocrowd": "The Agent can't see FOMO traders", "nextup": "The Agent can't see how close the other Lab bots are",
             "quickdip": "The Agent can't see a coin's 10-minute high", "claudedip": "The Agent can't see a coin's 10-minute high", "ofall": "The Agent looks at one order flow timeframe at a time",
             "deeppool": "Its pool filter would stay on in your other presets"}   # no Copy to Agent
OF_COPY_KEYS = {"of1m": OF_B11_FLOW + OF_B11_SIZE, "of15m": OF_B11_FLOW, "of1h": ("tp_pct", "sl_pct")}
OF_SEED_TAG = "SEEDED from Bot #11"
OF1H_LOOSE_TAG = "1h band: filters on the last hour"
# coin age band (minutes, max None = no limit) and footprint timeframe of each Orderflow trader; the bands match
# orderflow.TF_AGE_RULES, so the call lablive attaches to a coin is always on its band's timeframe.
OF_BANDS = {"of1m": (1, 30, "1"), "of15m": (30, 360, "15"), "of1h": (360, None, "60")}
LABELS = {
    "quality": "Quality", "momentum": "Alert momentum", "scalper": "Scalper",
    "copy": "Copy Trade", "heaters": "Heaters", "early": "Early",
    "of1m": "Bot #11 + Orderflow 1m (< 30 min)", "of15m": "Bot #11 + Orderflow 15m (30 min - 6 h)",
    "of1h": "Bot #11 + Orderflow 1h (older than 6 h)",
    "dip": "Dip Bounce", "runner": "Runner", "grad": "New Graduate", "safe": "Safe & Slow", "dexlab": "DexLab",
    "dexearly": "Dex Early", "dexfinal": "Dex Final", "dexmig": "Dex Migration", "fomo": "FOMO", "fomocrowd": "FOMO Crowd", "nextup": "Next Up", "runner2": "Runner 2",
    "runner3": "Runner 3", "quickdip": "Quick Dip", "ofall": "Orderflow 1m+15m+1h", "deeppool": "Deep Pool", "claudedip": "Claude's Dip",
}
ORDER = ("quality", "momentum", "scalper", "copy", "heaters", "early", "of1m", "of15m", "of1h") + STYLE_BOTS
RETIRED = frozenset({"quality", "copy"})     # owner removed them for good (Dec 24): no buys, no tuning, on no list. Trades stay saved.
# 🏁🛡 Arena #1 + rug (the seeded Quality variant) stays: it buys on with fixed settings and is no longer judged against Quality
OF_FRESH_EXIT_S = 60      # a SELL NOW call older than this is not acted on


def default_params(trader: str) -> dict:
    return {k: v[0] for k, v in SPECS[trader].items()}


def _clip(trader, k, v, p=None):
    lo, hi, step = _spec(trader, k, p)
    v = min(hi, max(lo, v))
    return int(round(v)) if isinstance(step, int) and float(step).is_integer() and isinstance(lo, int) else round(v, 4)


def _valid(trader, p) -> bool:
    if "mc_min" in p and p["mc_min"] >= p["mc_max"]:
        return False
    if "age_min_m" in p and "age_max_m" in p and p["age_min_m"] >= p["age_max_m"]:
        return False
    if trader == "quality" and p["tp1_pct"] >= p["tp2_pct"]:
        return False
    if trader == "runner2" and (p["wide_from"] <= p["trail_activate"] or p["trail_pct"] < p["tight_pct"]
                                or (1 + p["trail_activate"] / 100) * (1 - p["tight_pct"] / 100) < BREAK_EVEN_X):
        return False                                # the first trailing stop must sit above break-even
    if trader == "runner3" and 1 + p["half_at"] / 100 < BREAK_EVEN_X:
        return False
    if trader == "grad" and p["mig_min_m"] >= p["mig_max_m"]:
        return False
    return True


OPTIONAL = {   # optional entry caps: name -> (lo, hi, step)
    "chg_m5_max": (40, 300, 20), "buy_ratio_max": (0.80, 0.95, 0.025), "vol_m5_min": (500, 15000, 500)}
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


# buy filter -> the number saved with each trade that it looks at
OWN_FIELDS = {"mc_min": "mc", "mc_max": "mc", "liq_min": "liq", "holders_min": "holders", "top10_max": "top10", "buy_ratio_min": "buy_ratio",
              "vol_m5_min": "vol_m5", "chg_m5_min": "chg_m5", "chg_m5_max": "chg_m5", "age_min_m": "age_m", "age_max_m": "age_m"}
OWN_NOTE = "own filter"
OWN_MIN_COINS, OWN_MIN_SIDE, OWN_MIN_T, OWN_CAP = 30, 10, 2.5, 100.0


def own_filter(trader: str, params: dict, trades: list[dict], tried: set | None = None) -> tuple[dict, dict]:
    """🎯 The one stricter buy filter that best parts this bot's own winners from its losers, or {} when nothing is clear. trades = its closed
    trades, oldest first. Counted per coin; the older and the newer half must agree. A hint only: the challenger still has to win live."""
    rows: dict[str, list] = {}
    for t in trades:
        try:
            m = json.loads(t["meta"] or "{}")
        except ValueError:
            continue
        if t["pnl_pct"] is not None and all(m.get(f) is None or k not in params or (m[f] <= params[k] if "_max" in k else m[f] >= params[k])
               for k, f in OWN_FIELDS.items()):               # trades the bot would still take today
            rows.setdefault(t["mint"], [m, []])[1].append(min(t["pnl_pct"], OWN_CAP))
    coins = [(m, sum(x) / len(x)) for m, x in rows.values()]
    best = (OWN_MIN_T, None, None)
    for k, f in OWN_FIELDS.items():
        if k not in params or k not in SPECS[trader]:
            continue
        up = "_max" in k
        pts = [(m[f], y, i >= len(coins) / 2) for i, (m, y) in enumerate(coins) if m.get(f) is not None]
        if len(pts) < OWN_MIN_COINS:
            continue
        vals = sorted((x for x, _, _ in pts), reverse=up)
        for q in (0.2, 0.3, 0.4, 0.5):                       # never cuts more than half of its coins
            v = _clip(trader, k, vals[int(len(vals) * q)], params)
            if v == params[k] or (v > params[k]) == up:
                continue
            keep = [(y, new) for x, y, new in pts if (x <= v if up else x >= v)]
            cut = [(y, new) for x, y, new in pts if not (x <= v if up else x >= v)]
            if min(len(keep), len(cut)) < OWN_MIN_SIDE or len(keep) < len(pts) * 0.45:
                continue
            gap = lambda h: _mean([y for y, new in keep if h in (None, new)]) - _mean([y for y, new in cut if h in (None, new)])  # noqa: E731
            if gap(False) <= 0 or gap(True) <= 0 or _mean([y > 0 for y, _ in keep]) <= _mean([y > 0 for y, _ in cut]):
                continue
            var = lambda r: sum((y - _mean([z for z, _ in r])) ** 2 for y, _ in r) / (len(r) - 1) / len(r)  # noqa: E731
            t = gap(None) / math.sqrt(max(var(keep) + var(cut), 1e-9))
            p = {**params, k: v}
            if t > best[0] and _valid(trader, p) and pkey(p) not in (tried or ()):
                best = (t, p, {k: [params[k], v]})
    return (best[1], best[2]) if best[1] else (dict(params), {})


def _mean(x: list) -> float:
    return sum(x) / len(x) if x else 0.0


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


# ---------------------------------------------------------------- what a sale really pays
# The Lab used to sell at the last quote, also into an emptied pool: 8 of 8 "best coins" of Runner had $0-24 left (Dec 22).
SOL_USD = 150.0           # lablive keeps it current; only used to size a sale against the pool
DRAINED_LIQ_USD = 250.0   # same line as store.DRAINED_LIQ_USD: nothing can be sold into a pool under this
THIN_LIQ_PCT = float(os.environ.get("LAB_THIN_LIQ_PCT", "3"))   # no buys when the pool is under this % of the market cap


def known_liq(c: dict, prev=None):
    """The pool in USD as far as we know it. A bonding curve has no pool, so its 0 means unknown, unless there was one before."""
    if c.get("dead"):
        return 0.0
    liq = c.get("liq")
    if liq is not None and liq < DRAINED_LIQ_USD and c.get("curve"):
        return prev
    return prev if liq is None or (liq <= 0 and not prev and not c.get("complete")) else liq


def pool_left(pos: dict):
    """The last pool size seen for a held coin (USD), None when it was never known."""
    st = pos["state"]
    if st.get("liq") is not None:
        return st["liq"]
    seen = [x[2] for x in st.get("rg") or [] if x[2]]      # positions bought before the Lab kept state["liq"]
    return seen[-1] if seen else (st.get("meta") or {}).get("liq") or None


def sale_proceeds(pos: dict, tokens: float, px: float) -> float:
    """SOL paid for `tokens` at quote px: the usual SLIP, or the real price impact when the pool is too small for that."""
    value, liq, slip = tokens * px, pool_left(pos), SLIP
    if liq is not None:
        if liq < DRAINED_LIQ_USD:
            return 0.0
        usd = value * SOL_USD
        slip = max(SLIP, usd / (liq / 2 + usd))
    return value * (1 - slip) * (1 - FEE)


def thin_pool(c: dict) -> bool:
    liq = known_liq(c)
    return liq is not None and bool(c.get("mc")) and liq < c["mc"] * THIN_LIQ_PCT / 100


DOUBTFUL = "sold before honest pool pricing"


def void_doubtful(store: "Store", now: float) -> list[dict]:
    """Once per table: rug / stale sales booked before sale_proceeds move to <table>_voided (kept, never deleted), out of every score
    and out of the tuning, and their profit or loss leaves the bot's balance. -> the moved rows' mint + exit_ts (still banned)."""
    db, moved = store.db, []
    have = {r["name"] for r in store.q("SELECT name FROM sqlite_master WHERE type='table'")}
    db.execute("CREATE TABLE IF NOT EXISTS lab_fixes(name TEXT PRIMARY KEY, ts REAL)")
    try:
        for tbl, bots, key, owner in (("trades", "param_sets", "pid", "pid"), ("arena_trades", "arena_bots", "id", "bot"), ("ofa_trades", "ofa_bots", "id", "bot")):
            if tbl not in have or store.q("SELECT 1 FROM lab_fixes WHERE name=?", f"doubtful:{tbl}"):
                continue
            db.execute(f"CREATE TABLE IF NOT EXISTS {tbl}_voided AS SELECT *, '' AS void_reason, 0.0 AS voided_ts FROM {tbl} WHERE 0")
            rows = store.q(f"SELECT * FROM {tbl} WHERE reason='stale' OR reason LIKE 'rug%'")
            for t in rows:
                cols = list(t)
                db.execute(f"INSERT INTO {tbl}_voided({','.join(cols)},void_reason,voided_ts) VALUES({','.join('?' * len(cols))},?,?)",
                           [t[k] for k in cols] + [DOUBTFUL, now])
                db.execute(f"DELETE FROM {tbl} WHERE id=?", (t["id"],))
                db.execute(f"UPDATE {bots} SET balance=balance-? WHERE {key}=?", (t["pnl"] or 0.0, t[owner]))
            if tbl == "trades":       # the next self-tuning step counts trades from `marker`
                db.execute("UPDATE param_sets SET marker=MIN(marker, (SELECT COUNT(*) FROM trades t WHERE t.pid=param_sets.pid))")
            db.execute("INSERT INTO lab_fixes(name, ts) VALUES(?,?)", (f"doubtful:{tbl}", now))
            moved += rows
        db.commit()
    except Exception:
        db.rollback()
        raise
    return [{"mint": t["mint"], "exit_ts": t["exit_ts"]} for t in moved if now - t["exit_ts"] < RUG_BAN_S]


def left_out(store: "Store") -> dict:
    """How many old trades the scores leave out, for the Lab page."""
    n, pnl = 0, 0.0
    for r in store.q("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('trades_voided','arena_trades_voided','ofa_trades_voided')"):
        x = store.q(f"SELECT COUNT(*) n, COALESCE(SUM(pnl),0) s FROM {r['name']} WHERE void_reason=?", DOUBTFUL)[0]
        n, pnl = n + x["n"], pnl + x["s"]
    return {"trades": n, "pnl_sol": round(pnl, 3)}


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
                   smart_buys: list[dict] | None = None, smart_sells: list[dict] | None = None) -> dict | None:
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
    moved, badge = _f(tok.get("migrated_ms")), tok.get("rug")
    out = {
        "mint": tok["mint"], "symbol": tok.get("symbol") or "?", "price": price, "mc": mc, "liq": _f(tok.get("liq_usd")),
        "holders": _f(tok.get("holders")), "top10": _f(tok.get("top10")), "dev_pct": _f(tok.get("dev_pct")),
        "age_s": (now - created / 1000.0) if created else None, "vol_m5": _f(tok.get("vol_m5")),
        "buys_m5": b, "sells_m5": s, "tx_m5": tx or _f(tok.get("tx_m5")),
        "buy_ratio": (b / tx) if tx and b is not None else None, "chg_m5": _f(tok.get("chg_m5")),
        "vol_h1": _f(tok.get("vol_h1")), "tx_h1": _f(tok.get("tx_h1")), "chg_h1": _f(tok.get("chg_h1")),
        "heat": _f(heat.get("score")) if isinstance(heat, dict) else None,
        "alert_kinds": kinds, "alert_ages": alert_ages, "alert_age_s": a_age, "alert_mult": a_mult, "rug": rug, "dropped": dropped,
        "tags": tags or [], "fomo_buys": tok.get("fomo_buys") or [], "suspect": bool(tok.get("suspect")),
        "smart_buys": norm_buys, "smart_sells": norm_sells,
        "copy_wallets": copy_wallets, "copy_n": copy_n, "copy_age_s": copy_age_s,
        # 📊 the desk's live BUY NOW / SELL NOW / WAIT call on this coin's footprint (lablive fills it for a few coins)
        "mig_age_s": max(0.0, now - moved / 1000.0) if moved and tok.get("complete") else None,
        "socials": bool(tok.get("twitter") or tok.get("website") or tok.get("telegram")), "vol_usd": _f(tok.get("vol_usd")),
        "bonding": _f(tok.get("bonding")), "complete": bool(tok.get("complete")), "snipers": _f(tok.get("snipers")),
        "insiders": _f(tok.get("insiders")), "bundlers": _f(tok.get("bundlers")),
        "px_ts": now - tok["price_age"] if tok.get("price_age") is not None else None,       # when this price was read
        "dead": pool_empty(tok), "curve": on_curve(tok),
        "rug_level": badge.get("level") if isinstance(badge, dict) else None,
        "of": tok.get("of_now"), "of_why": tok.get("of_why"), "of_all": tok.get("of_all"),
        "of_all_age_s": max(0.0, now - float(tok["of_all_ts"])) if tok.get("of_all_ts") else None,
        "of_age_s": (max(0.0, now - float(tok["of_ts"])) if tok.get("of_ts") else None),
    }
    if not quote_plausible(out):          # suspect or price/market-cap unit mismatch: not usable by the lab
        return None
    return out


# ---------------------------------------------------------------- entry filters
def of_prefilter(p: dict, c: dict, trader: str = "of1m") -> tuple[bool, str]:
    """📊 Orderflow coin filters checked BEFORE asking for a footprint (cheap, no network): age band, size, then Bot #11's
    scalper rules. Only coins that pass get a footprint, so the BUY NOW call is the last gate."""
    if c.get("rug") or c.get("dropped"):
        return False, "rug/dropped"
    lo, hi, _ = OF_BANDS[trader]
    age_m = c["age_s"] / 60 if c.get("age_s") is not None else None
    if age_m is None or age_m < lo or (hi is not None and age_m >= hi):
        return False, "age"
    if not (p["mc_min"] <= c["mc"] <= p["mc_max"]):
        return False, "mc"
    if c.get("liq") is None or c["liq"] < p["liq_min"]:
        return False, "liq"
    if trader == "of1h":          # older coins: the last hour, not the last 5 minutes
        if c.get("vol_h1") is None or c.get("tx_h1") is None:
            return False, "no 1h data"
        if c["vol_h1"] < p["vol_h1_min"] or c["tx_h1"] < p["tx_h1_min"]:
            return False, "1h traction"
        if c.get("chg_h1") is not None and c["chg_h1"] < p["chg_h1_min"]:
            return False, "1h falling"
    elif (c.get("vol_m5") or 0) < p["vol_m5_min"] or (c.get("tx_m5") or 0) < p["min_tx_m5"]:
        return False, "traction"
    br = c.get("buy_ratio")       # Bot #11's scalper rules (keys missing in an older param set: no check)
    if p.get("buy_ratio_min") is not None and (br is None or br < p["buy_ratio_min"]):
        return False, "buy ratio"
    if p.get("chg_m5_min") is not None and (c.get("chg_m5") is None or c["chg_m5"] < p["chg_m5_min"]):
        return False, "no momentum"
    r60 = c.get("ret60")
    if trader != "of1h" and r60 is not None and r60 < 0:     # a 1-minute dip is noise on 1h bars
        return False, "turning down"
    return True, ""


def vol_surge(c: dict) -> float | None:
    """5m volume against the average 5 min before it in the last hour (or since launch). None = not known, or under 10 min old."""
    v, h, age = c.get("vol_m5"), c.get("vol_h1"), c.get("age_s")
    if v is None or h is None or age is None or age < 600 or h < v:
        return None
    before = (h - v) / (min(12.0, age / 300) - 1)
    return min(99.0, v / before) if before > 0 else 99.0 if v > 0 else 0.0


def fomo_buyers(c: dict, window_m: float) -> int:
    """How many different FOMO traders bought it in the last window_m minutes and did not sell since."""
    return sum(b["age_s"] <= window_m * 60 for b in c.get("fomo_buys") or ())


def near_bots(c: dict, gap_max: float) -> int:
    """How many other Lab bots are about to buy it: they pass every rule, or are within gap_max of the last one and closing in."""
    return sum(n["gap"] <= 0 or (n["gap"] <= gap_max and n["move"] == "closer") for n in c.get("near") or ())


NEXTUP_LOOSE = {k: v[2] if k.endswith("_max") else v[1] for k, v in SPECS["nextup"].items()}


def nextup_worth(c: dict) -> bool:
    """Could any Next Up settings buy it? Only then are the other bots asked about it (their rules on every coin are slow on the phone)."""
    return entry_check("nextup", NEXTUP_LOOSE, {**c, "near": None})[1] == "few bots close"


def runner2_stop(p: dict, entry: float, peak: float) -> float:
    """🚀 The price Runner 2 sells at once its trail is on. It only ever moves up."""
    wide = entry * (1 + p["wide_from"] / 100)
    tight = min(peak, wide) * (1 - p["tight_pct"] / 100)
    return tight if peak <= wide else max(tight, peak * (1 - p["trail_pct"] / 100))


def quick_dip(c: dict) -> tuple[float, float] | None:
    """(% under the 10-minute high, % above the low of the last 30 s), or None without 2 minutes of prices that have no hole in them."""
    if not c.get("path"):
        return None
    now, h = c["path"]
    low, newer = c["price"], now
    for ts, px in reversed(h):
        if newer - ts > 45:             # an unchanged price is noted every 30 s, so a longer hole = the coin was off the lists
            return None
        if now - newer <= 30:           # one look older than 30 s counts too: it was the price when the 30 s began
            low = min(low, px)
        newer = ts
        if now - ts >= 120:
            break
    if now - newer < 120:
        return None
    return (c["price"] / max(c["price"], max((px for ts, px in h if now - ts <= 600), default=0)) - 1) * 100, (c["price"] / low - 1) * 100


def age_key(trader: str, c: dict) -> str:
    """The age a bot's limits count: 🚚 Dex Migration counts from the move to a pool (as that app shows it), the rest from launch."""
    return "mig_age_s" if trader == "dexmig" and c.get("mig_age_s") is not None else "age_s"


def flow_safe(p: dict, c: dict) -> tuple[bool, str]:
    """🧭 The anti-rug part of ofall, checked before its swaps are asked for. What is not known fails."""
    if c.get("age_s") is None or c["age_s"] < p["age_min_m"] * 60:
        return False, "age"
    if c.get("liq") is None or c["liq"] < p["liq_min"]:
        return False, "liq"
    return c.get("rug_level") == "ok", "" if c.get("rug_level") == "ok" else "rug badge"


def style_check(trader: str, p: dict, c: dict) -> tuple[bool, str]:
    """🪂🚀🎓🛡🧬 The style bots' buy rules. Every number they use must be known."""
    low = lambda k, need: c.get(k) is None or c[k] < need  # noqa: E731
    if trader == "ofall":
        ok, why = flow_safe(p, c)
        if ok and (c.get("of_all") != "buy" or c.get("of_all_age_s") is None or c["of_all_age_s"] > p["of_max_age_s"]):
            return False, "no 1m+15m+1h buy call"
        return ok, why
    if trader == "fomocrowd" and fomo_buyers(c, p["window_m"]) < p["buyers_min"]:
        return False, "few FOMO buyers"
    no_badge = c.get("rug_level") is None or c["rug_level"] == "rug"
    if trader == "grad":
        if c.get("mig_age_s") is None:
            return False, "no move to a pool"
        if not (p["mig_min_m"] <= c["mig_age_s"] / 60 <= p["mig_max_m"]):
            return False, "pool age"
    if trader == "deeppool":
        if low("age_s", p["age_min_m"] * 60):
            return False, "age"
        if no_badge:
            return False, "rug badge"
        if c.get("top10") is None or c["top10"] > p["top10_max"]:
            return False, "top10"
        if low("liq", p["liq_mc_min"] * c["mc"]):
            return False, "small pool"
    if trader == "safe":
        if low("age_s", p["age_min_m"] * 60):
            return False, "age"
        if no_badge:
            return False, "rug badge"
        if low("holders", p["holders_min"]):
            return False, "holders"
        if c.get("top10") is None or c["top10"] > p["top10_max"]:
            return False, "top10"
    if trader in DEX:
        d = DEX[trader]
        if d["scan"] and d["scan"] not in (c.get("tags") or ()):
            return False, "other stage"
        if d["socials"] and not c.get("socials"):
            return False, "no socials"
        age = c.get(age_key(trader, c))
        if age is None or age < p["age_min_m"] * 60:
            return False, "age"
        if age > p["age_max_m"] * 60:
            return False, "too old"
        if low("holders", p["holders_min"]):
            return False, "holders"
        if c.get("top10") is None or c["top10"] > p["top10_max"]:
            return False, "top10"
        if c.get("dev_pct") is None or c["dev_pct"] > p["dev_max"]:
            return False, "dev"
        for k, cap in d["caps"].items():
            if (c.get(k) or 0) > cap:
                return False, k
    if "mc_min" in p and not (p["mc_min"] <= c["mc"] <= p["mc_max"]):
        return False, "mc"
    if low("liq", p["liq_min"]):
        return False, "liq"
    if ("vol_m5_min" in p and low("vol_m5", p["vol_m5_min"])) or ("min_tx_m5" in p and low("tx_m5", p["min_tx_m5"])):
        return False, "traction"
    if low("buy_ratio", p["buy_ratio_min"]):
        return False, "buy ratio"
    if "chg_h1_min" in p and low("chg_h1", p["chg_h1_min"]):
        return False, "1h falling"
    if "chg_m5_min" in p and low("chg_m5", p["chg_m5_min"]):
        return False, "no momentum"
    if trader == "fomocrowd":
        if no_badge:
            return False, "rug badge"
        if c.get("chg_m5") is None:
            return False, "no momentum"
        if low("ret60", 0):
            return False, "turning down"
    if trader == "nextup":
        if c.get("rug_level") != "ok":
            return False, "rug badge"
        if c.get("chg_m5") is None:
            return False, "no momentum"
        if low("ret60", 0):
            return False, "turning down"
        if near_bots(c, p["gap_max"]) < p["bots_min"]:        # keep last: nextup_worth relies on it
            return False, "few bots close"
    if trader == "fomo":
        if no_badge:
            return False, "rug badge"
        if (vol_surge(c) or 0) < p["vol_surge_min"]:
            return False, "no volume jump"
        if low("ret60", 0):
            return False, "turning down"
    if trader == "dip":
        if c.get("chg_m5") is None or c["chg_m5"] > -p["drop_min"]:
            return False, "no dip"
        if c["chg_m5"] < -p["drop_max"]:
            return False, "falling too hard"
        if low("ret60", max(0.01, p["rise_min_pct"])):
            return False, "not rising"
    if trader in ("quickdip", "claudedip"):           # keep last: the only rule that reads the price history (slow on the phone)
        if c.get("rug_level") == "rug":
            return False, "rug badge"
        d = quick_dip(c)
        if d is None or not (-p["drop_max"] <= d[0] <= -p["drop_min"]):
            return False, "no quick dip"
        if d[1] < p["rise_min_pct"]:
            return False, "still dipping"
    if trader in DEX:
        if c["chg_m5"] > p["chg_m5_max"]:
            return False, "pumped too hard"
        if cand_score(c) < p["score_min"]:
            return False, "score"
    return True, ""


def copy_wallets(c: dict, max_age_s: float) -> int:
    """How many different smart wallets bought this coin within max_age_s (the Copy Trade signal)."""
    buys = c.get("smart_buys") or []
    if buys:
        return len({x.get("wallet") or x.get("label") for x in buys
                    if x.get("age_s") is not None and x["age_s"] <= max_age_s and (x.get("wallet") or x.get("label"))})
    age_s = c.get("copy_age_s")
    return int(c.get("copy_n") or 0) if age_s is not None and age_s <= max_age_s else 0


FLOW_BR_MIN = 0.58   # 🌊 flow trigger: buyers must be at least this share of 5m txns


def of_trigger(p: dict, c: dict) -> str | None:
    """📊 Orderflow bots' buy trigger (after Bot #11's rules): 'buynow' = a fresh BUY NOW call, 'copy' = 👛 a smart wallet
    (copy trade) bought within copy_max_age_s and copy_buy is on; None = no trigger."""
    if c.get("of") == "buy" and c.get("of_age_s") is not None and c["of_age_s"] <= p["of_max_age_s"]:
        return "buynow"
    if p.get("copy_buy", 0) and copy_wallets(c, p.get("copy_max_age_s", 180)) >= 1:
        return "copy"
    # 🌊 live flow: no fresh call / copy buy, but buyers clearly lead right now and price isn't falling -> buy anyway,
    # so the Orderflow bots keep trading between BUY NOW calls (flow_buy 0 turns it off)
    if p.get("flow_buy", 1):
        br, chg = c.get("buy_ratio"), c.get("chg_m5")
        if chg is None:
            chg = c.get("chg_h1")
        if br is not None and br >= FLOW_BR_MIN and (chg or 0) >= 0:
            return "flow"
    return None


def entry_check(trader: str, p: dict, c: dict) -> tuple[bool, str]:
    """(ok, reason-if-not). Unknown holders/top10 pass (desk only enriches a few coins) and is flagged in trade meta."""
    if c["rug"] or c["dropped"]:
        return False, "rug/dropped"
    if c.get("only") and c["only"] != trader:      # a coin the desk loaded for one bot only
        return False, "not on this bot's lists"
    if thin_pool(c):               # a big market cap on a small pool: the price can't be sold at
        return False, "thin pool"
    if c["dev_pct"] is not None and c["dev_pct"] > 15:
        return False, "dev"
    br = c["buy_ratio"]
    # optional caps (only present in sets that asked for them): don't chase vertical pumps / fake 95%+ buy share
    if p.get("chg_m5_max") is not None and c["chg_m5"] is not None and c["chg_m5"] > p["chg_m5_max"]:
        return False, "pumped too hard"
    if p.get("buy_ratio_max") is not None and br is not None and br > p["buy_ratio_max"]:
        return False, "buy share too one-sided"
    if trader in STYLE_BOTS:
        return style_check(trader, p, c)
    age_m = c["age_s"] / 60 if c["age_s"] is not None else None
    if trader == "quality":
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
        n_w = copy_wallets(c, p["copy_max_age_s"])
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
    if trader in OF_BANDS:
        ok, why = of_prefilter(p, c, trader)
        if not ok:
            return False, why
        if of_trigger(p, c):
            return True, ""
        if c.get("of") == "buy":
            return False, "stale BUY NOW"
        return False, "no BUY NOW / copy buy" if p.get("copy_buy", 0) else "no BUY NOW"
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
    if trader == "scalper" or trader in OF_BANDS:      # 📊 Orderflow picks like the scalper: strongest 5m move first
        return c["chg_m5"] or 0
    if trader == "fomocrowd":                  # most traders first
        return len(c.get("fomo_buys") or ())
    if trader == "nextup":                     # most bots first
        return near_bots(c, NEXTUP_LOOSE["gap_max"])
    if trader == "fomo":                       # biggest rush first
        return vol_surge(c) or 0
    if trader in ("quickdip", "ofall", "deeppool", "claudedip"):        # deepest pool first
        return c.get("liq") or 0
    if trader in ("dip", "runner", "runner2", "runner3"):  # strongest hour first
        return c.get("chg_h1") or 0
    if trader in DEX:
        return cand_score(c)
    if trader == "safe":                       # deepest pool first
        return c.get("liq") or 0
    if trader == "copy":
        return (c.get("copy_n") or 0) * 100000.0 - (c.get("copy_age_s") or 0.0)
    return (c["vol_m5"] or 0)


# ---------------------------------------------------------------- exits
# ---------------------------------------------------------------- rug guard (after a buy)
# Every open position is watched tick by tick. A rug usually shows a few signs BEFORE the price hits zero: liquidity
# draining, a fast dump, sells flooding in, holders leaving. Any one of them sells the whole position at once.
# Switch: the Lab tab's Rug guard card (RugBook.set_guard, saved in the lab DB). LAB_RUG_GUARD=0 only sets the start value until the
# card is tapped once. The param rug_guard=False turns it off on one param set. PAPER only.
RUG_GUARD = os.environ.get("LAB_RUG_GUARD", "1").strip().lower() not in ("0", "false", "off", "no")
RG = {"liq_drop_pct": 25.0,      # liquidity fell this much vs the first look after the buy
      "dump_pct": 25.0,          # market cap fell this much from its high of the last dump_s seconds
      "dump_s": 30.0,
      "br_max": 0.35,            # buy ratio this low (sells flooding)...
      "br_dip_pct": 8.0,         # ...AND price already this far under its high since the buy
      "holders_drop_pct": 20.0,  # holder count fell this much vs the first look (and by at least 10 holders)
      "samples": 24}
RUG_LOSS_PCT = -60.0             # a closed trade this bad counts as a rug loss: the coin is banned for every bot
RUG_BAN_S = 24 * 3600


def rg_seed(c: dict, now: float) -> list:
    """First rug-guard sample, taken at the buy itself, so a drain on the very next look is already visible."""
    br = c.get("buy_ratio")
    return [[round(now, 1), c.get("mc"), c.get("liq"), round(br, 3) if br is not None else None, c.get("holders")]]


def rug_guard(p: dict, pos: dict, c: dict, now: float) -> str | None:
    """Reason to sell the whole position now because it looks like a rug in progress, else None."""
    if not p.get("rug_guard", RUG_GUARD):
        return None
    st = pos["state"]
    s = st.setdefault("rg", [])         # [ts, mc, liq, buy_ratio, holders] samples, kept in the position state
    mc, liq, br, hold = c.get("mc"), c.get("liq"), c.get("buy_ratio"), c.get("holders")
    s.append([round(now, 1), mc, liq, round(br, 3) if br is not None else None, hold])
    del s[:-RG["samples"]]
    base = s[0]
    pct = lambda k, d: p.get(k, RG[d])  # noqa: E731
    if liq is not None and base[2] and base[2] > 0 and liq <= base[2] * (1 - pct("rg_liq_drop_pct", "liq_drop_pct") / 100):
        return "rug-liq"
    if mc:
        win = [x[1] for x in s if x[1] and now - x[0] <= pct("rg_dump_s", "dump_s")]
        if win and mc <= max(win) * (1 - pct("rg_dump_pct", "dump_pct") / 100):
            return "rug-dump"
        hi = max([x[1] for x in s if x[1]] or [mc])
        if br is not None and br <= RG["br_max"] and mc <= hi * (1 - RG["br_dip_pct"] / 100):
            return "rug-sells"
    if hold is not None and base[4] and hold <= base[4] * (1 - RG["holders_drop_pct"] / 100) and base[4] - hold >= 10:
        return "rug-holders"
    return None


FRESH_BAN_N = int(os.environ.get("LAB_FRESH_BAN_N", "5"))   # this many brand-new wallets in the top 10 = banned


class RugBook:
    """Coins that rugged (a rug-guard exit or a loss of RUG_LOSS_PCT or worse) are banned for every bot for 24 h, and
    the last events are kept for the Lab's Rug guard card. Many bots hit the same coin at once, so same-coin events are grouped."""

    def __init__(self):
        self.ban: dict[str, float] = {}
        self.events: deque = deque(maxlen=40)
        self.guard_exits = 0
        self.rug_losses = 0
        self.dev_bans = 0
        self.fresh_bans = 0
        self.creator_of = None          # mint -> dev wallet (set by lablive); None = no dev check
        self._dev_seen: dict[str, float] = {}   # mint -> when its dev was checked (once per coin per 10 min)
        self._dev_ban_ts: dict[str, float] = {}  # dev bans (kept across restarts with the card)
        self._conn = None

    # --- the card's counters, recent rows and dev bans live in the lab DB so a restart keeps them
    def attach_db(self, conn) -> None:
        import json
        self._conn = conn
        try:
            conn.execute("CREATE TABLE IF NOT EXISTS rug_book (k TEXT PRIMARY KEY, v TEXT)")
            conn.commit()
            row = conn.execute("SELECT v FROM rug_book WHERE k='state'").fetchone()
            saved = conn.execute("SELECT v FROM rug_book WHERE k='guard'").fetchone()
            if saved:                      # the owner's choice on the Lab card wins over LAB_RUG_GUARD
                global RUG_GUARD
                RUG_GUARD = saved[0] == "1"
        except Exception:  # noqa: BLE001
            return
        if not row:
            return
        try:
            st = json.loads(row[0])
        except ValueError:
            return
        self.guard_exits = max(self.guard_exits, int(st.get("guard_exits") or 0))
        self.rug_losses = max(self.rug_losses, int(st.get("rug_losses") or 0))
        self.dev_bans = max(self.dev_bans, int(st.get("dev_bans") or 0))
        self.fresh_bans = max(self.fresh_bans, int(st.get("fresh_bans") or 0))
        for m, ts in (st.get("dev_ban_ts") or {}).items():
            self._dev_ban_ts[m] = float(ts)
            self.ban[m] = max(self.ban.get(m, 0.0), float(ts))
            self._dev_seen[m] = float(ts)
        have = {(e["mint"], e["ts"]) for e in self.events}
        for e in reversed(st.get("events") or []):
            if (e.get("mint"), e.get("ts")) not in have:
                self.events.appendleft(e)

    def set_guard(self, on: bool) -> None:
        """Rug guard after a buy on / off for every Lab bot, kept across restarts. Raises when it can't be saved."""
        global RUG_GUARD
        if self._conn is not None:
            self._conn.execute("INSERT INTO rug_book (k, v) VALUES ('guard', ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", ("1" if on else "0",))
            self._conn.commit()
        RUG_GUARD = bool(on)

    def _save(self, now: float) -> None:
        if self._conn is None:
            return
        import json
        self._dev_ban_ts = {m: t for m, t in self._dev_ban_ts.items() if now - t < RUG_BAN_S}
        st = {"guard_exits": self.guard_exits, "rug_losses": self.rug_losses, "dev_bans": self.dev_bans, "fresh_bans": self.fresh_bans,
              "dev_ban_ts": self._dev_ban_ts, "events": list(self.events)}
        try:
            self._conn.execute("INSERT INTO rug_book (k, v) VALUES ('state', ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", (json.dumps(st),))
            self._conn.commit()
        except Exception:  # noqa: BLE001
            log.warning("rug book save failed")

    def banned(self, mint: str, now: float) -> bool:
        ts = self.ban.get(mint)
        if ts is not None and now - ts < RUG_BAN_S:
            return True
        return self._dev_ban(mint, now)

    def _dev_ban(self, mint: str, now: float) -> bool:
        """Ban a coin before any bot buys it when its dev rugged before / is a serial launcher (devhistory)."""
        if self.creator_of is None or now - self._dev_seen.get(mint, 0) < 120:
            return False
        self._dev_seen[mint] = now
        if len(self._dev_seen) > 5000:
            self._dev_seen = {m: t for m, t in self._dev_seen.items() if now - t < 120}
        try:
            from . import devhistory
            info = self.creator_of(mint)
            creator, sym = (info.get("creator"), info.get("symbol")) if isinstance(info, dict) else (info, None)
            why = devhistory.dev_flag(creator, mint, now)
            fresh = None
            if not why and isinstance(info, dict) and (info.get("fresh_holders") or 0) >= FRESH_BAN_N:
                fresh = info["fresh_holders"]
                why = f"{fresh} of the top {info.get('fresh_checked') or 10} holders are brand-new wallets"
        except Exception:  # noqa: BLE001
            return False
        if not why:
            return False
        self.ban[mint] = now
        self._dev_ban_ts[mint] = now
        if fresh is not None:
            self.fresh_bans += 1
        else:
            self.dev_bans += 1
        self.events.appendleft({"ts": now, "mint": mint, "who": "dev check", "reason": "dev", "why": why,
                                "symbol": sym, "pnl_pct": 0.0, "worst_pct": 0.0, "held_s": 0, "rebuy": False, "bots": 0, "trace": []})
        self._save(now)
        return True

    def load(self, rows) -> None:
        """rows: dicts with mint + exit_ts of recent trades that lost RUG_LOSS_PCT or more (restart keeps the bans)."""
        for r in rows:
            self.ban[r["mint"]] = max(self.ban.get(r["mint"], 0.0), r["exit_ts"])

    def close(self, pos: dict, reason: str, pnl_pct: float, now: float, who: str) -> None:
        guard = reason.startswith("rug-")
        if not (guard or reason == "rug/dropped" or pnl_pct <= RUG_LOSS_PCT):
            return
        mint = pos["mint"]
        self.ban[mint] = now
        if guard:
            self.guard_exits += 1
        if pnl_pct <= RUG_LOSS_PCT:
            self.rug_losses += 1
        s = (pos.get("state") or {}).get("rg") or []
        trace = [{"t": round(x[0] - now), "mc": x[1], "liq": x[2], "br": x[3], "h": x[4]} for x in s[-6:]]
        for ev in self.events:
            if ev["mint"] == mint and now - ev["ts"] < 300:
                ev["bots"] += 1
                ev["worst_pct"] = min(ev["worst_pct"], round(pnl_pct, 1))
                self._save(now)
                return
        self.events.appendleft({"ts": now, "mint": mint, "symbol": pos.get("symbol"), "who": who, "reason": reason,
                                "pnl_pct": round(pnl_pct, 1), "worst_pct": round(pnl_pct, 1), "held_s": int(now - pos["entry_ts"]),
                                "rebuy": bool((pos.get("state") or {}).get("rebuy")), "bots": 1, "trace": trace})
        self._save(now)

    def view(self, now: float) -> dict:
        return {"enabled": RUG_GUARD, "rules": dict(RG), "loss_pct": RUG_LOSS_PCT, "banned": sum(1 for t in self.ban.values() if now - t < RUG_BAN_S),
                "guard_exits": self.guard_exits, "rug_losses": self.rug_losses, "dev_bans": self.dev_bans,
                "fresh_bans": self.fresh_bans, "events": list(self.events)[:10]}


def exit_actions(trader: str, p: dict, pos: dict, c: dict | None, now: float) -> list[tuple[float, str]]:
    """List of (fraction of ORIGINAL position to sell now, reason). 1.0-ish remaining handled by engine (clamped)."""
    if c is None:
        return []
    gain = (c["price"] / pos["entry_mark"] - 1) * 100
    held_m = (now - pos["entry_ts"]) / 60
    st = pos["state"]
    if c["rug"] or c["dropped"]:
        return [(1.0, "rug/dropped")]
    g = rug_guard(p, pos, c, now)
    if g:
        return [(1.0, g)]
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
    elif trader in DEX:
        peak_gain = (st.get("peak", pos["entry_mark"]) / pos["entry_mark"] - 1) * 100
        if gain >= p["tp2_pct"]:
            return [(1.0, "tp2")]
        if st.get("tp1"):
            if gain <= peak_gain - p["trail_pct"]:     # points, as in the screenshot: TP1 at +36% -> sells at +21% or better
                return [(1.0, "trail")]
        elif gain <= -p["sl_pct"]:
            return [(1.0, "sl")]
        elif gain >= p["tp1_pct"]:
            st["tp1"] = True
            return [(p["tp1_frac"], "tp1")]
        if held_m >= p["max_hold_m"]:
            return [(1.0, "time")]
    elif trader in ("momentum", "runner", "runner2"):
        peak_gain = (st.get("peak", pos["entry_mark"]) / pos["entry_mark"] - 1) * 100
        if gain <= -p["sl_pct"]:
            return [(1.0, "sl")]
        if peak_gain >= p["trail_activate"]:
            st["trail"] = True
        if st.get("trail") and c["price"] <= (runner2_stop(p, pos["entry_mark"], st["peak"]) if trader == "runner2" else st["peak"] * (1 - p["trail_pct"] / 100)):
            return [(1.0, "trail")]
        if not st.get("trail") and held_m >= p["flat_exit_m"] and gain < 5:
            return [(1.0, "flat")]
        if held_m >= p["max_hold_m"]:
            return [(1.0, "time")]
    elif trader == "runner3":
        if st.get("half"):
            if c["price"] <= max(pos["entry_mark"] * BREAK_EVEN_X, st.get("peak", 0) * (1 - p["trail_pct"] / 100)):
                return [(1.0, "trail")]
        elif gain <= -p["sl_pct"]:
            return [(1.0, "sl")]
        elif gain >= p["half_at"]:
            st["half"] = True
            return [(0.5, "half")]
        elif held_m >= p["flat_exit_m"] and gain < 5:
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
    elif trader in OF_BANDS or trader == "ofall":
        if gain <= -p["sl_pct"]:
            return [(1.0, "sl")]
        if gain >= p["tp_pct"]:
            return [(1.0, "tp")]
        call, age = (c.get("of_all"), c.get("of_all_age_s")) if trader == "ofall" else (c.get("of"), c.get("of_age_s"))
        if p.get("of_exit", 1) and call == "sell" and age is not None and age <= OF_FRESH_EXIT_S:
            return [(1.0, "of-sell")]
        if held_m >= p["max_hold_m"]:
            return [(1.0, "time")]
    elif trader in ("scalper", "heaters", "early", "dip", "grad", "safe", "fomo", "fomocrowd", "nextup", "quickdip", "deeppool", "claudedip"):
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
CREATE TABLE IF NOT EXISTS off_traders(trader TEXT PRIMARY KEY, ts REAL);
CREATE INDEX IF NOT EXISTS ix_trades_pid ON trades(pid);
CREATE INDEX IF NOT EXISTS ix_trades_trader ON trades(trader, exit_ts);
"""


class Store:
    def __init__(self, conn: sqlite3.Connection):
        self.db = conn
        self.lock = threading.RLock()    # the Lab page reads in other threads than the Lab step: one connection, one at a time
        conn.row_factory = sqlite3.Row
        conn.executescript(SCHEMA)
        conn.commit()

    def q(self, sql, *a):
        with self.lock:
            return [dict(r) for r in self.db.execute(sql, a).fetchall()]

    def x(self, sql, *a):
        with self.lock:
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
        self.own = row["note"] == OWN_NOTE       # 🎯 a challenger with a filter learned from its own trades
        try:                                   # 🏁🛡 the Quality variant seeded from arena bot #11 + rug checks
            self.seeded = '"seed"' in (row["changes"] or "")
        except (KeyError, IndexError):
            self.seeded = False
        self.positions: dict[str, dict] = {}   # mint -> pos
        self.losers: set[str] = set()
        self.loss_n: dict[str, int] = {}       # losing trades per coin (the 1h Orderflow bot may re-buy)
        self.last_exit: dict[str, float] = {}
        self.n_closed = 0
        self.last_buy = 0.0


class Engine:
    def __init__(self, store: Store, rng: random.Random | None = None, mutate_every: int = MUTATE_EVERY,
                 lookup=None, log=None, seed_arena_challenger: bool = False):
        self.seed_arena = seed_arena_challenger
        self.store, self.rng = store, rng or random.Random()
        self.mutate_every = mutate_every
        self.lookup = lookup            # optional fn(mint)->candidate for held coins missing from the feed
        self.log = log or (lambda m: None)
        self.hist: dict[str, deque] = {}
        self.v: dict[int, Variant] = {}
        self.sanitized = sanitize_lab(store)
        self.rugs = RugBook()
        self.rugs.load(void_doubtful(store, time.time()))
        self.left_out = left_out(store)
        self.dead_of = None             # optional fn(mint) -> True when the desk knows the pool is drained (set by lablive)
        self.events: list[dict] = []    # 📊 Orderflow champions' buys / sells, for the Agent's "Copy buys" (mirror_lab)
        self.event_seq = 0
        self.watch = None               # ⏱ labwatch.Watch: takes notes for the signal test, never changes a buy (set by lablive)
        self.near = None                # optional fn(cands, now) that sets c["near"] for the Next Up bot (set by lablive)
        self.rugs.load(store.q("SELECT mint, exit_ts FROM trades WHERE pnl_pct <= ? AND exit_ts > ?", RUG_LOSS_PCT, time.time() - RUG_BAN_S))
        self.off = frozenset(r["trader"] for r in store.q("SELECT trader FROM off_traders"))   # bots the owner removed
        self._load()

    def set_bot(self, trader: str, on: bool) -> None:
        """The owner removes a bot (no more buys or tuning; it still sells what it holds) or brings it back. History stays."""
        if on:
            self.store.x("DELETE FROM off_traders WHERE trader=?", trader)
        else:
            self.store.x("INSERT OR IGNORE INTO off_traders(trader, ts) VALUES(?,?)", trader, time.time())
        self.off = self.off - {trader} if on else self.off | {trader}
        self.store.event(time.time(), trader, None, "BROUGHT BACK by the owner" if on else "REMOVED by the owner")

    # -- persistence
    def _load(self):
        for r in self.store.q("SELECT * FROM param_sets WHERE status IN ('active','retiring')"):
            self.v[r["pid"]] = Variant(r)
        for t in ORDER:
            if not any(x.trader == t and x.role == "champion" for x in self.v.values()):
                self._new_variant(t, default_params(t), "champion", None, {}, time.time())
        for v in self.v.values():
            for r in self.store.q("SELECT * FROM positions WHERE pid=?", v.pid):
                r["state"] = json.loads(r["state"])
                r["tokens0"] = r["state"].get("tokens0", r["tokens"])
                r["role"] = r["state"].get("role", "champion" if v.role not in ("champion", "challenger") else v.role)
                v.positions[r["mint"]] = r
            for r in self.store.q("SELECT mint,pnl,exit_ts FROM trades WHERE pid=?", v.pid):
                v.n_closed += 1
                v.last_exit[r["mint"]] = r["exit_ts"]
                if r["pnl"] < 0:
                    v.losers.add(r["mint"])
                    v.loss_n[r["mint"]] = v.loss_n.get(r["mint"], 0) + 1
        if self.seed_arena:
            self._seed_arena_challenger()

    def _seed_arena_challenger(self):
        """Once per database: put arena top-1 bot #11's entries + the Quality rug checks (holders >= 50, top 10 <= 35%, dev <= 15%,
        rug/dropped never) with scalper exits into the Quality trader. It runs on its own (see RETIRED) and is never re-seeded once tried (or rejected)."""
        p = default_params("quality")
        p.update(age_min_m=4, age_max_m=90, mc_min=5000, mc_max=60000, liq_min=6000, holders_min=50, top10_max=35,
                 buy_ratio_min=0.74, min_tx_m5=80, chg_m5_min=4, vol_m5_min=6500,
                 exit_style="scalper", tp_pct=30, sl_pct=14, max_hold_m=15)
        if pkey(p) in self._tried("quality"):
            return
        now = time.time()
        v = self._new_variant("quality", p, "challenger", self.champion("quality").pid,
                              {"seed": ["-", "arena bot #11 + rug checks"]}, now)
        v.seeded = True
        self.store.event(now, "quality", v.pid, f"CHALLENGER #{v.pid}: arena top-1 bot #11 entries + rug checks (holders>=50, top10<=35%)")
        self.log(f"[quality] seeded challenger #{v.pid}: arena bot #11 + rug checks")

    def _copy_event(self, v: Variant, kind: str, mint: str, symbol: str, now: float, reason=None, role=None, frac=None):
        """Champion trades of every Lab trader (and every trade of the 🏁🛡 Arena #1 + rug variant, as "arenarug"),
        kept in memory (last 400) for the Agent's Copy buys."""
        role = role or v.role
        if v.trader == "quality" and getattr(v, "seeded", False) and role in ("champion", "challenger"):
            trader = "arenarug"
        elif v.trader in ORDER and role == "champion":
            trader = v.trader
        else:
            return
        self.event_seq += 1
        self.events.append({"seq": self.event_seq, "kind": kind, "trader": trader, "mint": mint, "symbol": symbol,
                            "ts": now, "reason": reason, **({"frac": frac} if frac else {})})
        del self.events[:-400]

    def copy_holds(self, trader: str, mint: str) -> bool:
        """Does a bot whose trades _copy_event reports as `trader` hold this coin now?"""
        for v in list(self.v.values()):
            pos = v.positions.get(mint)
            if pos is None:
                continue
            role = pos.get("role") or v.role
            if v.trader == "quality" and getattr(v, "seeded", False) and role in ("champion", "challenger"):
                name = "arenarug"
            else:
                name = v.trader if role == "champion" else None
            if name == trader:
                return True
        return False

    def events_since(self, seq: int) -> list[dict]:
        return [e for e in list(self.events) if e["seq"] > seq]

    def _set_params(self, v: Variant, params: dict):
        v.params = dict(params)
        self.store.x("UPDATE param_sets SET params=? WHERE pid=?", pkey(params), v.pid)

    def seed_of_from_bot11(self, bot: dict | None, bot_id=None, now: float | None = None) -> list[str]:
        """Once per database and band: switch the 📊 Orderflow traders to arena Bot #11's scalper rules + BUY NOW. The
        champion gets Bot #11's flow / exit settings (the 1m band also its MC, liquidity and hold time); a challenger gets
        a small mutation of that so the tuner keeps comparing. Open positions are left alone. Without Bot #11 the scalper
        defaults are used. Every active Orderflow param set is also topped up with any missing key (older databases).
        Returns the traders seeded this call."""
        now = now or time.time()
        seeded = []
        for t in OF_BANDS:
            vs = [v for v in self.variants(t) if v.role in ("champion", "challenger", "retiring")]
            if t == "of1h" and not self.store.q("SELECT 1 FROM events WHERE trader=? AND msg LIKE ? LIMIT 1", t, OF1H_LOOSE_TAG + "%"):
                d = default_params(t)
                for v in vs:      # once: the 1h band drops Bot #11's new-coin 5m filters for its own looser ones
                    p = {k: v.params.get(k, d[k]) for k in SPECS[t]}
                    p.update({k: d[k] for k in OF1H_LOOSE})
                    if not _valid(t, p):
                        p.update(mc_min=d["mc_min"], mc_max=d["mc_max"])
                    self._set_params(v, p if v.role == "champion" else mutate(t, p, self.rng, {pkey(p)})[0])
                self.store.event(now, t, vs[0].pid if vs else None,
                                 f"{OF1H_LOOSE_TAG}: 1h volume >= {d['vol_h1_min']}, 1h trades >= {d['tx_h1_min']}, 1h move >= "
                                 f"{d['chg_h1_min']}%, buy share >= {d['buy_ratio_min']}, MC >= {d['mc_min']}, liq >= {d['liq_min']}, "
                                 f"re-buy after {d['reentry_m']} min")
                self.log("[of1h] filters on the last hour, can re-buy")
            if self.store.q("SELECT 1 FROM events WHERE trader=? AND msg LIKE ? LIMIT 1", t, OF_SEED_TAG + "%"):
                for v in vs:
                    if any(k not in v.params for k in SPECS[t]):
                        self._set_params(v, {**default_params(t), **v.params})
                continue
            p = default_params(t)
            src = bot or {}
            for k in OF_COPY_KEYS[t]:
                if src.get(k) is not None:
                    p[k] = _clip(t, k, float(src[k]))
            if not _valid(t, p):
                p.update({k: default_params(t)[k] for k in ("mc_min", "mc_max")})
            for v in vs:
                if v.role == "champion":
                    self._set_params(v, p)
                else:
                    self._set_params(v, mutate(t, p, self.rng, {pkey(p)})[0])
            who = f"Bot #11 (id {bot_id})" if bot else "scalper defaults (Bot #11 not found)"
            self.store.event(now, t, vs[0].pid if vs else None, f"{OF_SEED_TAG}: {who} rules + BUY NOW")
            self.log(f"[{t}] switched to Bot #11 rules + BUY NOW")
            seeded.append(t)
        return seeded

    def _new_variant(self, trader, params, role, parent, changes, now, marker=0, note=None):
        pid = self.store.x("INSERT INTO param_sets(trader,params,role,parent_pid,created_ts,status,changes,balance,entries,marker,note)"
                           " VALUES(?,?,?,?,?,'active',?,?,1,?,?)", trader, pkey(params), role, parent, now,
                           json.dumps(changes), START_SOL, marker, note)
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
    def _follow(self, now: float) -> None:
        for t, src in ((t, x) for t, x in FOLLOW.items() if t in ORDER):
            b, s = self.champion(t), self.champion(src).params
            want = {**b.params, **{k: s[k] for k in SPECS[src] if k not in OWN_TRAIL and k in s}}
            if want != b.params:
                self._set_params(b, want)
        for b in [b for t in (*FOLLOW, *FIXED) for b in self.variants(t, "champion")]:
            if self._worth(b) <= LOW_SOL + 1e-9:        # never tuned, so without this it would run dry and the test would stop unseen
                self.store.event(now, b.trader, b.pid, f"down to {self._worth(b):.2f} SOL: back to {START_SOL:g} SOL, same settings")
                self._set(b, balance=b.balance + START_SOL - self._worth(b))

    def tick(self, now: float, cands: dict[str, dict]):
        self._follow(now)
        self._hist(now, cands)
        for v in list(self.v.values()):
            self._exits(v, now, cands)
        if self.near and "nextup" not in self.off:
            try:
                self.near(cands, now)
            except Exception as e:  # noqa: BLE001  one bot's signal must never stop the others
                self.log(f"[nextup] {type(e).__name__}: {e}")
        for v in list(self.v.values()):
            if v.entries and (v.trader not in self.off or v.seeded):     # 🏁🛡 Arena #1 + rug outlives Quality
                self._entries(v, now, cands)
        for v in list(self.v.values()):
            if v.role in ("retired", "rejected", "reset") and not v.positions:
                self.store.x("UPDATE param_sets SET status='closed', closed_ts=? WHERE pid=? AND status!='closed'", now, v.pid)
                self.v.pop(v.pid, None)
        for t in ORDER:
            if t not in self.off and t not in LOCKED and t not in FOLLOW and t not in FIXED:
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
            c["path"] = (now, list(h))          # read by quick_dip only; a copy, because the page reads it from another thread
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
                pos["state"]["liq"] = known_liq(c, pool_left(pos))
                self.store.x("UPDATE positions SET last_seen=?,last_price=?,last_mc=?,state=? WHERE id=?",
                             now, c["price"], c["mc"], json.dumps(pos["state"]), pos["id"])
            acts = exit_actions(v.trader, v.params, pos, c, now)
            if c is None and now - (pos.get("last_seen") or pos["entry_ts"]) > STALE_CLOSE_S:
                acts = [(1.0, "stale")]
            if acts and c is None and self.dead_of and self.dead_of(mint):
                pos["state"]["liq"] = 0.0      # no usable price because the pool is empty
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
        proceeds = sale_proceeds(pos, sell_tokens, px)
        if proceeds > (pos["cost"] or SIZE_SOL) * MAX_MARK_MULT:
            return
        pos["tokens"] -= sell_tokens
        pos["realized"] += proceeds
        self._set(v, balance=v.balance + proceeds)
        if pos["tokens"] > 1e-12:
            self.store.x("UPDATE positions SET tokens=?, realized=?, state=? WHERE id=?", pos["tokens"], pos["realized"], json.dumps(pos["state"]), pos["id"])
            self.store.event(now, v.trader, v.pid, f"PARTIAL {pos['symbol']} {reason} {frac:.0%}")
            if v.trader in DEX or v.trader == "runner3":            # the Agent's Copy buys sells the same part
                self._copy_event(v, "part", pos["mint"], pos["symbol"], now, reason, pos.get("role"), sell_tokens / remaining)
            return
        pnl = pos["realized"] - pos["cost"]
        role = v.role if v.role in ("champion", "challenger") else pos.get("role", "champion")
        self.store.x("INSERT INTO trades(pid,trader,role,mint,symbol,entry_ts,exit_ts,entry_mc,exit_mc,cost,proceeds,pnl,pnl_pct,hold_s,reason,meta)"
                     " VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", v.pid, v.trader, role, pos["mint"], pos["symbol"],
                     pos["entry_ts"], now, pos["entry_mc"], mc, pos["cost"], pos["realized"], pnl, pnl / pos["cost"] * 100,
                     now - pos["entry_ts"], reason, json.dumps(
                         {**pos["state"].get("meta", {}), "exit_liq": pos["state"].get("liq"),       # read by tools/lab_check.py
                          "peak_pct": round((pos["state"].get("peak", pos["entry_mark"]) / pos["entry_mark"] - 1) * 100, 1)}))
        self.store.x("DELETE FROM positions WHERE id=?", pos["id"])
        self.rugs.close(pos, reason, pnl / pos["cost"] * 100, now, f"{v.trader} #{v.pid}")
        self._copy_event(v, "sell", pos["mint"], pos["symbol"], now, reason, pos.get("role"))
        v.positions.pop(pos["mint"], None)
        v.n_closed += 1
        v.last_exit[pos["mint"]] = now
        if pnl < 0:
            v.losers.add(pos["mint"])
            v.loss_n[pos["mint"]] = v.loss_n.get(pos["mint"], 0) + 1
        self.store.event(now, v.trader, v.pid, f"CLOSE {pos['symbol']} {reason} pnl {pnl:+.4f} SOL ({pnl / pos['cost'] * 100:+.1f}%)")
        self.log(f"[{v.trader}#{v.pid}] CLOSE {pos['symbol']} {reason} {pnl:+.4f} SOL")

    def hold_why(self, v: Variant, now: float) -> str:
        """Why a 🧬 Dex bot takes no new coin now: its day loss limit or its pause after 4 losses in a row. "" = it may buy."""
        if v.trader not in DEX:
            return ""
        day = time.mktime(time.localtime(now)[:3] + (0, 0, 0, 0, 0, -1))
        if (self.store.q("SELECT SUM(pnl) s FROM trades WHERE pid=? AND exit_ts>=?", v.pid, day)[0]["s"] or 0) <= -DEX_DAY_LOSS:
            return "day loss limit reached"
        last = self.store.q("SELECT pnl, exit_ts FROM trades WHERE pid=? ORDER BY exit_ts DESC, id DESC LIMIT 200", v.pid)
        n = next((i for i, r in enumerate(last) if r["pnl"] >= 0), len(last))
        return "paused after 4 losses in a row" if n and n % DEX_LOSSES == 0 and now - last[0]["exit_ts"] < DEX_PAUSE_S else ""

    def _entries(self, v: Variant, now, cands):
        cap = max_open(v.trader)
        if len(v.positions) >= cap or v.balance < SIZE_SOL:
            return
        ok = []
        style = v.trader in STYLE_BOTS          # few coins fit these: check their rules first, it is the cheapest test
        for m, c in cands.items():
            if style and not style_check(v.trader, v.params, c)[0]:
                continue
            if m in v.positions or self.rugs.banned(m, now):
                continue
            if v.trader == "of1h":      # trades the same coin again: own cooldown, stops after OF1H_MAX_LOSSES losses on it
                if v.loss_n.get(m, 0) >= OF1H_MAX_LOSSES or now - v.last_exit.get(m, 0) < v.params.get("reentry_m", 10) * 60:
                    continue
            elif m in v.losers or now - v.last_exit.get(m, 0) < REENTRY_COOLDOWN_S:
                continue
            if not quote_plausible(c):
                continue
            good, _ = entry_check(v.trader, v.params, c)
            if good:
                ok.append(c)
        ok.sort(key=lambda c: -entry_score(v.trader, c))
        if v.trader in DEX and ok and (now - v.last_buy < DEX[v.trader]["cooldown_s"] or self.hold_why(v, now)):
            ok = []
        if self.watch is not None:
            self.watch.note(ok, now)
        if v.trader in DEX:                # one buy, then its cooldown
            ok = ok[:1]
        for c in ok:
            if len(v.positions) >= cap or v.balance < SIZE_SOL:
                break
            v.last_buy = now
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
        if v.trader in OF_BANDS:
            meta["trigger"] = of_trigger(v.params, c)
        st = {"peak": mark, "meta": meta, "tokens0": tokens, "role": v.role, "rg": rg_seed(c, now)}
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
        self._copy_event(v, "buy", c["mint"], c["symbol"], now, meta.get("trigger"))
        self.store.event(now, v.trader, v.pid, f"OPEN {c['symbol']} mc ${c['mc']:,.0f}")
        self.log(f"[{v.trader}#{v.pid}] OPEN {c['symbol']} mc ${c['mc']:,.0f}")

    # -- bad streak reset
    def _window(self, pid, n=None):
        return list(reversed(self.store.q("SELECT pnl,hold_s,exit_ts,reason FROM trades WHERE pid=? ORDER BY exit_ts DESC, id DESC LIMIT ?",
                                          pid, n or BAD_STREAK_N)))

    def _best_set(self, trader):
        """Best-performing param set anywhere in the lab (>= BEST_MIN_TRADES trades, pnl > 0); same trader if possible."""
        rows = []
        for r in self.store.q("SELECT pid,trader,params FROM param_sets"):
            if r["trader"] != trader and (trader in STYLE_BOTS or r["trader"] in STYLE_BOTS):
                continue
            s = stats(self.store.q("SELECT pnl,hold_s,exit_ts,reason FROM trades WHERE pid=?", r["pid"]))
            if s["trades"] >= BEST_MIN_TRADES and s["pnl_sol"] > 0:
                rows.append(((r["trader"] == trader), s["win_rate"] or 0, s["pnl_sol"], r))
        if not rows:
            return None, None
        best = max(rows, key=lambda x: (x[1], x[2], x[0]))[3]
        return best["pid"], json.loads(best["params"])

    @staticmethod
    def _worth(v) -> float:
        """The bot's SOL with open trades counted at what they cost, so buying alone never looks like losing."""
        return v.balance + sum(p["cost"] - p["realized"] for p in v.positions.values())

    def _streak_reset(self, trader, now) -> bool:
        champ = self.champion(trader)
        w = self._window(champ.pid)
        low = bool(w) and self._worth(champ) <= LOW_SOL + 1e-9
        if len(w) < BAD_STREAK_N and not low:
            return False
        ws = stats(w)
        if ws["win_rate"] > BAD_STREAK_WR and not low:
            return False
        tag = (f"reset: down to {self._worth(champ):.2f} SOL (<= {LOW_SOL:g})" if low else
               f"reset: {BAD_STREAK_N} trades {ws['win_rate']:g}% WR (<= {BAD_STREAK_WR:g}% WR)")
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
        newp, changes = self._own(trader, champ)               # its own losers first; the old random step only when they show nothing
        own = bool(changes)
        if own:
            use_best = None
        else:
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
        via = " (🎯 learned from its own trades)" if own else f" (toward best #{best_pid})" if use_best else ""
        self.store.x("UPDATE param_sets SET note=? WHERE pid=?", f"new champion after {tag}{via}", v.pid)
        self.store.event(now, trader, v.pid, f"{tag}: retired champion #{champ.pid}, new champion #{v.pid}: {info}{via}")
        self.log(f"[{trader}] {tag}: retired #{champ.pid}, new champion #{v.pid}: {info}{via}")
        return True

    # -- self-tuning
    def _own(self, trader, champ) -> tuple[dict, dict]:
        rows = self.store.q("SELECT mint, pnl_pct, meta FROM trades WHERE trader=? ORDER BY exit_ts DESC LIMIT 400", trader)
        return own_filter(trader, champ.params, rows[::-1], self._tried(trader))

    def _tried(self, trader):
        return {r["params"] for r in self.store.q("SELECT params FROM param_sets WHERE trader=?", trader)}

    def _evolve(self, trader, now):
        if self._streak_reset(trader, now):
            return
        champ = self.champion(trader)
        ch = self.challenger(trader)
        if ch:
            n = ch.n_closed
            if n and self._worth(ch) <= LOW_SOL + 1e-9:
                self._reject(ch, now, f"auto-removed: down to {self._worth(ch):.2f} SOL (<= {LOW_SOL:g})")
                return
            need, life = (OWN_MIN_TRADES, OWN_MAX_LIFE_S) if ch.own else (PROMOTE_MIN_TRADES, CHALLENGER_MAX_LIFE_S)
            if n >= need:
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
            elif now - ch.created_ts > life:
                self._reject(ch, now, f"inconclusive: only {n} trades in {life // 3600}h")
            return
        if champ.n_closed - champ.marker >= self.mutate_every:
            newp, changes = self._own(trader, champ)
            own = bool(changes)
            if not own:
                newp, changes = mutate(trader, champ.params, self.rng, self._tried(trader))
            if not changes:
                self._set(champ, marker=champ.n_closed)
                return
            self._set(champ, marker=champ.n_closed)
            v = self._new_variant(trader, newp, "challenger", champ.pid, changes, now, note=OWN_NOTE if own else None)
            self.store.event(now, trader, v.pid, f"CHALLENGER #{v.pid} vs #{champ.pid}: " + ("🎯 learned from its own trades: " if own else "") + ", ".join(f"{k} {a}->{b}" for k, (a, b) in changes.items()))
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
LOW_SOL = float(os.environ.get("LAB_LOW_SOL", "0.5"))    # a bot down to this much of its 1 SOL starts again with new settings, whatever its win rate
BEST_MIN_TRADES = 5      # a param set needs this many trades to count as "best performing"
# +1: higher value = stricter entry filter, -1: lower = stricter, 0: exit setting (no strictness)
STRICT_DIR = {
    "quality": {"mc_min": 1, "mc_max": -1, "liq_min": 1, "holders_min": 1, "buy_ratio_min": 1, "top10_max": -1,
                "age_min_m": 1, "age_max_m": -1, "min_tx_m5": 1, "chg_m5_min": 1, "sl_pct": 0, "tp1_pct": 0,
                "tp1_frac": 0, "tp2_pct": 0, "max_hold_m": 0},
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
    **{t: {"mc_min": 1, "mc_max": -1, "liq_min": 1, "vol_m5_min": 1, "vol_surge_min": 1, "buyers_min": 1, "window_m": -1, "bots_min": 1, "gap_max": -1, "min_tx_m5": 1, "buy_ratio_min": 1, "chg_m5_min": 1, "chg_h1_min": 1,
           "drop_min": 1, "drop_max": -1, "rise_min_pct": 1, "mig_min_m": 1, "mig_max_m": -1, "age_min_m": 1, "holders_min": 1,
           "top10_max": -1, "dev_max": -1, "score_min": 1, "age_max_m": -1, "chg_m5_max": -1, "liq_mc_min": 1} for t in STYLE_BOTS},                      # their other params are exits (0)
    **{t: {"mc_min": 1, "mc_max": -1, "liq_min": 1, "vol_m5_min": 1, "min_tx_m5": 1, "buy_ratio_min": 1, "chg_m5_min": 1,
           "vol_h1_min": 1, "tx_h1_min": 1, "chg_h1_min": 1, "reentry_m": 1, "copy_buy": 0, "copy_max_age_s": -1, "of_max_age_s": -1, "of_exit": 0, "tp_pct": 0, "sl_pct": 0, "max_hold_m": 0} for t in ("of1m", "of15m", "of1h")},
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


