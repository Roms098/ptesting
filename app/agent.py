"""Server-side PAPER auto-trading agent. No wallets, no keys, no on-chain transactions.

One asyncio loop (in the web server process) ticks every few seconds for every user whose agent
is Started. It keeps running when the browser is closed. Entries and exits go through the same
paper engine (Store.buy / Store.sell: same fees and price-impact model as manual trades).
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import time
from datetime import datetime

from .store import Store, TradeError, price_problem
from . import entrygate as eg
from . import rugrisk, rugready, shield
from . import socials as soc
from . import guide, labpresets, labarena, snipers
from .coin import report_facts, report_pools
from .feeds import GT_REST, GT_SELL, set_gt_prio
from .journal import Journal
from . import orderflow as _of
from . import winrate as wr
from . import copycheck, copyview, labsim
from .rugfilter import RugFilter
from .smart import check_address
from .heaters import rank_heaters
from .early import early_mints
from .alerts import SRC_LABEL as ALERT_LABEL, fmt_usd
from .watchlife import PeakTracker, desk_min_mc, tradeability, recovery_signs, DEAD_VOL_USD
from .gemini import gate as gemini_gate
from .indicators import TickBook, momentum_gate, dip_gate, pullback_gate

log = logging.getLogger("agent")

TICK_S = 3
OF_SKIP_S = 20            # orderflow said no: look again in 20s (flow changes fast)
OF_MAX_PER_TICK = 2       # cap orderflow gate checks per tick so we don't burst-429 GeckoTerminal
OF_EXIT_EVERY_S = 15      # orderflow exit check per held coin (one cached GT trades call)
OF_EXIT_GRACE_S = 60      # no orderflow exit in the first minute (the entry's own bar)
SLIPPAGE = 30.0           # fallback paper tolerance for agent fills; presets set "slippage" (buys) and "exit_slippage" (sells)
PRICE_FRESH_S = 15        # skip tokens without a price at least this fresh
SCAN_LOG_EVERY_S = 60

# Presets: Calm, Balanced, Aggressive, plus two modelled on arena bots (Hall of Fame, Quiet Librarian). (sizes in SOL, percentages, minutes, seconds).
# Rug filter and AI gate are not part of a preset (see COMMON).
_SAFE = {"budget_sol": 1.0, "day_loss_pct": 20, "pause_losses": 4}
DEFAULT_PRESET = "balanced"
PRESETS = {
    # Calm: just-migrated tokens only, small size, few positions, tight stops, strict filters. Fewer trades, lower variance.
    "calm": {"sources": ["migrated"], "size": 0.1, "max_open": 3, "tp1": 15, "tp1_sell": 100, "tp2": 20,
             "sl": 8, "trail": 0, "max_hold_min": 30, "min_score": 68, "cooldown_s": 30,
             "mc_min": 75000, "mc_max": 2500000, "liq_min": 25000, "min_holders": 250, "min_vol_m5": 5000,
             "min_buy_ratio": 55, "chg_m5_min": 0, "chg_m5_max": 30, "min_age_s": 120, "max_age_min": 600,
             "confirm_s": 60, "max_run_pct": 12, "max_drop_pct": 5,
             "max_top10": 25, "max_dev": 4, "max_snipers": 8, "max_insiders": 10, "max_bundlers": 12,
             "require_socials": True, "watch_max": 5, "slippage": 3.0, "exit_slippage": 6.0, **_SAFE},
    # Balanced: final stretch + migrated, middle-of-the-road size, stops and filters. (Loosened Dec 9 after 0 entries in 10+ min:
    # score 62->58, liq 15K->10K, holders 80->50, 5m vol 2.5K->1.5K, watch 45s->30s, max run 20->30%, socials no longer required;
    # on top of that the USD limits now scale with the SOL price, see usd_scale.)
    # Dec 9 (fix 5): TP/SL now trigger on NET PnL (after the 1% fees, price impact and priority fee), so TP1 +15% nets
    # +15% (it used to net ~+11% or less), TP2 30% net, stop -10% net (a -8% gross stop was ~-11% net).
    "balanced": {"sources": ["stretch", "migrated"], "size": 0.25, "max_open": 4, "tp1": 15, "tp1_sell": 100,
                 "tp2": 30, "sl": 10, "trail": 0, "max_hold_min": 20, "min_score": 58, "cooldown_s": 15,
                 "mc_min": 30000, "mc_max": 3000000, "liq_min": 10000, "min_holders": 50, "min_vol_m5": 1500,
                 "min_buy_ratio": 52, "chg_m5_min": -5, "chg_m5_max": 80, "min_age_s": 30, "max_age_min": 360,
                 "confirm_s": 30, "max_run_pct": 30, "max_drop_pct": 8,
                 "max_top10": 32, "max_dev": 6, "max_snipers": 12, "max_insiders": 14, "max_bundlers": 18,
                 "require_socials": False, "watch_max": 8, "slippage": 5.0, "exit_slippage": 10.0, **_SAFE},
    # Aggressive: more sources, bigger size, looser filters, wider stops. Higher variance; budget and day-loss limits still apply.
    "aggressive": {"sources": ["new", "stretch", "momentum"], "size": 0.15, "max_open": 6, "tp1": 50,
                   "tp1_sell": 40, "tp2": 200, "sl": 30, "trail": 25, "max_hold_min": 15, "min_score": 55,
                   "cooldown_s": 5, "mc_min": 5000, "mc_max": 500000, "liq_min": 8000, "min_holders": 30,
                   "min_vol_m5": 1500, "min_buy_ratio": 52, "chg_m5_min": -10, "chg_m5_max": 150, "min_age_s": 10,
                   "confirm_s": 30, "max_run_pct": 40, "max_drop_pct": 15,
                   "max_age_min": 120, "max_top10": 40, "max_dev": 10, "max_snipers": 18, "max_insiders": 20,
                   "max_bundlers": 24, "require_socials": False, "watch_max": 12, "slippage": 10.0, "exit_slippage": 20.0, **_SAFE,
                   "take_profit_usd": 4.5, "reentry": True, "reentry_cooldown_s": 30},
}
PRESETS["alert"] = {
    # Alert: no scan sources of its own. Buys the moment a 💎 Early / 🔥 Heaters / 🧠 Smart alert fires (within alert_window_s),
    # small size, wide stop (new coins are volatile), TP ladder 2x (sell half) then 3x (rest), trailing stop after TP1.
    "sources": [], "alert_mode": True, "alert_sources": ["early", "heaters", "smart"], "alert_min_score": 60, "alert_window_s": 60,
    "size": 0.1, "max_open": 4, "tp1": 100, "tp1_sell": 50, "tp2": 200, "sl": 30, "trail": 25, "max_hold_min": 60,
    "min_score": 0, "cooldown_s": 5, "mc_min": 0, "mc_max": 150000, "liq_min": 4000, "min_holders": 0, "min_vol_m5": 0,
    "min_buy_ratio": 0, "chg_m5_min": -100, "chg_m5_max": 1000, "min_age_s": 0, "max_age_min": 0, "confirm_s": 0,
    "max_run_pct": 100, "max_drop_pct": 30, "max_top10": 60, "max_dev": 15, "max_snipers": 30, "max_insiders": 30,
    "max_bundlers": 30, "require_socials": False, "watch_max": 0, "slippage": 10.0, "exit_slippage": 20.0, **_SAFE,
}
PRESETS["scalper"] = {
    # 🧪 Scalper (lab): ONLY the desk-lab Scalper's own logic, synced to lab champion #5 (parent #3; changes vs #3:
    # mc_min $6K -> $8K, mc_max $60K -> $70K; nothing else differs in the report).
    # Lab entry filters: age 1-30m, MC $8-70K, liquidity >= $4K when known, 5m vol >= $2K, >= 20 trades in 5m,
    # buy ratio >= 62%, 5m change >= +8%, dev <= 15%, not rugged/dropped by an alert, not turning down (needs a ~60s
    # price history the desk does not keep; not reproduced).
    # Lab exits on the GROSS price move from the entry price: TP +30% (sell all), SL -15%, max hold 10m.
    # Every desk extra is off for this preset: flat exit, TP-again + breakeven stop, scale-in, entry verification gate
    # (45s window, 2-source fresh price, no-chase), watch confirmation, 5m change cap, top10/sniper/insider/bundler caps,
    # the mint/freeze/RugCheck rug filter (lab has no equivalent; its guard is liquidity >= $4K), 50% liquidity-drop skip.
    "sources": ["new", "stretch", "momentum", "heaters"], "size": 0.1, "max_open": 3, "tp1": 30, "tp1_sell": 100,
    "tp2": 30, "sl": 15, "trail": 0, "max_hold_min": 10, "min_score": 0, "cooldown_s": 10,
    "mc_min": 8000, "mc_max": 70000, "liq_min": 4000, "min_holders": 0, "min_vol_m5": 2000, "min_txns_m5": 20,
    "min_buy_ratio": 62, "chg_m5_min": 8, "chg_m5_max": 1e6, "min_age_s": 60, "max_age_min": 30, "confirm_s": 0,
    "max_run_pct": 0, "max_drop_pct": 0, "max_top10": 100, "max_dev": 15, "max_snipers": 100, "max_insiders": 100,
    "max_bundlers": 100, "require_socials": False, "require_more_buys": True, "watch_max": 8, "slippage": 10.0,
    "exit_slippage": 20.0, "usd_scale": False, "tp_again": False, "flat_exit": False, "scale_in": False,
    "be_arm_pct": 0, "verify_entry": False, "rug_filter": False, "exit_gross": True, "liq_drop_skip": False,
    # pure lab: no early rug auto-sell, no rug-ready exits, no no-socials rule
    "rug_autosell": False, "rug_ready": False, "no_socials_mode": "off", **_SAFE,
}
PRESETS["quality"] = {
    # 🧪 Quality (lab): the desk-lab Quality champion #6 exactly (scalper-style exits + Quality's tightened entries).
    # Lab #6 entries: age 10-60m (unknown age fails), MC $10-80K, liquidity >= $10K (unknown fails), holders >= 50 and
    # top10 <= 35% when known (unknown passes), buy ratio 60-85% (unknown fails), >= 15 trades in 5m, 5m change 0..60%,
    # dev <= 15%, not rugged/dropped by an alert. No 5m-volume minimum, no score gate.
    # Lab exits (exit_style "scalper") on the GROSS price move: TP +30% (sell all), SL -15%, max hold 10m.
    # Pure lab: desk extras off (flat exit, TP-again + breakeven stop, scale-in, entry verification gate, watch
    # confirmation, run/drop caps, sniper/insider/bundler caps, mint/freeze/RugCheck rug filter, early rug auto-sell,
    # rug-ready exits, no-socials rule, 50% liquidity-drop skip, USD scaling). The lab's only "rug" guard is the alert
    # tracker's rug/dropped flag; the rug badge is still shown on every coin, it just doesn't block this preset.
    "sources": ["new", "stretch", "momentum", "heaters"], "size": 0.1, "max_open": 4, "tp1": 30, "tp1_sell": 100,
    "tp2": 30, "sl": 15, "trail": 0, "max_hold_min": 10, "min_score": 0, "cooldown_s": 10,
    "mc_min": 10000, "mc_max": 80000, "liq_min": 10000, "min_holders": 50, "min_vol_m5": 0, "min_txns_m5": 15,
    "min_buy_ratio": 60, "max_buy_ratio": 85, "chg_m5_min": 0, "chg_m5_max": 60, "min_age_s": 600, "max_age_min": 60,
    "confirm_s": 0, "max_run_pct": 0, "max_drop_pct": 0, "max_top10": 35, "max_dev": 15, "max_snipers": 100,
    "max_insiders": 100, "max_bundlers": 100, "require_socials": False, "require_more_buys": True, "watch_max": 8,
    "slippage": 10.0, "exit_slippage": 20.0, "usd_scale": False, "tp_again": False, "flat_exit": False, "scale_in": False,
    "be_arm_pct": 0, "verify_entry": False, "rug_filter": False, "exit_gross": True, "liq_drop_skip": False,
    "rug_autosell": False, "rug_ready": False, "no_socials_mode": "off", "lab_unknown_fails": True, **_SAFE,
}
PRESETS["arena1"] = {
    # 🏁 Arena #1 (lab): the Lab scalper arena's top bot (#11, 511 trades, 79% win, +5.7 SOL on 1 SOL, Dec 19) on the pure-lab
    # scalper base. Entries: age 4-90m, MC $5-60K, liquidity >= $6K, 5m vol >= $6.5K, >= 80 trades in 5m, buy ratio >= 74%,
    # 5m change >= +4%. Exits on the GROSS move: TP +30% (sell all), SL -14%, max hold 15m.
    **PRESETS["scalper"],
    "min_age_s": 240, "max_age_min": 90, "mc_min": 5000, "mc_max": 60000, "liq_min": 6000, "min_vol_m5": 6500,
    "min_txns_m5": 80, "min_buy_ratio": 74, "chg_m5_min": 4, "tp1": 30, "tp2": 30, "sl": 14, "max_hold_min": 15,
}
PRESETS["arena1rug"] = {
    # 🏁🛡 Arena #1 + rug filter: the Arena #1 entries/exits with the desk's rug checks turned on (mint/freeze/RugCheck, holders,
    # top-10, dev, entry verification, auto-sell on a rug). Fewer trades than Arena #1 and not what the arena measured.
    **PRESETS["arena1"], "rug_filter": True, "verify_entry": True, "rug_autosell": True, "liq_drop_skip": True,
    "min_holders": 50, "max_top10": 35, "max_dev": 10, "max_snipers": 20, "max_insiders": 20, "max_bundlers": 25,
}
PRESETS["orderflow"] = {
    # 📊 Orderflow: the usual scan + safety filters pick liquid, active pools (migrated/trending first, plus momentum,
    # heaters, new, stretch), then the footprint of real swaps (PumpPortal live tape + GeckoTerminal pool trades, 1m
    # bars) has to show aggressive buying (delta >= +8% of volume, 2+ buy imbalances) or buy absorption, with price not
    # under the POC. Exits: aggressive selling imbalances, delta flipping negative for 2 bars, or a break 3% under POC
    # support with negative delta, on top of SL -12% / TP +25% net and a 15m max hold. Thin tape (< 8 swaps in 3 bars)
    # = skip; it never forces an exit.
    "sources": ["migrated", "trending", "momentum", "heaters", "new", "stretch"], "size": 0.1, "max_open": 3,
    "tp1": 25, "tp1_sell": 100, "tp2": 25, "sl": 12, "trail": 0, "max_hold_min": 15, "min_score": 50, "cooldown_s": 10,
    "mc_min": 8000, "mc_max": 2000000, "liq_min": 8000, "min_holders": 30, "min_vol_m5": 1500, "min_txns_m5": 15,
    "min_buy_ratio": 50, "chg_m5_min": -10, "chg_m5_max": 80, "min_age_s": 60, "max_age_min": 1440, "confirm_s": 0,
    "max_run_pct": 40, "max_drop_pct": 15, "max_top10": 40, "max_dev": 10, "max_snipers": 18, "max_insiders": 20,
    "max_bundlers": 24, "require_socials": False, "watch_max": 8, "slippage": 10.0, "exit_slippage": 20.0,
    "tp_again": False, "flat_exit": False, "scale_in": False,
    "of_gate": True, "of_exit": True, "of_exhaust": True, "of_tf": "auto", **_SAFE,
}
PRESETS["gmgn"] = {
    # 📘 GMGN Guide: the owner's "24/7 Solana memecoin sniper" article, filters checked in order by guide.py (guide_on). Only the
    # article's exits (on the price move) plus the desk's rug exits; its guard rails and entry checks stay on. Paper only.
    "guide_on": True, "sources": ["trending"], "size": 0.1, "max_open": 5, "tp1": 60, "tp1_sell": 100, "tp2": 60, "sl": 25,
    "bleed_pct": 15, "bleed_min": 5, "copy_sell": True, "exit_gross": True, "trail": 0, "max_hold_min": 0, "min_score": 0,
    "cooldown_s": 5, "mc_min": 0, "mc_max": 0, "liq_min": 0, "min_holders": 50, "min_vol_m5": 0, "min_txns_m5": 0,
    "min_buy_ratio": 0, "chg_m5_min": -100, "chg_m5_max": 1e6, "min_age_s": 0, "max_age_min": 1440, "confirm_s": 0,
    "max_run_pct": 0, "max_drop_pct": 0, "max_top10": 25, "max_dev": 100, "max_snipers": 20, "max_insiders": 100,
    "max_bundlers": 30, "require_socials": False, "require_more_buys": False, "watch_max": 12, "slippage": 10.0,
    "exit_slippage": 20.0, "be_arm_pct": 0, "tp_again": False, "flat_exit": False, "rug_ready": False, "scale_in": False,
    "no_socials_mode": "off", **_SAFE,
}
PRESETS["copy"] = {
    # 🪞 Copy Trade (paper): copies tracked smart wallets only. Buys a coin as soon as >= copy_min_wallets tracked wallets
    # bought it within the last copy_max_age_s seconds (uses smart_n / smart_last_ts, so ONE tracked wallet is enough by
    # default; the multi-wallet "smart" flag / min_wallets setting is not required). With copy_sell on, the paper position
    # is sold when a tracked wallet sells that coin AFTER our entry. No socials / 5m-txn / watch requirements (a fresh copy
    # should not wait), but the rug filter, liquidity / MC limits, safety caps, SL / TP / trail and day-loss limits stay on.
    "sources": ["smart"], "smart_only": True, "copy_mode": True, "copy_sell": True,
    "copy_min_wallets": 1, "copy_max_age_s": 180,
    "size": 0.1, "max_open": 3, "tp1": 30, "tp1_sell": 100, "tp2": 60, "sl": 15, "trail": 12, "max_hold_min": 60,
    "min_score": 0, "cooldown_s": 5, "mc_min": 5000, "mc_max": 5000000, "liq_min": 5000, "min_holders": 0,
    "min_vol_m5": 0, "min_txns_m5": 0, "min_buy_ratio": 0, "chg_m5_min": -100, "chg_m5_max": 1000, "min_age_s": 0,
    "max_age_min": 0, "confirm_s": 0, "max_run_pct": 0, "max_drop_pct": 0, "max_top10": 45, "max_dev": 10,
    "max_snipers": 25, "max_insiders": 25, "max_bundlers": 30, "require_socials": False, "require_more_buys": False,
    "watch_max": 8, "slippage": 10.0, "exit_slippage": 20.0, "rug_filter": True, "alert_mode": False,
    "flat_exit": False, "scale_in": False, "no_socials_mode": "off", **_SAFE,
}
# Position-management defaults per preset (Romz, Dec 9): scale-in only on Alert; sell-if-flat off on Calm; TP-again on all.
PRESETS["copylab"] = {
    # 🪞 Copy Lab: only what the Lab bots with "Copy buys" on do. Buys when the bot buys, sells when the bot sells, and nothing
    # else: no filters, rug checks, guards, chat votes, skills check, stop loss or loss pauses (mirror_only). The exits below are
    # only for a coin the owner buys another way (🔔 BUY NOW).
    "mirror_only": True, "sources": ["trending"], "size": 0.1, "max_open": 10, "tp1": 30, "tp1_sell": 100, "tp2": 30, "sl": 15,
    "trail": 0, "max_hold_min": 60, "min_score": 0, "cooldown_s": 0, "mc_min": 0, "mc_max": 0, "liq_min": 0, "min_holders": 0,
    "min_vol_m5": 0, "min_buy_ratio": 0, "chg_m5_min": -100, "chg_m5_max": 1e6, "min_age_s": 0, "max_age_min": 0, "confirm_s": 0,
    "max_run_pct": 0, "max_drop_pct": 0, "max_top10": 100, "max_dev": 100, "max_snipers": 100, "max_insiders": 100,
    "max_bundlers": 100, "require_socials": False, "watch_max": 0, "slippage": 10.0, "exit_slippage": 20.0, "tp_again": False,
    "flat_exit": False, "scale_in": False, "no_socials_mode": "off", **_SAFE,
}
PRESETS["calm"]["flat_exit"] = False
PRESETS["alert"]["scale_in"] = True
# no_socials_mode (coin has no X, no website, no Telegram): skip | cautious (half size, tighter stop, free ride at +25%) | off
for _n, _m in (("calm", "skip"), ("balanced", "skip"), ("aggressive", "cautious"), ("alert", "cautious"), ("scalper", "off"), ("quality", "off"), ("arena1", "off"), ("arena1rug", "off"), ("orderflow", "cautious")):
    PRESETS[_n]["no_socials_mode"] = _m
PRESET_LABELS = {"calm": "Calm", "balanced": "Balanced", "aggressive": "Aggressive", "alert": "⚡ Alert", "scalper": "🧪 Scalper (lab)",
                 "quality": "🧪 Quality (lab)", "arena1": "🏁 Arena #1 (lab)", "arena1rug": "🏁🛡 Arena #1 + rug", "orderflow": "📊 Orderflow",
                 "copy": "🪞 Copy Trade", "gmgn": "📘 GMGN Guide", "copylab": "🪞 Copy Lab"}
CAUTIOUS_SIZE_X = float(os.environ.get("NOSOC_SIZE_X", 0.5))
CAUTIOUS_SL_MAX = float(os.environ.get("NOSOC_SL_MAX", 10))
CAUTIOUS_SL_FRAC = float(os.environ.get("NOSOC_SL_FRAC", 2 / 3))
CAUTIOUS_FREE_PCT = float(os.environ.get("NOSOC_FREE_PCT", 25))
# Exit rules a position keeps from the moment it was opened (stored on agent_pos.snap): a preset switch never changes them.
COPY_WALLETS_MAX = 10      # most wallets the owner can pick for Copy Trade
SNAP_KEYS = ("preset", "tp1", "tp1_sell", "tp2", "sl", "trail", "max_hold_min", "take_profit_usd", "tp_again", "tp_again_step_pct",
             "tp_again_sell_pct", "flat_exit", "flat_min", "flat_band_pct", "be_arm_pct", "be_floor_pct", "exit_gross", "rug_autosell",
             "rug_ready", "free_ride_pct", "scale_in", "scale_in_gain_pct", "scale_in_max", "exit_slippage",
             "of_exit", "of_exhaust", "of_tf", "of_bars", "of_min_trades", "of_exit_sell_imb", "of_exit_delta_pct", "of_exit_flip_bars", "of_poc_break_pct",
             "copy_sell", "copy_wallets", "tp_ladder", "ladder_lock", "hold_strong", "hold_min_net", "hold_trail_pct", "hold_max_h", "hold_keep_pct",
             "bleed_pct", "bleed_min")
ALERT_SRCS = ("early", "heaters", "smart")
ALERT_SCAN_S = 5           # how often the agent asks the alert tracker to look for new signals while Trade on alerts is on
# Alert candidates skip the preset's entry-quality filters (age, holders, volume, buy ratio, score...): the alert already
# says "now". They still obey the preset's Max MC, Min liquidity, safety caps (top10, dev, snipers...), and the rug filter.
ALERT_RELAX = {"max_pump_m5": 0, "liq_floor": 0,   # ⚡ alerts keep their deliberately loose entry (owner choice)
               "mc_min": 0, "min_holders": 0, "min_vol_m5": 0, "min_buy_ratio": 0, "chg_m5_min": -100, "chg_m5_max": 1e9,
               "min_age_s": 0, "max_age_min": 0, "min_score": 0, "min_txns_m5": 0, "require_more_buys": False,
               "require_socials": False, "chg_h1_min": -100, "smart_only": False}
COMMON = {# 📘 guide.py's ordered filters, and "sell if down bleed_pct within bleed_min minutes of the buy" (0 = off)
          "guide_on": False, "bleed_pct": 0, "bleed_min": 5,
          "max_pump_m5": 100, "liq_floor": 10000, "slow_rug_drop": 0,   # slow rug off by default (owner choice); 8 = on   # guard rails (0 = off), from the lab record
          "rug_autosell": True, "rug_ready": True, "no_socials_mode": "off", "free_ride_pct": rugready.FREE_PCT,
          "require_more_buys": True, "min_txns_m5": 8, "take_profit_usd": 0, "prompt": "", "ask_before": False, "rug_filter": True, "ai_gate": False, "ai_note": "", "reentry": False, "reentry_cooldown_s": 120, "smart_only": False, "usd_scale": True,
          # Trade on alerts: buy right when a selected alert source fires (see alert_candidates).
          "alert_mode": False, "alert_sources": ["early", "heaters", "smart"], "alert_min_score": 60, "alert_window_s": 60,
          # A 1h price-change floor (-100 = off; unknown 1h change fails when the floor is on).
          "chg_h1_min": -100,
          # Optional momentum gate (off): EMA fast>slow + price over slow EMA, and an RSI "do not chase" veto, on 15s candles.
          "ind_gate": False, "ind_candle_s": 15, "ind_ema_fast": 5, "ind_ema_slow": 13, "ind_rsi_len": 7, "ind_rsi_max": 80,
          # Gate mode: "trend" (EMA cross), "dip" (confirmed bounce after a deep dip) or "pullback" (small pullback in an uptrend).
          "ind_mode": "trend", "pb_min_pct": 3, "pb_max_pct": 7, "pb_bounce_pct": 1.5, "pb_hold_s": 30, "dip_drop_pct": 8, "dip_bounce_pct": 3, "dip_bounce_s": 60, "dip_window_min": 5,
          # Position management (paper). Defaults approved by Romz Dec 9: add-on-strength only on the Alert preset,
          # take-profit-again + breakeven stop after TP on all presets, sell-if-flat on Balanced/Aggressive/Alert.
          "scale_in": False, "scale_in_gain_pct": 30, "scale_in_max": 2,
          "tp_again": True, "tp_again_step_pct": 50, "tp_again_sell_pct": 33.3,
          "flat_exit": True, "flat_min": 3, "flat_band_pct": 3,
          # Net exits (fix 5): once a position is up be_arm_pct NET the stop moves to breakeven (sells if net falls back to
          # be_floor_pct). 0 = only after a TP. Loss-streak pause (fix 4) auto-resumes after pause_resume_min (0 = manual).
          "be_arm_pct": 5, "be_floor_pct": 0.5, "pause_resume_min": 30,
          # Entry verification gate (entrygate.py): every buy needs a 2-source fresh price, a confirmation window
          # and must not be a chase (5m change cap, price vs 15m low).
          "verify_entry": True, "entry_confirm_s": eg.ENTRY_CONFIRM_S, "chase_m5_max": 80, "chase_low_x": 2.0,
          # Per-preset overrides (🧪 Scalper (lab) turns both off): exits on the gross price move like the lab, and the
          # "liquidity dropped > 50% since last look" buy skip.
          "exit_gross": False, "liq_drop_skip": True,
          # Lab-exact unknown handling (🧪 Quality (lab)): unknown age / liquidity / 5m buy data fail, like lab/traders.py.
          # max_buy_ratio: buy ratio cap (100 = off); the lab's "buy share too one-sided" cap.
          "lab_unknown_fails": False, "max_buy_ratio": 100,
          # 📊 Orderflow gate/exit (orderflow.py), off unless the preset turns them on: footprint of real pool swaps.
          **_of.OF_DEFAULTS,
          # 🪞 Copy Trade: copy_mode = buy coins tracked smart wallets bought recently (smart_n >= copy_min_wallets within
          # copy_max_age_s); copy_sell = paper-sell when a tracked wallet sells the coin after our entry.
          "copy_mode": False, "copy_sell": False, "copy_min_wallets": 1, "copy_max_age_s": 180,
          # copy_wallets: copy ONLY these tracked wallets (GMGN-style "copy this wallet"); empty = every tracked wallet
          "copy_wallets": [],
          # 🪞 Mirror arena bot #11: buy/sell the same coins as the Lab arena's pinned bot (paper; replaces the Agent's own entries)
          "mirror_only": False,                     # 🪞 Copy Lab preset: copy the Lab bots exactly, every other rule is ignored
          "mirror_arena": False, "mirror_slot": 11,   # which pinned arena seat to copy (11, or one of the top-5 pins)
          "mirror_slots": [],                       # copy SEVERAL top-5 seats at once (max 5); empty = just mirror_slot
          "mirror_lab": [],                         # 📊 copy the Lab Orderflow bots' champions too: "of1m", "of15m", "of1h"
          # Post-buy rug guard for COPIED positions (most copied coins rug): every tick a copied position is sold all at once
          # when liquidity falls pg_liq_drop_pct from its high since the buy, when liquidity vanishes, or when price dumps
          # pg_dump_pct inside PG_DUMP_S. It never blocks a buy. Paper only.
          "post_guard": True, "pg_liq_drop_pct": 25, "pg_dump_pct": 25,
          # Ride winners, sell on an EARLY warning: once a copied position is up pg_profit_pct NET the guard gets tighter
          # (liquidity down pg_liq_drop_profit_pct, price down pg_dump_profit_pct) and, with pg_warn, also acts on the
          # rug early-warning signs (dev/top holder selling, sell wave, authority back, rug badge) so profit is locked first.
          "pg_profit_pct": 10, "pg_liq_drop_profit_pct": 10, "pg_dump_profit_pct": 12, "pg_warn": True,
          # Copy-buy gate: before paper-copying a bot buy, skip ONLY the worst coins (rug level, mint/freeze authority,
          # RugCheck is not a reason here). Top-10 concentration and softer risk levels still copy, so trading stays frequent.
          "mirror_gate": True,
          # Copy buys the rug badge rates "risky" are still copied, at this fraction of the size (1 = off).
          "mirror_risky_x": 0.5,
          # 🔎 Investigate a coin before copying it (copycheck.py): clean = full size, careful = mirror_risky_x size, bad = skipped.
          "copy_check": True,
          # Careful copies, and copies losing their buyers, take the whole cost back at the first take profit.
          "copy_smart_tp": True, "copy_manage": True,   # after a copy buy the Agent itself sells, holds longer or buys more
          # Copy buys are split: this many times Max positions, each this many times smaller (same total; 1 = off).
          "copy_split": 2,
          # A coin we sold as a rug (write-off, rug guard, rug early exit) is not copied again for this many hours (0 = off).
          # Scalper bots often re-buy the same dying coin; copying that buy again loses twice.
          "mirror_rug_ban_h": 24,
          # 🕶 Shadow live: quote the same trade as a real Jupiter swap and log the gap (sends nothing, needs no wallet)
          "shadow_live": False,
          # 🪜 Take-profit ladder (winrate.py): up to 6 "gain%:sell%" steps, each sells that share of the ORIGINAL bag.
          # Empty = the TP1/TP2/Take-profit-again rules above. ladder_lock: after step 2+ the rest sells if profit falls
          # back to the step before (the stop climbs behind the price).
          "tp_ladder": [], "ladder_lock": True,
          # 🛡 Rug guard on EVERY position (not only copies): the liquidity-drop and vanished-liquidity rules of post_guard
          # (price dumps stay with the stop loss, trail and rug_autosell).
          "guard_all": False,         # owner asked 2026-12-22: off by default (switched off once on old desks, see _migrate)
          # Entry filter: liquidity must be at least this % of market cap (thin pools rug and slip). 0 = off.
          "min_liq_mc_pct": 0,
          # 🚀 Hold strong coins: a held coin up hold_min_net % with a clean rug badge and 4+ demand signs (trending,
          # socials, buyers ahead, volume rising, uptrend, deep liquidity, many holders, near its high) skips the
          # max-hold / flat / stale / fade exits and trails hold_trail_pct % off the peak, for at most hold_max_h hours.
          "hold_strong": False, "hold_min_net": 30, "hold_trail_pct": 35, "hold_max_h": 24, "hold_keep_pct": 25,
          "chat_watch": True,     # 💬 a BUY vote in the chat starts a 🔔 BUY NOW watch on that coin
          "chat_manage": True,    # 💬 the chat votes on held coins: EXIT twice in a row sells, BUY MORE adds once
          "skill_check": False}   # 🧠 Agent Skills check before every buy (skillgate.py): can only say no; a group sell by tracked wallets counts as one EXIT
# Win-rate shield settings the owner picks once: a preset switch keeps them (like the budget).
KEEP_ON_PRESET = ("tp_ladder", "ladder_lock", "guard_all", "min_liq_mc_pct", "hold_strong", "hold_min_net", "hold_trail_pct", "hold_max_h", "hold_keep_pct",
                  "chat_watch", "chat_manage", "skill_check")
# Copy buys settings: kept when the owner picks a preset. A Lab "Copy to Agent" / Auto-sync still replaces everything.
COPY_KEYS = ("mirror_arena", "mirror_slot", "mirror_slots", "mirror_lab", "mirror_gate", "mirror_risky_x", "mirror_rug_ban_h",
             "copy_check", "copy_smart_tp", "copy_split", "copy_manage")
# 🪞 copy_manage: a copied coin with a clean rug badge and 4+ demand signs is kept when its bot sells, or bought once more.
COPY_HOLD_NET = 10.0       # net % needed to keep it; half of this and 2 signs are enough to go on keeping it
COPY_HOLD_TRAIL = 20.0     # sell a kept coin this % under its high
COPY_ADD_GAIN = 15.0       # buy more only this % above the last buy, at a new high
COPY_ADD_TOP = 40.0        # and not after a bigger run than this: that is chasing
COPY_ADD_MAX = 1
INT_KEYS = {"copy_split", "mirror_slot", "mirror_rug_ban_h", "copy_min_wallets", "copy_max_age_s", "of_bars", "of_min_trades", "of_min_buy_imb", "of_exit_sell_imb", "of_exit_flip_bars", "pb_hold_s", "dip_bounce_s", "dip_window_min", "ind_candle_s", "ind_ema_fast", "ind_ema_slow", "ind_rsi_len", "min_txns_m5", "confirm_s", "max_open", "max_hold_min", "cooldown_s", "min_score", "min_holders", "min_age_s", "max_age_min", "pause_losses", "pause_resume_min", "reentry_cooldown_s", "watch_max", "alert_window_s", "alert_min_score"}
NUM_KEYS = {"copy_split": (1, 4), "mirror_slot": (1, 16), "copy_min_wallets": (1, 20), "copy_max_age_s": (15, 86400), "of_bars": (1, 10), "of_min_trades": (1, 1000), "of_min_delta_pct": (0, 100), "of_min_buy_imb": (0, 50), "of_exit_sell_imb": (1, 50), "of_exit_delta_pct": (0, 100), "of_exit_flip_bars": (1, 5), "of_poc_break_pct": (0, 50),
            "alert_min_score": (0, 100), "alert_window_s": (10, 600), "pb_min_pct": (0.5, 50), "pb_max_pct": (1, 90), "pb_bounce_pct": (0.3, 50), "pb_hold_s": (10, 600), "dip_drop_pct": (1, 90), "dip_bounce_pct": (0.5, 100), "dip_bounce_s": (10, 900), "dip_window_min": (1, 30),
            "ind_candle_s": (5, 300), "ind_ema_fast": (2, 50), "ind_ema_slow": (3, 100), "ind_rsi_len": (3, 50), "ind_rsi_max": (50, 100),
            "size": (0.001, 100), "max_open": (1, 50), "tp1": (1, 10000), "tp1_sell": (0, 100), "tp2": (1, 10000),
            "sl": (1, 99), "trail": (0, 99), "max_hold_min": (0, 10080), "min_score": (0, 100),
            "cooldown_s": (0, 3600), "mc_min": (0, 1e12), "mc_max": (0, 1e12), "liq_min": (0, 1e12),
            "min_holders": (0, 1e9), "min_vol_m5": (0, 1e12), "min_buy_ratio": (0, 100),
            "chg_h1_min": (-100, 1e6), "chg_m5_min": (-100, 1e6), "chg_m5_max": (-100, 1e6), "max_pump_m5": (0, 1e6), "liq_floor": (0, 1e7), "slow_rug_drop": (0, 100), "min_age_s": (0, 1e7), "max_age_min": (0, 10080),
            "max_top10": (0, 100), "max_dev": (0, 100), "max_snipers": (0, 100), "max_insiders": (0, 100),
            "max_bundlers": (0, 100), "take_profit_usd": (0, 1e6), "min_txns_m5": (0, 100000), "confirm_s": (0, 600), "max_run_pct": (0, 1000), "max_drop_pct": (0, 99), "budget_sol": (0.01, 1000), "slippage": (0.1, 100), "exit_slippage": (0.1, 100), "watch_max": (0, 30), "day_loss_pct": (1, 100), "scale_in_gain_pct": (5, 1000), "free_ride_pct": (1, 1000), "scale_in_max": (0, 5), "tp_again_step_pct": (10, 1000), "tp_again_sell_pct": (5, 90), "flat_min": (1, 240), "flat_band_pct": (0.5, 20), "pause_losses": (0, 100), "reentry_cooldown_s": (0, 86400),
            "be_arm_pct": (0, 1000), "entry_confirm_s": (0, 600), "chase_m5_max": (0, 100000), "chase_low_x": (0, 100), "be_floor_pct": (-20, 20), "pause_resume_min": (0, 1440), "max_buy_ratio": (0, 100),
            "mirror_risky_x": (0.1, 1), "mirror_rug_ban_h": (0, 168), "pg_liq_drop_pct": (5, 99), "pg_dump_pct": (5, 99),
            "pg_profit_pct": (0, 1000), "pg_liq_drop_profit_pct": (3, 99), "pg_dump_profit_pct": (3, 99),
            "bleed_pct": (0, 99), "bleed_min": (1, 1440), "min_liq_mc_pct": (0, 100), "hold_min_net": (5, 10000), "hold_trail_pct": (5, 90), "hold_max_h": (1, 168), "hold_keep_pct": (5, 90)}


# Scan sources shown as chips. "momentum" = big buys (whale) + 5m volume breakouts, which overlapped almost completely.
ACTIVE_SOURCES = ("new", "stretch", "migrated", "smart", "trending", "momentum", "heaters", "liquidity", "social", "early")
# Removed sources (they almost never produced a candidate that passed): saved configs are migrated, not rejected.
# liquidity / social are back as sources (Dec 10): the lab feed reads those /api/pulse lists, so the lab presets scan them.
SOURCE_MIGRATE = {"whale": "momentum", "volume": "momentum", "top_volume": None}
SOURCES = ACTIVE_SOURCES
REMOVED_PRESETS = ("hall_of_fame", "librarian")   # needed the removed top_volume / social sources
# Words in the search prompt -> scan source. First match order is kept; no network or AI needed.
PROMPT_WORDS = (
    (("social", "socials", "twitter", "telegram", "website", "community"), "social"),
    (("whale", "whales", "big buy", "big buys"), "whale"),
    (("volume", "breakout", "spike", "pump"), "volume"),
    (("liquidity", "inflow"), "liquidity"),
    (("trending", "trend", "hot", "boosted"), "trending"),
    (("new", "fresh", "launch", "launches", "new pool", "new pools"), "new"),
    (("final", "stretch", "bonding", "about to migrate"), "stretch"),
    (("migrat", "graduat", "dex migration"), "migrated"),
    (("smart", "wallet", "wallets", "copy"), "smart"),
)


def prompt_found(text: str) -> list[str]:
    """Raw keyword groups found in a search prompt (includes social/whale/volume/liquidity, used to rank the watchlist)."""
    import re
    low = " " + re.sub(r"[^a-z0-9 ]+", " ", (text or "").lower()) + " "
    return [src for words, src in PROMPT_WORDS
            if any((" " + w + " " in low) or (w == "migrat" and "migrat" in low) for w in words)]


def parse_prompt(text: str) -> dict:
    """Turn a short search prompt ('socials, whale buys, volume breakout') into config changes.
    Returns {} when nothing is recognised. Mentioning socials also turns on 'Require socials'."""
    found = prompt_found(text)
    if not found:
        return {}
    out = {}
    srcs = [x for x in dict.fromkeys(SOURCE_MIGRATE.get(f, f) if f in SOURCE_MIGRATE else f for f in found) if x]
    if srcs:
        out["sources"] = srcs
    if "social" in found:
        out["require_socials"] = True
    return out


WATCHLIST_TTL_S = 600    # a watched token stays on the list this long after it last appeared in a scan list
WATCH_NEAR_PTS = 15      # near-miss: a token this many score points under min_score is still worth waiting on
_PROMPT_SRC_WORDS = {x for words, _ in PROMPT_WORDS for w in words for x in w.split()}
_PROMPT_STOP = {"and", "the", "with", "for", "coin", "coins", "token", "tokens", "meme", "memes", "good", "best", "that", "this", "from"}


def prompt_terms(text: str) -> list[str]:
    """Free-text theme words in the search prompt ('dog', 'pepe') that are not scan-source keywords."""
    import re
    return [w for w in dict.fromkeys(re.findall(r"[a-z0-9]+", (text or "").lower()))
            if len(w) >= 3 and w not in _PROMPT_STOP and w not in _PROMPT_SRC_WORDS and not w.startswith("migrat")]


def relevance(c: dict, t: dict, psrc: set, terms: list[str], sig: dict) -> int:
    """How well a candidate matches the search prompt: wanted source / signal / socials / theme words."""
    r = 0
    if psrc and c.get("source") in psrc:
        r += 2
    for k in (sig or {}):
        if k in psrc:
            r += 2
    if "social" in psrc and (t.get("twitter") or t.get("website") or t.get("telegram")):
        r += 1
    if "smart" in psrc and t.get("smart"):
        r += 2
    if terms:
        hay = " ".join(str(t.get(k) or "") for k in ("symbol", "name", "description")).lower()
        r += 3 * sum(1 for w in terms if w in hay)
    return r


def social_mints(tokens: dict) -> list[str]:
    """Tokens that have at least one social link (X, website or Telegram), newest first."""
    hits = [(m, t.get("created_ms") or 0) for m, t in tokens.items()
            if t.get("twitter") or t.get("website") or t.get("telegram")]
    return [m for m, _ in sorted(hits, key=lambda x: -x[1])]
VOL_SPIKE_X = 3.0        # volume breakout: 5m volume is at least this multiple of the 1h per-5m average
VOL_SPIKE_MIN_USD = 1500  # ...and at least this much in absolute terms
LIQ_INFLOW_PCT = 25.0    # liquidity inflow: liquidity grew at least this much over the stored history
LIQ_INFLOW_MIN_S = 60    # ...measured over at least this span so one noisy tick is not a signal
WHALE_FRESH_S = 900


# Free fallback when PumpPortal's trade stream is unavailable (it needs a paid key): estimate whale-style buying from
# DexScreener 5m data. This is NOT single-buy detection; it flags big average buys with strong, rising buy flow.
import os as _os
WHALE_APPROX_AVG_USD = float(_os.environ.get("WHALE_APPROX_AVG_USD", "150"))        # average buy size, about 1 SOL
WHALE_APPROX_BUYVOL_USD = float(_os.environ.get("WHALE_APPROX_BUYVOL_USD", "750"))  # total estimated buy volume in 5m
WHALE_APPROX_MIN_BUYS = 3
WHALE_APPROX_MIN_RATIO = 0.55


def _usd_short(v: float) -> str:
    return f"${v / 1000:.1f}K" if v >= 1000 else f"${v:.0f}"


def approx_whale(tokens: dict) -> dict[str, float]:
    """{mint: estimated 5m buy volume in USD} for tokens with big average buys and rising buy flow."""
    out = {}
    for m, t in tokens.items():
        if t.get("whale_last_ts"):
            continue                      # real whale data wins
        v5, b, s = t.get("vol_m5"), t.get("buys_m5"), t.get("sells_m5") or 0
        if not v5 or not b or b < WHALE_APPROX_MIN_BUYS or (t.get("chg_m5") or 0) < 0:
            continue
        ratio = b / (b + s)
        buy_vol = v5 * ratio
        if ratio >= WHALE_APPROX_MIN_RATIO and buy_vol / b >= WHALE_APPROX_AVG_USD and buy_vol >= WHALE_APPROX_BUYVOL_USD:
            out[m] = buy_vol
    return out


def whale_mints(tokens: dict, now: float | None = None) -> list[str]:
    """Tokens with a recent single large buy (feed marks whale_sol/whale_last_ts), biggest first, then tokens whose
    5m data suggests whale-style buying (estimated, used when the trade stream is off)."""
    now = time.time() if now is None else now
    hits = [(m, t["whale_sol"]) for m, t in tokens.items()
            if t.get("whale_last_ts") and now - t["whale_last_ts"] <= WHALE_FRESH_S and t.get("whale_sol")]
    exact = [m for m, _ in sorted(hits, key=lambda x: -x[1])]
    est = approx_whale(tokens)
    return exact + [m for m, _ in sorted(est.items(), key=lambda x: -x[1]) if m not in exact]


def volume_breakout_mints(tokens: dict) -> list[str]:
    """5m volume well above the 1h average per-5m bucket while price is not falling."""
    hits = []
    for m, t in tokens.items():
        v5, v1 = t.get("vol_m5"), t.get("vol_h1")
        if v5 is None or not v1 or v5 < VOL_SPIKE_MIN_USD or (t.get("chg_m5") or 0) <= 0:
            continue
        ratio = v5 / (v1 / 12.0)
        if ratio >= VOL_SPIKE_X:
            hits.append((m, ratio))
    return [m for m, _ in sorted(hits, key=lambda x: -x[1])]


def liquidity_inflow_mints(tokens: dict, now: float | None = None) -> list[str]:
    """Liquidity grew >= LIQ_INFLOW_PCT across the recorded history (needs >=2 readings over >=LIQ_INFLOW_MIN_S)."""
    now = time.time() if now is None else now
    hits = []
    for m, t in tokens.items():
        h = t.get("liq_hist") or []
        if len(h) < 2 or h[-1][0] - h[0][0] < LIQ_INFLOW_MIN_S or now - h[-1][0] > 300 or h[0][1] <= 0:
            continue
        g = (h[-1][1] / h[0][1] - 1) * 100
        if g >= LIQ_INFLOW_PCT:
            hits.append((m, g))
    return [m for m, _ in sorted(hits, key=lambda x: -x[1])]


def compute_signals(tokens: dict, now: float | None = None) -> dict[str, dict[str, str]]:
    """{mint: {"whale": "8.0 SOL", "volume": "6x", "liquidity": "+40%"}} for the Pulse badges (real data only)."""
    now = time.time() if now is None else now
    out: dict[str, dict[str, str]] = {}
    est = approx_whale(tokens)
    for m in whale_mints(tokens, now):
        out.setdefault(m, {})["whale"] = f"{tokens[m]['whale_sol']:.1f} SOL" if m not in est else f"~{_usd_short(est[m])} buys"
    for m in volume_breakout_mints(tokens):
        t = tokens[m]
        out.setdefault(m, {})["volume"] = f"{t['vol_m5'] / (t['vol_h1'] / 12.0):.0f}x"
    for m in liquidity_inflow_mints(tokens, now):
        h = tokens[m]["liq_hist"]
        out.setdefault(m, {})["liquidity"] = f"+{(h[-1][1] / h[0][1] - 1) * 100:.0f}%"
    return out


SOL_REF_USD = 150.0   # preset USD limits (market cap, liquidity, volume) were tuned at this SOL price
SCALED_KEYS = ("mc_min", "mc_max", "liq_min", "min_vol_m5", "liq_floor")


def usd_scale(sol_usd) -> float:
    """Pump.fun coins graduate at a fixed SOL size, so their USD market cap, liquidity and volume shrink with the SOL price.
    Below SOL_REF the USD limits shrink with it (never below 25%); above it they stay as set."""
    try:
        if not sol_usd or float(sol_usd) <= 0:
            return 1.0   # price not loaded yet: leave the limits as set
        return max(0.25, min(1.0, float(sol_usd) / SOL_REF_USD))
    except (TypeError, ValueError):
        return 1.0


LIQ_FLOOR_USD = float(os.environ.get("LIQ_FLOOR_USD", "1500"))   # scaling never takes Min liquidity under this


_NUM = re.compile(r"(?<![A-Za-z0-9])[-+$]?\d[\d.,]*[KMB%]?(?![A-Za-z0-9])")


def reject_key(f: str) -> str:
    """Group key for a reject reason: standalone numbers become '#', but '1h' / '5m' stay (so it never shows '#h')."""
    return _NUM.sub("#", f).strip()


def reject_label(f: str) -> str:
    """Readable version of one real reject: 'score 37 < 58' -> 'score below min 58'; trailing '< 5K' comparisons go."""
    m = re.match(r"^score [\d.]+ < ([\d.]+)$", f.strip())
    if m:
        return f"score below min {m.group(1)}"
    return re.sub(r"\s*[<>]=?\s*[-+$]?[\d.,]+[KMB%]?$", "", f).strip()


def top_rejects(cands: list, n: int = 3) -> list[tuple[str, int]]:
    groups: dict[str, list] = {}
    for c in cands:
        if not c["pass"]:
            for f in c["fails"]:
                g = groups.setdefault(reject_key(f), [reject_label(f), 0])
                g[1] += 1
    return [(lab, cnt) for lab, cnt in sorted(groups.values(), key=lambda g: -g[1])[:n]]


def scaled_cfg(cfg: dict, sol_usd) -> dict:
    if cfg.get("guide_on"):
        cfg = {**cfg, "_sol_usd": sol_usd}          # the guide's liquidity rule is in SOL, at any SOL price
    k = usd_scale(sol_usd) if cfg.get("usd_scale", True) else 1.0
    if k >= 0.999:
        return cfg
    out = {**cfg, **{key: round(cfg[key] * k, 2) for key in SCALED_KEYS if cfg.get(key)}, "_usd_k": round(k, 2)}
    if cfg.get("liq_min"):
        out["liq_min"] = max(out["liq_min"], min(cfg["liq_min"], LIQ_FLOOR_USD))
    return out


def effective_limits(cfg: dict, sol_usd) -> dict:
    """What the Strategy screen shows: each USD limit as set and as actually applied at today's SOL price."""
    sc = scaled_cfg(cfg, sol_usd)
    return {"k": sc.get("_usd_k", 1.0), "sol_usd": sol_usd,
            "keys": {key: {"set": cfg.get(key), "now": sc.get(key)} for key in SCALED_KEYS}}


