"""Lab-driven agent presets: 🧪 Scalper (lab) and 🧪 Quality (lab) are built from app/lab_presets.json.

The file is written by /workspace/desk-fixes/sync_lab_presets.py from the desk-lab champions
(`python3 lab/report.py --json` in /workspace/desk-lab). The desk re-reads it whenever its mtime changes (startup and every
config load), so a synced file takes effect without a code change. Each lab preset is "pure lab": every desk extra is off.

Mapping lab params -> desk preset (same for both traders; a lab param that is absent keeps the pure-lab default):
  age_min_m / age_max_m   -> min_age_s (x60) / max_age_min
  mc_min / mc_max         -> mc_min / mc_max            liq_min -> liq_min
  vol_m5_min              -> min_vol_m5 (0 = no minimum) min_tx_m5 -> min_txns_m5
  buy_ratio_min / _max    -> min_buy_ratio / max_buy_ratio (fraction -> %)
  chg_m5_min / _max       -> chg_m5_min / chg_m5_max
  holders_min / top10_max -> min_holders / max_top10
  exits (scalper style)   -> tp1 = tp2 = tp_pct (sell 100%), sl = sl_pct, max_hold_min = max_hold_m, exit_gross = True
"""
from __future__ import annotations

import json
import logging
import os

log = logging.getLogger("labpresets")
PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "lab_presets.json")
LAB_PRESETS = ("scalper", "quality")

# Pure-lab base: the desk extras are all off, no USD scaling, gross exits like the lab.
PURE_LAB = {
    # Same candidate set as the lab feed: every /api/pulse list (new, stretch, migrated, smart, whale+volume = momentum,
    # liquidity, social, heaters) + Discover trending. Early is off (the lab doesn't use alerts as an entry source).
    "sources": ["new", "stretch", "migrated", "smart", "trending", "momentum", "heaters", "liquidity", "social"],
    "alert_mode": False, "size": 0.1, "tp1_sell": 100, "trail": 0, "min_score": 0,
    "cooldown_s": 10, "min_holders": 0, "min_vol_m5": 0, "max_buy_ratio": 100, "chg_m5_max": 1e6, "confirm_s": 0,
    "max_run_pct": 0, "max_drop_pct": 0, "max_top10": 100, "max_dev": 15, "max_snipers": 100, "max_insiders": 100,
    "max_bundlers": 100, "require_socials": False, "require_more_buys": True, "watch_max": 8, "slippage": 10.0,
    "exit_slippage": 20.0, "usd_scale": False, "tp_again": False, "flat_exit": False, "scale_in": False, "be_arm_pct": 0,
    "verify_entry": False, "rug_filter": False, "exit_gross": True, "liq_drop_skip": False, "rug_autosell": False,
    "rug_ready": False, "no_socials_mode": "off", "lab_unknown_fails": False,
    "budget_sol": 1.0, "day_loss_pct": 20, "pause_losses": 4,
}
# Lab engine: SIZE_SOL 0.1, MAX_OPEN 4. The desk Scalper (lab) preset was shipped with max_open 3 and stays that way.
PURE_LAB_MAX_OPEN = {"scalper": 3, "quality": 4}


def _pct(v):
    return round(float(v) * 100, 6) if float(v) <= 1.0 else float(v)


def map_params(trader: str, p: dict) -> dict:
    """Lab param set -> the desk preset overlay (pure-lab base + mapped lab params)."""
    out = {**PURE_LAB, "max_open": PURE_LAB_MAX_OPEN.get(trader, 4)}
    if trader in ("quality", "bot11of"):
        out["lab_unknown_fails"] = True          # lab Quality: unknown age / liquidity / 5m buy data / MC fail
    num = lambda k: float(p[k]) if p.get(k) is not None else None  # noqa: E731
    if num("age_min_m") is not None:
        out["min_age_s"] = int(round(num("age_min_m") * 60))
    if num("age_max_m") is not None:
        out["max_age_min"] = int(round(num("age_max_m")))
    for lab, desk in (("mc_min", "mc_min"), ("mc_max", "mc_max"), ("liq_min", "liq_min"), ("vol_m5_min", "min_vol_m5"),
                      ("holders_min", "min_holders"), ("top10_max", "max_top10"), ("chg_m5_min", "chg_m5_min"),
                      ("chg_m5_max", "chg_m5_max")):
        if num(lab) is not None:
            out[desk] = num(lab)
    if num("min_tx_m5") is not None:
        out["min_txns_m5"] = int(round(num("min_tx_m5")))
    if num("buy_ratio_min") is not None:
        out["min_buy_ratio"] = _pct(num("buy_ratio_min"))
    if num("buy_ratio_max") is not None:
        out["max_buy_ratio"] = _pct(num("buy_ratio_max"))
    style = p.get("exit_style") or trader
    if style == "scalper":
        tp = num("tp_pct") if num("tp_pct") is not None else 30.0
        out.update(tp1=tp, tp2=tp, tp1_sell=100, exit_gross=True)
    else:   # the lab's own Quality ladder: TP1 sells tp1_frac, TP2 the rest, breakeven stop after TP1
        out.update(tp1=num("tp1_pct") or 50.0, tp2=num("tp2_pct") or 100.0,
                   tp1_sell=round((num("tp1_frac") or 0.5) * 100, 3), exit_gross=True)
    if num("sl_pct") is not None:
        out["sl"] = num("sl_pct")
    if num("max_hold_m") is not None:
        out["max_hold_min"] = int(round(num("max_hold_m")))
    return out


