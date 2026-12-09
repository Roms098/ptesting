"""Server-side PAPER auto-trading agent. No wallets, no keys, no on-chain transactions.

One asyncio loop (in the web server process) ticks every few seconds for every user whose agent
is Started. It keeps running when the browser is closed. Entries and exits go through the same
paper engine (Store.buy / Store.sell: same fees and price-impact model as manual trades).
"""
from __future__ import annotations

import asyncio
import json
import logging
import time
from datetime import datetime

from .store import Store, TradeError
from .rugfilter import RugFilter
from .heaters import rank_heaters
from .early import early_mints
from .alerts import SRC_LABEL as ALERT_LABEL, fmt_usd
from .gemini import gate as gemini_gate
from .indicators import TickBook, momentum_gate, dip_gate, pullback_gate

log = logging.getLogger("agent")

TICK_S = 3
SLIPPAGE = 30.0           # fallback paper tolerance for agent fills; presets set "slippage" (buys) and "exit_slippage" (sells)
PRICE_FRESH_S = 15        # skip tokens without a price at least this fresh
SCAN_LOG_EVERY_S = 60

# Presets: Calm, Balanced, Aggressive, plus two modelled on arena bots (Hall of Fame, Quiet Librarian). (sizes in SOL, percentages, minutes, seconds).
# Rug filter and AI gate are not part of a preset (see COMMON).
_SAFE = {"budget_sol": 5.0, "day_loss_pct": 20, "pause_losses": 4}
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
    "balanced": {"sources": ["stretch", "migrated"], "size": 0.25, "max_open": 4, "tp1": 15, "tp1_sell": 100,
                 "tp2": 20, "sl": 8, "trail": 0, "max_hold_min": 20, "min_score": 58, "cooldown_s": 15,
                 "mc_min": 30000, "mc_max": 3000000, "liq_min": 10000, "min_holders": 50, "min_vol_m5": 1500,
                 "min_buy_ratio": 52, "chg_m5_min": -5, "chg_m5_max": 80, "min_age_s": 30, "max_age_min": 360,
                 "confirm_s": 30, "max_run_pct": 30, "max_drop_pct": 8,
                 "max_top10": 32, "max_dev": 6, "max_snipers": 12, "max_insiders": 14, "max_bundlers": 18,
                 "require_socials": False, "watch_max": 8, "slippage": 5.0, "exit_slippage": 10.0, **_SAFE},
    # Aggressive: more sources, bigger size, looser filters, wider stops. Higher variance; budget and day-loss limits still apply.
    "aggressive": {"sources": ["new", "stretch", "whale", "volume"], "size": 0.3, "max_open": 6, "tp1": 50,
                   "tp1_sell": 40, "tp2": 200, "sl": 30, "trail": 25, "max_hold_min": 15, "min_score": 55,
                   "cooldown_s": 5, "mc_min": 5000, "mc_max": 500000, "liq_min": 8000, "min_holders": 30,
                   "min_vol_m5": 1500, "min_buy_ratio": 52, "chg_m5_min": -10, "chg_m5_max": 150, "min_age_s": 10,
                   "confirm_s": 30, "max_run_pct": 40, "max_drop_pct": 15,
                   "max_age_min": 120, "max_top10": 40, "max_dev": 10, "max_snipers": 18, "max_insiders": 20,
                   "max_bundlers": 24, "require_socials": False, "watch_max": 12, "slippage": 10.0, "exit_slippage": 20.0, **_SAFE,
                   "take_profit_usd": 4.5, "reentry": True, "reentry_cooldown_s": 30},
    # Hall of Fame Holdings: the top 3 coins by 24h volume, only if the 1h change is positive. Small basket, moderate
    # size, 20% stop, split exits (half off at +30%, rest at +60%), long hold (up to 2h) instead of scalping.
    "hall_of_fame": {"sources": ["top_volume"], "top_vol_n": 3, "chg_h1_min": 0.1, "size": 0.2, "max_open": 3,
                     "tp1": 30, "tp1_sell": 50, "tp2": 60, "sl": 20, "trail": 0, "max_hold_min": 120,
                     "min_score": 55, "cooldown_s": 20,
                     "mc_min": 100000, "mc_max": 0, "liq_min": 40000, "min_holders": 150, "min_vol_m5": 2000,
                     "min_buy_ratio": 50, "chg_m5_min": -100, "chg_m5_max": 1000, "min_age_s": 60, "max_age_min": 0,
                     "confirm_s": 30, "max_run_pct": 25, "max_drop_pct": 10,
                     "max_top10": 35, "max_dev": 8, "max_snipers": 12, "max_insiders": 14, "max_bundlers": 18,
                     "require_socials": False, "watch_max": 6, "slippage": 5.0, "exit_slippage": 10.0, **_SAFE},
    # Quiet Librarian: one main bet on a token with real social buzz AND deep liquidity (>= $100k), cautious size,
    # 15% stop, no take-profit target (full exit on the stop, the hold limit or a manual close), holds for hours.
    "librarian": {"sources": ["social"], "size": 0.1, "max_open": 1, "tp1": 10000, "tp1_sell": 100,
                  "tp2": 10000, "sl": 15, "trail": 0, "max_hold_min": 240, "min_score": 65, "cooldown_s": 30,
                  "mc_min": 150000, "mc_max": 0, "liq_min": 100000, "min_holders": 200, "min_vol_m5": 3000,
                  "min_buy_ratio": 50, "chg_m5_min": -5, "chg_m5_max": 60, "min_age_s": 300, "max_age_min": 0,
                  "confirm_s": 45, "max_run_pct": 20, "max_drop_pct": 8,
                  "max_top10": 30, "max_dev": 5, "max_snipers": 10, "max_insiders": 12, "max_bundlers": 15,
                  "require_socials": True, "watch_max": 5, "slippage": 3.0, "exit_slippage": 6.0, **_SAFE,
                  # Gemini judges "social buzz with substance" (needs GEMINI_API_KEY; without a key the rules above still apply).
                  "ai_gate": True,
                  "ai_note": "BUY only if there is real substance behind the social presence: an X/Twitter link plus a "
                             "website or Telegram, healthy holders, genuine two-sided trading and liquidity of at least "
                             "$100k. SKIP a bare single link, thin holders, or one-sided or bot-like trading."},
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
ALERT_SRCS = ("early", "heaters", "smart")
ALERT_SCAN_S = 5           # how often the agent asks the alert tracker to look for new signals while Trade on alerts is on
# Alert candidates skip the preset's entry-quality filters (age, holders, volume, buy ratio, score...): the alert already
# says "now". They still obey the preset's Max MC, Min liquidity, safety caps (top10, dev, snipers...), and the rug filter.
ALERT_RELAX = {"mc_min": 0, "min_holders": 0, "min_vol_m5": 0, "min_buy_ratio": 0, "chg_m5_min": -100, "chg_m5_max": 1e9,
               "min_age_s": 0, "max_age_min": 0, "min_score": 0, "min_txns_m5": 0, "require_more_buys": False,
               "require_socials": False, "chg_h1_min": -100, "smart_only": False}