LAB_META_KEYS = ("lab_pid", "lab_synced_at")


def lab_meta(preset: str) -> dict:
    e = labpresets.load().get(preset) if preset in labpresets.LAB_PRESETS else None
    return {"lab_pid": e.get("lab_pid"), "lab_synced_at": e.get("synced_at")} if e else {}


def default_cfg(preset: str = DEFAULT_PRESET) -> dict:
    base = json.loads(json.dumps(PRESETS[preset]))
    e = labpresets.load().get(preset) if preset in labpresets.LAB_PRESETS else None
    if e:   # 🧪 Scalper (lab) / 🧪 Quality (lab): the data file (synced from the lab champions) is the source of truth
        base = json.loads(json.dumps(e["config"]))
    cfg = {"preset": preset, **COMMON, **base}
    cfg.update(lab_meta(preset))
    return cfg


LAB_MIRROR_KEYS = ("of1m", "of15m", "of1h", "arenarug", "quality", "momentum", "scalper", "copy", "heaters", "early", "dip", "runner", "grad", "safe", "dexlab", "dexearly", "dexfinal", "dexmig", "fomo", "fomocrowd", "nextup", "runner2", "runner3", "quickdip", "ofall", "deeppool", "claudedip")

def sanitize(cfg: dict) -> dict:
    if cfg.get("preset") in REMOVED_PRESETS:   # saved config on a removed preset: back to the default preset's settings
        cfg = {"preset": DEFAULT_PRESET}
    out = default_cfg(cfg.get("preset") if cfg.get("preset") in PRESETS else DEFAULT_PRESET)
    for k, v in cfg.items():
        if k in NUM_KEYS:
            lo, hi = NUM_KEYS[k]
            try:
                v = float(v)
            except (TypeError, ValueError):
                continue
            v = max(lo, min(hi, v))
            out[k] = int(v) if k in INT_KEYS else round(v, 6)
        elif k in ("ask_before", "require_more_buys", "require_socials", "rug_filter", "ai_gate", "reentry", "smart_only", "ind_gate", "alert_mode", "usd_scale",
                   "scale_in", "tp_again", "flat_exit", "verify_entry", "exit_gross", "liq_drop_skip", "rug_autosell", "rug_ready", "lab_unknown_fails",
                   "of_gate", "of_exit", "of_absorb", "of_exhaust",
                   "copy_mode", "copy_sell", "mirror_arena", "shadow_live", "post_guard", "pg_warn", "mirror_gate", "copy_check", "copy_smart_tp", "copy_manage",
                   "ladder_lock", "guard_all", "hold_strong", "guide_on", "chat_watch", "chat_manage", "skill_check", "mirror_only"):
            out[k] = bool(v)
        elif k == "tp_ladder":
            out[k] = wr.parse_ladder(v)
        elif k == "copy_wallets":
            picked = []
            for a in (v if isinstance(v, (list, tuple)) else []):
                if isinstance(a, str) and not check_address(a) and a not in picked:
                    picked.append(a)
            out[k] = picked[:COPY_WALLETS_MAX]
        elif k == "mirror_lab":
            out[k] = [t for t in LAB_MIRROR_KEYS if t in (v if isinstance(v, (list, tuple)) else [])]
        elif k == "mirror_slots":
            seats = []
            for x in (v if isinstance(v, (list, tuple)) else []):
                try:
                    s = int(x)
                except (TypeError, ValueError):
                    continue
                if 1 <= s <= labarena.ARENA_SIZE and s not in seats:
                    seats.append(s)
            out[k] = seats[:labarena.EXTRA_PINS + 1]     # the top 5 (bot #11 + the 4 extra pins)
        elif k == "of_tf":
            out[k] = str(v) if str(v) in ("1", "5", "15", "60", "auto") else "1"
        elif k == "no_socials_mode":
            out[k] = v if v in ("off", "skip", "cautious") else "off"
        elif k == "ind_mode":
            out[k] = v if v in ("trend", "dip", "pullback") else "trend"
        elif k == "prompt":
            out[k] = str(v or "")[:200]
        elif k == "sources":
            s = [x for x in dict.fromkeys(SOURCE_MIGRATE[y] if y in SOURCE_MIGRATE else y for y in (v or [])) if x in SOURCES]
            out[k] = s or ([] if cfg.get("alert_mode") else ["new"])  # Trade on alerts may run with no scan sources
        elif k == "alert_sources":
            out[k] = [x for x in dict.fromkeys(v or []) if x in ALERT_SRCS]
        elif k == "preset" and v in PRESETS:
            out[k] = v
    if out.get("preset") in labpresets.LAB_PRESETS:
        out.update(lab_meta(out["preset"]))
    else:
        for k in LAB_META_KEYS:
            out.pop(k, None)
    return out


def _age_min(t: dict) -> float | None:
    c = t.get("created_ms")
    return (time.time() * 1000 - c) / 60000 if c else None


def fail_text(e: dict) -> str:
    """Why a watchlist coin waits, with the exact numbers when we have them ("buy ratio 61% < 74%")."""
    return (e.get("fail_why") or e.get("fails") or ["not passing yet"])[0]


GUIDE_OWN = ("age", "holders", "top10", "bundlers", "snipers")    # evaluate() checks the guide's steps replace


def _evaluate_guide(t: dict, cfg: dict) -> dict:
    """📘 The guide's steps in order, then (step 5) the desk's own rails. Reports only the first thing that stops the coin."""
    w = guide.walk(t, cfg, cfg.get("_sol_usd", SOL_REF_USD))
    ev = evaluate(t, {**cfg, "guide_on": False, "max_top10": 100, "max_bundlers": 100, "max_snipers": 100, "min_holders": 0, "max_age_min": 0})
    steps, stop = w["steps"], w["stop"]
    if stop:
        label = "too old" if stop["k"] == "age" and stop["status"] == "fail" else stop["label"] + (" not known yet" if stop["status"] == "wait" else "")
        fails, why = [label], [stop["text"]]
    else:
        fails, why = ev["fails"][:1], [f"Step 5 ✗ {x}" for x in ev["fail_why"][:1]]
    steps.append({"n": 5, "title": guide.TITLES[5], "status": "fail" if ev["fails"] else "ok", "rules": [
        {"k": "desk", "label": f, "value": None, "status": "fail", "why": x} for f, x in zip(ev["fails"], ev["fail_why"])]})
    mine = [{"k": r["k"], "label": r["label"], "value": r["value"], "ok": {"ok": True, "fail": False}.get(r["status"])}
            for s in steps[:4] for r in s["rules"] if r["k"] not in ("liq_sol", "freeze_auth")]
    score = ev["score"]
    if steps[3]["status"] == "ok" and not t.get("smart"):              # 3+ smart wallets hold it: bought before other coins
        score = min(100, score + int(cfg.get("smart_bonus", 10)))
    return {"score": score, "pass": not fails, "fails": fails, "fail_why": why, "steps": steps,
            "stop": stop or ({"n": 5, "label": fails[0], "status": "fail", "text": why[0]} if fails else None),
            "checks": [c for c in ev["checks"] if c["k"] not in GUIDE_OWN] + mine}


