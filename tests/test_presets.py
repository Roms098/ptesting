"""DualDex preset values load correctly; a new market filter rejects a candidate. No network, no Telegram."""
import os, tempfile, time

os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""

from app.agent import PRESETS, default_cfg, sanitize, evaluate  # noqa: E402
from app.store import Store  # noqa: E402
from app.agent import AgentEngine  # noqa: E402

EXPECT = {
    "early": {"sources": ["new"], "size": 0.1, "max_open": 5, "tp1": 60, "tp1_sell": 50, "tp2": 160, "sl": 25,
              "trail": 22, "max_hold_min": 8, "min_score": 60, "cooldown_s": 8,
              "mc_min": 5520, "mc_max": 45000, "liq_min": 6000, "min_holders": 12, "min_vol_m5": 700,
              "min_buy_ratio": 56, "chg_m5_min": 0, "chg_m5_max": 250, "min_age_s": 8, "max_age_min": 12,
              "max_top10": 38, "max_dev": 9, "max_snipers": 16, "max_insiders": 18, "max_bundlers": 22,
              "require_socials": False, "budget_sol": 5.0, "day_loss_pct": 20, "pause_losses": 4},
    "final": {"sources": ["stretch"], "size": 0.25, "max_open": 4, "tp1": 35, "tp1_sell": 50, "tp2": 90, "sl": 16,
              "trail": 14, "max_hold_min": 20, "min_score": 62, "cooldown_s": 15,
              "mc_min": 37500, "mc_max": 74250, "liq_min": 15000, "min_holders": 90, "min_vol_m5": 3000,
              "min_buy_ratio": 54, "chg_m5_min": -3, "chg_m5_max": 90, "min_age_s": 60, "max_age_min": 120,
              "max_top10": 30, "max_dev": 6, "max_snipers": 12, "max_insiders": 14, "max_bundlers": 18,
              "require_socials": True, "budget_sol": 5.0, "day_loss_pct": 20, "pause_losses": 4},
    "migration": {"sources": ["migrated"], "size": 0.5, "max_open": 4, "tp1": 25, "tp1_sell": 50, "tp2": 70,
                  "sl": 12, "trail": 10, "max_hold_min": 45, "min_score": 64, "cooldown_s": 20,
                  "mc_min": 75000, "mc_max": 2500000, "liq_min": 25000, "min_holders": 250, "min_vol_m5": 5000,
                  "min_buy_ratio": 52, "chg_m5_min": 1, "chg_m5_max": 60, "min_age_s": 120, "max_age_min": 600,
                  "max_top10": 28, "max_dev": 5, "max_snipers": 10, "max_insiders": 12, "max_bundlers": 15,
                  "require_socials": True, "budget_sol": 5.0, "day_loss_pct": 20, "pause_losses": 4},
    "balanced": {"sources": ["stretch", "migrated"], "size": 0.25, "max_open": 4, "tp1": 35, "tp1_sell": 50,
                 "tp2": 100, "sl": 18, "trail": 15, "max_hold_min": 20, "min_score": 62, "cooldown_s": 15,
                 "mc_min": 30000, "mc_max": 3000000, "liq_min": 15000, "min_holders": 80, "min_vol_m5": 2500,
                 "min_buy_ratio": 52, "chg_m5_min": -5, "chg_m5_max": 120, "min_age_s": 30, "max_age_min": 360,
                 "max_top10": 32, "max_dev": 6, "max_snipers": 12, "max_insiders": 14, "max_bundlers": 18,
                 "require_socials": True, "budget_sol": 5.0, "day_loss_pct": 20, "pause_losses": 4},
    "scalper": {"sources": ["stretch", "migrated"], "size": 0.2, "max_open": 5, "tp1": 20, "tp1_sell": 60, "tp2": 40,
                "sl": 8, "trail": 6, "max_hold_min": 3, "min_score": 60, "cooldown_s": 5,
                "mc_min": 30000, "mc_max": 1500000, "liq_min": 15000, "min_holders": 80, "min_vol_m5": 4000,
                "min_buy_ratio": 58, "chg_m5_min": 0, "chg_m5_max": 60, "min_age_s": 60, "max_age_min": 240,
                "max_top10": 30, "max_dev": 6, "max_snipers": 12, "max_insiders": 14, "max_bundlers": 18,
                "require_socials": False, "budget_sol": 5.0, "day_loss_pct": 20, "pause_losses": 4},
}


def test_presets_and_filter():
    for name, exp in EXPECT.items():
        cfg = default_cfg(name)
        for k, v in exp.items():
            assert cfg[k] == v, f"{name}.{k}: {cfg[k]!r} != {v!r}"
        assert cfg["ask_before"] is False and cfg["rug_filter"] is True and cfg["ai_gate"] is False
        # saved configs keep old keys and fill missing from the current preset
        migrated = sanitize({"preset": name, "size": 0.3, "mc_min": 1})
        assert migrated["size"] == 0.3 and migrated["mc_min"] == 1
        assert migrated["min_holders"] == exp["min_holders"]
        assert migrated["pause_losses"] == 4
        assert migrated["ai_gate"] is False

    cfg = default_cfg("early")
    tok = {"mc_usd": 10000, "liq_usd": 8000, "holders": 60, "top10": 20, "dev_pct": 2, "twitter": "x",
           "vol_m5": 2000, "buys_m5": 80, "sells_m5": 20, "chg_m5": 12,
           "created_ms": time.time() * 1000 - 120000}
    ev = evaluate(tok, cfg)
    assert ev["pass"], ev["fails"]
    # new filter rejects: too few holders
    ev2 = evaluate(dict(tok, holders=5), cfg)
    assert not ev2["pass"] and any("holders" in f for f in ev2["fails"]), ev2
    # unknown snipers are not checked (still pass)
    ev3 = evaluate(tok, cfg)
    assert ev3["pass"] and any(c["k"] == "snipers" and c["ok"] is None for c in ev3["checks"])
    # known snipers above the cap fail
    ev4 = evaluate(dict(tok, snipers=40), cfg)
    assert not ev4["pass"] and any("snipers" in f for f in ev4["fails"]), ev4
    # buy ratio from txns.m5
    ev5 = evaluate(dict(tok, buys_m5=10, sells_m5=90), cfg)
    assert not ev5["pass"] and any("buy ratio" in f for f in ev5["fails"]), ev5
    print("PASS test_presets_and_filter")


if __name__ == "__main__":
    test_presets_and_filter()