COMMON = {"require_more_buys": True, "min_txns_m5": 8, "take_profit_usd": 0, "prompt": "", "ask_before": False, "rug_filter": True, "ai_gate": False, "ai_note": "", "reentry": False, "reentry_cooldown_s": 120, "smart_only": False, "usd_scale": True,
          # Trade on alerts: buy right when a selected alert source fires (see alert_candidates).
          "alert_mode": False, "alert_sources": ["early", "heaters", "smart"], "alert_min_score": 60, "alert_window_s": 60,
          # Top-volume source size, and a 1h price-change floor (-100 = off; unknown 1h change fails when the floor is on).
          "top_vol_n": 3, "chg_h1_min": -100,
          # Optional momentum gate (off): EMA fast>slow + price over slow EMA, and an RSI "do not chase" veto, on 15s candles.
          "ind_gate": False, "ind_candle_s": 15, "ind_ema_fast": 5, "ind_ema_slow": 13, "ind_rsi_len": 7, "ind_rsi_max": 80,
          # Gate mode: "trend" (EMA cross), "dip" (confirmed bounce after a deep dip) or "pullback" (small pullback in an uptrend).
          "ind_mode": "trend", "pb_min_pct": 3, "pb_max_pct": 7, "pb_bounce_pct": 1.5, "pb_hold_s": 30, "dip_drop_pct": 8, "dip_bounce_pct": 3, "dip_bounce_s": 60, "dip_window_min": 5}
INT_KEYS = {"pb_hold_s", "dip_bounce_s", "dip_window_min", "ind_candle_s", "ind_ema_fast", "ind_ema_slow", "ind_rsi_len", "min_txns_m5", "confirm_s", "max_open", "max_hold_min", "cooldown_s", "min_score", "min_holders", "min_age_s", "max_age_min", "pause_losses", "reentry_cooldown_s", "watch_max", "top_vol_n", "alert_window_s", "alert_min_score"}
NUM_KEYS = {"alert_min_score": (0, 100), "alert_window_s": (10, 600), "pb_min_pct": (0.5, 50), "pb_max_pct": (1, 90), "pb_bounce_pct": (0.3, 50), "pb_hold_s": (10, 600), "dip_drop_pct": (1, 90), "dip_bounce_pct": (0.5, 100), "dip_bounce_s": (10, 900), "dip_window_min": (1, 30),
            "ind_candle_s": (5, 300), "ind_ema_fast": (2, 50), "ind_ema_slow": (3, 100), "ind_rsi_len": (3, 50), "ind_rsi_max": (50, 100),
            "size": (0.001, 100), "max_open": (1, 50), "tp1": (1, 10000), "tp1_sell": (0, 100), "tp2": (1, 10000),
            "sl": (1, 99), "trail": (0, 99), "max_hold_min": (0, 10080), "min_score": (0, 100),
            "cooldown_s": (0, 3600), "mc_min": (0, 1e12), "mc_max": (0, 1e12), "liq_min": (0, 1e12),
            "min_holders": (0, 1e9), "min_vol_m5": (0, 1e12), "min_buy_ratio": (0, 100),
            "top_vol_n": (1, 50), "chg_h1_min": (-100, 1e6), "chg_m5_min": (-100, 1e6), "chg_m5_max": (-100, 1e6), "min_age_s": (0, 1e7), "max_age_min": (0, 10080),
            "max_top10": (0, 100), "max_dev": (0, 100), "max_snipers": (0, 100), "max_insiders": (0, 100),
            "max_bundlers": (0, 100), "take_profit_usd": (0, 1e6), "min_txns_m5": (0, 100000), "confirm_s": (0, 600), "max_run_pct": (0, 1000), "max_drop_pct": (0, 99), "budget_sol": (0.01, 1000), "slippage": (0.1, 100), "exit_slippage": (0.1, 100), "watch_max": (0, 30), "day_loss_pct": (1, 100), "pause_losses": (0, 100), "reentry_cooldown_s": (0, 86400)}