def evaluate(t: dict, cfg: dict) -> dict:
    """Score a token 0-100 on the metrics we actually have; unknown metrics show '—' and never pass/fail."""
    if cfg.get("guide_on"):
        return _evaluate_guide(t, cfg)
    checks = []

    def chk(key, label, value, ok):
        checks.append({"k": key, "label": label, "value": value, "ok": ok})

    mc, liq = t.get("mc_usd"), t.get("liq_usd")
    strict = bool(cfg.get("lab_unknown_fails"))
    hard_fail = []
    why = []   # same order as hard_fail, with the exact failing value ("liquidity $2.6K < $5K")

    class _HF(list):
        def append(self, label, detail=None):  # noqa: A003
            super().append(label)
            why.append(detail or label)
    hard_fail = _HF()
    if mc is None:
        chk("mc", "Market cap", None, None)
        if strict and (cfg["mc_min"] or cfg["mc_max"]):
            hard_fail.append("MC unknown", "MC unknown (lab needs a known market cap)")
    else:
        ok = (not cfg["mc_min"] or mc >= cfg["mc_min"]) and (not cfg["mc_max"] or mc <= cfg["mc_max"])
        chk("mc", "Market cap", mc, ok)
        if not ok:
            hard_fail.append("MC out of range", f"MC {fmt_usd(mc)} not in {fmt_usd(cfg['mc_min'])}-{fmt_usd(cfg['mc_max']) if cfg['mc_max'] else 'any'}")
    if liq is None:
        chk("liq", "Liquidity", None, None if not cfg["liq_min"] else None)
        if strict and cfg["liq_min"]:
            hard_fail.append("liquidity unknown", f"liquidity unknown (needs >= {fmt_usd(cfg['liq_min'])})")
    else:
        ok = not cfg["liq_min"] or liq >= cfg["liq_min"]
        chk("liq", "Liquidity", liq, ok)
        if not ok:
            hard_fail.append("liquidity low", f"liquidity {fmt_usd(liq)} < {fmt_usd(cfg['liq_min'])}")
    lmc_min = float(cfg.get("min_liq_mc_pct") or 0)
    if lmc_min:
        lmc = wr.liq_mc_pct(t)
        chk("liq_mc", "Liq / MC", None if lmc is None else round(lmc, 1), None if lmc is None else lmc >= lmc_min)
        if lmc is not None and lmc < lmc_min:
            hard_fail.append("thin liquidity", f"liquidity only {lmc:.1f}% of MC (needs ≥ {lmc_min:g}%)")
    h = t.get("holders")
    if h is None:
        chk("holders", "Holders", None, None)
    else:
        ok = not cfg.get("min_holders") or h >= cfg["min_holders"]
        chk("holders", "Holders", h, ok)
        if not ok:
            hard_fail.append("too few holders", f"holders {h} < {cfg['min_holders']}")
    top = t.get("top10")
    if top is None:
        chk("top10", "Top 10", None, None)
    else:
        ok = top <= cfg["max_top10"]
        chk("top10", "Top 10", top, ok)
        if not ok:
            hard_fail.append("top 10 too high", f"top10 {top:.0f}% > {cfg['max_top10']:g}%")
    dev = t.get("dev_pct")
    if dev is None:
        chk("dev", "Dev", None, None)
    else:
        ok = dev <= cfg["max_dev"]
        chk("dev", "Dev", dev, ok)
        if not ok:
            hard_fail.append("dev holds too much", f"dev {dev:.0f}% > {cfg['max_dev']:g}%")
    for k, label, cap in (("snipers", "Snipers", "max_snipers"), ("insiders", "Insiders", "max_insiders"),
                          ("bundlers", "Bundlers", "max_bundlers")):
        v = t.get(k)
        if v is None:
            chk(k, label, None, None)
        else:
            ok = v <= cfg.get(cap, 100)
            chk(k, label, v, ok)
            if not ok:
                hard_fail.append(f"{k} too high", f"{k} {v:.0f}% > {cfg.get(cap, 100):g}%")
    soc = bool(t.get("twitter") or t.get("website") or t.get("telegram"))
    chk("socials", "Socials", "Yes" if soc else "No", soc)
    if cfg.get("require_socials") and not soc:
        hard_fail.append("no socials")
    age = _age_min(t)
    if age is None:
        chk("age", "Age", None, None)
        if strict and (cfg.get("min_age_s") or cfg.get("max_age_min")):
            hard_fail.append("age unknown", "age unknown (lab needs a known age)")
    else:
        ok = True
        if cfg.get("min_age_s") and age * 60 < cfg["min_age_s"]:
            ok = False
            hard_fail.append("too new", f"age {age * 60:.0f}s < {cfg['min_age_s']:g}s")
        if cfg.get("max_age_min") and age > cfg["max_age_min"]:
            ok = False
            hard_fail.append("too old", f"age {age:.0f}m > {cfg['max_age_min']:g}m")
        chk("age", "Age", age, ok)
    bm, sm = t.get("buys_m5"), t.get("sells_m5")
    if bm is None and sm is None:
        ratio = None
    else:
        bm, sm = bm or 0, sm or 0
        ratio = (100.0 * bm / (bm + sm)) if (bm + sm) else None
    if cfg.get("require_more_buys"):
        # Hard rule: known 5m data, strictly more buy than sell transactions, and enough activity to mean something.
        if ratio is None:
            hard_fail.append("no 5m data")
        else:
            if bm <= sm:
                hard_fail.append("buys not above sells", f"buys {bm} <= sells {sm}")
            if cfg.get("min_txns_m5") and bm + sm < cfg["min_txns_m5"]:
                hard_fail.append("too few 5m txns", f"txns {bm + sm} < {cfg['min_txns_m5']}")
    if ratio is None:
        chk("buyratio", "Buy ratio 5m", None, None)
    else:
        ok = not cfg.get("min_buy_ratio") or ratio >= cfg["min_buy_ratio"]
        cap_br = cfg.get("max_buy_ratio", 100)
        over = bool(cap_br) and cap_br < 100 and ratio > cap_br
        chk("buyratio", "Buy ratio 5m", ratio, ok and not over)
        if not ok:
            hard_fail.append("buy ratio low", f"buy ratio {ratio:.0f}% < {cfg['min_buy_ratio']:g}%")
        if over:
            hard_fail.append("buy share too one-sided", f"buy ratio {ratio:.0f}% > {cap_br:g}%")
    vol5 = t.get("vol_m5")
    if vol5 is None:
        chk("vol", "Volume 5m", None, None)
    else:
        ok = not cfg.get("min_vol_m5") or vol5 >= cfg["min_vol_m5"]
        chk("vol", "Volume 5m", vol5, ok)
        if not ok:
            hard_fail.append("5m volume low", f"5m vol {fmt_usd(vol5)} < {fmt_usd(cfg['min_vol_m5'])}")
    c5 = t.get("chg_m5")
    if c5 is None:
        chk("chg5", "Change 5m", None, None)
    else:
        lo, hi = cfg.get("chg_m5_min"), cfg.get("chg_m5_max")
        ok = (lo is None or c5 >= lo) and (hi is None or c5 <= hi)
        chk("chg5", "Change 5m", c5, ok)
        if not ok:
            hard_fail.append("5m change out of range", f"5m change {c5:+.0f}% not in {lo}..{hi}%")
        elif cfg.get("max_pump_m5") and c5 >= cfg["max_pump_m5"]:   # guard rail: 100%+ 5m pumps won 5% in the lab
            hard_fail.append("chasing a pump", f"already {c5:+.0f}% in 5m (guard rail {cfg['max_pump_m5']:.0f}%)")
    floor = cfg.get("liq_floor") or 0
    if floor and (t.get("liq_usd") or 0) < floor:                    # guard rail: < $10k liquidity won 12% in the lab
        hard_fail.append("liquidity under the floor", f"liquidity ${(t.get('liq_usd') or 0):,.0f} < ${floor:,.0f} guard rail")
    lo1 = cfg.get("chg_h1_min")
    if lo1 is not None and lo1 > -100:
        c1 = t.get("chg_h1")
        if c1 is None:
            chk("chg1", "Change 1h", None, False)
            hard_fail.append("1h change unknown")
        else:
            ok = c1 >= lo1
            chk("chg1", "Change 1h", c1, ok)
            if not ok:
                hard_fail.append("1h change too low", f"1h change {c1:+.0f}% < {lo1:g}%")
    mint_on, freeze_on = t.get("mint_auth"), t.get("freeze_auth")
    if mint_on is not None or t.get("rug_ok") is not None:
        ok = (mint_on is not True) and (t.get("rug_ok") is not False)
        chk("rug", "Not rugged", "Yes" if ok else "No", ok)
    else:
        chk("rug", "Not rugged", None, None)
    if freeze_on is None:
        chk("freeze", "Freeze revoked", None, None)
    else:
        chk("freeze", "Freeze revoked", "Yes" if not freeze_on else "No", not freeze_on)

    if cfg.get("rug_filter", True) and t.get("mint"):
        ra = rugrisk.assess_tok(t)
        if ra["level"] == "rug":
            why_ = next((r for r in ra["reasons"] if not r.startswith("Not checked")), "rug risk")
            chk("rugbadge", "Rug risk", ra["score"], False)
            hard_fail.append("rug badge", f"rug risk {ra['score']}/100: {why_}")
        else:
            chk("rugbadge", "Rug risk", ra["score"], True)

    score = labsim.desk_score(soc, ratio, top, dev, h, c5, t.get("vol_usd"), t.get("bonding"), t.get("complete"))
    if t.get("smart"):
        score += cfg.get("smart_bonus", 10)
        chk("smart", "Smart wallets", t["smart"], True)
    elif cfg.get("smart_only") and not cfg.get("copy_mode"):
        hard_fail.append("not smart-flagged")
    if cfg.get("copy_mode"):
        # Copy Trade: any tracked wallet buy counts (smart_n), not only the multi-wallet "smart" signal; it must be fresh.
        need = int(cfg.get("copy_min_wallets") or 1)
        n = int(t.get("smart_n") or 0)
        last = t.get("smart_last_ts")
        age_s = float(cfg.get("copy_max_age_s") or 180)
        if n < need:
            hard_fail.append("not a smart-wallet buy", f"{n} tracked wallet buy(s), needs {need}")
            chk("copy", "Copy: smart wallets", n, False)
        elif not last or time.time() - float(last) > age_s:
            ago = f"{time.time() - float(last):.0f}s ago" if last else "unknown"
            hard_fail.append("smart buy too old", f"last smart-wallet buy {ago} (copy freshness {age_s:g}s)")
            chk("copy", "Copy: smart wallets", n, False)
        else:
            chk("copy", "Copy: smart wallets", n, True)
    score = int(max(0, min(100, round(score))))
    fails = list(hard_fail) + ([f"score {score} < {cfg['min_score']}"] if score < cfg["min_score"] else [])
    return {"score": score, "pass": not fails, "fails": fails, "fail_why": list(why) + ([fails[-1]] if len(fails) > len(why) else []), "checks": checks}


ZERO_HINT = {
    "new": "no fresh launches in the list yet", "stretch": "no tokens near graduation",
    "migrated": "no recent migrations", "trending": "trending list is empty",
    "smart": "no smart-wallet signals (needs Helius key + tracked wallets)",
    "momentum": "no big buys or 5m volume spikes right now",
    "heaters": "no heating tokens (needs 5m volume 1.5x the 1h pace)", "early": "no young coins with real traction yet",
    "liquidity": "no coin with a liquidity inflow right now", "social": "no coin with social links right now",
}


def scan_summary(counts: dict, sources: list[str]) -> str:
    """'new 12/3, whale 0 (no big buys...)': found/passing per source, with a reason when a node finds nothing."""
    parts = []
    for src in sources:
        c = counts.get(src) or {"found": 0, "pass": 0}
        if c["found"]:
            parts.append(f"{src} {c['found']} found/{c['pass']} pass")
        else:
            parts.append(f"{src} 0 ({ZERO_HINT.get(src, 'nothing found')})")
    return "; ".join(parts)


WATCH_MIN_SAMPLES = 3
LIQ_DROP_PCT = 20          # restart the watch if liquidity falls this much while we watch
FLAT_GRACE_S = 180        # "sell if flat" never fires in the first 3 minutes after entry
FLAT_DEAD_VOL_USD = 150   # 5m volume under this = little trading (flat check)
RUG_NOQUOTE_S = float(os.environ.get("RUG_NOQUOTE_S", "1800"))  # no price from ANY source this long -> write off (labeled)
RUG_CONFIRM_GAP_S = 20     # two GeckoTerminal "drained" checks at least this far apart before a rug write-off
RUG_MIN_LIQ = 250.0        # USD pool reserve under this = drained
RUG_SELL_IMPACT_PCT = float(os.environ.get("RUG_SELL_IMPACT_PCT", "90"))   # a sell that simulates this much impact = drained-pool hint
RUG_HINT_S = 600           # after such a blocked sell, ONE GeckoTerminal "drained" reading is enough (no 2 checks 20s apart)
VERIFY_SKIP_S = 600        # a coin the entry gate skipped is not re-checked for 10 minutes
BAD_PRICE_S = 600          # a held coin shows an impossible gain this long on confirmed prices -> closed at cost
COPY_MIN_SOL = 0.03        # smallest copy buy after splitting / the careful size
COPY_DUST_SOL = 0.005      # a rest worth less than this is sold with the take profit


def part_1(ecfg: dict) -> float:
    """% the plain TP1 sells (take-profit-again uses its own share)."""
    return float((ecfg.get("tp_again_sell_pct") or 33.3) if ecfg.get("tp_again") else ecfg["tp1_sell"])


RUG_RECHECK_S = 60         # entry gate: rug/authority/RugCheck result may be at most this old at buy time
WATCH_NOTE_S = 600         # one watchlist add/remove log line per coin per 10 minutes
EXIT_STALE_S = 60          # exits never decide on a quote older than this
SKIP_COOLDOWN_S = 45       # after skipping a token, ignore it this long (and log once, not every tick)
RUG_SKIP_COOLDOWN_S = 300
RUG_EXIT_REASONS = ("RUG", "rug_guard", "rug_early")   # trade reasons of a sell made because the coin looked like a rug
PG_DUMP_S = 30.0            # post-buy guard: price dump window (seconds)
PG_UNKNOWN_TICKS = 3        # post-buy guard: liquidity known before, then missing this many ticks in a row = drained
WATCH_STALE_S = 45        # a watch not refreshed this long is dropped (token stopped passing)


def watch_update(w: dict | None, px: float | None, has_stats: bool, cfg: dict, now: float,
                 liq: float | None = None) -> tuple[dict | None, str, str]:
    """Entry confirmation. A token must keep passing the filters for `confirm_s` seconds before we buy,
    with real 5m stats loaded, not dumping (drop from the watch high <= max_drop_pct) and not already
    spiking (rise since the watch began <= max_run_pct). If it spikes or dumps the watch restarts from the
    new price, so we only ever buy a token that has settled. Returns (watch, state, reason);
    state is 'wait', 'ok' or 'restart'."""
    if not px or px <= 0:
        return w, "wait", "no price"
    if w is None:
        return {"t0": now, "px0": px, "hi": px, "n": 1, "last": now, "liq0": liq}, "wait", "watching"
    w["hi"] = max(w["hi"], px)
    w["n"] += 1
    w["last"] = now
    if liq and w.get("liq0") and liq < w["liq0"] * (1 - LIQ_DROP_PCT / 100):
        return ({"t0": now, "px0": px, "hi": px, "n": 1, "last": now, "liq0": liq}, "restart",
                f"liquidity fell {100 * (1 - liq / w['liq0']):.0f}% while watched")
    run = (px / w["px0"] - 1) * 100
    drop = (1 - px / w["hi"]) * 100
    if cfg.get("max_run_pct") and run > cfg["max_run_pct"]:
        return {"t0": now, "px0": px, "hi": px, "n": 1, "last": now, "liq0": liq}, "restart", f"spiked +{run:.0f}% while watched"
    dip_mode = bool(cfg.get("ind_gate")) and cfg.get("ind_mode") in ("dip", "pullback")   # dip mode wants to see the dip, not restart on it
    if cfg.get("max_drop_pct") and drop > cfg["max_drop_pct"] and not dip_mode:
        return {"t0": now, "px0": px, "hi": px, "n": 1, "last": now, "liq0": liq}, "restart", f"dropped -{drop:.0f}% from watch high"
    need = cfg.get("confirm_s") or 0
    if now - w["t0"] < need or w["n"] < min(WATCH_MIN_SAMPLES, max(1, need)):
        return w, "wait", f"watching {now - w['t0']:.0f}/{need}s"
    if not has_stats:
        return w, "wait", "waiting for 5m stats"
    return w, "ok", "confirmed"



_DEV_REC = {"ts": 0.0, "v": None}
DEV_REC_TTL_S = 30


def _dev_record() -> dict | None:
    """devhistory.report() cached for 30 s (it walks every dev; the Agent tab polls often)."""
    now = time.time()
    if _DEV_REC["v"] is None or now - _DEV_REC["ts"] > DEV_REC_TTL_S:
        try:
            from . import devhistory
            _DEV_REC["v"], _DEV_REC["ts"] = devhistory.report(now), now
        except Exception:  # noqa: BLE001 — display only
            log.exception("dev record failed")
    return _DEV_REC["v"]

class SkillWait(TradeError):
    """The 🧠 skills check has not answered yet: try the buy again soon."""