_cache: dict = {"mtime": None, "data": None}


def load(path: str | None = None) -> dict:
    """-> {"scalper": entry, "quality": entry}; entry = {lab_pid, lab_trader, synced_at, lab_params, config}. {} if unreadable."""
    path = path or PATH
    try:
        mt = os.path.getmtime(path)
    except OSError:
        return {}
    if _cache["data"] is not None and _cache["mtime"] == (path, mt):
        return _cache["data"]
    try:
        with open(path) as f:
            raw = json.load(f)
        data = {k: v for k, v in (raw.get("presets") or {}).items() if k in LAB_PRESETS and isinstance(v.get("config"), dict)}
    except (OSError, ValueError, AttributeError) as e:
        log.warning("lab_presets.json unreadable (%s); using built-in lab presets", e)
        return _cache["data"] or {}
    _cache.update(mtime=(path, mt), data=data)
    return data


def map_lab_trader(trader: str, p: dict) -> dict:
    """Map ANY Lab trader's champion params -> a complete PAPER agent config dict.
    Uses a non-LAB_PRESETS preset name ('balanced', 'copy', or 'alert') so agent.cfg() never
    auto-resets the copied settings back to app/lab_presets.json."""
    num = lambda k: float(p[k]) if p.get(k) is not None else None  # noqa: E731
    if trader in ("scalper", "quality", "bot11of"):
        out = map_params(trader, p)
        out.update(preset="balanced", copy_mode=False, copy_sell=False, smart_only=False,
                   alert_mode=False, of_gate=bool(p.get("fp_gate")), of_exit=bool(p.get("fp_exit")))
        return out
    if trader in ("of1m", "of15m", "of1h", "ofa"):
        from .labsim import OF_BANDS
        if trader == "ofa":      # 📊 Orderflow arena bot: its own age range, timeframe picked by coin age
            lo, hi, tf = num("age_min_m") or 0, num("age_max_m") or 0, "auto"
        else:
            lo, hi, tf = OF_BANDS[trader]
        # 📊 the Agent's Orderflow preset (rug filter, entry checks and its other safety filters stay on) with the lab
        # champion's coin filters and exits; the Agent then buys on the same BUY NOW call (of_gate) and sells on SELL NOW.
        tp = num("tp_pct") if num("tp_pct") is not None else 25.0
        out = {"preset": "orderflow", "of_gate": True, "of_exit": bool(p.get("of_exit", 1)),
                "copy_mode": False, "copy_sell": False, "smart_only": False, "alert_mode": False, "mirror_arena": False,
                "mc_min": num("mc_min") if num("mc_min") is not None else 8000.0,
                "mc_max": num("mc_max") if num("mc_max") is not None else 500000.0,
                "liq_min": num("liq_min") if num("liq_min") is not None else 8000.0,
                "min_vol_m5": num("vol_m5_min") if num("vol_m5_min") is not None else 1500.0,
                "min_txns_m5": int(round(num("min_tx_m5") or 15)),
                "min_buy_ratio": _pct(num("buy_ratio_min")) if num("buy_ratio_min") is not None else 55.0,
                "chg_m5_min": num("chg_m5_min") if num("chg_m5_min") is not None else 0.0,
                "min_age_s": int(lo * 60), "max_age_min": int(hi or 0), "of_tf": tf,
                "tp1": tp, "tp2": tp, "tp1_sell": 100, "trail": 0,
                "sl": num("sl_pct") if num("sl_pct") is not None else 12.0,
                "max_hold_min": int(round(num("max_hold_m") or 15))}
        if trader == "of1h":      # filters on the last hour: the Agent has a 1h move filter but no 1h volume one
            out.update(min_vol_m5=0.0, min_txns_m5=0, chg_m5_min=-100.0,
                       chg_h1_min=num("chg_h1_min") if num("chg_h1_min") is not None else -100.0)
        return out
    out = {**PURE_LAB, "copy_mode": False, "copy_sell": False, "smart_only": False,
           "of_gate": False, "of_exit": False}
    from .labsim import DEX
    if trader in ("dip", "runner", "grad", "safe", "fomo", "fomocrowd", "nextup", "runner2", "runner3", "quickdip", "ofall") or trader in DEX:
        # Close, not exact: the Agent has no "volume jumps against its usual", no "rising again in the last minute" and no "minutes since the move to a pool" filter.
        out.update(map_params(trader, p), preset="balanced", copy_mode=False, copy_sell=False, smart_only=False, of_gate=False, of_exit=False,
                   lab_unknown_fails=True, chg_h1_min=num("chg_h1_min") if num("chg_h1_min") is not None else -100.0)
        if num("tp_pct") is not None:
            out.update(tp1=num("tp_pct"), tp2=num("tp_pct"), tp1_sell=100)
        if trader in DEX:                       # the Agent's trail is a % off the top, the bot's is in points
            d = DEX[trader]
            out.update(max_open=d["open"], **({"sources": [d["scan"]]} if d["scan"] else {}), trail=num("trail_pct"), min_score=int(num("score_min")), max_dev=num("dev_max"), require_socials=d["socials"],
                       **{"max_" + k: cap for k, cap in d["caps"].items()},
                       cooldown_s=d["cooldown_s"], day_loss_pct=20, pause_losses=4)
        elif trader == "dip":
            out.update(chg_m5_min=-num("drop_max"), chg_m5_max=-num("drop_min"))
        elif trader == "grad":
            out.update(sources=["migrated"])
        elif trader == "runner3":
            out.update(trail=num("trail_pct"), tp1=num("half_at"), tp1_sell=50, tp2=200.0, flat_exit=True, flat_min=int(num("flat_exit_m")))
        elif trader in ("safe", "fomo", "fomocrowd", "nextup", "quickdip", "ofall"):
            out.update(rug_filter=True)
        elif trader in ("runner", "runner2"):
            act = num("trail_activate")
            out.update(trail=num("trail_pct"), tp1=max(50.0, act * 2.0), tp1_sell=50, tp2=max(200.0, act * 8.0), flat_exit=True, flat_min=int(num("flat_exit_m")))
        return out
    if trader == "copy":
        tp = num("tp_pct") if num("tp_pct") is not None else 35.0
        out.update(
            preset="copy", sources=["smart"], smart_only=True, copy_mode=True,
            copy_sell=bool(p.get("copy_sell", 1)),
            copy_min_wallets=int(round(num("copy_min_wallets") or 1)),
            copy_max_age_s=int(round(num("copy_max_age_s") or 180)),
            alert_mode=False, max_open=3, min_age_s=0, max_age_min=0,
            min_txns_m5=0, min_buy_ratio=0, chg_m5_min=-100, require_more_buys=False,
            mc_min=num("mc_min") if num("mc_min") is not None else 5000.0,
            mc_max=num("mc_max") if num("mc_max") is not None else 150000.0,
            liq_min=num("liq_min") if num("liq_min") is not None else 4000.0,
            tp1=tp, tp2=tp, tp1_sell=100,
            sl=num("sl_pct") if num("sl_pct") is not None else 18.0,
            max_hold_min=int(round(num("max_hold_m") or 15)),
        )
        return out
    # alert-driven traders: heaters, early, momentum
    if trader == "heaters":
        alert_srcs, srcs = ["heaters"], ["heaters"]
    elif trader == "early":
        alert_srcs, srcs = ["early"], ["early"]
    else:
        alert_srcs, srcs = ["early", "heaters", "smart"], ["heaters", "smart"]
    out.update(
        preset="alert", alert_mode=True, alert_sources=alert_srcs, sources=srcs, max_open=4,
        alert_window_s=int(round(num("alert_max_age_s") or 300)),
        min_vol_m5=num("vol_m5_min") if num("vol_m5_min") is not None else 0.0,
        min_txns_m5=int(round(num("buys_m5_min") or 0)),
        min_buy_ratio=_pct(num("buy_ratio_min")) if num("buy_ratio_min") is not None else 55.0,
        chg_m5_min=num("rise_min_pct") if num("rise_min_pct") is not None else 0.0,
        mc_min=num("mc_min") if num("mc_min") is not None else 4000.0,
        mc_max=num("mc_max") if num("mc_max") is not None else 150000.0,
        sl=num("sl_pct") if num("sl_pct") is not None else 18.0,
        max_hold_min=int(round(num("max_hold_m") or 20)),
    )
    if trader == "momentum":
        act = num("trail_activate") if num("trail_activate") is not None else 20.0
        out.update(
            trail=num("trail_pct") if num("trail_pct") is not None else 20.0,
            tp1=max(50.0, act * 2.0), tp1_sell=50, tp2=max(100.0, act * 4.0),
            flat_exit=True, flat_min=int(round(num("flat_exit_m") or 20)),
        )
    else:
        tp = num("tp_pct") if num("tp_pct") is not None else 35.0
        out.update(tp1=tp, tp2=tp, tp1_sell=100, trail=0)
    return out