SOURCES = ("new", "stretch", "migrated", "smart", "trending", "whale", "volume", "liquidity", "social", "top_volume", "heaters", "early")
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


def parse_prompt(text: str) -> dict:
    """Turn a short search prompt ('socials, whale buys, volume breakout') into config changes.
    Returns {} when nothing is recognised. Mentioning socials also turns on 'Require socials'."""
    import re
    low = " " + re.sub(r"[^a-z0-9 ]+", " ", (text or "").lower()) + " "
    found = []
    for words, src in PROMPT_WORDS:
        if any((" " + w + " " in low) or (w == "migrat" and "migrat" in low) for w in words):
            found.append(src)
    if not found:
        return {}
    out = {"sources": found}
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


def top_volume_mints(tokens: dict, n: int = 3) -> list[str]:
    """The n tokens with the highest 24h volume among everything the feed has seen (biggest first).
    Whether each is also green on 1h is decided by the 'Min 1h change' market filter."""
    ranked = [(m, t["vol_h24"]) for m, t in tokens.items()
              if t.get("vol_h24") and t.get("source") != "sample"]
    ranked.sort(key=lambda x: -x[1])
    return [m for m, _ in ranked[:max(1, int(n or 3))]]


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
SCALED_KEYS = ("mc_min", "mc_max", "liq_min", "min_vol_m5")


def usd_scale(sol_usd) -> float:
    """Pump.fun coins graduate at a fixed SOL size, so their USD market cap, liquidity and volume shrink with the SOL price.
    Below SOL_REF the USD limits shrink with it (never below 25%); above it they stay as set."""
    try:
        return max(0.25, min(1.0, float(sol_usd) / SOL_REF_USD))
    except (TypeError, ValueError):
        return 1.0


def scaled_cfg(cfg: dict, sol_usd) -> dict:
    k = usd_scale(sol_usd) if cfg.get("usd_scale", True) else 1.0
    if k >= 0.999:
        return cfg
    return {**cfg, **{key: round(cfg[key] * k, 2) for key in SCALED_KEYS if cfg.get(key)}, "_usd_k": round(k, 2)}


def default_cfg(preset: str = DEFAULT_PRESET) -> dict:
    return {"preset": preset, **COMMON, **json.loads(json.dumps(PRESETS[preset]))}


def sanitize(cfg: dict) -> dict:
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
        elif k in ("ask_before", "require_more_buys", "require_socials", "rug_filter", "ai_gate", "reentry", "smart_only", "ind_gate", "alert_mode", "usd_scale"):
            out[k] = bool(v)
        elif k == "ind_mode":
            out[k] = v if v in ("trend", "dip", "pullback") else "trend"
        elif k == "prompt":
            out[k] = str(v or "")[:200]
        elif k == "sources":
            s = [x for x in dict.fromkeys(v or []) if x in SOURCES]
            out[k] = s or ([] if cfg.get("alert_mode") else ["new"])  # Trade on alerts may run with no scan sources
        elif k == "alert_sources":
            out[k] = [x for x in dict.fromkeys(v or []) if x in ALERT_SRCS]
        elif k == "preset" and v in PRESETS:
            out[k] = v
    return out


def _age_min(t: dict) -> float | None:
    c = t.get("created_ms")
    return (time.time() * 1000 - c) / 60000 if c else None