class AgentEngine:
    def __init__(self, store: Store, feed):
        self.store, self.feed = store, feed
        with store.lock:            # one-time settings changes already applied per user (see _migrate)
            store.db.execute("CREATE TABLE IF NOT EXISTS agent_migr (user_id INTEGER, name TEXT, PRIMARY KEY (user_id, name))")
            store.db.commit()
        self.notifier = None          # async (uid, text) -> None, set when the bot runs
        self._cands: dict[int, list] = {}
        self._src_counts: dict[int, dict] = {}
        self._last_scan_log: dict[int, float] = {}
        self._pause_log: dict[int, float] = {}
        self._fail: dict[tuple, int] = {}
        self._watch: dict[tuple, dict] = {}
        self._rugc: dict[tuple, list] = {}
        self._rug_hint: dict[tuple, float] = {}     # (uid, mint) -> when a sell on it was blocked by ~100% impact
        self._vg: dict[tuple, dict] = {}            # entry-gate confirmation windows          # GeckoTerminal confirmations of a drained pool
        self._suspect_log: dict[tuple, float] = {}
        self._sellerr_log: dict[tuple, float] = {}
        self.mirror_source = None           # callable -> the Lab arena (set by main); used by mirror_arena mode
        self._near_track = copyview.Track()   # "getting closer" on the Copy Lab card
        self.lab_cands = None               # callable -> the coins of the Lab's last look (set by main); used by the Copy Lab card
        self.lab_source = None              # callable -> the Lab engine (set by main); used by mirror_lab (Orderflow bots)
        self._mlab_seq: dict[int, int] = {}
        self._mlab_cur: dict[int, tuple] = {}
        self._mirror_seq: dict[int, int] = {}
        self._gone: dict[tuple, tuple] = {}         # (uid, mint) -> (since, holds): exact copies whose bot does not hold the coin
        self._no_bot_said: dict[int, float] = {}
        self._mirror_cur: dict[int, tuple] = {}    # uid -> arena seats being copied (a change restarts from now)
        self._mirror_from: dict[tuple, int] = {}   # (uid, mint) -> arena seat we copied that coin from (its sell closes ours)
        self._late_sell: dict[tuple, str] = {}     # (uid, mint) -> why: the copied bot sold, ours waits for a confirmed price
        self._badpx: dict[tuple, float] = {}       # (uid, mint) -> since when a held coin shows an impossible gain
        self._strong: dict[tuple, float] = {}     # (uid, mint) -> opened_at of the round held as a 🚀 strong runner
        self._pg: dict[tuple, dict] = {}           # (uid, mint) -> post-buy guard samples (liquidity high, recent prices)
        self._skip_until: dict[tuple, float] = {}
        self._price_miss: dict[tuple, int] = {}
        self._watch_log: dict[tuple, float] = {}
        self._wl: dict[int, dict[str, dict]] = {}   # per-user watchlist: mint -> entry
        self.peaks = PeakTracker()                  # observed peak market cap per coin (watchlist "peaked" checks)
        self._wl_evicted: dict[int, dict[str, float]] = {}   # mints evicted from the watchlist, ignored for a while
        self._top10_base: dict = {}                          # (uid, mint) -> (opened_at, top-10 % when first seen while held)
        self._scanned: dict[int, dict[str, float]] = {}      # 🔎 coins the user scanned and asked to watch: uid -> {mint: added}
        self._bn: dict[int, dict[str, dict]] = {}              # 🔔 auto-buy on BUY NOW: uid -> {mint: {added, last, call, why}}
        self._rug_mints: tuple[float, set] = (0.0, set())
        self.book = TickBook()                      # price history for the optional momentum gate
        self._gate_why: dict[tuple, str] = {}
        self.rugs = RugFilter()
        self.smart_tracker = None
        self.skill_gate = None        # 🧠 SkillGate (skillgate.py), set by main
        self._skill_said: dict[tuple, float] = {}
        self._copy_wait: dict[tuple, dict] = {}      # copied buys waiting for the skills check
        self.guide_report = None      # set by main: async (mint) -> RugCheck full report (CoinData.report)
        self._guide_task: asyncio.Task | None = None
        self._guide_uids: set[int] = set()
        self._hold_n: tuple[float, dict] = (0.0, {})
        self.journal = Journal(store)
        self.gemini = gemini_gate()
        self.grok = None              # GrokCore (grok_core.py), set by main; bypassed unless the owner has Grok running
        self._task: asyncio.Task | None = None
        with store.lock:
            store.db.executescript("""
            CREATE TABLE IF NOT EXISTS agent_cfg(user_id INTEGER PRIMARY KEY, cfg TEXT NOT NULL, running INTEGER DEFAULT 0,
              last_entry REAL DEFAULT 0, started_at REAL DEFAULT 0);
            CREATE TABLE IF NOT EXISTS agent_pos(user_id INTEGER, mint TEXT, entry_usd REAL, peak_usd REAL,
              tp1_done INTEGER DEFAULT 0, opened_at REAL, PRIMARY KEY(user_id, mint));
            CREATE TABLE IF NOT EXISTS agent_src(user_id INTEGER, mint TEXT, src TEXT, opened_at REAL,
              PRIMARY KEY(user_id, mint));
            CREATE TABLE IF NOT EXISTS agent_log(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, ts REAL,
              kind TEXT, msg TEXT);
            """)
            have = {r[1] for r in store.db.execute("PRAGMA table_info(agent_pos)")}
            for col, typ in (("adds", "INTEGER DEFAULT 0"), ("last_fill_usd", "REAL"), ("ladder_ref_usd", "REAL"),
                             ("tp_steps", "INTEGER DEFAULT 0"), ("last_tp_px", "REAL"), ("stop_floor_usd", "REAL"),
                             ("flat_ref", "REAL"), ("flat_since", "REAL"), ("new_high_ts", "REAL"),
                             ("be_armed", "INTEGER DEFAULT 0"), ("free_ride_done", "INTEGER DEFAULT 0"), ("snap", "TEXT")):
                if col not in have:
                    store.db.execute(f"ALTER TABLE agent_pos ADD COLUMN {col} {typ}")
            have = {r[1] for r in store.db.execute("PRAGMA table_info(agent_cfg)")}
            for col, typ in (("resumed_at", "REAL DEFAULT 0"), ("paused_at", "REAL DEFAULT 0")):
                if col not in have:
                    store.db.execute(f"ALTER TABLE agent_cfg ADD COLUMN {col} {typ}")
            have = {r[1] for r in store.db.execute("PRAGMA table_info(agent_src)")}
            for col, typ in (("alert_src", "TEXT"), ("alert_mc", "REAL"), ("alert_ts", "REAL")):
                if col not in have:
                    store.db.execute(f"ALTER TABLE agent_src ADD COLUMN {col} {typ}")
            store.db.commit()
        self._alert_scan_ts = 0.0
        self._of_last: dict[str, float] = {}
        self.of_calls: dict[str, dict] = {}   # mint -> last 📊 sell/hold call on a held coin {action, why, ts}
        self._hv: dict[tuple, dict] = {}     # 💬 (uid, mint) -> the chat's last vote on a held coin
        self.orderflow_fp = None     # set by main: async (mint, tf, bars) -> footprint of real swaps (CoinData.orderflow_fp)
        self._bal_log: dict[int, float] = {}
        for uid, sym, fake in getattr(store, "voided", ()):
            self.log(uid, "balance", f"Removed a fake profit of {fake:+.1f} SOL on {sym}: it was sold at a wrong price. "
                                     "Balance, equity and win rate are corrected")

    # ---------------------------------------------------------- config
    def cfg(self, uid: int) -> tuple[dict, bool]:
        with self.store.lock:
            r = self.store.db.execute("SELECT cfg, running FROM agent_cfg WHERE user_id=?", (uid,)).fetchone()
        if not r:
            return default_cfg(), False
        stored = self._migrate(uid, json.loads(r["cfg"]))
        cfg = sanitize(stored)
        if cfg.get("preset") in labpresets.LAB_PRESETS:
            fresh = default_cfg(cfg["preset"])
            if stored.get("lab_pid") != fresh.get("lab_pid") or stored.get("lab_synced_at") != fresh.get("lab_synced_at"):
                # the lab file changed (new lab export): full replace, like a preset switch.
                # Manual edits on the same lab_pid/lab_synced_at are kept; re-selecting the preset resets them.
                # Open positions are untouched: they keep the exit snapshot stored on agent_pos.
                with self.store.lock:
                    self.store.db.execute("UPDATE agent_cfg SET cfg=? WHERE user_id=?", (json.dumps(fresh), uid))
                    self.store.db.commit()
                if "lab_synced_at" in stored and (stored.get("lab_synced_at") != fresh.get("lab_synced_at")
                                                  or stored.get("lab_pid") != fresh.get("lab_pid")):
                    self.log(uid, "preset", f"Preset → {PRESET_LABELS.get(cfg['preset'], cfg['preset'])} re-synced to lab "
                                            f"#{fresh.get('lab_pid')} ({fresh.get('lab_synced_at')}). Open positions keep their original exit rules")
                cfg = fresh
        return cfg, bool(r["running"])

    MIGRATIONS = ("guard_all_off", "budget_1")

    def _migrate(self, uid: int, stored: dict) -> dict:
        """One-time changes to a saved config, each applied once per user; the owner's later choices are kept."""
        with self.store.lock:
            done = {r["name"] for r in self.store.db.execute("SELECT name FROM agent_migr WHERE user_id=?", (uid,))}
            todo = [m for m in self.MIGRATIONS if m not in done]
            if not todo:
                return stored
            new = dict(stored)
            if "guard_all_off" in todo and stored.get("guard_all"):
                new["guard_all"] = False       # owner asked: Rug guard on every trade off
            if "budget_1" in todo and stored.get("budget_sol"):
                new["budget_sol"] = 1.0        # owner asked: the budget starts at 1 SOL
            if new != stored:
                stored = new
                self.store.db.execute("UPDATE agent_cfg SET cfg=? WHERE user_id=?", (json.dumps(stored), uid))
            self.store.db.executemany("INSERT OR IGNORE INTO agent_migr (user_id, name) VALUES (?, ?)", [(uid, m) for m in todo])
            self.store.db.commit()
        if "guard_all_off" in todo:
            self.log(uid, "preset", "🛡 Rug guard on every trade switched off (you asked). Turn it on again in Strategy if you want it")
        return stored

    def save_cfg(self, uid: int, patch: dict) -> dict:
        cur, running = self.cfg(uid)
        old_preset = cur.get("preset")
        new_preset = patch.get("preset")
        if new_preset in PRESETS and (len(patch) <= 1 or new_preset != old_preset):
            # Choosing a preset REPLACES the whole effective config with that preset's complete values: filters, exits,
            # every flag, size, max open. Nothing from the previous preset (or manual edits) carries over. Keys sent along
            # with a switch are the caller's explicit new values on top of the fresh preset.
            budget = cur.get("budget_sol")
            keep = {k: cur[k] for k in KEEP_ON_PRESET if k in cur}
            if len(patch) == 1:                  # picked on the Agent tab: Copy buys stays as it is
                keep.update({k: cur[k] for k in COPY_KEYS if k in cur})
            cur = default_cfg(new_preset)
            if budget is not None:
                cur["budget_sol"] = budget       # the budget is the owner's money, not part of a strategy: keep it
            cur.update(keep)                     # the owner's win-rate shield choices (ladder, rug guard, runner hold)
        cfg = sanitize({**cur, **patch})
        if "prompt" in patch and cfg.get("prompt", "") != cur.get("prompt", ""):
            cfg = sanitize({**cfg, **parse_prompt(cfg["prompt"])})  # a new prompt picks the sources
        with self.store.lock:
            self.store.db.execute("INSERT INTO agent_cfg(user_id, cfg, running) VALUES(?,?,?) "
                                  "ON CONFLICT(user_id) DO UPDATE SET cfg=excluded.cfg", (uid, json.dumps(cfg), int(running)))
            self.store.db.executemany("INSERT OR IGNORE INTO agent_migr (user_id, name) VALUES (?, ?)",
                                      [(uid, m) for m in self.MIGRATIONS])     # a saved choice is the owner's: no later switch-off
            self.store.db.commit()
        if new_preset in PRESETS and new_preset != old_preset:
            self._preset_switched(uid, old_preset, cfg)
        if not cfg.get("chat_watch") or cfg.get("mirror_only"):            # switched off: the coins the chat put on the 🔔 list go too, the owner's own stay
            self._bn[uid] = {m: e for m, e in (self._bn.get(uid) or {}).items() if not e.get("chat")}
        return cfg

    def _preset_switched(self, uid: int, old: str | None, cfg: dict) -> None:
        n_open = len(self._apos(uid))
        self._wl.pop(uid, None)
        for k in [k for k in self._watch if k[0] == uid]:
            self._watch.pop(k, None)
        for k in [k for k in self._vg if k[0] == uid]:
            self._vg.pop(k, None)
        label = PRESET_LABELS.get(cfg["preset"], cfg["preset"])
        self.log(uid, "preset", f"Preset → {label}" + (f" (was {PRESET_LABELS.get(old, old)})" if old else "")
                 + (f". {n_open} open position{'s' if n_open != 1 else ''} keep their original exit rules" if n_open else ""))
        if cfg.get("mirror_only"):
            self.log(uid, "preset", "The Agent now only copies the Lab bots that have Copy buys on: it buys and sells when they do")
        elif self.copying(cfg):
            self.log(uid, "preset", "Copy buys stays on" + (": the Agent copies the Lab bots and also looks for its own GMGN Guide coins" if cfg.get("guide_on")
                                                             else ": the Agent only copies the Lab bots. Turn Copy buys off in the Lab to use this preset's own filters"))
        chat = getattr(self, "chat", None)
        if chat is not None:
            try:
                chat.post(uid, "ori", f"Preset → {label}. All settings now match this preset"
                          + (f"; {n_open} open position{'s' if n_open != 1 else ''} keep their original exit rules." if n_open else "."))
            except Exception:  # noqa: BLE001
                log.exception("preset chat note")

    @staticmethod
    def copying(cfg: dict) -> bool:
        return bool(cfg.get("mirror_arena") or cfg.get("mirror_lab"))

    def snap_for(self, cfg: dict, cautious: bool = False, copied: bool = False) -> dict:
        snap = {k: cfg.get(k) for k in SNAP_KEYS}
        if cfg.get("guide_on") and copied:        # a Lab bot's coin: not the guide's early exits; the owner's ladder / strong hold apply
            snap.update(bleed_pct=0, copy_sell=False)
        elif cfg.get("guide_on"):           # the guide's own exits: the saved ladder / strong-coin hold pause for its trades
            snap.update(tp_ladder=[], hold_strong=False)
        if cautious:
            snap["sl"] = min(CAUTIOUS_SL_MAX, float(cfg["sl"]) * CAUTIOUS_SL_FRAC)
            snap["free_ride_pct"] = CAUTIOUS_FREE_PCT
        return snap

    def _exit_cfg(self, uid: int, mint: str, a: dict, cfg: dict) -> dict:
        """The exit rules this position was opened with (cfg overlaid with its snapshot). A position that predates
        snapshots gets one taken from the current config the first time it is seen."""
        raw = a.get("snap")
        snap = None
        if raw:
            try:
                snap = json.loads(raw)
            except (TypeError, ValueError):
                snap = None
        if snap is None:
            snap = self.snap_for(cfg)
            a["snap"] = json.dumps(snap)
            self._pos_update(uid, mint, {"snap": a["snap"]})
        # a snapshot taken before the orderflow keys existed keeps orderflow exits off (a preset switch never adds them)
        old = {k: v for k, v in _of.OF_DEFAULTS.items() if k in SNAP_KEYS and k not in snap}
        if "tp_ladder" not in snap:          # opened before the ladder existed: keep its TP1/TP2 rules
            old["tp_ladder"] = []
        if "bleed_pct" not in snap:          # opened before the 5-minute exit existed: never gains it from a preset switch
            old["bleed_pct"] = 0
        return {**cfg, **old, **snap}

    @staticmethod
    def is_custom(cfg: dict) -> bool:
        """True when choosing a preset would lose the user's own edits (budget and KEEP_ON_PRESET survive a switch)."""
        base = default_cfg(cfg.get("preset", DEFAULT_PRESET))
        return any(cfg.get(k) != v for k, v in base.items() if k != "budget_sol" and k not in KEEP_ON_PRESET)

    def reset_cfg(self, uid: int) -> dict:
        cur, _ = self.cfg(uid)
        cfg = default_cfg(cur.get("preset", DEFAULT_PRESET))
        with self.store.lock:
            self.store.db.execute("INSERT INTO agent_cfg(user_id, cfg) VALUES(?,?) "
                                  "ON CONFLICT(user_id) DO UPDATE SET cfg=excluded.cfg", (uid, json.dumps(cfg)))
            self.store.db.commit()
        return cfg

    def set_running(self, uid: int, on: bool, why: str = ""):
        cfg, _ = self.cfg(uid)
        self._wl.pop(uid, None)
        with self.store.lock:
            self.store.db.execute("INSERT INTO agent_cfg(user_id, cfg, running, started_at) VALUES(?,?,?,?) "
                                  "ON CONFLICT(user_id) DO UPDATE SET running=excluded.running, started_at=excluded.started_at, paused_at=0",
                                  (uid, json.dumps(cfg), int(on), time.time() if on else 0))
            self.store.db.commit()
        self.log(uid, "start" if on else "stop", ("Agent started: " + cfg["preset"] + " preset, scanning " + (", ".join(cfg["sources"]) or "nothing")
                                          + ((" + trading " + ", ".join(ALERT_LABEL.get(x, x) for x in cfg["alert_sources"]) + " alerts") if cfg.get("alert_mode") else "")) if on else ("Agent stopped" + (f": {why}" if why else "")))

    def running_users(self) -> list[int]:
        with self.store.lock:
            return [r[0] for r in self.store.db.execute("SELECT user_id FROM agent_cfg WHERE running=1")]

    def _tick_uids(self) -> list[int]:
        """Everyone the loop must visit: running Agents, plus stopped ones that still hold Agent trades (sells only)."""
        with self.store.lock:
            return [r[0] for r in self.store.db.execute(
                "SELECT user_id FROM agent_cfg WHERE running=1 UNION SELECT user_id FROM positions WHERE source='agent'")]

    # ------------------------------------------------------------- log
    def log(self, uid: int, kind: str, msg: str):
        with self.store.lock:
            self.store.db.execute("INSERT INTO agent_log(user_id, ts, kind, msg) VALUES(?,?,?,?)", (uid, time.time(), kind, msg))
            self.store.db.execute("DELETE FROM agent_log WHERE user_id=? AND id NOT IN "
                                  "(SELECT id FROM agent_log WHERE user_id=? ORDER BY id DESC LIMIT 300)", (uid, uid))
            self.store.db.commit()
        if self.notifier and kind in ("enter", "tp1", "tp2", "tpusd", "sl", "trail", "timeout", "stop", "rug", "rug_early", "rug_guard", "free_ride", "fade", "stale", "of_exit", "chat_exit", "chat_add"):
            try:
                asyncio.get_running_loop().create_task(self.notifier(uid, f"🤖 Paper agent: {msg}"))
            except RuntimeError:
                pass

    def logs(self, uid: int, limit: int = 150) -> list[dict]:
        with self.store.lock:
            return [dict(r) for r in self.store.db.execute(
                "SELECT ts, kind, msg FROM agent_log WHERE user_id=? ORDER BY id DESC LIMIT ?", (uid, limit))]

    # ----------------------------------------------------------- stats
    def _apos(self, uid: int) -> dict[str, dict]:
        with self.store.lock:
            return {r["mint"]: dict(r) for r in self.store.db.execute("SELECT * FROM agent_pos WHERE user_id=?", (uid,))}

    def loss_streak(self, uid: int) -> int:
        """Trailing losing agent sells since the later of: today midnight, last Start, last Resume.
        Not counted (and not resetting the streak): sells made on a suspect price, and RUG write-offs the market has
        since proven false (the coin still trades at >= 50% of the entry price on a trusted, non-drained quote)."""
        start = datetime.now().replace(hour=0, minute=0, second=0, microsecond=0).timestamp()
        with self.store.lock:
            r = self.store.db.execute("SELECT started_at, resumed_at FROM agent_cfg WHERE user_id=?", (uid,)).fetchone()
            if r:
                start = max(start, float(r["started_at"] or 0), float(r["resumed_at"] or 0))
            rows = [dict(x) for x in self.store.db.execute(
                "SELECT * FROM trades WHERE user_id=? AND source='agent' AND side='sell' AND ts>=? ORDER BY ts",
                (uid, start))]
        n = 0
        for row in rows:
            if row.get("suspect") or self._false_rug(uid, row):
                continue
            n = n + 1 if (row["pnl_sol"] or 0) < 0 else 0
        return n

    def _false_rug(self, uid: int, row: dict) -> bool:
        if row.get("reason") != "RUG":
            return False
        t = self.feed.tokens.get(row["mint"]) or {}
        px = t.get("price_usd")
        if not px or t.get("suspect") or t.get("dead_pool"):
            return False
        with self.store.lock:
            b = self.store.db.execute("SELECT price_usd FROM trades WHERE user_id=? AND mint=? AND side='buy' AND ts<=? "
                                      "ORDER BY ts DESC LIMIT 1", (uid, row["mint"], row["ts"])).fetchone()
        return bool(b and b["price_usd"] and px >= 0.5 * b["price_usd"])

    def low_balance(self, uid: int, cfg: dict) -> dict | None:
        want = float(cfg.get("size") or 0)
        bal = float(self.store.user(uid).get("balance_sol") or 0)
        if not want or bal >= want + 0.003:
            return None
        room = bal - 0.003
        entry = round(room, 4) if room >= max(0.02, want * 0.5) else None
        return {"balance": bal, "size": want, "entry": entry}

    def _balance_note(self, uid: int, cfg: dict, now: float) -> None:
        """Paper balance below the entry size: say so every 10 minutes (whether or not a coin passes), pointing to Get SOL."""
        lb = self.low_balance(uid, cfg)
        if not lb or now - self._bal_log.get(uid, 0) < 600:
            return
        self._bal_log[uid] = now
        if lb["entry"]:
            msg = (f"Paper balance {lb['balance']:.3f} SOL is below the {lb['size']:g} SOL entry size: entries shrink to "
                   f"{lb['entry']:g} SOL. Tap Get SOL (top right, +1 paper SOL per tap) to trade full size.")
        else:
            msg = (f"Not enough paper SOL: {lb['balance']:.3f} < {lb['size']:g} per entry, so the agent cannot buy. "
                   "Tap Get SOL (top right, +1 paper SOL per tap).")
        self.log(uid, "balance", msg)

    def pause_state(self, uid: int, cfg: dict | None = None) -> dict | None:
        cfg = cfg or self.cfg(uid)[0]
        with self.store.lock:
            r = self.store.db.execute("SELECT paused_at FROM agent_cfg WHERE user_id=?", (uid,)).fetchone()
        since = float((r and r["paused_at"]) or 0)
        if not since:
            return None
        mins = int(cfg.get("pause_resume_min") or 0)
        return {"since": since, "losses": int(cfg.get("pause_losses") or 0), "resume_at": since + mins * 60 if mins else None}

    def resume(self, uid: int, auto: bool = False) -> None:
        """Clear a loss-streak pause: the streak restarts counting from now."""
        now = time.time()
        with self.store.lock:
            self.store.db.execute("UPDATE agent_cfg SET resumed_at=?, paused_at=0 WHERE user_id=?", (now, uid))
            self.store.db.commit()
        self.log(uid, "resume", "Resumed new entries" + (" (auto, after the pause timer)" if auto else " (you tapped Resume)"))

    def _entries_paused(self, uid: int, cfg: dict, now: float) -> bool:
        """Loss-streak pause for NEW entries, own scanning and Copy buys alike (exits always keep running).
        Starts after pause_losses losing sells in a row, lifts itself after pause_resume_min (0 = only Resume)."""
        if cfg.get("mirror_only"):             # 🪞 Copy Lab ignores it (and lifts one that started under another preset)
            if self.pause_state(uid, cfg):
                self.resume(uid, auto=True)
            return False
        ps = self.pause_state(uid, cfg)
        if ps:
            if ps["resume_at"] and now >= ps["resume_at"]:
                self.resume(uid, auto=True)
                return False
            return True
        n = int(cfg.get("pause_losses") or 0)
        if not (n and self.loss_streak(uid) >= n):
            return False
        with self.store.lock:   # log ONCE per pause (kind "pause": shown in the log, never sent to Telegram)
            self.store.db.execute("UPDATE agent_cfg SET paused_at=? WHERE user_id=?", (now, uid))
            self.store.db.commit()
        mins = int(cfg.get("pause_resume_min") or 0)
        self.log(uid, "pause", f"Paused new entries after {n} losses in a row. Exits keep running. "
                               + (f"Auto-resume in {mins}m, or tap Resume." if mins else "Tap Resume to continue."))
        return True

    def _rug_exit_age(self, uid: int, mint: str, window_s: float, now: float | None = None) -> float | None:
        """Seconds since our last agent sell of `mint` made because it looked like a rug, if inside `window_s`; else None."""
        now = now or time.time()
        q = ",".join("?" * len(RUG_EXIT_REASONS))
        with self.store.lock:
            r = self.store.db.execute(f"SELECT MAX(ts) t FROM trades WHERE user_id=? AND mint=? AND source='agent' AND side='sell' "
                                      f"AND reason IN ({q}) AND ts>=?", (uid, mint, *RUG_EXIT_REASONS, now - window_s)).fetchone()
        return now - r["t"] if r and r["t"] else None

    def day_pnl(self, uid: int) -> float:
        start = datetime.now().replace(hour=0, minute=0, second=0, microsecond=0).timestamp()
        with self.store.lock:
            r = self.store.db.execute("SELECT COALESCE(SUM(pnl_sol),0) s FROM trades WHERE user_id=? AND source='agent' "
                                      "AND side='sell' AND ts>=?", (uid, start)).fetchone()
        return r["s"]

    def closed_stats(self, uid: int) -> dict:
        with self.store.lock:
            rows = self.store.db.execute("SELECT mint, SUM(pnl_sol) p FROM trades WHERE user_id=? AND source='agent' "
                                         "AND side='sell' GROUP BY mint", (uid,)).fetchall()
        wins = sum(1 for r in rows if (r["p"] or 0) > 0)
        return {"realized_sol": sum((r["p"] or 0) for r in rows), "closed": len(rows),
                "win_rate": round(100 * wins / len(rows)) if rows else None}

    def src_stats(self, uid: int, sources: list[str]) -> list[dict]:
        """Per scan source: tokens found now, closed trades, win rate and realised PnL (paper)."""
        with self.store.lock:
            rows = self.store.db.execute(
                "SELECT s.src src, t.mint mint, SUM(t.pnl_sol) p FROM agent_src s JOIN trades t "
                "ON t.user_id=s.user_id AND t.mint=s.mint AND t.source='agent' AND t.side='sell' AND t.ts>=s.opened_at "
                "WHERE s.user_id=? GROUP BY s.src, t.mint", (uid,)).fetchall()
        agg: dict[str, dict] = {}
        for r in rows:
            a = agg.setdefault(r["src"], {"trades": 0, "wins": 0, "pnl": 0.0})
            a["trades"] += 1
            a["wins"] += 1 if (r["p"] or 0) > 0 else 0
            a["pnl"] += r["p"] or 0.0
        counts = self._src_counts.get(uid, {})
        out = []
        for src in dict.fromkeys(list(sources) + list(agg)):
            a = agg.get(src, {"trades": 0, "wins": 0, "pnl": 0.0})
            c = counts.get(src) or {"found": 0, "pass": 0}
            out.append({"src": src, "active": src in sources, "found": c["found"], "pass": c["pass"],
                        "trades": a["trades"], "win_rate": round(100 * a["wins"] / a["trades"]) if a["trades"] else None,
                        "pnl_sol": a["pnl"]})
        return out

    def scan_line(self, uid: int, cfg: dict, cands: list) -> str:
        """Compact one-liner ("aggressive · 4/81 pass · 4 watching"); after a newline the details the log can expand:
        per-source counts, top rejects (grouped, shown with a real example) and the closest misses with exact values."""
        npass = sum(1 for c in cands if c["pass"])
        nwatch = len(self._wl.get(uid) or {}) or sum(1 for k in self._watch if k[0] == uid)
        top = top_rejects(cands)
        near = sorted((c for c in cands if not c["pass"]), key=lambda c: (len(c["fails"]), -c["score"]))[:2]
        near_s = "; ".join(f"{c['symbol']}: " + ", ".join((c.get("fail_why") or c["fails"])[:2]) for c in near if len(c["fails"]) <= 2)
        k = cfg.get("_usd_k")
        head = f"{cfg['preset']} · {npass}/{len(cands)} pass · {nwatch} watching"
        det = [f"Sources: {scan_summary(self._src_counts.get(uid, {}), cfg['sources'])}"]
        note = self.copy_note(cfg)
        if note:
            det.append(note)
        if top:
            det.append("Top reject: " + ", ".join(f"{d} ({n})" for d, n in top))
        if near_s:
            det.append(f"Near miss: {near_s}")
        if k:
            det.append(f"USD limits x{k} (SOL ${self.feed.sol_usd:.0f})")
        return head + "\n" + "\n".join(det)

    def copy_status(self) -> dict:
        tr = getattr(self, "smart_tracker", None)
        try:
            n = len(tr.wallets()) if tr else 0
        except Exception:  # noqa: BLE001
            n = 0
        return {"helius": bool(tr and tr.enabled), "wallets": n}

    def copy_note(self, cfg: dict) -> str | None:
        """Why Copy Trade cannot copy anything yet (no Helius key / no tracked wallets), else None."""
        if not cfg.get("copy_mode"):
            return None
        st = self.copy_status()
        if not st["helius"] and not st["wallets"]:
            return "Copy Trade: Helius key missing (HELIUS_API_KEY) and no tracked smart wallets, so no wallet buys are seen"
        if not st["helius"]:
            return "Copy Trade: Helius key missing (HELIUS_API_KEY), so tracked wallet buys are not being recorded"
        if not st["wallets"]:
            return "Copy Trade: no tracked smart wallets yet; add wallets in the Smart wallets tab"
        return None

    def alert_candidates(self, uid: int, cfg: dict, now: float) -> list[dict]:
        """Trade on alerts: tokens whose selected-source alert fired within alert_window_s and scored >= alert_min_score.
        Evaluated with the preset's Max MC / Min liquidity / safety caps only (ALERT_RELAX drops the entry-quality filters)."""
        tr = getattr(self, "alerts_tracker", None)
        srcs = [x for x in cfg.get("alert_sources") or [] if x in ALERT_SRCS]
        if not cfg.get("alert_mode") or tr is None:
            return []
        if now - self._alert_scan_ts >= ALERT_SCAN_S:  # alerts normally come from the tracker's 30s loop; poll faster for entries
            self._alert_scan_ts = now
            try:
                tr.scan_signals(now)
            except Exception:  # noqa: BLE001
                log.exception("alert scan")
        counts = self._src_counts.setdefault(uid, {})
        for x in srcs:
            counts["alert:" + x] = {"found": 0, "pass": 0}
        if not srcs:
            return []
        relaxed = {**cfg, **ALERT_RELAX}
        out = []
        for r in tr.fresh(srcs, cfg.get("alert_min_score") or 0, cfg.get("alert_window_s") or 60, now):
            t = self.feed.tokens.get(r["mint"])
            if not t or t.get("source") == "sample":
                continue
            ev = evaluate(t, relaxed)
            key = "alert:" + r["source"]
            counts[key]["found"] += 1
            counts[key]["pass"] += 1 if ev["pass"] else 0
            out.append({"mint": r["mint"], "symbol": t.get("symbol") or r["symbol"], "name": t.get("name"), "image": t.get("image"),
                        "mc_usd": t.get("mc_usd"), "created_ms": t.get("created_ms"), "source": key,
                        "alert_mc": r["alert_mc"], "alert_ts": r["alert_ts"], "alert_score": r["score"], **ev})
        self._grade(out, cfg)
        out.sort(key=lambda c: (not c["pass"], -c["alert_ts"]))
        return out

    def _slow_rug(self, key, tok: dict, cfg: dict, pos: dict, net_pct) -> str | None:
        """Slow rug (solanatradingbots.com 'secure' guide: top wallets selling off gradually): the top-10 holders' share
        fell >= slow_rug_drop points since we bought AND the position is in the red. A healthy pump also spreads
        holders, so winners are never sold by this. Needs holder data (refreshed every 5-10 min for held coins)."""
        drop = cfg.get("slow_rug_drop") or 0
        t10 = tok.get("top10")
        if not drop or t10 is None:
            return None
        opened = pos.get("opened_at") or 0
        base = self._top10_base.get(key)
        if not base or base[0] != opened:
            self._top10_base[key] = (opened, t10)
            return None
        if base[1] - t10 >= drop and net_pct is not None and net_pct < 0:
            return f"top-10 holders went from {base[1]:.0f}% to {t10:.0f}% while price slid ({net_pct:+.0f}%)"
        return None

    SCAN_WATCH_S = 7200     # a scanned coin stays an extra Agent source this long (2 h)

    def scan_watch(self, uid: int, mint: str, on: bool = True) -> list[str]:
        """Add/remove a pasted CA as an extra source: it goes through the same filters, confirmation watch, watchlist,
        rug checks and sizing as any scanned coin; nothing is bought that wouldn't pass. Returns the user's list."""
        sc = self._scanned.setdefault(uid, {})
        if on:
            sc[mint] = time.time()
        else:
            sc.pop(mint, None)
        return self.scanned(uid)

    def scanned(self, uid: int) -> list[str]:
        sc = self._scanned.get(uid) or {}
        now = time.time()
        for m in [m for m, ts in sc.items() if now - ts > self.SCAN_WATCH_S]:
            del sc[m]
        return list(sc)

    def scanned_mints(self) -> set:
        """Every user's watched scans and 🔔 BUY NOW watches, so the feed keeps their prices, holders and trade stream fresh."""
        return ({m for uid in list(self._scanned) for m in self.scanned(uid)}
                | {m for uid in list(self._bn) for m in self.buynow_list(uid)})

    # ---- 🔔 Auto-buy on BUY NOW (paper): the user picks coins; the Agent buys one (preset size, any preset) the first
    # time the Trade screen's orderflow call for it says BUY NOW, then normal exits (SL / TP / ladder / rug guard) run.
    BN_WATCH_S = 7200        # a watch lasts 2 h
    BN_EVERY_S = 10          # footprint call per watched coin at most this often

    def buynow_watch(self, uid: int, mint: str, on: bool = True) -> list[dict]:
        w = self._bn.setdefault(uid, {})
        if on:
            w.setdefault(mint, {"added": time.time(), "last": 0.0, "call": None, "why": "waiting for the first footprint"}).pop("chat", None)
        else:
            w.pop(mint, None)
        return self.buynow_view(uid)

    CHAT_WATCH_MAX = 5       # coins watched because the chat said BUY; when full, a new one replaces the oldest ...
    CHAT_KEEP_S = 600        # ... but only one that had its 10 minutes
    CHAT_EVERY_S = 20        # chat coins are read half as often as the owner's own (free data has a call limit)
    CHAT_AGAIN_S = 86400     # the chat does not bring back a coin the Agent bought in the last day

    def running_uids(self) -> list[int]:
        with self.store.lock:
            return [r[0] for r in self.store.db.execute("SELECT user_id FROM agent_cfg WHERE running=1")]

    def chat_filters(self, uid: int, mint: str, cfg: dict | None = None) -> tuple[str, str]:
        """Step 1 for a chat coin: the filters of the preset the owner chose. ("ok" | "wait" | "fail", why); wait = the guide's
        safety data is not in yet."""
        cfg = scaled_cfg(cfg or self.cfg(uid)[0], self.feed.sol_usd)
        t = self.feed.tokens.get(mint)
        if not t:
            return "wait", "no live data on this coin yet"
        ev = evaluate(t, cfg)
        if ev["pass"]:
            return "ok", ""
        why = (ev.get("fail_why") or ev.get("fails") or ["does not pass"])[0]
        stop = guide.walk(t, cfg, cfg.get("_sol_usd", SOL_REF_USD))["stop"] if cfg.get("guide_on") else None
        return ("wait" if stop and stop["status"] == "wait" else "fail"), why

    # ---- 💬 the chat votes on held coins (chat_manage). Votes live in memory: a restart starts counting again.
    HOLD_FIRST_S = 120       # no vote in the first 2 minutes
    HOLD_EVERY_S = 180       # then every 3 minutes ...
    HOLD_SOON_S = 60         # ... but a first EXIT, or live swaps turning to SELL, asks again after 1 minute
    HOLD_ACT_S = 120         # a vote older than this is not acted on
    HOLD_FORGET_S = 600      # a first EXIT older than this no longer counts

    def _hold_vote(self, uid: int, mint: str, opened: float) -> dict:
        v = self._hv.get((uid, mint))
        if not v or v["opened"] != opened:           # new position on this coin: start over
            v = self._hv[(uid, mint)] = {"opened": opened, "ts": 0.0, "exits": 0, "act": None}
        return v

    def chat_held(self, uid: int, now: float | None = None) -> list[dict]:
        """Held coins the chat may vote on now, longest waiting first. A coin without a fresh, confirmed price is left out."""
        now = now or time.time()
        if not self.cfg(uid)[0].get("chat_manage"):
            return []
        apos, out = self._apos(uid), []
        held = {p["mint"]: p for p in self.store.positions(uid) if p["source"] == "agent"}
        for k in [k for k in self._hv if k[0] == uid and k[1] not in held]:
            self._hv.pop(k)
        for m, p in held.items():
            a, t = apos.get(m), self.feed.tokens.get(m)
            if self._follows(a) is not None:         # an exact copy: only its bot decides
                continue
            if not a or not t or t.get("suspect") or not t.get("price_sol") or now - (t.get("price_ts") or 0) > EXIT_STALE_S:
                continue
            opened = a.get("opened_at") or now
            net = Store.estimate_net_pct(p["tokens"], p["cost_sol"], t["price_sol"], t.get("liq_usd"), self.feed.sol_usd or 0)
            if net is None or now - opened < self.HOLD_FIRST_S:
                continue
            v, group = self._hold_vote(uid, m, opened), self._group_sold(uid, m, opened, now)
            ago, exits = now - v["ts"], v["exits"] if now - v["ts"] <= self.HOLD_FORGET_S else 0
            out.append({"mint": m, "t": {**t, "mint": m}, "exits": exits, "group": group, "soon": ago >= self.HOLD_SOON_S,
                        "due": ago >= (self.HOLD_SOON_S if exits else self.HOLD_EVERY_S), "ago": ago,
                        "pos": {"net": net, "opened_at": opened, "high_ts": a.get("new_high_ts")}})
        return sorted(out, key=lambda h: -h["ago"])

    def chat_hold_vote(self, uid: int, mint: str, result: str, now: float | None = None) -> bool:
        """Keep the chat's vote on a held coin. False when it is no longer held. The Agent acts on it in its own tick."""
        now = now or time.time()
        a = self._apos(uid).get(mint)
        if not a or not self.store.position(uid, mint):
            return False
        v = self._hold_vote(uid, mint, a.get("opened_at") or now)
        before = v["exits"] if now - v["ts"] <= self.HOLD_FORGET_S else 0
        group = self._group_sold(uid, mint, v["opened"], now) if result == "exit" and not before else 0
        v["exits"] = before + 1 + bool(group) if result == "exit" else 0
        v["why"] = f"💬 Chat voted EXIT and {group} tracked wallets sold it together" if group else "💬 Chat voted EXIT twice"
        v.update(ts=now, act="exit" if v["exits"] >= 2 else "more" if result == "more" else None)
        return True

    def _group_sold(self, uid: int, mint: str, since: float, now: float) -> int:
        """🧠 How many tracked wallets sold this held coin together, lately and after we bought. 0 = no group, or the skills check is off."""
        tr = self.smart_tracker
        if tr is None or not self.cfg(uid)[0].get("skill_check"):
            return 0
        c = tr.cfg()
        n = len({x["wallet"] for x in tr.recent_sells(mint, max(since, now - c["window_min"] * 60))})
        return n if n >= max(2, c["min_wallets"]) else 0

    def _skills_no(self, uid: int, cfg: dict, mint: str, sym: str) -> str | None:
        """🧠 The skills check before a paper buy: None = go on, "wait: ..." = still checking, else why not to buy. It never says buy."""
        if not cfg.get("skill_check") or self.skill_gate is None:
            return None
        r = self.skill_gate.ask(uid, mint)
        if r is None:
            return "wait: the Agent Skills check is running"
        if r["no"]:
            return f"Agent Skills check: {r['no']}"
        now = time.time()
        if now - self._skill_said.get((uid, mint), 0) > 600:
            if len(self._skill_said) > 500:
                self._skill_said.clear()
            self._skill_said[(uid, mint)] = now
            self.log(uid, "watch", f"🧠 Agent Skills on {sym}: {r['note']}")
        return None

    def _hold_act(self, uid: int, mint: str, cfg: dict, now: float) -> str | None:
        v = self._hv.get((uid, mint))
        a = self._apos(uid).get(mint) or {}
        ok = v and cfg.get("chat_manage") and v["opened"] == a.get("opened_at") and now - v["ts"] <= self.HOLD_ACT_S
        return v["act"] if ok else None

    def _add_size(self, uid: int, mint: str, cfg: dict) -> float:
        return self._copy_size(cfg)[1] if self._src_of(uid, mint) == "mirror" else float(cfg["size"])

    def chat_add_block(self, uid: int, mint: str) -> str | None:
        """Why the chat's BUY MORE can't be done now (None = it can). Same limits as buying more on a copied coin."""
        cfg, running = self.cfg(uid)
        a, p, t = self._apos(uid).get(mint), self.store.position(uid, mint), self.feed.tokens.get(mint) or {}
        if not a or not p:
            return "it is not held"
        if self._follows(a) is not None or cfg.get("mirror_only"):
            return "the Agent copies the Lab bots exactly"
        if not running:
            return "the Agent is stopped"
        if int(a.get("adds") or 0) >= COPY_ADD_MAX:
            return "it was already bought more once"
        if self._exit_cfg(uid, mint, a, cfg).get("held_on"):
            return "its bot already sold"
        if self.pause_state(uid, cfg):
            return "the Agent is paused after losses"
        last = a.get("last_fill_usd") or a["entry_usd"]
        gain = (t["price_usd"] / last - 1) * 100 if last and t.get("price_usd") else 0
        if not COPY_ADD_GAIN <= gain <= COPY_ADD_TOP:
            return f"the price is {gain:+.0f}% from the last buy (I add only between +{COPY_ADD_GAIN:g}% and +{COPY_ADD_TOP:g}%)"
        size = self._add_size(uid, mint, cfg)
        if sum(x["cost_sol"] for x in self.store.positions(uid) if x["source"] == "agent") + size > cfg["budget_sol"] + 1e-9:
            return f"the {cfg['budget_sol']:g} SOL budget is in use"
        if float(self.store.user(uid).get("balance_sol") or 0) - 0.003 < size:
            return "the paper balance is too low"
        return None

    async def _chat_more(self, uid: int, cfg: dict, now: float) -> None:
        """💬 The chat voted BUY MORE on a held coin: add once, after the rug checks answer clean on fresh data."""
        for p in [x for x in self.store.positions(uid) if x["source"] == "agent"]:
            m, sym = p["mint"], p["symbol"] or "?"
            if self._hold_act(uid, m, cfg, now) != "more":
                continue
            tok = await self.feed.quote(m, max_age=10)
            why = self.chat_add_block(uid, m)
            if not why and (not tok or not tok.get("price_sol")):
                why = "there is no fresh price"
            if not why:
                tok = {**tok, "mint": m}
                if m in self.rugged_mints() or rugrisk.assess_tok(tok, now)["level"] != "ok":
                    why = "the rug badge is not clean"
                elif cfg.get("verify_entry", True):
                    why = eg.price_check(tok, (getattr(self.feed, "gt_px", None) or {}).get(m), {**cfg, "liq_min": 0}, time.time())[0]
            why = why or self._skills_no(uid, cfg, m, sym)
            if why and why.startswith("wait:"):
                continue                                     # the second price source is on its way: try again next tick
            self._hv[(uid, m)]["act"] = None                 # one try per vote
            why = why or await self._chat_rug_no(m, tok, cfg)
            if why:
                self.log(uid, "skip", f"💬 Chat said BUY MORE on {sym}, not done: {why}")
                continue
            a = self._apos(uid)[m]
            try:
                r = self._add_fill(uid, cfg, p, a, tok, self._add_size(uid, m, cfg), "chat add")
            except TradeError as er:
                self.log(uid, "skip", f"💬 Chat said BUY MORE on {sym}, not done: {er}")
                continue
            self._pos_update(uid, m, {"be_armed": 0})
            self.log(uid, "chat_add", f"💬 Chat voted BUY MORE on {sym}: added {r['sol']:.4f} SOL (once per coin)")

    async def _chat_rug_no(self, mint: str, tok: dict, cfg: dict) -> str | None:
        """The rug filter's no for a coin the chat wants (None = clean). No answer = no."""
        try:
            info = await self.rugs.inspect(mint, tok, max_age=120)
        except Exception:  # noqa: BLE001
            return "the rug check did not answer"
        if info.get("mint_auth") is None and info.get("rugcheck") is None:
            return "the rug check did not answer"
        return self.rugs.verdict(info, cfg)

    def _add_fill(self, uid: int, cfg: dict, p: dict, a: dict, tok: dict, size: float, reason: str) -> dict:
        """Buy more of a held coin (paper) and re-arm its take profits from the new average. Raises TradeError."""
        m, last_fill = p["mint"], a.get("last_fill_usd") or a["entry_usd"]
        r = self.store.buy(uid, tok, size, float(cfg.get("slippage") or 5), self.feed.sol_usd, source="agent", reason=reason)
        fill = r["fill_price_usd"]
        pos2 = self.store.position(uid, m) or p
        sol_usd = self.feed.sol_usd or 0
        blended = (pos2["cost_sol"] * sol_usd / pos2["tokens"]) if pos2.get("tokens") and sol_usd else fill
        self._pos_update(uid, m, {"adds": int(a.get("adds") or 0) + 1, "last_fill_usd": fill, "ladder_ref_usd": blended,
                                  "tp1_done": 0, "tp_steps": 0, "last_tp_px": None,
                                  "stop_floor_usd": max(a.get("stop_floor_usd") or 0, last_fill)})
        return r

    def chat_vote(self, uid: int, mint: str, buy: bool, half: bool = False) -> bool:
        """💬 The desk chat voted on a coin. BUY on a coin that passes the chosen preset's filters: put it on the 🔔 BUY NOW list
        (True when it was added). SKIP: take it off again, unless the owner put it there. The vote itself never buys. Works
        next to Copy buys: _buynow runs before the copying. half = a yellow (risky) coin the chat still wants, at half size."""
        w = self._bn.setdefault(uid, {})
        if not buy:
            if (w.get(mint) or {}).get("chat"):
                w.pop(mint)
            return False
        if (w.get(mint) or {}).get("chat"):
            w[mint]["half"] = half                 # a newer vote: the coin turned yellow, or is clean again
        cfg, running = self.cfg(uid)
        if not running or not cfg.get("chat_watch") or cfg.get("mirror_only") or mint in self.buynow_list(uid) or self.store.position(uid, mint) or mint in self.rugged_mints():
            return False
        with self.store.lock:
            if self.store.db.execute("SELECT 1 FROM trades WHERE user_id=? AND mint=? AND side='buy' AND source='agent' AND ts>?",
                                     (uid, mint, time.time() - self.CHAT_AGAIN_S)).fetchone():
                return False
        sym = (self.feed.tokens.get(mint) or {}).get("symbol") or mint[:5]
        state, why = self.chat_filters(uid, mint, cfg)
        if state == "fail":
            self.log(uid, "skip", f"💬 Chat said BUY on {sym}, but your {PRESET_LABELS.get(cfg['preset'], cfg['preset'])} filters say no: {why}")
            return False
        mine = sorted((e["added"], m) for m, e in w.items() if e.get("chat"))
        if len(mine) >= self.CHAT_WATCH_MAX:
            if time.time() - mine[0][0] < self.CHAT_KEEP_S:
                return False
            w.pop(mine[0][1])
        self.buynow_watch(uid, mint, True)
        w[mint].update(chat=True, half=half)
        self.log(uid, "watch", f"💬 Chat said BUY on {sym} and " + ("it passes your filters" if state == "ok" else f"your filters wait for data ({why})")
                 + ": waiting for order flow BUY NOW (up to 2 h)" + (", half size because it is risky" if half else ""))
        return True

    def buynow_list(self, uid: int) -> list[str]:
        w = self._bn.get(uid) or {}
        now = time.time()
        for m in [m for m, e in w.items() if now - e["added"] > self.BN_WATCH_S]:
            del w[m]
        return list(w)

    def buynow_view(self, uid: int) -> list[dict]:
        w = self._bn.get(uid) or {}
        out = []
        for m in self.buynow_list(uid):
            e, t = w[m], self.feed.tokens.get(m) or {}
            out.append({"mint": m, "symbol": t.get("symbol") or m[:5], "call": e["call"], "why": e["why"], "chat": bool(e.get("chat")),
                        "left_s": max(0, int(self.BN_WATCH_S - (time.time() - e["added"])))})
        return out

    async def _buynow(self, uid: int, cfg: dict, now: float) -> None:
        w = self._bn.get(uid) or {}
        if not w:
            return
        ocfg = {k: v for k, v in default_cfg("orderflow").items() if k.startswith("of_")}   # the Trade screen's rules
        for m in self.buynow_list(uid):
            e = w[m]
            if now - e["last"] < (self.CHAT_EVERY_S if e.get("chat") else self.BN_EVERY_S):
                continue
            e["last"] = now
            if self.store.position(uid, m):
                e.update(call="held", why="already holding it")
                continue
            tok = self.feed.tokens.get(m) or {}
            sym = tok.get("symbol") or m[:5]
            if m in self.rugged_mints():
                w.pop(m, None)
                self.log(uid, "skip", f"🔔 Stopped watching {sym} for BUY NOW: it was sold as a rug")
                continue
            lvl = rugrisk.assess_tok(dict(tok, mint=m), now)["level"] if tok else "ok"
            if lvl == "rug" or (e.get("chat") and lvl != "ok" and not e.get("half")):
                e.update(call="blocked", why="rug badge is red" if lvl == "rug" else "rug badge is not clean")
                continue
            if e.get("chat"):                       # the preset's own filters again, on today's numbers
                state, why = self.chat_filters(uid, m, cfg)
                if state != "ok":
                    e.update(call="wait", why=f"your preset's filters: {why}")
                    if cfg.get("guide_on") and tok and (self._guide_task is None or self._guide_task.done()) \
                            and guide.wants_data(tok, guide.walk(tok, cfg, self.feed.sol_usd or SOL_REF_USD), now):
                        self._guide_task = asyncio.create_task(self.guide_fetch(m, scaled_cfg(cfg, self.feed.sol_usd)))
                    continue
            fp = await self._of_footprint(m, {**ocfg, "of_tf": "auto"})
            call = _of.now_call(fp, ocfg)
            tf = _of.TF_LABEL.get(_of.tf_for_token(tok, now), "1m")
            e.update(call=(call or {}).get("action") or "wait", why=f"{tf}: " + ((call or {}).get("why") or "no swap data yet"))
            if e["call"] != "buy":
                continue
            if len(self._apos(uid)) >= self.slots(cfg):
                e["why"] += f" (BUY NOW, but max open {self.slots(cfg)} reached)"
                continue
            if self._entries_paused(uid, cfg, now):
                e["why"] += " (BUY NOW, but the Agent is paused after losses)"
                continue
            size = float(cfg["size"]) * (0.5 if e.get("half") else 1)
            if sum(p["cost_sol"] for p in self.store.positions(uid) if p["source"] == "agent") + size > cfg["budget_sol"] + 1e-9:
                e["why"] += f" (BUY NOW, but the {cfg['budget_sol']:g} SOL budget is in use)"
                continue
            if cfg.get("rug_filter", True) or e.get("chat"):      # a coin from the chat is always checked, whatever the preset
                try:
                    bad = await self._chat_rug_no(m, tok, cfg) if e.get("chat") else self.rugs.verdict(await self.rugs.inspect(m, tok), cfg)
                except Exception:  # noqa: BLE001
                    bad = None
                if not bad and e.get("chat"):                 # the check just filled in new facts: look at the badge again
                    lvl = rugrisk.assess(dict(tok, mint=m), time.time())["level"] if e.get("half") else "ok"
                    bad = "red" if lvl == "rug" else None
                if bad:
                    e.update(call="blocked", why=f"BUY NOW, but the rug filter says no ({bad})")
                    continue
            no = self._skills_no(uid, cfg, m, sym)
            if no and no.startswith("wait:"):
                e.update(call="wait", why="BUY NOW, but first the Agent Skills check has to finish", last=now - self.CHAT_EVERY_S)
                continue
            if no:
                e.update(call="blocked", why=f"BUY NOW, but the {no}")
                continue
            try:
                await self._direct_buy(uid, m, cfg, src="buynow", reason="buynow", size=size,
                                       why=("💬 Chat said BUY, then " if e.get("chat") else "") + f"🔔 BUY NOW on {sym} ({e['why']})"
                                       + (", half size because it is risky" if e.get("half") else ""))
            except TradeError as er:
                e["why"] += f" (BUY NOW, but could not buy: {er})"
                continue
            w.pop(m, None)                               # one buy per watch

    def candidates(self, uid: int, cfg: dict | None = None) -> list[dict]:
        cfg = cfg or self.cfg(uid)[0]
        seen, out = set(), []
        bonus = getattr(self, "smart_bonus", None)
        if bonus is not None:
            cfg = {**cfg, "smart_bonus": bonus}
        tr = getattr(self, "smart_tracker", None)
        counts: dict[str, dict] = {}
        scan_list = self.scanned(uid)
        hold = self._smart_holding() if cfg.get("guide_on") else {}
        for src in (["scan"] if scan_list else []) + list(cfg["sources"]):
            counts[src] = {"found": 0, "pass": 0}
            if src == "scan":
                mints = scan_list
            elif src == "smart":
                if cfg.get("copy_mode") and tr:
                    # Copy Trade looks back copy_max_age_s (independent of the Smart wallets "window" setting)
                    lim = float(cfg.get("copy_max_age_s") or 180)
                    tnow = time.time()
                    mints = [x["mint"] for x in tr.recent_buys(hours=max(24, lim / 3600), now=tnow) if tnow - x["last_ts"] <= lim]
                    if cfg.get("copy_wallets"):      # picked wallets only (recent_buys above still refreshes smart_n)
                        mints = tr.buys_by(cfg["copy_wallets"], tnow - lim)
                else:
                    mints = tr.window_mints() if tr else [m for m, t in self.feed.tokens.items()
                                                          if t.get("smart_last_ts") or t.get("smart")]
            elif src == "momentum":
                mints = list(dict.fromkeys(whale_mints(self.feed.tokens)[:40] + volume_breakout_mints(self.feed.tokens)[:40]))[:60]
            elif src == "heaters":
                mints = rank_heaters(self.feed.tokens)[:40]
            elif src == "liquidity":
                mints = liquidity_inflow_mints(self.feed.tokens)[:60]
            elif src == "social":
                mints = social_mints(self.feed.tokens)[:60]
            elif src == "early":
                mints = early_mints(self.feed.tokens)[:40]
            else:  # new, stretch, migrated, trending
                mints = self.feed.lists.get(src, [])[:80]
            for m in mints:
                if m in seen:
                    continue
                seen.add(m)
                t = self.feed.tokens.get(m)
                if not t or t.get("source") == "sample":
                    continue
                if cfg.get("guide_on"):
                    t["smart_hold"] = hold.get(m, 0)
                ev = evaluate(t, cfg)
                counts[src]["found"] += 1
                counts[src]["pass"] += 1 if ev["pass"] else 0
                out.append({"mint": m, "symbol": t.get("symbol"), "name": t.get("name"), "image": t.get("image"),
                            "mc_usd": t.get("mc_usd"), "created_ms": t.get("created_ms"), "source": src,
                            "dex": t.get("dex") or "", "liq_usd": t.get("liq_usd"), **ev})
        self._grade(cands=out, cfg=cfg)
        out.sort(key=lambda c: (not c["pass"], -c["can_pass"]))
        self._src_counts[uid] = counts
        return out

    # ---- 📘 GMGN Guide: safety lookups and journal
    def _smart_holding(self) -> dict:
        now = time.time()
        if self.smart_tracker is not None and now - self._hold_n[0] > 15:
            self._hold_n = (now, self.smart_tracker.holding_counts(now))
        return self._hold_n[1]

    async def guide_fetch(self, mint: str, cfg: dict | None = None, early_s: float = 60) -> None:
        """Fill in the safety data guide.py needs. A source that is down leaves the field unknown: the coin keeps waiting."""
        t = self.feed.tokens.get(mint)
        if t is None:
            return
        t["guide_at"] = time.time()
        helius = getattr(self.feed, "helius", None)
        snipe = bool(cfg and helius is not None and helius.enabled)
        if snipe and not t.get("sniper_tried"):          # hold the coin until its first sniper check is done (2 minutes at most)
            t["sniper_until"] = time.time() + guide.SNIPER_WAIT_S
        try:
            await self.rugs.inspect(mint, t, max_age=guide.RETRY_S - 10)
        except Exception as e:  # noqa: BLE001
            log.warning("guide chain check: %s", type(e).__name__)
        try:
            rep = await self.guide_report(mint) if self.guide_report else None
        except Exception as e:  # noqa: BLE001
            log.warning("guide report: %s", type(e).__name__)
            rep = None
        if rep:
            f = report_facts(rep, t)
            for k, v in (("guide_top1", f["top1"]), ("guide_top10", f["top10"]), ("lp_locked_pct", f["lp_locked_pct"])):
                if v is not None:
                    t[k] = v
            if t.get("holders") is None and rep.get("totalHolders"):
                t["holders"] = rep["totalHolders"]
        if snipe and rep:
            await self._guide_snipers(t, rep, cfg, helius, early_s)

    async def _guide_snipers(self, t: dict, rep: dict, cfg: dict, helius, early_s: float) -> None:
        """Estimate what launch snipers still hold, only for a coin that passes every other step (about 20 Helius credits)."""
        stop = guide.walk(t, cfg, cfg.get("_sol_usd", SOL_REF_USD))["stop"]
        if stop and stop["k"] != "snipers":
            return
        accs = snipers.accounts(rep, report_pools(rep, t))
        try:
            await asyncio.wait_for(snipers.look(accs, helius), early_s)
        except asyncio.TimeoutError:
            pass                                         # accounts already read are kept for the next try
        except Exception as e:  # noqa: BLE001
            log.warning("guide snipers: %s", type(e).__name__)
        est = snipers.summarize(accs, t["created_ms"] / 1000 if t.get("created_ms") else None)
        if est:
            t["snipers_est"] = est
        if est or early_s >= 60:
            t["sniper_tried"], t["sniper_until"] = True, 0

    def _guide_next(self, cfg: dict, cands: list, now: float) -> None:
        """Look up one coin at a time in the background, so a slow answer never delays a sell."""
        if self._guide_task and not self._guide_task.done():
            return
        for c in cands:
            t = self.feed.tokens.get(c["mint"])
            if t and guide.wants_data(t, {"stop": c.get("stop")}, now):
                self._guide_task = asyncio.create_task(self.guide_fetch(c["mint"], cfg))
                return

    def _journal_scan(self, uid: int, cands: list, held: set, now: float) -> None:
        self.journal.note_many(uid, [
            {"mint": c["mint"], "sym": c.get("symbol"), "verdict": "wait" if s["status"] == "wait" else "skip", "step": s["n"],
             "rule": s["label"], "why": s["text"], "mc": c.get("mc_usd")}
            for c in cands if (s := c.get("stop")) and c["mint"] not in held], now)

    def _journal_entry(self, uid: int, mint: str, sym: str, why: str, verdict: str = "skip") -> None:
        """A coin that passed the steps was bought, or refused by a last entry check. Guide users only."""
        if uid in self._guide_uids:
            mc = (self.feed.tokens.get(mint) or {}).get("mc_usd")
            self.journal.note(uid, mint, sym, verdict, 5, "Bought" if verdict == "buy" else "Entry check", why, mc, time.time())

    def rugged_mints(self) -> set:
        """Mints the alert tracker marked as rugs (refreshed every 30s)."""
        ts, cached = self._rug_mints
        now = time.time()
        if now - ts < 30:
            return cached
        out = set()
        try:
            with self.store.lock:
                out = {r[0] for r in self.store.db.execute("SELECT DISTINCT mint FROM alerts WHERE status='rug'")}
        except Exception:  # noqa: BLE001  (no alerts table yet)
            out = set()
        self._rug_mints = (now, out)
        return out

    def _grade(self, cands: list, cfg: dict, now: float | None = None) -> None:
        """Adjust each candidate's score for tradeability (see watchlife.tradeability) and update peak market caps."""
        now = now or time.time()
        floor = desk_min_mc(cfg, getattr(self.feed, "sol_usd", None))
        rugs = self.rugged_mints()
        for c in cands:
            t = self.feed.tokens.get(c["mint"]) or {}
            e = self.peaks.update(c["mint"], t.get("mc_usd") or c.get("mc_usd"), now)
            g = tradeability(c, t, cfg, e, floor, now, c["mint"] in rugs)
            c.update(g)
            c["desk_min_mc"] = floor
            hop = g["unfixable"] or (g["age_min"] is not None and g["age_min"] >= 480)
            c["hopeless"] = bool(hop and not c.get("pass"))


    # ------------------------------------------------------------ watchlist
    EVICT_COOLDOWN_S = 900   # an evicted coin is not put back on the watchlist for this long (unless it passes again)

    @staticmethod
    def _watchable(c: dict, cfg: dict) -> bool:
        """Passing tokens, plus near-misses (raw score close to min_score, few fails, not rugged) that may qualify soon."""
        if c["pass"]:
            return True
        if c.get("unfixable") or c.get("rug"):
            return False
        if c.get("raw_score", c["score"]) < cfg["min_score"] - WATCH_NEAR_PTS or len(c["fails"]) > 2:
            return False
        return not any(k["k"] == "rug" and k["ok"] is False for k in c["checks"])

    def _wl_evict_reason(self, c: dict, t: dict, cfg: dict, now: float) -> str | None:
        """Why a watched coin should leave the list now. None = keep it.
        Unfixable (too old, MC out of range, below desk min MC) and rugs leave right away. Peaked (50%+ under the observed
        peak) or dead 5m volume (2 checks in a row) leave unless the chart shows recovery signs. A coin still making new
        highs ("Running") is never evicted as peaked."""
        c["recovering"] = None
        if c.get("rug"):
            return "rug"
        if not c["pass"]:
            bad = [f for f in c["fails"] if f in ("too old", "MC out of range")]
            if c.get("unfixable"):
                return bad[0] if bad else ((c.get("notes") or ["cannot qualify"])[0])
        e = self.peaks.d.get(c["mint"])
        if e is None or c.get("running"):
            return None
        dying = c.get("peaked") or e.get("dead", 0) >= 2
        if dying:
            signs = recovery_signs(t, e, now)
            if signs:
                c["recovering"] = signs
                return None
            return f"peaked: {c.get('off_peak_pct', 0):.0f}% off peak" if c.get("peaked") else "volume dead"
        return None

    def _count_dead(self, mints, now: float) -> None:
        """One dead-volume strike count per scan, per coin."""
        for m in mints:
            e = self.peaks.d.get(m)
            if e is None or e.get("dead_ts") == now:
                continue
            v5 = (self.feed.tokens.get(m) or {}).get("vol_m5")
            e["dead"] = e.get("dead", 0) + 1 if (v5 is not None and v5 < DEAD_VOL_USD) else 0
            e["dead_ts"] = now

    def _wl_annotate(self, uid: int, cfg: dict, confirmed: set | None, now: float):
        need = cfg.get("confirm_s") or 0
        for m, e in self._wl.get(uid, {}).items():
            if e["pass"]:
                w = self._watch.get((uid, m))
                if confirmed is not None and m in confirmed:
                    e["state"], e["why"] = "ready", "passes and confirmed, entering when a slot is free"
                elif cfg.get("ind_gate") and self._gate_why.get((uid, m)):
                    e["state"], e["why"] = "confirming", "momentum gate: " + self._gate_why[(uid, m)]
                elif w:
                    e["state"], e["why"] = "confirming", f"holding the filters {now - w['t0']:.0f}/{need}s"
                else:
                    e["state"], e["why"] = "confirming", "waiting for the first price"
            else:
                e["state"], e["why"] = "waiting", fail_text(e)
            if e.get("recovering"):
                e["why"] = "recovering: " + ", ".join(e["recovering"][:2]) + " · " + e["why"]

    def _watchlist(self, uid: int, cfg: dict, cands: list, held: set, now: float) -> None:
        """Keep the best matches for the search prompt on a watchlist and wait for them to qualify.
        Ranking: coins that can still pass (passing first, then running ↗, then adjusted score), then relevance to the
        prompt. Coins that can never qualify (too old, MC out of range, below the desk min MC, rugs) and peaked/dying coins
        with no recovery signs are evicted. Tokens stay on the list for WATCHLIST_TTL_S after they leave the scan lists.
        Entries still go through the normal filters, confirmation watch and rug checks; the list only decides who we keep
        waiting on."""
        wl = self._wl.setdefault(uid, {})
        n = int(cfg.get("watch_max") or 0)
        if n <= 0:
            wl.clear()
            return
        evicted = self._wl_evicted.setdefault(uid, {})
        for m in [m for m, ts in evicted.items() if now - ts > self.EVICT_COOLDOWN_S]:
            del evicted[m]
        prompt = cfg.get("prompt") or ""
        psrc = set(prompt_found(prompt))
        terms = prompt_terms(prompt)
        sig = compute_signals(self.feed.tokens, now) if psrc else {}
        pool: dict[str, tuple] = {}
        listed = set()
        gone: dict[str, str] = {}
        self._count_dead({c["mint"] for c in cands} | set(wl), now)
        for c in cands:
            if c["mint"] in held or not self._watchable(c, cfg):
                continue
            if c["mint"] in evicted and not c["pass"]:
                continue
            listed.add(c["mint"])
            t = self.feed.tokens.get(c["mint"]) or {}
            why = self._wl_evict_reason(c, t, cfg, now)
            if why:
                gone[c["mint"]] = why
                continue
            pool[c["mint"]] = (c, relevance(c, t, psrc, terms, sig.get(c["mint"], {})), False)
        for m, e in list(wl.items()):          # sticky: still-fresh tokens that dropped out of the lists
            t = self.feed.tokens.get(m)
            if m in pool or m in gone or m in held or not t or now - e["seen"] > WATCHLIST_TTL_S or t.get("source") == "sample":
                continue
            c = {"mint": m, "symbol": t.get("symbol"), "name": t.get("name"), "image": t.get("image"),
                 "mc_usd": t.get("mc_usd"), "created_ms": t.get("created_ms"), "source": e["source"], **evaluate(t, cfg)}
            self._grade([c], cfg, now)
            if self._watchable(c, cfg):
                why = self._wl_evict_reason(c, t, cfg, now)
                if why:
                    gone[m] = why
                    continue
                pool[m] = (c, relevance(c, t, psrc, terms, sig.get(m, {})), True)
        for m, why in gone.items():
            if m in wl:
                self._watch_note(uid, "rm", m, f"Removed {wl[m].get('symbol') or '?'} from the watchlist: {why}")
            evicted[m] = now
        ranked = sorted(pool.values(), key=lambda p: (not p[0]["pass"], not p[0].get("running"), -p[1],
                                                      -p[0].get("can_pass", p[0]["score"])))[:n]
        new, logged = {}, 0
        for rank, (c, rel, sticky) in enumerate(ranked):
            m = c["mint"]
            old = wl.get(m)
            new[m] = {"mint": m, "symbol": c.get("symbol"), "image": c.get("image"), "source": c.get("source"),
                      "mc_usd": c.get("mc_usd"), "created_ms": c.get("created_ms"), "score": c["score"], "pass": c["pass"],
                      "raw_score": c.get("raw_score", c["score"]), "blocked": bool(c.get("blocked")),
                      "running": bool(c.get("running")), "peak_mc": c.get("peak_mc"), "off_peak_pct": c.get("off_peak_pct"),
                      "recovering": c.get("recovering"),
                      "fails": c["fails"], "fail_why": c.get("fail_why") or [], "rel": rel, "match": bool(rel and (psrc or terms)), "rank": rank,
                      "added": old["added"] if old else now, "seen": old["seen"] if (old and m not in listed) else now,
                      "state": "waiting", "why": "", "_checked": now}
            if sticky:
                cands.append(c)                 # keep evaluating it for entry even though the lists dropped it
            if not old and logged < 3 and self._watch_note(uid, "add", m, f"Watching {c.get('symbol') or '?'} (score {c['score']}"
                         + (", matches your search" if new[m]["match"] else "")
                         + ("" if c["pass"] else f", waiting for: {c['fails'][0]}") + ")"):
                logged += 1
        wl.clear()
        wl.update(new)
        cands.sort(key=lambda c: (not c["pass"], -c.get("can_pass", c["score"])))
        self._wl_annotate(uid, cfg, None, now)

    @staticmethod
    def _verdict_cfg(cfg: dict) -> dict:
        """The quick rug check may count the pool as a holder; the guide's steps 2-3 already judged holders without pools."""
        return {**cfg, "max_top10": 100, "max_whale": 100} if cfg.get("guide_on") else cfg

    async def _verify_entry(self, uid: int, cfg: dict, c: dict, tok: dict | None, now: float) -> str:
        """Entry verification gate (see entrygate.py) -> 'ok' | 'wait' | 'skip'. Logs exactly one line per decision:
        '✅ verified SYM: ...' or '⛔ skipped SYM: reason'. Waiting is silent."""
        m, sym = c["mint"], c.get("symbol") or "?"
        key = (uid, m)
        w = self._vg.get(key)
        gt = (getattr(self.feed, "gt_px", None) or {}).get(m)

        def skip(why: str) -> str:
            self._vg.pop(key, None)
            self._watch.pop(key, None)
            self._skip_until[key] = now + VERIFY_SKIP_S
            self.log(uid, "skip", f"⛔ skipped {sym}: {why}")
            self._journal_entry(uid, m, sym, why)
            return "skip"

        if tok is not None:
            tok.setdefault("mint", m)
        prob, pdet = eg.price_check(tok, gt, cfg, now)
        if prob and not prob.startswith("wait:"):
            if prob.startswith("price ") and prob.endswith("s)") and w is None:
                return "wait"            # quote just a bit old before the window even started: try next tick
            return skip(prob)
        chase = eg.chase_check(tok, cfg, now, [w["low"]] if w else None)
        if chase:
            return skip(chase)
        if w is None:
            self._vg[key] = eg.start_window(tok, now)
            if hasattr(self.feed, "xflag"):
                self.feed.xflag[m] = now          # ask the cross-check loop for a GeckoTerminal price on it
            return "wait"
        eg.observe(w, tok)
        if prob:                                   # still no second source
            return skip(prob[5:] + f" after {now - w['t0']:.0f}s") if now - w["t0"] > eg.ENTRY_WAIT_MAX_S else "wait"
        wp, wdet = eg.window_check(w, tok, cfg, now)
        if wp == "wait":
            return "wait"
        if wp:
            return skip(wp)
        if cfg.get("rug_filter", True):           # rug safety recheck right before the buy (fresh, not the 10-min cache)
            info = await self.rugs.inspect(m, tok, max_age=RUG_RECHECK_S)
            why = self.rugs.verdict(info, self._verdict_cfg(cfg))
            if why:
                self._journal_entry(uid, m, sym, f"rug check ({why})")
                self._skip_until[key] = now + RUG_SKIP_COOLDOWN_S
                self._vg.pop(key, None)
                self.log(uid, "skip", f"⛔ skipped {sym}: rug check ({why})")
                shield.note_skip(uid, m, sym, cfg.get("size") or 0, now)   # Scam shield bookkeeping only
                return "skip"
        self._vg.pop(key, None)
        self.log(uid, "verify", f"✅ verified {sym}: {pdet}; {wdet}" + ("; rug check ok" if cfg.get("rug_filter", True) else ""))
        return "ok"

    def _watch_note(self, uid: int, what: str, mint: str, msg: str) -> bool:
        """Watch add/remove lines: at most one per coin per WATCH_NOTE_S (a coin flapping in and out of the list
        by rank used to log 'Watching X' / 'Removed X' every few seconds)."""
        now = time.time()
        key = (uid, "wl", mint)
        last = self._watch_log.get(key)
        if last and now - last[0] < WATCH_NOTE_S:
            return False
        self._watch_log[key] = (now, what)
        self.log(uid, "watch", msg)
        return True

    def watchlist(self, uid: int) -> list[dict]:
        return sorted(self._wl.get(uid, {}).values(), key=lambda e: e["rank"])

    def view(self, uid: int) -> dict:
        cfg, running = self.cfg(uid)
        apos = self._apos(uid)
        pos = []
        unreal = 0.0
        with self.store.lock:
            asrc = {r["mint"]: (r["alert_src"], r["alert_mc"]) for r in self.store.db.execute(
                "SELECT mint, alert_src, alert_mc FROM agent_src WHERE user_id=?", (uid,))}
        for p in self.store.positions(uid):
            if p["source"] != "agent":
                continue
            a = apos.get(p["mint"], {})
            t = self.feed.tokens.get(p["mint"]) or {}
            px = t.get("price_usd")
            val = p["tokens"] * px / self.feed.sol_usd if px and self.feed.sol_usd else None
            if val is not None and price_problem(t, val / (p["cost_sol"] or 1e-9)):
                val = None                        # a wrong price is not profit
            if val is not None:
                unreal += val - p["cost_sol"]
            net = Store.estimate_net_pct(p["tokens"], p["cost_sol"], t.get("price_sol"), t.get("liq_usd"), self.feed.sol_usd)
            oc = self.of_calls.get(p["mint"])
            pos.append({"of_call": oc if oc and time.time() - oc["ts"] < 120 else None,
                        "mint": p["mint"], "symbol": p["symbol"], "image": p["image"], "cost_sol": p["cost_sol"],
                        "value_sol": val, "pnl_pct": net, "suspect": bool(t.get("suspect")), "price_src": t.get("price_src"),
                        "price_age": round(time.time() - t["price_ts"], 1) if t.get("price_ts") else None,
                        "tp1_done": bool(a.get("tp1_done")), "opened_at": a.get("opened_at") or p["opened_at"],
                        "alert": (asrc.get(p["mint"]) or (None, None))[0], "alert_mc": (asrc.get(p["mint"]) or (None, None))[1]})
        cs = self.closed_stats(uid)
        exact = bool(cfg.get("mirror_only"))       # 🪞 Copy Lab: the Agent's own candidates mean nothing, the copied bots' do
        cands = [] if exact else self._cands.get(uid) or self.candidates(uid, scaled_cfg(cfg, self.feed.sol_usd))
        return {"copylab": self._copy_card(uid, cfg) if exact else None, "cfg": cfg, "running": running, "custom": self.is_custom(cfg), "presets": {k: default_cfg(k) for k in PRESETS}, "positions": pos,
                "candidates": cands[:25], "shield": shield.view(uid), "dev_record": _dev_record(), "watchlist": self.watchlist(uid), "log": self.logs(uid), "src_stats": self.src_stats(uid, list(cfg["sources"]) + (["alert:" + x for x in cfg.get("alert_sources") or []] if cfg.get("alert_mode") else [])),
                "stats": {"pnl_sol": cs["realized_sol"] + unreal, "realized_sol": cs["realized_sol"], "unrealized_sol": unreal,
                          "win_rate": cs["win_rate"], "closed": cs["closed"], "open": len(pos), "max_open": self.slots(cfg),
                          "deployed_sol": sum(p["cost_sol"] for p in pos), "budget_sol": cfg["budget_sol"],
                          "day_pnl_sol": self.day_pnl(uid), "day_limit_sol": cfg["budget_sol"] * cfg["day_loss_pct"] / 100},
                "sol_usd": self.feed.sol_usd, "feed": self.feed.status.get("source"), "balance_sol": self.store.user(uid).get("balance_sol"),
                "ai": self.gemini.status(bool(cfg.get("ai_gate"))),
                "paused": self.pause_state(uid, cfg), "low_balance": self.low_balance(uid, cfg),
                "smart": self.copy_status(), "copy_note": self.copy_note(cfg), "buynow": self.buynow_view(uid),
                "journal": self.journal.view(uid),
                "limits": effective_limits(cfg, self.feed.sol_usd)}

    def _copy_card(self, uid: int, cfg: dict) -> dict | None:
        """🪞 Copy Lab's card: the copied bots, their coins and what they might buy next. Display only."""
        try:
            mine = {p["mint"] for p in self.store.positions(uid) if p["source"] == "agent"}
            return copyview.view(self._mirror_slots(cfg) if cfg.get("mirror_arena") else [], list(cfg.get("mirror_lab") or ()),
                                 self.mirror_source() if self.mirror_source else None, self.lab_source() if self.lab_source else None,
                                 (self.lab_cands() if self.lab_cands else None) or {}, self.feed.tokens, mine, time.time(),
                                 lambda n: self.LAB_NAMES.get(n, n), track=self._near_track)
        except Exception:  # noqa: BLE001  the card must never take the Agent page down
            log.exception("copy card")
            return None

    # ------------------------------------------------------------ loop

    def _pos_update(self, uid, mint, upd: dict) -> None:
        if not upd:
            return
        cols = ", ".join(f"{k}=?" for k in upd)
        with self.store.lock:
            self.store.db.execute(f"UPDATE agent_pos SET {cols} WHERE user_id=? AND mint=?", (*upd.values(), uid, mint))
            self.store.db.commit()

    @staticmethod
    def _quiet(t: dict) -> bool:
        """Little trading: 5m volume near dead, or very few 5m trades. Unknown = not quiet (never sell on missing data)."""
        v5 = t.get("vol_m5")
        b, sl = t.get("buys_m5"), t.get("sells_m5")
        if v5 is None and b is None and sl is None:
            return False
        if v5 is not None and v5 < FLAT_DEAD_VOL_USD:
            return True
        return b is not None and sl is not None and (b + sl) <= 3
    def last_closed_round(self, uid: int, mint: str) -> dict | None:
        """Net realized PnL of the last fully closed agent round on this mint. None if still open or never closed."""
        if self.store.position(uid, mint):
            return None
        with self.store.lock:
            rows = self.store.db.execute(
                "SELECT side, sol, pnl_sol, ts, reason FROM trades WHERE user_id=? AND mint=? AND source='agent' "
                "ORDER BY ts, rowid", (uid, mint)).fetchall()
        buy_sol = pnl = 0.0
        ts = None
        rug = False
        last = None
        for r in rows:
            if r["side"] == "buy":
                if ts is not None:
                    last = {"pnl_sol": pnl, "pnl_pct": (100.0 * pnl / buy_sol) if buy_sol else 0.0, "ts": ts, "rug": rug}
                buy_sol = float(r["sol"] or 0)
                pnl, ts, rug = 0.0, r["ts"], False
            elif r["side"] == "sell" and buy_sol:
                pnl += float(r["pnl_sol"] or 0)
                ts = r["ts"]
                if r["reason"] == "RUG":
                    rug = True
        if ts is not None:
            last = {"pnl_sol": pnl, "pnl_pct": (100.0 * pnl / buy_sol) if buy_sol else 0.0, "ts": ts, "rug": rug}
        return last

    def _clear_pos(self, uid, mint):
        with self.store.lock:
            self.store.db.execute("DELETE FROM agent_pos WHERE user_id=? AND mint=?", (uid, mint))
            self.store.db.commit()
        self._fail.pop((uid, mint), None)
        self._late_sell.pop((uid, mint), None)

    def _rug(self, uid, mint, sym, tok, why: str = "liquidity gone", drained: bool = False):
        tok = dict(tok or {})
        tok.setdefault("mint", mint)
        tok.setdefault("symbol", sym)
        r = self.store.write_off(uid, tok, self.feed.sol_usd, source="agent", drained=drained)
        self.store.agent_seen(uid, mint)
        self._clear_pos(uid, mint)
        self._fail.pop((uid, mint), None)
        self._rugc.pop((uid, mint), None)
        self._rug_hint.pop((uid, mint), None)
        self.log(uid, "rug", f"RUG {sym}: {why}; wrote off {r['pnl_sol']:+.4f} SOL")
        return True

    def _rug_confirmed(self, key, mint: str, a: dict, tok: dict | None, now: float) -> bool:
        """Rug = a SECOND source (GeckoTerminal pool reserve/price) agrees the pool is drained, on 2 checks >= 20s apart.
        Unknown liquidity is unknown, not drained; a missing DexScreener quote alone never writes a position off."""
        gt = (getattr(self.feed, "gt_px", None) or {}).get(mint)
        entry = a.get("entry_usd") or 0
        gt_bad = bool(gt and not gt.get("stale") and now - (gt.get("ts") or 0) <= 120 and (
            (gt.get("reserve") is not None and gt["reserve"] < RUG_MIN_LIQ) or (entry and gt.get("price") and gt["price"] < entry * 0.1)))
        hint = now - self._rug_hint.get(key, 0) <= RUG_HINT_S        # our own sell simulation already showed ~100% impact
        ds_bad = hint or tok is None or bool(tok.get("dead_pool")) or not tok.get("price_usd") or (
            entry and tok.get("price_usd") and tok["price_usd"] < entry * 0.1)
        if not (gt_bad and ds_bad):
            self._rugc.pop(key, None)
            return False
        if hint:
            return True                                              # second source agrees: one reading is enough
        seen = self._rugc.setdefault(key, [])
        if not seen or gt["ts"] - seen[-1] >= 1:
            seen.append(gt["ts"])
        return len(seen) >= 2 and seen[-1] - seen[0] >= RUG_CONFIRM_GAP_S

    def _pg_seed(self, key, tok: dict | None, now: float) -> None:
        """First post-buy sample, taken at the buy itself, so a drain on the very next tick is already visible."""
        t = tok or {}
        self._pg[key] = {"liq_hi": t.get("liq_usd") or None, "px": [(now, t.get("price_usd"))], "unk": 0, "at": now}

    def _post_guard(self, key, tok: dict, cfg: dict, now: float, net: float | None = None, a: dict | None = None,
                    liq_only: bool = False) -> str | None:
        """Plain-English reason to sell a copied position NOW because it looks like a rug in progress (or is about to be),
        else None. Once the position is in profit (net >= pg_profit_pct) the limits tighten and the early-warning signs
        count too, so a winner is ridden but its profit is locked before the rug. Unknown data is never a reason by itself
        except liquidity that was known and then stays missing."""
        st = self._pg.get(key)
        if st is None:
            self._pg_seed(key, tok, now)
            return None
        liq, px = tok.get("liq_usd"), tok.get("price_usd")
        if liq:
            st["liq_hi"] = max(st["liq_hi"] or 0.0, liq)
            st["unk"] = 0
        elif st["liq_hi"]:
            st["unk"] += 1
        if px and not tok.get("suspect"):
            st["px"].append((now, px))
        st["px"] = [(t, v) for t, v in st["px"] if now - t <= PG_DUMP_S and v]
        # Tier is recomputed every tick: a winner that reverses under the profit line gets the normal limits again,
        # so a small dip on a losing position no longer triggers the tight profit-tier exit.
        won = net is not None and net >= float(cfg.get("pg_profit_pct") or 10)
        st["won"] = won
        pre = f"in profit ({net:+.0f}% net), " if won and net is not None else ("was in profit, " if won else "")
        drop = float(cfg.get("pg_liq_drop_profit_pct") or 10) if won else float(cfg.get("pg_liq_drop_pct") or 25)
        if liq and st["liq_hi"] and liq <= st["liq_hi"] * (1 - drop / 100):
            return pre + f"liquidity fell {100 * (1 - liq / st['liq_hi']):.0f}% since the buy (${st['liq_hi']:,.0f} to ${liq:,.0f})"
        if st["unk"] >= PG_UNKNOWN_TICKS:
            return pre + "liquidity disappeared from every feed"
        if liq_only:        # own positions (guard_all): price dumps are the stop loss / trail / early rug auto-sell's job
            return None
        dump = float(cfg.get("pg_dump_profit_pct") or 12) if won else float(cfg.get("pg_dump_pct") or 25)
        hi = max((v for _, v in st["px"]), default=None)
        if px and hi and not tok.get("suspect") and px <= hi * (1 - dump / 100):
            return pre + f"price fell {100 * (1 - px / hi):.0f}% within {PG_DUMP_S:.0f}s"
        if won and cfg.get("pg_warn", True) and a is not None:
            try:
                hit = rugrisk.early_exit(tok, a, now, rugrisk.assess_tok(tok, now))
            except Exception:  # noqa: BLE001  (never let a warning check break the exit loop)
                hit = None
            if hit:
                return pre + f"early rug warning: {hit[1]}"
        return None

    def _rug_post(self, uid: int, mint: str, sym: str, code: str, detail: str) -> None:
        text = f"☠️ Early rug exit: sold all of {sym} at once. Trigger: {detail}."
        chat = getattr(self, "chat", None)
        if chat is not None:
            try:
                chat.post(uid, "mira", text, mint=mint, symbol=sym, data={"rug": {"trigger": code}})
            except Exception:  # noqa: BLE001
                log.exception("rug_early chat")

    async def _sell(self, uid, mint, sym, pct, kind, why, reason: str | None = None, tok: dict | None = None, slip: float | None = None):
        """Sell on `tok` (the quote the decision was made on) when given; otherwise fetch a fresh quote.
        The log shows the REALIZED net % (PnL / cost of the part sold), so it always matches the trade history."""
        if tok is None:
            tok = await self.feed.quote(mint, max_age=10)
        if not tok or not tok.get("price_sol"):
            return False
        try:
            r = self.store.sell(uid, tok, pct, float(slip or self.cfg(uid)[0].get("exit_slippage") or SLIPPAGE * 2), self.feed.sol_usd,
                                source="agent", reason=reason or kind)
        except TradeError as e:
            # A sell that simulates ~all of its value as price impact on a FRESH quote is a drained-pool hint. It does not
            # write the coin off alone (DexScreener alone must never do that), but the second source (GeckoTerminal) then
            # needs only ONE reading instead of two 20s apart, so a real rug is booked sooner.
            fresh_q = not tok.get("price_ts") or time.time() - tok["price_ts"] <= EXIT_STALE_S
            if (e.impact_pct or 0) >= RUG_SELL_IMPACT_PCT and fresh_q:
                self._rug_hint[(uid, mint)] = time.time()
            # e.g. simulated impact over the exit slippage: retry next tick; a rug needs the GeckoTerminal confirmation
            key = (uid, mint)
            if now_ok := (time.time() - self._sellerr_log.get(key, 0) > 60):
                self._sellerr_log[key] = time.time()
            if now_ok:
                self.log(uid, "error", f"{kind.upper()} sell failed on {sym}: {e}")
            return False
        self._fail.pop((uid, mint), None)
        pnl_pct = r.get("pnl_pct")
        pct_txt = f", {pnl_pct:+.1f}% net" if pnl_pct is not None else ""
        self.log(uid, kind, f"{why} {sym}: sold {pct:g}% for {r['sol']:.4f} SOL (PnL {r['pnl_sol']:+.4f} SOL{pct_txt})")
        if pct >= 99.999:
            self._clear_pos(uid, mint)
        return True

    def _apply_gate(self, uid: int, cfg: dict, cands: list, confirmed: set, now: float) -> set:
        """Momentum gate: record a price tick for every candidate (no network), then keep only confirmed tokens
        whose candles show fast EMA over slow EMA and an RSI that is not overheated. Waits while candles build."""
        for c in cands:
            t = self.feed.tokens.get(c["mint"]) or {}
            if t.get("spark"):
                self.book.seed(c["mint"], t["spark"])     # start from the feed's recent points, no warm-up
            self.book.record(c["mint"], t.get("price_usd"), now)
        self.book.prune(now)
        out = set()
        self._gate_why = {k: v for k, v in self._gate_why.items() if k[0] != uid}
        for m in confirmed:
            closes = self.book.closes(m, cfg["ind_candle_s"])
            if cfg.get("ind_mode") == "dip":
                ok, why = dip_gate(self.book.ticks(m), closes, cfg)
            elif cfg.get("ind_mode") == "pullback":
                ok, why = pullback_gate(self.book.ticks(m), closes, cfg)
            else:
                ok, why = momentum_gate(closes, cfg)
            self._gate_why[(uid, m)] = why
            if ok:
                out.add(m)
        return out

    def _price_skip(self, uid, mint, sym):
        """No price: back off 2 min, then 10 min. One log line per window. Other candidates keep going."""
        key = (uid, mint)
        n = self._price_miss.get(key, 0) + 1
        self._price_miss[key] = n
        secs = 120 if n == 1 else 600
        self._skip_until[key] = time.time() + secs
        label = "2m" if secs == 120 else "10m"
        self.log(uid, "skip", f"Skipped {sym}: no fresh price (ignoring {label})")

    async def _of_footprint(self, mint: str, cfg: dict) -> dict | None:
        src = getattr(self, "orderflow_fp", None)
        if not src:
            return None
        try:
            tf = str(cfg.get("of_tf") or "1")
            if tf == "auto":                   # timeframe by coin age (1m young, 15m hours old, 1h older)
                tf = _of.tf_for_token(self.feed.tokens.get(mint))
            return await src(mint, tf, int(cfg.get("of_bars") or 3))
        except Exception as e:  # noqa: BLE001
            log.warning("orderflow %s: %s", mint, e)
            return None

    async def _of_entry(self, mint: str, cfg: dict) -> tuple[bool, str]:
        """📊 Orderflow entry gate. No tape = skip (missing data is never a yes)."""
        fp = await self._of_footprint(mint, cfg)
        if not fp:
            return False, "orderflow: no swap data yet"
        if _of.is_stale(fp):
            return False, "orderflow: newest swaps are too old to judge now"
        return _of.entry_signal(fp, cfg, fp.get("price"))

    async def _of_exit(self, mint: str, ecfg: dict, now: float) -> str | None:
        last = self._of_last.get(mint, 0)
        if now - last < OF_EXIT_EVERY_S:
            return None
        self._of_last[mint] = now
        fp = await self._of_footprint(mint, ecfg)
        call = _of.hold_call(fp, ecfg, now)
        self.of_calls[mint] = {**call, "ts": now}
        return call["why"] if call["action"] == "sell" else None

    @staticmethod
    def of_exit_on(ecfg: dict, cfg: dict) -> bool:
        """Orderflow sell checks run if the position was opened with them OR the owner switched 📊 Orderflow on since."""
        return bool(ecfg.get("of_exit") or cfg.get("of_exit"))

    def _skip(self, uid, mint, sym, msg, secs=SKIP_COOLDOWN_S):
        self._skip_until[(uid, mint)] = time.time() + secs
        self.log(uid, "skip", f"Skipped {sym}: {msg} (ignoring {secs}s)")
        self._journal_entry(uid, mint, sym, msg)
        if len(self._skip_until) > 500:
            now = time.time()
            self._skip_until = {k: v for k, v in self._skip_until.items() if v > now}

    def _ai_payload(self, c, tok, cfg):
        t = tok or {}
        return {"mint": c.get("mint"), "symbol": c.get("symbol"), "score": c.get("score"),
                "mc_usd": t.get("mc_usd") or c.get("mc_usd"), "liq_usd": t.get("liq_usd"),
                "age_min": _age_min(t) or _age_min(c), "chg_m5": t.get("chg_m5"), "chg_h1": t.get("chg_h1"),
                "vol_usd": t.get("vol_usd") or t.get("vol_h1"), "holders": t.get("holders"),
                "top10": t.get("top10"), "dev_pct": t.get("dev_pct"), "dex": t.get("dex") or c.get("dex"),
                "mint_auth": t.get("mint_auth"), "freeze_auth": t.get("freeze_auth"), "rugcheck": t.get("rug_ok"), "snipers": t.get("snipers"), "insiders": t.get("insiders"), "bundlers": t.get("bundlers"),
                "vol_m5": t.get("vol_m5"), "buys_m5": t.get("buys_m5"), "sells_m5": t.get("sells_m5"),
                "name": t.get("name") or c.get("name"), "has_twitter": bool(t.get("twitter")),
                "has_website": bool(t.get("website")), "has_telegram": bool(t.get("telegram")),
                "tx_h1": t.get("tx_h1"), "tx_h24": t.get("tx_h24"), "vol_h24": t.get("vol_h24"),
                "strategy_note": cfg.get("ai_note") or None,
                "strategy": {"preset": cfg.get("preset"), "min_score": cfg.get("min_score"),
                             "tp1": cfg.get("tp1"), "tp2": cfg.get("tp2"), "sl": cfg.get("sl")}}

    async def tick_user(self, uid: int):
        """One pass: sells first, then buys. Stopped (by the user or the day loss limit) = no buys, but open trades still sell."""
        set_gt_prio(GT_SELL)                   # sell checks go first in the GeckoTerminal line ...
        cfg, running = self.cfg(uid)
        apos = self._apos(uid)
        positions = [p for p in self.store.positions(uid) if p["source"] == "agent"]
        # ---- exits: decide and fill on the same fresh quote, on NET PnL (fees, impact, priority fee included)
        if positions:
            await self.feed.prices([p["mint"] for p in positions])     # one batched refresh per tick
            now = time.time()
            sol_usd = self.feed.sol_usd or 0
            for p in positions:
                m, sym = p["mint"], p["symbol"] or "?"
                a = apos.get(m)
                if not a:
                    continue
                live = self.feed.tokens.get(m)
                if live is not None:
                    rugrisk.track(live, now)           # per-coin dev / holder / liquidity history (also feeds the badge)
                    rugready.track_pos(live, now)      # price / volume samples of the held coin (fade + stale exits)
                tok = dict(live) if live else None     # snapshot: this exact quote decides AND fills
                if tok is not None:
                    tok.setdefault("mint", m)
                    tok.setdefault("symbol", sym)
                fresh = bool(tok and tok.get("price_sol") and tok.get("price_usd")
                             and now - (tok.get("price_ts") or 0) <= EXIT_STALE_S)
                key = (uid, m)
                if self._rug_confirmed(key, m, a, tok, now):
                    self._rug(uid, m, sym, tok, "both DexScreener and GeckoTerminal show the pool drained (2 checks)", drained=True)
                    continue
                if not fresh:
                    first = self._fail.setdefault(key, now)
                    if now - first >= RUG_NOQUOTE_S:
                        self._rug(uid, m, sym, tok, f"no price from any source for {RUG_NOQUOTE_S / 60:.0f}m")
                    continue
                self._fail.pop(key, None)
                ecfg = self._exit_cfg(uid, m, a, cfg)     # exit rules this position was opened with
                is_copy = self._src_of(uid, m) == "mirror"
                follow = self._follows(a) if is_copy else None      # 🪞 Copy Lab: no guard or stop of ours, only the bot's sell
                if follow is None and (cfg.get("post_guard", True) if is_copy else cfg.get("guard_all", False)):
                    st_pg = self._pg.get(key)
                    if st_pg and st_pg.get("at", 0) < (a.get("opened_at") or 0) - 5:
                        self._pg.pop(key, None)       # samples from an earlier round on this coin: start fresh
                    g_net = Store.estimate_net_pct(p["tokens"], p["cost_sol"], tok.get("price_sol"), tok.get("liq_usd"), sol_usd)
                    why = self._post_guard(key, tok, cfg, now, g_net, a, liq_only=not is_copy)
                    if why and await self._sell(uid, m, sym, 100, "rug_guard", f"RUG GUARD ({why})", reason="rug_guard", tok=tok, slip=95.0):
                        self._pg.pop(key, None)
                        self._rug_post(uid, m, sym, "post_guard", why)
                        continue
                why = follow is None and self._slow_rug(key, tok, cfg, a, Store.estimate_net_pct(p["tokens"], p["cost_sol"], tok.get("price_sol"), tok.get("liq_usd"), sol_usd))
                if why and await self._sell(uid, m, sym, 100, "rug_guard", f"SLOW RUG ({why})", reason="rug_guard", tok=tok):
                    self._top10_base.pop(key, None)
                    self._rug_post(uid, m, sym, "slow_rug", why)
                    continue
                if follow is None and ecfg.get("rug_autosell"):
                    hit = rugrisk.early_exit(tok, a, now, rugrisk.assess_tok(tok, now))
                    if hit:
                        code, detail = hit
                        if await self._sell(uid, m, sym, 100, "rug_early", f"RUG EARLY EXIT ({code}: {detail})", reason="rug_early",
                                            tok=tok, slip=95.0):
                            self._rug_post(uid, m, sym, code, detail)
                            continue
                if tok.get("suspect"):
                    if now - self._suspect_log.get(key, 0) > 300:
                        self._suspect_log[key] = now
                        self.log(uid, "skip", f"Holding {sym}: price looks wrong ({tok.get('suspect_why') or 'unconfirmed'}), "
                                              "no stop/take profit on it until a second source agrees")
                    continue
                wrong = price_problem(tok, p["tokens"] * tok["price_sol"] / p["cost_sol"]) if p["cost_sol"] > 0 else None
                if wrong:                          # confirmed quote, impossible gain: the buy price was the wrong one
                    if now - self._badpx.setdefault(key, now) >= BAD_PRICE_S:
                        back = self.store.void_position(uid, m)
                        self._clear_pos(uid, m)
                        self._badpx.pop(key, None)
                        self.log(uid, "skip", f"Closed {sym} at cost: {wrong}. {back:.4f} SOL returned, no profit or loss booked")
                    continue
                self._badpx.pop(key, None)
                if key in self._late_sell and is_copy:
                    if await self._sell(uid, m, sym, 100, "mirror", self._late_sell[key], reason="mirror", tok=tok):
                        continue
                if follow is not None:
                    self._mirror_from.setdefault(key, follow)       # after a restart: this bot's sell closes it
                    if tok["price_usd"] > (a["peak_usd"] or 0):
                        self._pos_update(uid, m, {"peak_usd": tok["price_usd"]})
                    why = self._bot_gone(key, follow, now)
                    if why:
                        await self._sell(uid, m, sym, 100, "mirror", why, reason="mirror", tok=tok)
                    continue
                px = tok["price_usd"]
                t = live or {}
                old_peak = a["peak_usd"] or px
                peak = max(old_peak, px)
                upd = {}
                if peak != a["peak_usd"]:
                    upd["peak_usd"] = peak
                if px > old_peak * 1.005:
                    upd["new_high_ts"] = now
                net = Store.estimate_net_pct(p["tokens"], p["cost_sol"], tok["price_sol"], tok.get("liq_usd"), sol_usd)
                if net is None:
                    continue
                usd_gain = p["cost_sol"] * sol_usd * net / 100
                # exit_gross (🧪 Scalper (lab)): TP/SL on the gross price move from the entry price, as the lab does.
                basis, unit = net, "net"
                if ecfg.get("exit_gross") and a.get("entry_usd") and px:
                    basis, unit = (px / a["entry_usd"] - 1) * 100, "price"
                tp_again = bool(ecfg.get("tp_again"))
                tp_taken = bool(a["tp1_done"]) or int(a.get("tp_steps") or 0) > 0
                be_arm = float(ecfg.get("be_arm_pct") or 0)
                armed = tp_taken or bool(a.get("be_armed")) or (be_arm > 0 and net >= be_arm)
                if armed and not a.get("be_armed"):
                    upd["be_armed"] = 1
                be_floor = float(ecfg.get("be_floor_pct") or 0.5)
                sell = lambda pct, kind, why, reason=None: self._sell(uid, m, sym, pct, kind, why, reason=reason, tok=tok, slip=ecfg.get("exit_slippage"))  # noqa: E731
                # 1) protective stops first
                sold = False
                ladder = wr.parse_ladder(ecfg.get("tp_ladder") or [])
                lfloor = wr.ladder_floor(ladder, int(a.get("tp_steps") or 0)) if ecfg.get("ladder_lock", True) else None
                if armed and net <= be_floor:
                    sold = await sell(100, "sl", "Breakeven stop", "breakeven")
                elif lfloor is not None and basis <= lfloor:
                    sold = await sell(100, "sl", f"Ladder lock: profit fell back to +{lfloor:g}% ({unit}), sold the rest", "ladder_lock")
                elif basis <= -ecfg["sl"]:
                    sold = await sell(100, "sl", f"Stop loss ({unit} ≤ -{ecfg['sl']:g}%)")
                elif ecfg.get("bleed_pct") and basis <= -ecfg["bleed_pct"] and now - (a.get("opened_at") or now) <= ecfg["bleed_min"] * 60:
                    sold = await sell(100, "sl", f"Down {-basis:.0f}% within {ecfg['bleed_min']:g} min of the buy", "early_bleed")
                elif is_copy and a.get("stop_floor_usd") and px <= a["stop_floor_usd"]:
                    sold = await sell(100, "sl", "Back to the first entry after buying more", "add_stop")
                elif ecfg.get("take_profit_usd") and usd_gain >= ecfg["take_profit_usd"]:
                    sold = await sell(100, "tpusd", f"Take profit ${ecfg['take_profit_usd']:g}")
                if sold:
                    continue
                # 1a) 🪞 the copied bot already sold and the Agent kept the coin: sell once the reason to keep it is gone
                kept = is_copy and bool(ecfg.get("held_on"))
                if kept:
                    ok, _ = self._strength({**t, **tok}, net, peak, now, COPY_HOLD_NET, was=True)
                    gone = ("Agent decides is off" if not cfg.get("copy_manage", True) else
                            f"{COPY_HOLD_TRAIL:g}% under its high" if px <= peak * (1 - COPY_HOLD_TRAIL / 100) else
                            "no longer strong" if not ok else
                            "held long enough" if now - ecfg["held_on"] > float(ecfg.get("hold_max_h") or 24) * 3600 else None)
                    if gone and await sell(100, "mirror", f"Sold {sym} after holding past its bot: {gone} (net {net:+.0f}%)", "copy_hold_end"):
                        continue
                # 2a) 🚀 strong coin: hold the runner longer (protective stops and rug exits above still apply)
                strong = False
                if ecfg.get("hold_strong"):
                    opened = a.get("opened_at") or now
                    was = self._strong.get(key) == opened
                    min_net = float(ecfg.get("hold_min_net") or 30)
                    strong, signs = self._strength({**t, **tok}, net, peak, now, min_net, was)
                    if now - opened > float(ecfg.get("hold_max_h") or 24) * 3600:
                        strong = False
                    if strong and not was:
                        self._strong[key] = opened
                        self.log(uid, "hold", f"🚀 Holding {sym} as a strong runner (net {net:+.0f}%: {', '.join(signs)}); "
                                              f"trailing {float(ecfg.get('hold_trail_pct') or 35):g}% off the peak")
                    elif was and not strong:
                        self._strong.pop(key, None)
                        self.log(uid, "hold", f"{sym} is no longer a strong runner (net {net:+.0f}%); normal exits are back")
                strong = strong or kept                  # no max hold / flat / stale exit on a coin kept on purpose
                hold_trail = float(ecfg.get("hold_trail_pct") or 35)
                # a strong coin never sells its last share on a TP: hold_keep_pct % rides on the runner trail
                close = 100 - float(ecfg.get("hold_keep_pct") or 25) if strong else 100
                runner = f", {100 - close:g}% kept as a 🚀 runner" if strong else ""
                # 1b) copy sell: a tracked smart wallet sold this coin after our entry -> paper sell (SL/TP above still win)
                if ecfg.get("copy_sell"):
                    tr = getattr(self, "smart_tracker", None)
                    opened = a.get("opened_at")
                    hit = tr.latest_sell_for(m, float(opened), ecfg.get("copy_wallets") or None) if tr and opened else None
                    if hit:
                        who = hit.get("label") or hit["wallet"][:4] + "…" + hit["wallet"][-4:]
                        self._pos_update(uid, m, upd)
                        await sell(100, "copy_sell", f"Copy sell: {who} sold", "copy_sell")
                        continue
                # 1c) smart take profit on copies: the first take profit pays the whole cost back when the coin was "careful" at
                #     the buy or is losing its buyers now, so a rug after it cannot lose money. Clean coins keep their steps.
                first = ladder[0] if ladder else (ecfg["tp1"], part_1(ecfg))
                if is_copy and cfg.get("copy_smart_tp", True) and not tp_taken and basis >= first[0]:
                    weak = "careful coin" if ecfg.get("copy_verdict") == "careful" else copycheck.fading(tok, now)
                    if weak:
                        f = rugready.free_ride_fraction(p["cost_sol"], p.get("realized_sol") or 0.0, net)
                        pct = 100.0 if f is None else max(first[1], round(f * 100, 1))
                        if p["cost_sol"] * (1 + net / 100) * (1 - pct / 100) < COPY_DUST_SOL:
                            pct = 100.0                       # what would be left is not worth another fee
                        if await sell(pct, "tp1", f"Smart take profit at net {net:+.0f}% ({weak}): cost is back", "smart_tp"):
                            if pct < 100:
                                upd.update(tp_steps=1, tp1_done=1, be_armed=1, last_tp_px=px)
                                self._pos_update(uid, m, upd)
                            continue
                # 2) take profit (net). A TP ladder replaces TP1 / TP2 / take-profit-again.
                if ladder:
                    hit = wr.ladder_step(ladder, int(a.get("tp_steps") or 0), basis)
                    if hit:
                        lvl, pct, label = hit
                        if pct >= 100 and strong:
                            pct, label = close, label + runner
                        if await sell(pct, "tp1" if lvl == 1 else "tp2", label, f"ladder_tp{lvl}"):
                            upd.update(tp_steps=lvl, last_tp_px=px, tp1_done=1, be_armed=1)
                            self._pos_update(uid, m, upd)
                            continue
                elif not tp_again:
                    took_all = int(a.get("tp_steps") or 0) >= 2       # a strong coin's runner after its last TP: no more TPs
                    if (not took_all and basis >= ecfg["tp2"] and not (unit == "price" and ecfg["tp2"] == ecfg["tp1"])):
                        if await sell(close, "tp2", f"TP2 ({unit} ≥ +{ecfg['tp2']:g}%){runner}") and close < 100:
                            upd.update(tp_steps=2, tp1_done=1, be_armed=1, last_tp_px=px)
                            self._pos_update(uid, m, upd)
                        continue
                    if not took_all and not a["tp1_done"] and basis >= ecfg["tp1"]:
                        if ecfg["tp1_sell"] >= 99.999:
                            if await sell(close, "tp1", f"TP1 ({unit} ≥ +{ecfg['tp1']:g}%){runner}") and close < 100:
                                upd.update(tp_steps=2, tp1_done=1, be_armed=1, last_tp_px=px)
                        elif await sell(ecfg["tp1_sell"], "tp1", f"TP1 (net ≥ +{ecfg['tp1']:g}%)"):
                            upd.update(tp1_done=1, be_armed=1)
                        self._pos_update(uid, m, upd)
                        continue
                else:
                    steps = int(a.get("tp_steps") or 0)
                    part = float(ecfg.get("tp_again_sell_pct") or 33.3)
                    step = float(ecfg.get("tp_again_step_pct") or 50)
                    last_tp = a.get("last_tp_px")
                    level, label = None, ""
                    if steps == 0 and net >= ecfg["tp1"]:
                        level, label = 1, f"TP1 (net ≥ +{ecfg['tp1']:g}%)"
                    elif steps == 1 and ecfg["tp2"] > ecfg["tp1"] and net >= ecfg["tp2"]:
                        level, label = 2, f"TP2 (net ≥ +{ecfg['tp2']:g}%)"
                    elif steps >= 1 and last_tp and px >= last_tp * (1 + step / 100) and net > 0:
                        level, label = steps + 1, f"TP again (price +{step:g}% above the last TP)"
                    if level:
                        if await sell(part, "tp1" if level == 1 else "tp2", f"{label}, runner keeps {100 - part:.0f}%", f"tp{level}"):
                            upd.update(tp_steps=level, last_tp_px=px, tp1_done=1, be_armed=1)
                            self._pos_update(uid, m, upd)
                            continue
                # 2b) rug-ready (per preset): free ride at +free_ride_pct net, then a trailing stop on the remainder,
                #     momentum-fade and stale exits. They replace the plain trail/flat logic below only for what they cover.
                rr_on = bool(ecfg.get("rug_ready"))
                if rr_on:
                    free_pct = float(ecfg.get("free_ride_pct") or rugready.FREE_PCT)
                    if not a.get("free_ride_done") and net >= free_pct:
                        f = rugready.free_ride_fraction(p["cost_sol"], p.get("realized_sol") or 0.0, net)
                        if f is not None and f <= 0:
                            upd.update(free_ride_done=1, be_armed=1)          # the TP ladder already recovered the cost
                            a["free_ride_done"] = 1
                        elif f is not None:
                            pct = max(rugready.FREE_MIN_SELL_PCT, round(f * 100, 1))
                            if await sell(pct, "free_ride", f"Free ride at net ≥ +{free_pct:g}%: sold {pct:g}% to recover the initial cost,",
                                          "free_ride"):
                                upd.update(free_ride_done=1, be_armed=1)
                                if not a["tp1_done"] and net >= ecfg["tp1"]:
                                    upd["tp1_done"] = 1               # the free ride took this level's profit: no second TP1 sell
                                    if tp_again and not ladder and not int(a.get("tp_steps") or 0):
                                        upd.update(tp_steps=1, last_tp_px=px)
                                self._pos_update(uid, m, upd)
                                continue
                    rr_trail = hold_trail if strong else rugready.trail_pct(rugrisk.assess_tok(tok, now)["level"])
                    if a.get("free_ride_done") and px <= peak * (1 - rr_trail / 100):
                        lvl = rugrisk.assess_tok(tok, now)["level"]
                        tp_ = rr_trail
                        await sell(100, "trail", f"Trailing stop on the free ride ({tp_:g}% off the peak"
                                                 f"{', rug badge ' + lvl if lvl != 'ok' else ''})", "trail")
                        continue
                    fade = None
                    if not strong and net >= rugready.FADE_MIN_PROFIT and now - (a.get("opened_at") or now) >= rugready.FADE_MIN_HOLD_S:
                        fade = rugready.fade_reason(tok, now)
                    if fade:
                        await sell(100, "fade", f"Momentum fade at net {net:+.0f}% ({fade})", "fade")
                        continue
                # 3) trailing stop (runner) after a TP
                trail = (max(float(ecfg["trail"] or 0), hold_trail) if strong else float(ecfg["trail"] or 0))
                if (strong or a["tp1_done"] or int(upd.get("tp_steps") or a.get("tp_steps") or 0) > 0) and trail:
                    if px <= peak * (1 - trail / 100):
                        await sell(100, "trail", f"Trailing stop ({trail:g}% off peak{', strong runner' if strong else ''})")
                        continue
                # 3b) 📊 orderflow exit (aggressive selling / delta flip / POC break), throttled per coin
                if self.of_exit_on(ecfg, cfg) and now - (a.get("opened_at") or now) >= OF_EXIT_GRACE_S:
                    why = await self._of_exit(m, ecfg, now)
                    if why:
                        self._pos_update(uid, m, upd)
                        await sell(100, "of_exit", f"Orderflow exit ({why})", "orderflow")
                        continue
                # 3c) 💬 the chat voted EXIT twice in a row (stop loss, take profit and rug exits above never wait for it)
                if self._hold_act(uid, m, cfg, now) == "exit":
                    self._pos_update(uid, m, upd)
                    if await sell(100, "chat_exit", f"{self._hv[(uid, m)].get('why') or '💬 Chat voted EXIT twice'} (net {net:+.0f}%)", "chat_exit"):
                        continue
                # 4) flat / stale exit
                if ecfg.get("flat_exit") and not strong:
                    fref, fsince = a.get("flat_ref"), a.get("flat_since")
                    band = float(ecfg.get("flat_band_pct") or 3) / 100
                    if not fref or abs(px / fref - 1) > band or not self._quiet(t):
                        upd.update(flat_ref=px, flat_since=now)
                    else:
                        mins = float(ecfg.get("flat_min") or 3)
                        opened = a.get("opened_at") or now
                        if now - fsince >= mins * 60 and now - opened >= FLAT_GRACE_S:
                            await sell(100, "flat", f"Flat {mins:g}m: price within ±{band * 100:g}% and little trading",
                                       f"Flat {mins:g}m")
                            continue
                if rr_on and not strong:
                    st = rugready.stale_reason(tok, a.get("opened_at") or now, now)
                    if st:
                        await sell(100, "stale", f"Stale exit ({st})", "stale")
                        continue
                # 5) max hold
                if ecfg["max_hold_min"] and not strong and now - (a.get("opened_at") or now) > ecfg["max_hold_min"] * 60:
                    await sell(100, "timeout", f"Max hold {ecfg['max_hold_min']}m")
                    continue
                self._pos_update(uid, m, upd)
        set_gt_prio(GT_REST)                   # ... looking for buys waits behind the open chart
        if not running:
            return
        if cfg.get("mirror_only"):             # 🪞 Copy Lab: the Lab bots with Copy buys on, and nothing else
            await self._copy_lab(uid, cfg)
            return
        # ---- day loss stop
        day_limit = cfg["budget_sol"] * cfg["day_loss_pct"] / 100
        if self.day_pnl(uid) <= -day_limit:
            self.set_running(uid, False, f"day loss limit {day_limit:.3f} SOL reached")
            return
        # ---- 🔔 coins the user asked to auto-buy on BUY NOW (any preset, mirror mode included)
        try:
            await self._buynow(uid, cfg, time.time())
        except Exception:  # noqa: BLE001  (never let a watch break the tick)
            log.exception("buynow watch")
        try:
            await self._chat_more(uid, cfg, time.time())
        except Exception:  # noqa: BLE001
            log.exception("chat buy more")
        # ---- mirror mode: copy the arena's pinned bot instead of scanning (exits above keep running as the safety net)
        if self.copying(cfg):
            if cfg.get("mirror_arena"):
                await self._mirror(uid, cfg)
            if cfg.get("mirror_lab"):
                await self._mirror_lab(uid, cfg)
            await self._copy_late(uid, cfg)
            if cfg.get("copy_manage", True) and not self._entries_paused(uid, cfg, time.time()):
                await self._scale_in(uid, cfg, [p for p in self.store.positions(uid) if p["source"] == "agent"], time.time(), copied=True)
            if not cfg.get("guide_on"):       # 📘 GMGN Guide looks for its own coins as well; other presets only copy
                return
        # ---- entries
        cfg = scaled_cfg(cfg, self.feed.sol_usd)   # USD limits follow the SOL price (see usd_scale)
        cands = self.candidates(uid, cfg)
        now = time.time()
        self._watchlist(uid, cfg, cands, {p["mint"] for p in positions}, now)
        self._cands[uid] = cands
        if cfg.get("guide_on"):
            self._guide_uids.add(uid)
            self._guide_next(cfg, cands, now)
            self._journal_scan(uid, cands, {p["mint"] for p in positions}, now)
        else:
            self._guide_uids.discard(uid)
        self._balance_note(uid, cfg, now)
        if self._entries_paused(uid, cfg, now):
            return
        if now - self._last_scan_log.get(uid, 0) > SCAN_LOG_EVERY_S:
            self._last_scan_log[uid] = now
            self.log(uid, "scan", self.scan_line(uid, cfg, cands))
        # ---- entry watch: update every passing candidate each tick (no network), drop the rest
        confirmed: set[str] = set()
        live = set()
        for c in cands:
            key = (uid, c["mint"])
            if not c["pass"]:
                self._watch.pop(key, None)
                continue
            live.add(key)
            t = self.feed.tokens.get(c["mint"]) or {}
            w, state, why = watch_update(self._watch.get(key), t.get("price_usd"), t.get("vol_m5") is not None, cfg, now, t.get("liq_usd"))
            if w is not None:
                self._watch[key] = w
            if state == "ok":
                confirmed.add(c["mint"])
            elif state == "restart" and now - self._watch_log.get(key, 0) > 60:
                self._watch_log[key] = now
                self.log(uid, "skip", f"Watch restarted {c['symbol']}: {why}")
        for key in [k for k, w in self._watch.items() if k[0] == uid and (k not in live or now - w["last"] > WATCH_STALE_S)]:
            self._watch.pop(key, None)
        if not cfg.get("confirm_s"):
            confirmed = {c["mint"] for c in cands if c["pass"]}
        if cfg.get("ind_gate"):
            confirmed = self._apply_gate(uid, cfg, cands, confirmed, now)
        else:
            self._gate_why = {k: v for k, v in self._gate_why.items() if k[0] != uid}
        self._wl_annotate(uid, cfg, confirmed, now)
        acands = self.alert_candidates(uid, cfg, now)
        if acands:  # alert entries are time-critical: first in line, no watch period or momentum gate
            confirmed |= {c["mint"] for c in acands if c["pass"]}
            cands = acands + cands
            self._cands[uid] = cands
        passing = {c["mint"] for c in cands if c["pass"]}
        for k in [k for k in self._vg if k[0] == uid and k[1] not in passing]:
            self._vg.pop(k, None)          # coin stopped passing the filters: its confirmation window restarts later
        open_now = [p for p in self.store.positions(uid) if p["source"] == "agent"]
        apos_all = self._apos(uid)
        if open_now and any(self._exit_cfg(uid, p["mint"], apos_all[p["mint"]], cfg).get("scale_in") for p in open_now if p["mint"] in apos_all):
            await self._scale_in(uid, cfg, open_now, now)
        own = [p for p in open_now if self._src_of(uid, p["mint"]) != "mirror"]      # copies have their own share of the slots
        if len(open_now) >= self.slots(cfg) or len(own) >= cfg["max_open"]:
            return
        with self.store.lock:
            last = self.store.db.execute("SELECT last_entry FROM agent_cfg WHERE user_id=?", (uid,)).fetchone()
        if last and now - (last["last_entry"] or 0) < cfg["cooldown_s"]:
            return
        deployed = sum(p["cost_sol"] for p in open_now)
        # Entry size: the preset size, shrunk to what the paper balance and the strategy budget still allow (a small
        # balance like 1 SOL keeps trading with smaller bets), but never under half the preset size.
        want = float(cfg["size"])
        bal = float(self.store.user(uid).get("balance_sol") or 0)
        room = min(bal - 0.003, cfg["budget_sol"] - deployed)
        size = want if room >= want else (round(room, 4) if room >= max(0.02, want * 0.5) else None)
        if size is None:
            return
        of_checks = 0
        for c in cands:
            if not c["pass"]:
                continue
            m = c["mint"]
            if m not in confirmed or self._skip_until.get((uid, m), 0) > now:
                continue
            if self.store.position(uid, m):
                continue
            with self.store.lock:
                seen = self.store.db.execute("SELECT 1 FROM agent_seen WHERE user_id=? AND mint=?", (uid, m)).fetchone()
            reentry = None
            if seen:
                if not cfg.get("reentry"):
                    continue
                closed = self.last_closed_round(uid, m)
                if not closed or closed["rug"] or closed["pnl_sol"] <= 0:
                    continue
                if now - (closed["ts"] or 0) < (cfg.get("reentry_cooldown_s") or 0):
                    continue
                reentry = closed
            prev_liq = (self.feed.tokens.get(m) or {}).get("liq_usd")
            tok = await self.feed.quote(m, max_age=10)
            # no_socials_mode: a coin with no X, no website and no Telegram. skip | cautious (half size, tighter stop, +25% free ride)
            nsm = cfg.get("no_socials_mode") or "off"
            cautious = False
            if nsm != "off" and soc.has_no_socials(tok or self.feed.tokens.get(m) or {}):
                if nsm == "skip":
                    self._skip(uid, m, c["symbol"], f"no socials (no X, website or Telegram); {PRESET_LABELS.get(cfg['preset'], cfg['preset'])} skips these", 900)
                    self._watch.pop((uid, m), None)
                    continue
                cautious = True
            bsize = round(size * CAUTIOUS_SIZE_X, 4) if cautious else size
            if cfg.get("verify_entry", True):
                tok = dict(tok) if tok else None     # snapshot: the verified quote is the one we fill on
                if await self._verify_entry(uid, cfg, c, tok, time.time()) != "ok":
                    continue
            fresh = tok and tok.get("price_sol") and (
                time.time() - max(tok.get("price_ts") or 0, (self.feed.quote_cache.get(m) or (0,))[0]) < PRICE_FRESH_S)
            if not fresh:
                self._price_skip(uid, m, c["symbol"])
                continue
            self._price_miss.pop((uid, m), None)
            if cfg.get("liq_min") and (tok.get("liq_usd") or 0) < cfg["liq_min"]:
                self._skip(uid, m, c["symbol"], "liquidity under minimum")
                self._watch.pop((uid, m), None)
                continue
            if cfg.get("liq_drop_skip", True) and prev_liq and tok.get("liq_usd") is not None and tok["liq_usd"] < prev_liq * 0.5:
                self._skip(uid, m, c["symbol"], "liquidity dropped more than 50%", RUG_SKIP_COOLDOWN_S)
                self._watch.pop((uid, m), None)
                continue
            if cfg.get("rug_filter", True) and not cfg.get("verify_entry", True):
                info = await self.rugs.inspect(m, tok)
                why = self.rugs.verdict(info, self._verdict_cfg(cfg))
                if why:
                    self._skip(uid, m, c["symbol"], f"rug filter ({why})", RUG_SKIP_COOLDOWN_S)
                    continue
            if cfg.get("guide_on"):              # the last checks may have brought new numbers: walk the steps once more
                ev = evaluate({**(self.feed.tokens.get(m) or {}), **tok}, cfg)
                if not ev["pass"]:
                    self._skip(uid, m, c["symbol"], ev["fail_why"][0], VERIFY_SKIP_S)
                    continue
            if cfg.get("of_gate"):
                if of_checks >= OF_MAX_PER_TICK:
                    break
                of_checks += 1
                ok, why = await self._of_entry(m, cfg)
                if not ok:
                    lim = getattr(self.feed, "gt_limit", None)
                    if why == "orderflow: no swap data yet" and lim is not None and time.monotonic() < getattr(lim, "cooldown_until", 0.0):
                        break  # GT rate-limited right now: retry next tick instead of skipping every candidate
                    self._skip(uid, m, c["symbol"], why, OF_SKIP_S)
                    continue
                self.log(uid, "watch", f"{c['symbol']} orderflow OK: {why}")
            no = self._skills_no(uid, cfg, m, c["symbol"])
            if no and no.startswith("wait:"):
                continue                                     # asked again next tick, with fresh price and order flow
            if no:
                self._skip(uid, m, c["symbol"], no, VERIFY_SKIP_S)
                self._watch.pop((uid, m), None)
                continue
            if cfg.get("ask_before"):
                self.log(uid, "skip", f"{c['symbol']} passes (score {c['score']}), but 'Ask before each entry' is on")
                self.store.agent_seen(uid, m)
                return
            if cfg.get("ai_gate") and self.gemini.has_key:
                ai = await self.gemini.decide_entry(self._ai_payload(c, tok, cfg), client=getattr(self, "_gemini_client", None))
                if ai and ai.get("quota_log"):
                    self.log(uid, "skip", f"AI quota reached, using rules only until {ai['quota_log']}")
                if ai and ai.get("decision") == "SKIP":
                    self.log(uid, "skip", f"AI SKIP {c['symbol']}: {ai.get('reason') or 'no reason'}")
                    continue
                if ai and ai.get("decision") == "BUY":
                    self.log(uid, "enter", f"AI BUY {c['symbol']} ({ai.get('confidence') or 0}): {ai.get('reason') or 'ok'}")
            gk = self.grok
            if gk is not None:   # Grok Core entry gate: None (paused/stopped/no key/no answer) = desk rules decide
                gd = await gk.entry_decision(uid, self._ai_payload(c, tok or {}, cfg))
                if gd and gd.get("decision") == "SKIP":
                    self._skip(uid, m, c["symbol"], f"Grok SKIP: {gd.get('reason') or 'no reason'}", VERIFY_SKIP_S)
                    continue
                if gd and gd.get("decision") == "BUY":
                    self.log(uid, "enter", f"Grok BUY {c['symbol']}: {gd.get('reason') or 'ok'}")
            self.store.agent_seen(uid, m)
            self._watch.pop((uid, m), None)
            try:
                r = self.store.buy(uid, tok, bsize, float(cfg.get("slippage") or SLIPPAGE), self.feed.sol_usd, source="agent")
            except TradeError as e:
                self.log(uid, "skip", f"Skipped {c['symbol']}: {e}")
                continue
            entry_usd = r["fill_price_usd"]
            ent = self._wl.get(uid, {}).pop(m, None)
            waited = ""
            if ent:
                secs = now - ent["added"]
                waited = f", after watching {secs:.0f}s" if secs < 90 else f", after watching {secs / 60:.0f}m"
            with self.store.lock:
                self.store.db.execute("INSERT OR REPLACE INTO agent_pos(user_id, mint, entry_usd, peak_usd, tp1_done, opened_at, "
                                      "adds, last_fill_usd, ladder_ref_usd, tp_steps, last_tp_px, stop_floor_usd, flat_ref, flat_since) "
                                      "VALUES(?,?,?,?,0,?,0,?,?,0,NULL,NULL,NULL,NULL)",
                                      (uid, m, entry_usd, entry_usd, time.time(), entry_usd, entry_usd))
                self.store.db.execute("UPDATE agent_pos SET snap=? WHERE user_id=? AND mint=?",
                                      (json.dumps(self.snap_for(cfg, cautious)), uid, m))
                self.store.db.execute("INSERT OR REPLACE INTO agent_src(user_id, mint, src, opened_at, alert_src, alert_mc, alert_ts) VALUES(?,?,?,?,?,?,?)",
                                      (uid, m, c.get("source") or "?", time.time(),
                                       c["source"][6:] if str(c.get("source")).startswith("alert:") else None, c.get("alert_mc"), c.get("alert_ts")))
                self.store.db.execute("UPDATE agent_cfg SET last_entry=? WHERE user_id=?", (time.time(), uid))
                self.store.db.commit()
            mc = c.get("mc_usd")
            self._journal_entry(uid, m, c["symbol"], "passed every step", "buy")
            if reentry is not None:
                self.log(uid, "enter", f"Re-entry: {c['symbol']} (last trade {reentry['pnl_pct']:+.0f}%)")
            if str(c.get("source")).startswith("alert:"):
                a_src = c["source"][6:]
                self.log(uid, "enter", f"Bought {c['symbol']} on {ALERT_LABEL.get(a_src, a_src)} alert {fmt_usd(c.get('alert_mc') or mc)}"
                                       f" with {r['sol']:.4f} SOL ({cfg['preset']}, alert score {c.get('alert_score') or 0:.0f})"
                                       + (f", MC now {fmt_usd(mc)}" if mc else ""))
            else:
                self.log(uid, "enter", f"Entered {c['symbol']} via {c.get('source')} ({cfg['preset']}) with {r['sol']:.4f} SOL, score {c['score']}"
                                       + (f", MC ${mc:,.0f}" if mc else "") + waited)
            if cautious:
                sn = self.snap_for(cfg, True)
                self.log(uid, "enter", f"⚠️ Cautious entry {c['symbol']}: no socials, half size {bsize:g} SOL, "
                                       f"stop -{sn['sl']:.1f}%, free ride at +{sn['free_ride_pct']:g}%")
            tr = getattr(self, "alerts_tracker", None)
            if tr:
                try:
                    tr.record(m, "agent_entry", symbol=c.get("symbol"), mc=mc, price=entry_usd)
                except Exception:  # noqa: BLE001
                    log.exception("alert record")
            return  # one entry per tick

    @staticmethod
    def _follows(a: dict | None):
        """The Lab bot (arena seat number or trader name) an exact copy came from; None for every other position."""
        try:
            return json.loads((a or {}).get("snap") or "{}").get("follow_bot")
        except (TypeError, ValueError):
            return None

    BOT_GONE_S = 15            # the bot's own sell normally arrives first; this catches one missed (restart, Agent stopped)
    NO_LAB_S = 600             # no Lab for this long: nobody is left to say when to sell

    def _bot_holds(self, bot, mint: str) -> bool | None:
        """Does this Lab bot still hold the coin? None = the Lab is not running."""
        if isinstance(bot, int):
            arena = self.mirror_source() if self.mirror_source else None
            b = arena.bots.get(bot) if arena is not None else None
            return None if arena is None else bool(b and mint in b.positions)
        lab = self.lab_source() if self.lab_source else None
        return lab.copy_holds(bot, mint) if lab is not None and hasattr(lab, "copy_holds") else None

    def _bot_gone(self, key: tuple, bot, now: float) -> str | None:
        """Why an exact copy must be sold although no sell of its bot was seen, or None."""
        holds = self._bot_holds(bot, key[1])
        if holds:
            self._gone.pop(key, None)
            return None
        since, was = self._gone.get(key) or (now, holds)
        if was is not holds:
            since = now
        self._gone[key] = (since, holds)
        if now - since < (self.NO_LAB_S if holds is None else self.BOT_GONE_S):
            return None
        self._gone.pop(key, None)
        name = f"bot #{bot}" if isinstance(bot, int) else self.LAB_NAMES.get(bot, bot)
        return "The Lab is off, so no bot can say when to sell" if holds is None else f"Lab {name} no longer holds it"

    async def _copy_lab(self, uid: int, cfg: dict) -> None:
        self._cands[uid] = []
        self._guide_uids.discard(uid)
        now = time.time()
        try:                                   # only coins the owner put on 🔔 BUY NOW: the chat can't add any in this preset
            await self._buynow(uid, cfg, now)
        except Exception:  # noqa: BLE001
            log.exception("buynow watch")
        if not self.copying(cfg):
            if now - self._no_bot_said.get(uid, 0) > 1800:
                self._no_bot_said[uid] = now
                self.log(uid, "skip", "🪞 Copy Lab: no Lab bot has Copy buys on, so there is nothing to copy. Turn it on in the Lab tab")
            return
        self._no_bot_said.pop(uid, None)
        if cfg.get("mirror_arena"):
            await self._mirror(uid, cfg)
        if cfg.get("mirror_lab"):
            await self._mirror_lab(uid, cfg)
        await self._copy_late(uid, cfg)

    MIRROR_MAX_AGE_S = 90      # ignore a bot buy older than this (we would be chasing)

    async def _mirror(self, uid: int, cfg: dict) -> None:
        """Paper-copy the arena's pinned bot: sell when it sells, buy when it buys (after the usual safety limits)."""
        arena = self.mirror_source() if self.mirror_source else None
        if arena is None:
            return
        slots = self._mirror_slots(cfg)
        if self._mirror_cur.get(uid) != tuple(slots):  # switched / added a bot: start from now, never replay old trades
            self._mirror_cur[uid] = tuple(slots)
            self._mirror_seq.pop(uid, None)
        seq = self._mirror_seq.get(uid)
        names = ", ".join(f"#{s}" for s in slots)
        if seq is None:                       # first look: start from now, never replay old trades
            self._mirror_seq[uid] = arena.event_seq
            self.log(uid, "start", f"Mirroring arena bot{'s' if len(slots) > 1 else ''} {names}: copying their next buys and sells")
            return
        now = time.time()
        paused = self._entries_paused(uid, cfg, now)   # loss-streak pause: copy sells still run, copy buys wait
        for ev in arena.events_since(seq, None):
            self._mirror_seq[uid] = ev["seq"]
            slot = ev.get("slot", labarena.PINNED_SLOT)
            if slot not in slots:
                continue
            mint, sym = ev["mint"], ev["symbol"] or "?"
            try:
                if ev["kind"] == "sell":
                    if (self._copy_wait.get((uid, mint)) or {}).get("slot") == slot:
                        self._copy_wait.pop((uid, mint))             # the bot sold before we bought
                    src_slot = self._mirror_from.get((uid, mint))     # unknown after a restart: any copied bot's sell closes it
                    if self._src_of(uid, mint) == "mirror" and self.store.position(uid, mint) and src_slot in (None, slot):
                        await self._copy_exit(uid, cfg, mint, sym, f"Mirrored bot #{slot} sell ({ev.get('reason')})", ev.get("reason"))
                        self._mirror_from.pop((uid, mint), None)
                elif now - ev["ts"] <= self.MIRROR_MAX_AGE_S:
                    if paused:
                        self.log(uid, "skip", f"Mirror: skipped {sym} (paused after {cfg.get('pause_losses')} losses in a row)")
                        continue
                    await self._mirror_try(uid, cfg, mint, sym, slot, ev["ts"])
                else:
                    self.log(uid, "skip", f"Mirror: skipped {sym} (bot bought it {int(now - ev['ts'])}s ago, too late)")
            except TradeError as e:
                self.log(uid, "skip", f"Mirror: {ev['kind']} {sym} not done: {e}")

    LAB_NAMES = {"of1m": "Orderflow 1m", "of15m": "Orderflow 15m", "of1h": "Orderflow 1h", "arenarug": "Arena #1 + rug",
                 "quality": "Quality", "momentum": "Alert momentum", "scalper": "Scalper", "copy": "Copy Trade",
                 "heaters": "Heaters", "early": "Early", "dip": "Dip Bounce", "runner": "Runner", "grad": "New Graduate",
                 "safe": "Safe & Slow", "dexlab": "DexLab", "dexearly": "Dex Early", "dexfinal": "Dex Final",
                 "dexmig": "Dex Migration", "fomo": "FOMO",
                 "fomocrowd": "FOMO Crowd", "nextup": "Next Up", "runner2": "Runner 2", "runner3": "Runner 3", "quickdip": "Quick Dip", "ofall": "Orderflow 1m+15m+1h", "deeppool": "Deep Pool", "claudedip": "Claude's Dip"}

    async def _mirror_lab(self, uid: int, cfg: dict) -> None:
        """Paper-copy the Lab's 📊 Bot #11 + Orderflow champions (mirror_lab): buy when one buys, sell when it sells. Same
        size, gate and limits as copying an arena bot."""
        lab = self.lab_source() if self.lab_source else None
        if lab is None or not hasattr(lab, "events_since"):
            return
        want = tuple(cfg.get("mirror_lab") or ())
        if self._mlab_cur.get(uid) != want:           # switched / added a bot: start from now, never replay old trades
            self._mlab_cur[uid] = want
            self._mlab_seq.pop(uid, None)
        if uid not in self._mlab_seq:
            self._mlab_seq[uid] = lab.event_seq
            self.log(uid, "start", "Copying Lab bot" + ("s " if len(want) > 1 else " ") +
                     ", ".join(self.LAB_NAMES.get(t, t) for t in want) + ": their next buys and sells")
            return
        now = time.time()
        paused = self._entries_paused(uid, cfg, now)
        for ev in lab.events_since(self._mlab_seq[uid]):
            self._mlab_seq[uid] = ev["seq"]
            t = ev.get("trader")
            if t not in want:
                continue
            mint, sym, name = ev["mint"], ev["symbol"] or "?", self.LAB_NAMES.get(t, t)
            try:
                if ev["kind"] == "sell":
                    if (self._copy_wait.get((uid, mint)) or {}).get("slot") == t:
                        self._copy_wait.pop((uid, mint))             # the bot sold before we bought
                    if self._src_of(uid, mint) == "mirror" and self.store.position(uid, mint) and self._mirror_from.get((uid, mint)) in (None, t):
                        await self._copy_exit(uid, cfg, mint, sym, f"Copied {name} sell ({ev.get('reason')})", ev.get("reason"))
                        self._mirror_from.pop((uid, mint), None)
                elif ev["kind"] == "part":
                    a = self._apos(uid).get(mint)
                    if a and not a.get("tp1_done") and self._src_of(uid, mint) == "mirror" and self._mirror_from.get((uid, mint)) in (None, t):
                        tok = await self.feed.quote(mint, max_age=10)
                        pct = round(100 * float(ev.get("frac") or 0.5), 1)
                        if tok and not tok.get("suspect") and await self._sell(uid, mint, sym, pct, "tp1", f"Copied {name}: sold {pct:g}% at take profit 1",
                                                                               reason="tp1", tok=tok):
                            self._pos_update(uid, mint, {"tp1_done": 1})
                elif now - ev["ts"] <= self.MIRROR_MAX_AGE_S:
                    if paused:
                        self.log(uid, "skip", f"Copy {name}: skipped {sym} (paused after {cfg.get('pause_losses')} losses in a row)")
                        continue
                    await self._mirror_try(uid, cfg, mint, sym, t, ev["ts"])
                else:
                    self.log(uid, "skip", f"Copy {name}: skipped {sym} (bot bought it {int(now - ev['ts'])}s ago, too late)")
            except TradeError as e:
                self.log(uid, "skip", f"Copy {name}: {ev['kind']} {sym} not done: {e}")

    @staticmethod
    def slots(cfg: dict) -> int:
        """How many trades may be open at once. Copy buys are split into more, smaller trades (copy_split)."""
        n = int(cfg.get("max_open") or 1)
        if cfg.get("mirror_only"):
            return 50                          # 🪞 Copy Lab: only the budget limits how many coins
        return n * int(cfg.get("copy_split") or 1) if AgentEngine.copying(cfg) else n

    def _strength(self, t: dict, net, peak, now: float, min_net: float, was: bool = False) -> tuple[bool, list[str]]:
        """winrate.strength on a held coin: (strong, demand signs). was = already held as strong, so less is enough."""
        has_soc = None
        try:
            has_soc = bool(soc.summary(t, now)["has_any"])
        except Exception:  # noqa: BLE001
            pass
        trending = t.get("mint") in ((getattr(self.feed, "lists", None) or {}).get("trending") or [])
        return wr.strength(t, trending=trending, has_socials=has_soc, rug_level=rugrisk.assess_tok(t, now)["level"], net=net, peak=peak,
                           min_net=min_net / 2 if was else min_net, min_signs=wr.KEEP_MIN_SIGNS if was else wr.STRONG_MIN_SIGNS)

    async def _copy_exit(self, uid: int, cfg: dict, mint: str, sym: str, why: str, reason: str | None) -> None:
        """The copied bot sold. The Agent sells too, unless the coin is still strong and in profit (copy_manage): then it keeps it
        and the exit loop sells once the strength is gone. A bot that sold because of a rug sign is always followed."""
        r = str(reason or "").lower()
        a = self._apos(uid).get(mint)
        if cfg.get("copy_manage", True) and a and self._follows(a) is None and not any(x in r for x in ("rug", "liq", "dev")):
            ecfg, now = self._exit_cfg(uid, mint, a, cfg), time.time()
            tok = await self.feed.quote(mint, max_age=10)
            p = self.store.position(uid, mint)
            if ecfg.get("copy_manage") and tok and p and not tok.get("suspect") and tok.get("price_sol") and tok.get("price_usd"):
                t = {**tok, "mint": mint}
                peak = max(a.get("peak_usd") or 0, tok["price_usd"])
                net = Store.estimate_net_pct(p["tokens"], p["cost_sol"], tok["price_sol"], tok.get("liq_usd"), self.feed.sol_usd or 0)
                strong, signs = self._strength(t, net, peak, now, COPY_HOLD_NET)
                if strong and tok["price_usd"] >= peak * (1 - COPY_HOLD_TRAIL / 200):
                    if not ecfg.get("held_on"):
                        self._pos_update(uid, mint, {"snap": json.dumps({**json.loads(a["snap"]), "held_on": now})})
                    self.log(uid, "hold", f"{why}, but your Agent keeps {sym}: net {net:+.0f}% and still strong ({', '.join(signs)}). "
                                          f"It sells when that fades or {COPY_HOLD_TRAIL:g}% under the high")
                    return
        await self._copy_sell(uid, mint, sym, why)

    async def _copy_sell(self, uid: int, mint: str, sym: str, why: str) -> None:
        """Sell because the copied bot sold. When the price is unconfirmed or the sell fails, the exit loop retries it."""
        tok = await self.feed.quote(mint, max_age=10)
        if (tok or {}).get("suspect") or not await self._sell(uid, mint, sym, 100, "mirror", why, reason="mirror", tok=tok):
            self._late_sell[(uid, mint)] = why + ", sold late"
            self.log(uid, "skip", f"{why}: waiting for a confirmed price on {sym} before selling")

    @classmethod
    def _mirror_slots(cls, cfg: dict) -> list[int]:
        """Arena seats to copy: the chosen top-5 list, or the single mirror_slot when the list is empty."""
        seats = [s for s in (cfg.get("mirror_slots") or []) if isinstance(s, int) and 1 <= s <= labarena.ARENA_SIZE]
        return sorted(dict.fromkeys(seats)) or [cls._mirror_slot(cfg)]

    @staticmethod
    def _mirror_slot(cfg: dict) -> int:
        try:
            return max(1, min(labarena.ARENA_SIZE, int(cfg.get("mirror_slot") or labarena.PINNED_SLOT)))
        except (TypeError, ValueError):
            return labarena.PINNED_SLOT

    def _src_of(self, uid: int, mint: str) -> str | None:
        with self.store.lock:
            r = self.store.db.execute("SELECT src FROM agent_src WHERE user_id=? AND mint=?", (uid, mint)).fetchone()
        return r["src"] if r else None

    async def _mirror_gate(self, mint: str, tok: dict) -> str | None:
        """Copy-buy gate (mirror_gate). Returns a reason to skip the copy, or None to copy. Only the worst coins are
        blocked: rug level, mint/freeze authority on. RugCheck is not a copy-gate reason (it flagged too many coins and
        stopped all copies). Missing data never blocks."""
        try:
            if rugrisk.assess_tok(tok).get("level") == "rug":
                return "rug risk is high"
            info = await self.rugs.inspect(mint, tok, max_age=RUG_RECHECK_S)
            if info.get("mint_auth") is True:
                return "mint authority on"
            if info.get("freeze_auth") is True:
                return "freeze authority on"
        except Exception:  # noqa: BLE001  a failed check must not block trading
            log.exception("mirror gate")
        return None

    @staticmethod
    def _copy_size(cfg: dict) -> tuple[float, float]:
        full = float(cfg["size"])
        if cfg.get("mirror_only"):
            return full, full
        least = min(full, COPY_MIN_SOL)            # under this the fixed fees eat the trade
        return least, max(least, full / int(cfg.get("copy_split") or 1))

    async def _mirror_try(self, uid: int, cfg: dict, mint: str, sym: str, slot, ts: float) -> None:
        try:
            await self._mirror_buy(uid, cfg, mint, sym, slot)
        except SkillWait:                            # still being checked: _copy_late buys it when the answer is good and in time
            self._copy_wait.setdefault((uid, mint), {"sym": sym, "slot": slot, "ts": ts})

    async def _copy_late(self, uid: int, cfg: dict) -> None:
        """Copied buys that waited for the skills check. Same age limit as every copy: later than that would be chasing."""
        for k, w in [(k, w) for k, w in self._copy_wait.items() if k[0] == uid]:
            m, late = k[1], time.time() - w["ts"] > self.MIRROR_MAX_AGE_S
            copied = w["slot"] in (self._mirror_slots(cfg) if cfg.get("mirror_arena") else []) or w["slot"] in (cfg.get("mirror_lab") or ())
            if late or not copied or self._entries_paused(uid, cfg, time.time()):
                self._copy_wait.pop(k, None)
                self.log(uid, "skip", f"Copy: skipped {w['sym']} (" + ("the Agent Skills check took too long" if late else "copying is off or paused") + ")")
                continue
            try:
                await self._mirror_buy(uid, cfg, m, w["sym"], w["slot"])
            except SkillWait:
                continue
            except TradeError as e:
                self.log(uid, "skip", f"Copy: buy {w['sym']} not done: {e}")
            self._copy_wait.pop(k, None)

    async def _mirror_buy(self, uid: int, cfg: dict, mint: str, sym: str, slot: int = labarena.PINNED_SLOT) -> None:
        if self.store.position(uid, mint):
            raise TradeError("already holding this coin")
        open_now = [p for p in self.store.positions(uid) if p["source"] == "agent"]
        if len(open_now) >= self.slots(cfg):
            raise TradeError(f"max open positions ({self.slots(cfg)}) reached")
        exact = bool(cfg.get("mirror_only"))   # 🪞 Copy Lab: no rug flag, ban, gate, check or skills answer stops a copy
        if not exact and mint in self.rugged_mints():
            raise TradeError("coin is flagged as rugged")
        ban_h = 0 if exact else float(cfg.get("mirror_rug_ban_h") or 0)
        ago = self._rug_exit_age(uid, mint, ban_h * 3600) if ban_h else None
        if ago is not None:
            raise TradeError(f"we sold it as a rug {ago / 60:.0f}m ago (no copy for {ban_h:g}h)")
        deployed = sum(p["cost_sol"] for p in open_now)
        least, want = self._copy_size(cfg)
        bal = float(self.store.user(uid).get("balance_sol") or 0)
        room = min(bal - 0.003, cfg["budget_sol"] - deployed)
        size = want if room >= want else (round(room, 4) if room >= max(0.02, want * 0.5) else None)
        if size is None:
            raise TradeError("budget or balance too low")
        tok = await self.feed.quote(mint, max_age=10)
        if not tok or not tok.get("price_sol"):
            raise TradeError("no fresh price for this coin")
        tok = dict(tok)
        tok.setdefault("mint", mint)
        if cfg.get("mirror_gate", True) and not exact:
            why = await self._mirror_gate(mint, tok)
            if why:
                raise TradeError(f"copy gate: {why}")
        risky_x, note, verdict = 1 if exact else float(cfg.get("mirror_risky_x") or 1), "", None
        if cfg.get("copy_check", True) and not exact:
            r = copycheck.check(tok, time.time())
            verdict = r["verdict"]
            if verdict == "bad":
                raise TradeError(f"checked: {r['text']}")
            if verdict == "careful":
                size = min(size, max(least, round(size * risky_x, 4)))
            note = f" (checked: {verdict}" + (f", {r['text']}" if r["text"] else "") + ")"
        elif risky_x < 1:
            try:
                if rugrisk.assess_tok(tok).get("level") == "risky":
                    size, note = round(size * risky_x, 4), " (risky coin: smaller size)"
            except Exception:  # noqa: BLE001  a failed check must not block trading
                log.exception("mirror risky size")
        no = None if exact else self._skills_no(uid, cfg, mint, sym)
        if no and no.startswith("wait:"):
            raise SkillWait(no)
        if no:
            raise TradeError(no)
        r = self.store.buy(uid, tok, size, float(cfg.get("slippage") or SLIPPAGE), self.feed.sol_usd, source="agent", reason="mirror")
        entry_usd, now = r["fill_price_usd"], time.time()
        with self.store.lock:
            self.store.db.execute("INSERT OR REPLACE INTO agent_pos(user_id, mint, entry_usd, peak_usd, tp1_done, opened_at, "
                                  "adds, last_fill_usd, ladder_ref_usd, tp_steps, last_tp_px, stop_floor_usd, flat_ref, flat_since) "
                                  "VALUES(?,?,?,?,0,?,0,?,?,0,NULL,NULL,NULL,NULL)", (uid, mint, entry_usd, entry_usd, now, entry_usd, entry_usd))
            self.store.db.execute("UPDATE agent_pos SET snap=? WHERE user_id=? AND mint=?", (json.dumps({**self.snap_for(cfg, copied=True), "copy_verdict": verdict, "copy_manage": not exact,
                                                                                   **({"follow_bot": slot} if exact else {})}), uid, mint))
            self.store.db.execute("INSERT OR REPLACE INTO agent_src(user_id, mint, src, opened_at, alert_src, alert_mc, alert_ts) "
                                  "VALUES(?,?,?,?,NULL,NULL,NULL)", (uid, mint, "mirror", now))
            self.store.db.commit()
        self.store.agent_seen(uid, mint)
        self._mirror_from[(uid, mint)] = slot
        self._late_sell.pop((uid, mint), None)
        self._pg_seed((uid, mint), tok, time.time())
        who = f"Mirrored bot #{slot}" if isinstance(slot, int) else f"Copied Lab {self.LAB_NAMES.get(slot, slot)}"
        self.log(uid, "enter", f"{who}: bought {sym} with {r['sol']:.4f} SOL{note}")

    async def grok_buy(self, uid: int, mint: str, why: str = "Grok Core") -> dict:
        """Paper buy asked for through Grok Core (owner chat command). Same sizing, slippage and exit snapshot as an
        agent entry, so the normal SL/TP/trail manage it. Raises TradeError when it can't buy. PAPER only."""
        cfg, _ = self.cfg(uid)
        return await self._direct_buy(uid, mint, cfg, src="grok", reason="grok", why=None, grok_why=why)

    async def _direct_buy(self, uid: int, mint: str, cfg: dict, src: str, reason: str, why: str | None,
                          grok_why: str | None = None, size: float | None = None) -> dict:
        """Agent entry outside the scan (Grok command, 🔔 BUY NOW watch): preset size and slippage, exit snapshot of the
        current config, so the normal exits manage it. Raises TradeError when it can't buy. PAPER only."""
        if self.store.position(uid, mint):
            raise TradeError("already holding this coin")
        if len(self._apos(uid)) >= self.slots(cfg):
            raise TradeError(f"max open positions ({self.slots(cfg)}) reached")
        if mint in self.rugged_mints():
            raise TradeError("coin is flagged as rugged")
        tok = await self.feed.quote(mint, max_age=10)
        if not tok or not tok.get("price_sol"):
            raise TradeError("no fresh price for this coin")
        tok = dict(tok)
        tok.setdefault("mint", mint)
        r = self.store.buy(uid, tok, float(size or cfg["size"]), float(cfg.get("slippage") or SLIPPAGE), self.feed.sol_usd,
                           source="agent", reason=reason)
        entry_usd = r["fill_price_usd"]
        now = time.time()
        with self.store.lock:
            self.store.db.execute("INSERT OR REPLACE INTO agent_pos(user_id, mint, entry_usd, peak_usd, tp1_done, opened_at, "
                                  "adds, last_fill_usd, ladder_ref_usd, tp_steps, last_tp_px, stop_floor_usd, flat_ref, flat_since) "
                                  "VALUES(?,?,?,?,0,?,0,?,?,0,NULL,NULL,NULL,NULL)",
                                  (uid, mint, entry_usd, entry_usd, now, entry_usd, entry_usd))
            self.store.db.execute("UPDATE agent_pos SET snap=? WHERE user_id=? AND mint=?",
                                  (json.dumps(self.snap_for(cfg)), uid, mint))
            self.store.db.execute("INSERT OR REPLACE INTO agent_src(user_id, mint, src, opened_at, alert_src, alert_mc, alert_ts) "
                                  "VALUES(?,?,?,?,NULL,NULL,NULL)", (uid, mint, src, now))
            self.store.db.commit()
        self.store.agent_seen(uid, mint)
        if grok_why is not None:
            self.log(uid, "enter", f"Grok bought {r.get('symbol') or '?'} with {r['sol']:.4f} SOL ({grok_why})")
        else:
            self.log(uid, "enter", f"{why}: bought with {r['sol']:.4f} SOL")
        return r

    async def _scale_in(self, uid: int, cfg: dict, positions: list, now: float, copied: bool = False) -> None:
        """Add on strength (paper): a held coin that keeps making new highs, with healthy buys and volume, gets one more
        entry of the preset size. Needs +scale_in_gain_pct from the last entry, at most scale_in_max adds per coin, room in
        the budget and balance, MC under the preset max, and no rug. After the add the stop moves up to the previous entry
        and the take-profit ladder is re-armed from the blended entry. copied = only copied coins, by the copy rules: once per coin,
        the copy size, only while the bot still holds it, and only when it is strong and passes the copy checks as clean."""
        apos = self._apos(uid)
        rugs = self.rugged_mints()
        deployed = sum(p["cost_sol"] for p in positions)
        for p in positions:
            m, sym = p["mint"], p["symbol"] or "?"
            a = apos.get(m)
            if not a:
                continue
            t = self.feed.tokens.get(m) or {}
            px = t.get("price_usd")
            if not px:
                continue
            adds = int(a.get("adds") or 0)
            ecfg = self._exit_cfg(uid, m, a, cfg)
            if copied and (self._src_of(uid, m) != "mirror" or not ecfg.get("copy_manage") or ecfg.get("held_on")):
                continue
            if not copied and not ecfg.get("scale_in"):
                continue                      # this position was opened without add-on-strength
            most = COPY_ADD_MAX if copied else int(cfg.get("scale_in_max") or 0)
            if adds >= most:
                continue
            last_fill = a.get("last_fill_usd") or a["entry_usd"]
            gain = (px / last_fill - 1) * 100 if last_fill else 0
            if gain < (COPY_ADD_GAIN if copied else float(cfg.get("scale_in_gain_pct") or 30)):
                continue
            if copied and gain > COPY_ADD_TOP:
                continue
            peak = a.get("peak_usd") or px
            fresh_high = px >= peak * 0.995 and a.get("new_high_ts") and now - a["new_high_ts"] <= 120
            if not fresh_high:
                continue
            b, sl = t.get("buys_m5"), t.get("sells_m5")
            if b is None or sl is None or b <= sl or (b + sl) < 8:
                continue
            v5 = t.get("vol_m5")
            if v5 is None or v5 < max(500.0, 0 if copied else float(cfg.get("min_vol_m5") or 0)):
                continue
            mc = t.get("mc_usd")
            if not copied and cfg.get("mc_max") and mc and mc > cfg["mc_max"]:
                continue
            if m in rugs or t.get("rug_ok") is False or t.get("mint_auth") is True:
                continue
            size = self._copy_size(cfg)[1] if copied else float(cfg["size"])
            bal = float(self.store.user(uid).get("balance_sol") or 0)
            if deployed + size > cfg["budget_sol"] + 1e-9 or bal - 0.003 < size:
                continue
            tok = await self.feed.quote(m, max_age=10)
            if not tok or not tok.get("price_sol"):
                continue
            if copied:                        # the copy checks, not the preset's own filters
                tk = {**tok, "mint": m}
                net = Store.estimate_net_pct(p["tokens"], p["cost_sol"], tok["price_sol"], tok.get("liq_usd"), self.feed.sol_usd or 0)
                if (not self._strength({**t, **tk}, net, peak, now, COPY_HOLD_NET)[0] or copycheck.check(tk, time.time())["verdict"] != "clean"
                        or await self._mirror_gate(m, tk)):
                    continue
            if cfg.get("verify_entry", True):
                prob, _ = eg.price_check(tok, (getattr(self.feed, "gt_px", None) or {}).get(m), {**cfg, "liq_min": 0}, time.time())
                if prob:
                    continue
            if cfg.get("rug_filter", True) and not copied:
                info = await self.rugs.inspect(m, tok, max_age=120)
                if self.rugs.verdict(info, cfg):
                    continue
            if self._skills_no(uid, cfg, m, sym):            # still checking, or no: asked again on the next tick
                continue
            try:
                r = self._add_fill(uid, cfg, p, a, tok, size, f"add {adds + 1}/{most}")
            except TradeError as e:
                self.log(uid, "skip", f"Add on strength skipped {sym}: {e}")
                continue
            if copied:                        # the breakeven stop belongs to the first buy: re-arm it from the new average
                self._pos_update(uid, m, {"be_armed": 0})
            deployed += r["sol"]
            self.log(uid, "add", f"Add on strength {adds + 1}: {sym} +{gain:.0f}% from last entry, new high, "
                                 f"{r['sol']:.4f} SOL (avg entry now; stop up to the previous entry)")


    async def tick(self):
        for uid in self._tick_uids():
            try:
                await self.tick_user(uid)
            except Exception:  # noqa: BLE001
                log.exception("agent tick failed for %s", uid)
            finally:
                set_gt_prio(GT_REST)

    def _prune_logs(self, now: float) -> None:
        """Log/skip throttle tables got one entry per coin forever; forget entries older than an hour (expired skips at once)."""
        old = now - 3600
        for d in (self._watch_log, self._suspect_log, self._sellerr_log, self._of_last):
            for k in [k for k, v in d.items() if (v[0] if isinstance(v, tuple) else v) < old]:
                del d[k]
        for k in [k for k, v in self._skip_until.items() if v < now]:
            del self._skip_until[k]

    async def run(self):
        last_prune = 0.0
        while True:
            await self.tick()
            self.journal.track(self.feed.tokens, time.time(), self.rugged_mints())
            if time.time() - last_prune > 600:
                last_prune = time.time()
                self._prune_logs(last_prune)
            await asyncio.sleep(TICK_S)

    def start(self):
        if not self._task:
            self._task = asyncio.create_task(self.run(), name="agent")

    async def stop(self):
        if self._task:
            self._task.cancel()