def evaluate(t: dict, cfg: dict) -> dict:
    """Score a token 0-100 on the metrics we actually have; unknown metrics show '—' and never pass/fail."""
    checks = []

    def chk(key, label, value, ok):
        checks.append({"k": key, "label": label, "value": value, "ok": ok})

    mc, liq = t.get("mc_usd"), t.get("liq_usd")
    hard_fail = []
    why = []   # same order as hard_fail, with the exact failing value ("liquidity $2.6K < $5K")

    class _HF(list):
        def append(self, label, detail=None):  # noqa: A003
            super().append(label)
            why.append(detail or label)
    hard_fail = _HF()
    if mc is None:
        chk("mc", "Market cap", None, None)
    else:
        ok = (not cfg["mc_min"] or mc >= cfg["mc_min"]) and (not cfg["mc_max"] or mc <= cfg["mc_max"])
        chk("mc", "Market cap", mc, ok)
        if not ok:
            hard_fail.append("MC out of range", f"MC {fmt_usd(mc)} not in {fmt_usd(cfg['mc_min'])}-{fmt_usd(cfg['mc_max']) if cfg['mc_max'] else 'any'}")
    if liq is None:
        chk("liq", "Liquidity", None, None if not cfg["liq_min"] else None)
    else:
        ok = not cfg["liq_min"] or liq >= cfg["liq_min"]
        chk("liq", "Liquidity", liq, ok)
        if not ok:
            hard_fail.append("liquidity low", f"liquidity {fmt_usd(liq)} < {fmt_usd(cfg['liq_min'])}")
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
        chk("buyratio", "Buy ratio 5m", ratio, ok)
        if not ok:
            hard_fail.append("buy ratio low", f"buy ratio {ratio:.0f}% < {cfg['min_buy_ratio']:g}%")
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
    if t.get("vol_usd"):
        score += 5 if t["vol_usd"] >= 2000 else 0
    bond = t.get("bonding")
    if bond is not None and not t.get("complete"):
        score += 4 if 10 <= bond <= 90 else 0
    if t.get("smart"):
        score += cfg.get("smart_bonus", 10)
        chk("smart", "Smart wallets", t["smart"], True)
    elif cfg.get("smart_only"):
        hard_fail.append("not smart-flagged")
    score = int(max(0, min(100, round(score))))
    fails = list(hard_fail) + ([f"score {score} < {cfg['min_score']}"] if score < cfg["min_score"] else [])
    return {"score": score, "pass": not fails, "fails": fails, "fail_why": list(why) + ([fails[-1]] if len(fails) > len(why) else []), "checks": checks}


ZERO_HINT = {
    "new": "no fresh launches in the list yet", "stretch": "no tokens near graduation",
    "migrated": "no recent migrations", "trending": "trending list is empty",
    "smart": "no smart-wallet signals (needs Helius key + tracked wallets)",
    "whale": "no big buys seen (exact buys need the PumpPortal trade stream; otherwise estimated from 5m data)",
    "volume": "no 5m volume spikes right now",
    "liquidity": "no liquidity growth yet (needs a minute or more of history)",
    "social": "no tokens with socials found",
    "top_volume": "no tokens with 24h volume data yet",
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
RUG_NOQUOTE_S = 120        # no price at all for this long before a position is written off as a rug
RUG_DRAINED_S = 20         # pool drained (sell impact >= 95%) for this long before write-off
SKIP_COOLDOWN_S = 45       # after skipping a token, ignore it this long (and log once, not every tick)
RUG_SKIP_COOLDOWN_S = 300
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


class AgentEngine:
    def __init__(self, store: Store, feed):
        self.store, self.feed = store, feed
        self.notifier = None          # async (uid, text) -> None, set when the bot runs
        self._cands: dict[int, list] = {}
        self._src_counts: dict[int, dict] = {}
        self._last_scan_log: dict[int, float] = {}
        self._pause_log: dict[int, float] = {}
        self._fail: dict[tuple, int] = {}
        self._watch: dict[tuple, dict] = {}
        self._fail_sev: dict[tuple, float] = {}
        self._skip_until: dict[tuple, float] = {}
        self._price_miss: dict[tuple, int] = {}
        self._watch_log: dict[tuple, float] = {}
        self._wl: dict[int, dict[str, dict]] = {}   # per-user watchlist: mint -> entry
        self.book = TickBook()                      # price history for the optional momentum gate
        self._gate_why: dict[tuple, str] = {}
        self.rugs = RugFilter()
        self.gemini = gemini_gate()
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
            have = {r[1] for r in store.db.execute("PRAGMA table_info(agent_src)")}
            for col, typ in (("alert_src", "TEXT"), ("alert_mc", "REAL"), ("alert_ts", "REAL")):
                if col not in have:
                    store.db.execute(f"ALTER TABLE agent_src ADD COLUMN {col} {typ}")
            store.db.commit()
        self._alert_scan_ts = 0.0
        self._bal_log: dict[int, float] = {}

    # ---------------------------------------------------------- config
    def cfg(self, uid: int) -> tuple[dict, bool]:
        with self.store.lock:
            r = self.store.db.execute("SELECT cfg, running FROM agent_cfg WHERE user_id=?", (uid,)).fetchone()
        if not r:
            return default_cfg(), False
        return sanitize(json.loads(r["cfg"])), bool(r["running"])

    def save_cfg(self, uid: int, patch: dict) -> dict:
        cur, running = self.cfg(uid)
        if patch.get("preset") in PRESETS and len(patch) <= 1:
            cur = default_cfg(patch["preset"])  # choosing a preset loads exactly its defaults, nothing left over
        cfg = sanitize({**cur, **patch})
        if "prompt" in patch and cfg.get("prompt", "") != cur.get("prompt", ""):
            cfg = sanitize({**cfg, **parse_prompt(cfg["prompt"])})  # a new prompt picks the sources
        with self.store.lock:
            self.store.db.execute("INSERT INTO agent_cfg(user_id, cfg, running) VALUES(?,?,?) "
                                  "ON CONFLICT(user_id) DO UPDATE SET cfg=excluded.cfg", (uid, json.dumps(cfg), int(running)))
            self.store.db.commit()
        return cfg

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
                                  "ON CONFLICT(user_id) DO UPDATE SET running=excluded.running, started_at=excluded.started_at",
                                  (uid, json.dumps(cfg), int(on), time.time() if on else 0))
            self.store.db.commit()
        self.log(uid, "start" if on else "stop", ("Agent started: " + cfg["preset"] + " preset, scanning " + (", ".join(cfg["sources"]) or "nothing")
                                          + ((" + trading " + ", ".join(ALERT_LABEL.get(x, x) for x in cfg["alert_sources"]) + " alerts") if cfg.get("alert_mode") else "")) if on else ("Agent stopped" + (f": {why}" if why else "")))

    def running_users(self) -> list[int]:
        with self.store.lock:
            return [r[0] for r in self.store.db.execute("SELECT user_id FROM agent_cfg WHERE running=1")]

    # ------------------------------------------------------------- log
    def log(self, uid: int, kind: str, msg: str):
        with self.store.lock:
            self.store.db.execute("INSERT INTO agent_log(user_id, ts, kind, msg) VALUES(?,?,?,?)", (uid, time.time(), kind, msg))
            self.store.db.execute("DELETE FROM agent_log WHERE user_id=? AND id NOT IN "
                                  "(SELECT id FROM agent_log WHERE user_id=? ORDER BY id DESC LIMIT 300)", (uid, uid))
            self.store.db.commit()
        if self.notifier and kind in ("enter", "tp1", "tp2", "tpusd", "sl", "trail", "timeout", "stop", "rug"):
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
        """Trailing losing agent sells since last Start or today midnight, whichever is later."""
        start = datetime.now().replace(hour=0, minute=0, second=0, microsecond=0).timestamp()
        with self.store.lock:
            r = self.store.db.execute("SELECT started_at FROM agent_cfg WHERE user_id=?", (uid,)).fetchone()
            if r and r["started_at"]:
                start = max(start, float(r["started_at"]))
            rows = self.store.db.execute(
                "SELECT pnl_sol FROM trades WHERE user_id=? AND source='agent' AND side='sell' AND ts>=? ORDER BY ts",
                (uid, start)).fetchall()
        n = 0
        for row in rows:
            n = n + 1 if (row["pnl_sol"] or 0) < 0 else 0
        return n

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
        """One line per scan: counts per source, the top reject reasons and the closest misses with their exact failing values."""
        import re as _re
        npass = sum(1 for c in cands if c["pass"])
        nwatch = sum(1 for k in self._watch if k[0] == uid)
        rej: dict[str, int] = {}
        for c in cands:
            if not c["pass"]:
                for f in c["fails"]:
                    k = _re.sub(r"\s*[<>]=?\s*[\d.]+$", "", _re.sub(r"\d[\d.,]*", "#", f)).strip()
                    rej[k] = rej.get(k, 0) + 1
        top = ", ".join(f"{k} ({n})" for k, n in sorted(rej.items(), key=lambda kv: -kv[1])[:3])
        near = sorted((c for c in cands if not c["pass"]), key=lambda c: (len(c["fails"]), -c["score"]))[:2]
        near_s = "; ".join(f"{c['symbol']}: " + ", ".join((c.get("fail_why") or c["fails"])[:2]) for c in near if len(c["fails"]) <= 2)
        k = cfg.get("_usd_k")
        return (f"{cfg['preset']}: {scan_summary(self._src_counts.get(uid, {}), cfg['sources'])} => {npass} of {len(cands)} pass, {nwatch} watching"
                + (f" | top reject: {top}" if top else "") + (f" | near miss: {near_s}" if near_s else "")
                + (f" | USD limits x{k} (SOL ${self.feed.sol_usd:.0f})" if k else ""))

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
        out.sort(key=lambda c: (not c["pass"], -c["alert_ts"]))
        return out

    def candidates(self, uid: int, cfg: dict | None = None) -> list[dict]:
        cfg = cfg or self.cfg(uid)[0]
        seen, out = set(), []
        bonus = getattr(self, "smart_bonus", None)
        if bonus is not None:
            cfg = {**cfg, "smart_bonus": bonus}
        tr = getattr(self, "smart_tracker", None)
        counts: dict[str, dict] = {}
        for src in cfg["sources"]:
            counts[src] = {"found": 0, "pass": 0}
            if src == "smart":
                mints = tr.window_mints() if tr else [m for m, t in self.feed.tokens.items()
                                                      if t.get("smart_last_ts") or t.get("smart")]
            elif src == "social":
                mints = social_mints(self.feed.tokens)[:40]
            elif src == "whale":
                mints = whale_mints(self.feed.tokens)[:40]
            elif src == "volume":
                mints = volume_breakout_mints(self.feed.tokens)[:40]
            elif src == "liquidity":
                mints = liquidity_inflow_mints(self.feed.tokens)[:40]
            elif src == "top_volume":
                mints = top_volume_mints(self.feed.tokens, cfg.get("top_vol_n", 3))
            elif src == "heaters":
                mints = rank_heaters(self.feed.tokens)[:40]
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
                ev = evaluate(t, cfg)
                counts[src]["found"] += 1
                counts[src]["pass"] += 1 if ev["pass"] else 0
                out.append({"mint": m, "symbol": t.get("symbol"), "name": t.get("name"), "image": t.get("image"),
                            "mc_usd": t.get("mc_usd"), "created_ms": t.get("created_ms"), "source": src, **ev})
        out.sort(key=lambda c: (not c["pass"], -c["score"]))
        self._src_counts[uid] = counts
        return out

    # ------------------------------------------------------------ watchlist
    @staticmethod
    def _watchable(c: dict, cfg: dict) -> bool:
        """Passing tokens, plus near-misses (score close to min_score, few fails, not rugged) that may qualify soon."""
        if c["pass"]:
            return True
        if c["score"] < cfg["min_score"] - WATCH_NEAR_PTS or len(c["fails"]) > 2:
            return False
        return not any(k["k"] == "rug" and k["ok"] is False for k in c["checks"])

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
                e["state"], e["why"] = "waiting", (e.get("fails") or ["not passing yet"])[0]

    def _watchlist(self, uid: int, cfg: dict, cands: list, held: set, now: float) -> None:
        """Keep the best matches for the search prompt on a watchlist and wait for them to qualify.
        Ranking: passing first, then relevance to the prompt (source, signals, socials, theme words), then score.
        Tokens stay on the list for WATCHLIST_TTL_S after they leave the scan lists. Entries still go through the
        normal filters, confirmation watch and rug checks; the list only decides who we keep waiting on."""
        wl = self._wl.setdefault(uid, {})
        n = int(cfg.get("watch_max") or 0)
        if n <= 0:
            wl.clear()
            return
        prompt = cfg.get("prompt") or ""
        psrc = set(parse_prompt(prompt).get("sources") or [])
        terms = prompt_terms(prompt)
        sig = compute_signals(self.feed.tokens, now) if psrc else {}
        pool: dict[str, tuple] = {}
        listed = set()
        for c in cands:
            if c["mint"] in held or not self._watchable(c, cfg):
                continue
            listed.add(c["mint"])
            t = self.feed.tokens.get(c["mint"]) or {}
            pool[c["mint"]] = (c, relevance(c, t, psrc, terms, sig.get(c["mint"], {})), False)
        for m, e in list(wl.items()):          # sticky: still-fresh tokens that dropped out of the lists
            t = self.feed.tokens.get(m)
            if m in pool or m in held or not t or now - e["seen"] > WATCHLIST_TTL_S or t.get("source") == "sample":
                continue
            c = {"mint": m, "symbol": t.get("symbol"), "name": t.get("name"), "image": t.get("image"),
                 "mc_usd": t.get("mc_usd"), "created_ms": t.get("created_ms"), "source": e["source"], **evaluate(t, cfg)}
            if self._watchable(c, cfg):
                pool[m] = (c, relevance(c, t, psrc, terms, sig.get(m, {})), True)
        ranked = sorted(pool.values(), key=lambda p: (not p[0]["pass"], -p[1], -p[0]["score"]))[:n]
        new, logged = {}, 0
        for rank, (c, rel, sticky) in enumerate(ranked):
            m = c["mint"]
            old = wl.get(m)
            new[m] = {"mint": m, "symbol": c.get("symbol"), "image": c.get("image"), "source": c.get("source"),
                      "mc_usd": c.get("mc_usd"), "created_ms": c.get("created_ms"), "score": c["score"], "pass": c["pass"],
                      "fails": c["fails"], "rel": rel, "match": bool(rel and (psrc or terms)), "rank": rank,
                      "added": old["added"] if old else now, "seen": old["seen"] if (old and m not in listed) else now,
                      "state": "waiting", "why": ""}
            if sticky:
                cands.append(c)                 # keep evaluating it for entry even though the lists dropped it
            if not old and logged < 3:
                logged += 1
                self.log(uid, "watch", f"Watching {c.get('symbol') or '?'} (score {c['score']}"
                         + (", matches your search" if new[m]["match"] else "")
                         + ("" if c["pass"] else f", waiting for: {c['fails'][0]}") + ")")
        wl.clear()
        wl.update(new)
        cands.sort(key=lambda c: (not c["pass"], -c["score"]))
        self._wl_annotate(uid, cfg, None, now)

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
            if val is not None:
                unreal += val - p["cost_sol"]
            pos.append({"mint": p["mint"], "symbol": p["symbol"], "image": p["image"], "cost_sol": p["cost_sol"],
                        "value_sol": val, "pnl_pct": ((px / a["entry_usd"] - 1) * 100) if px and a.get("entry_usd") else None,
                        "tp1_done": bool(a.get("tp1_done")), "opened_at": a.get("opened_at") or p["opened_at"],
                        "alert": (asrc.get(p["mint"]) or (None, None))[0], "alert_mc": (asrc.get(p["mint"]) or (None, None))[1]})
        cs = self.closed_stats(uid)
        cands = self._cands.get(uid) or self.candidates(uid, scaled_cfg(cfg, self.feed.sol_usd))
        return {"cfg": cfg, "running": running, "presets": PRESETS, "positions": pos,
                "candidates": cands[:25], "watchlist": self.watchlist(uid), "log": self.logs(uid), "src_stats": self.src_stats(uid, list(cfg["sources"]) + (["alert:" + x for x in cfg.get("alert_sources") or []] if cfg.get("alert_mode") else [])),
                "stats": {"pnl_sol": cs["realized_sol"] + unreal, "realized_sol": cs["realized_sol"], "unrealized_sol": unreal,
                          "win_rate": cs["win_rate"], "closed": cs["closed"], "open": len(pos), "max_open": cfg["max_open"],
                          "deployed_sol": sum(p["cost_sol"] for p in pos), "budget_sol": cfg["budget_sol"],
                          "day_pnl_sol": self.day_pnl(uid), "day_limit_sol": cfg["budget_sol"] * cfg["day_loss_pct"] / 100},
                "sol_usd": self.feed.sol_usd, "feed": self.feed.status.get("source"), "balance_sol": self.store.user(uid).get("balance_sol"),
                "ai": self.gemini.status(bool(cfg.get("ai_gate")))}

    # ------------------------------------------------------------ loop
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
        self._fail_sev.pop((uid, mint), None)

    def _rug(self, uid, mint, sym, tok):
        tok = dict(tok or {})
        tok.setdefault("mint", mint)
        tok.setdefault("symbol", sym)
        r = self.store.write_off(uid, tok, self.feed.sol_usd, source="agent")
        self.store.agent_seen(uid, mint)
        self._clear_pos(uid, mint)
        self.log(uid, "rug", f"RUG {sym}: liquidity gone, wrote off {r['pnl_sol']:+.4f} SOL")
        return True

    def _rug_due(self, key, severe: bool) -> bool:
        """A position is only written off as a rug after the problem lasts: no price at all for RUG_NOQUOTE_S,
        or the pool drained (sell impact >= 95%) for RUG_DRAINED_S. A short feed hiccup must never zero a position."""
        now = time.time()
        first = self._fail.setdefault(key, now)
        if severe:
            self._fail_sev.setdefault(key, now)
        else:
            self._fail_sev.pop(key, None)
        return now - first >= RUG_NOQUOTE_S or (key in self._fail_sev and now - self._fail_sev[key] >= RUG_DRAINED_S)

    async def _sell(self, uid, mint, sym, pct, kind, why):
        tok = await self.feed.quote(mint, max_age=10)
        key = (uid, mint)
        if not tok or not tok.get("price_sol"):
            if self._rug_due(key, False):
                return self._rug(uid, mint, sym, tok)
            return False
        try:
            r = self.store.sell(uid, tok, pct, float(self.cfg(uid)[0].get("exit_slippage") or SLIPPAGE * 2), self.feed.sol_usd, source="agent")
        except TradeError as e:
            severe = e.impact_pct is not None and e.impact_pct >= 95
            if self._rug_due(key, severe):
                return self._rug(uid, mint, sym, tok)
            self.log(uid, "error", f"{kind.upper()} sell failed on {sym}: {e}")
            return False
        self._fail.pop(key, None)
        self._fail_sev.pop(key, None)
        self.log(uid, kind, f"{why} {sym}: sold {pct:g}% for {r['sol']:.4f} SOL (PnL {r['pnl_sol']:+.4f} SOL)")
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

    def _skip(self, uid, mint, sym, msg, secs=SKIP_COOLDOWN_S):
        self._skip_until[(uid, mint)] = time.time() + secs
        self.log(uid, "skip", f"Skipped {sym}: {msg} (ignoring {secs}s)")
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
        cfg, running = self.cfg(uid)
        if not running:
            return
        apos = self._apos(uid)
        positions = [p for p in self.store.positions(uid) if p["source"] == "agent"]
        # ---- exits
        if positions:
            prices = await self.feed.prices([p["mint"] for p in positions])
            now = time.time()
            for p in positions:
                m, sym = p["mint"], p["symbol"] or "?"
                a = apos.get(m)
                px = prices.get(m)
                if not a or not px:
                    continue
                peak = max(a["peak_usd"] or px, px)
                if peak != a["peak_usd"]:
                    with self.store.lock:
                        self.store.db.execute("UPDATE agent_pos SET peak_usd=? WHERE user_id=? AND mint=?", (peak, uid, m))
                        self.store.db.commit()
                chg = (px / a["entry_usd"] - 1) * 100
                usd_gain = p["tokens"] * px - p["cost_sol"] * (self.feed.sol_usd or 0)
                if chg >= cfg["tp2"]:
                    await self._sell(uid, m, sym, 100, "tp2", f"TP2 +{chg:.0f}%")
                elif cfg.get("take_profit_usd") and usd_gain >= cfg["take_profit_usd"]:
                    await self._sell(uid, m, sym, 100, "tpusd", f"Take profit ${usd_gain:.2f} ({chg:+.0f}%)")
                elif chg <= -cfg["sl"]:
                    await self._sell(uid, m, sym, 100, "sl", f"Stop loss {chg:.0f}%")
                elif not a["tp1_done"] and chg >= cfg["tp1"]:
                    if cfg["tp1_sell"] >= 99.999:
                        await self._sell(uid, m, sym, 100, "tp1", f"TP1 +{chg:.0f}%")
                    elif await self._sell(uid, m, sym, cfg["tp1_sell"], "tp1", f"TP1 +{chg:.0f}%"):
                        with self.store.lock:
                            self.store.db.execute("UPDATE agent_pos SET tp1_done=1 WHERE user_id=? AND mint=?", (uid, m))
                            self.store.db.commit()
                elif a["tp1_done"] and cfg["trail"] and px <= peak * (1 - cfg["trail"] / 100):
                    await self._sell(uid, m, sym, 100, "trail", f"Trailing stop ({chg:+.0f}%, {cfg['trail']:g}% off peak)")
                elif cfg["max_hold_min"] and now - (a["opened_at"] or now) > cfg["max_hold_min"] * 60:
                    await self._sell(uid, m, sym, 100, "timeout", f"Max hold {cfg['max_hold_min']}m ({chg:+.0f}%)")
        # ---- day loss stop
        day_limit = cfg["budget_sol"] * cfg["day_loss_pct"] / 100
        if self.day_pnl(uid) <= -day_limit:
            self.set_running(uid, False, f"day loss limit {day_limit:.3f} SOL reached")
            return
        # ---- entries
        cfg = scaled_cfg(cfg, self.feed.sol_usd)   # USD limits follow the SOL price (see usd_scale)
        cands = self.candidates(uid, cfg)
        now = time.time()
        self._watchlist(uid, cfg, cands, {p["mint"] for p in positions}, now)
        self._cands[uid] = cands
        n = int(cfg.get("pause_losses") or 0)
        if n and self.loss_streak(uid) >= n:
            if now - self._pause_log.get(uid, 0) > 60:
                self._pause_log[uid] = now
                self.log(uid, "stop", f"Paused entries after {n} losses in a row")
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
        open_now = [p for p in self.store.positions(uid) if p["source"] == "agent"]
        if len(open_now) >= cfg["max_open"]:
            return
        with self.store.lock:
            last = self.store.db.execute("SELECT last_entry FROM agent_cfg WHERE user_id=?", (uid,)).fetchone()
        if last and now - (last["last_entry"] or 0) < cfg["cooldown_s"]:
            return
        deployed = sum(p["cost_sol"] for p in open_now)
        if deployed + cfg["size"] > cfg["budget_sol"] + 1e-9:
            return
        bal = float(self.store.user(uid).get("balance_sol") or 0)
        if bal < cfg["size"] + 0.001 and any(c["pass"] for c in cands):
            if now - self._bal_log.get(uid, 0) > 60:
                self._bal_log[uid] = now
                self.log(uid, "skip", f"Not enough paper SOL: {bal:.3f} < {cfg['size']:g} — tap Get SOL (top right) or Top up in Agent")
            return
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
            if prev_liq and tok.get("liq_usd") is not None and tok["liq_usd"] < prev_liq * 0.5:
                self._skip(uid, m, c["symbol"], "liquidity dropped more than 50%", RUG_SKIP_COOLDOWN_S)
                self._watch.pop((uid, m), None)
                continue
            if cfg.get("rug_filter", True):
                info = await self.rugs.inspect(m, tok)
                why = self.rugs.verdict(info, cfg)
                if why:
                    self._skip(uid, m, c["symbol"], f"rug filter ({why})", RUG_SKIP_COOLDOWN_S)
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
            self.store.agent_seen(uid, m)
            self._watch.pop((uid, m), None)
            try:
                r = self.store.buy(uid, tok, cfg["size"], float(cfg.get("slippage") or SLIPPAGE), self.feed.sol_usd, source="agent")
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
                self.store.db.execute("INSERT OR REPLACE INTO agent_pos(user_id, mint, entry_usd, peak_usd, tp1_done, opened_at) "
                                      "VALUES(?,?,?,?,0,?)", (uid, m, entry_usd, entry_usd, time.time()))
                self.store.db.execute("INSERT OR REPLACE INTO agent_src(user_id, mint, src, opened_at, alert_src, alert_mc, alert_ts) VALUES(?,?,?,?,?,?,?)",
                                      (uid, m, c.get("source") or "?", time.time(),
                                       c["source"][6:] if str(c.get("source")).startswith("alert:") else None, c.get("alert_mc"), c.get("alert_ts")))
                self.store.db.execute("UPDATE agent_cfg SET last_entry=? WHERE user_id=?", (time.time(), uid))
                self.store.db.commit()
            mc = c.get("mc_usd")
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
            tr = getattr(self, "alerts_tracker", None)
            if tr:
                try:
                    tr.record(m, "agent_entry", symbol=c.get("symbol"), mc=mc, price=entry_usd)
                except Exception:  # noqa: BLE001
                    log.exception("alert record")
            return  # one entry per tick

    async def tick(self):
        for uid in self.running_users():
            try:
                await self.tick_user(uid)
            except Exception:  # noqa: BLE001
                log.exception("agent tick failed for %s", uid)

    async def run(self):
        while True:
            await self.tick()
            await asyncio.sleep(TICK_S)

    def start(self):
        if not self._task:
            self._task = asyncio.create_task(self.run(), name="agent")

    async def stop(self):
        if self._task:
            self._task.cancel()
