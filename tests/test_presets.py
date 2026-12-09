"""DualDex preset values load correctly; a new market filter rejects a candidate. No network, no Telegram."""
import os, tempfile, time

os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""

from app.agent import PRESETS, default_cfg, sanitize, evaluate  # noqa: E402
from app.store import Store  # noqa: E402
from app.agent import AgentEngine  # noqa: E402

EXPECT = {name: {k: v for k, v in PRESETS[name].items()} for name in ("calm", "balanced", "aggressive", "hall_of_fame", "librarian")}


def test_presets_and_filter():
    assert list(PRESETS) == ["calm", "balanced", "aggressive", "hall_of_fame", "librarian", "alert"]
    assert default_cfg()["preset"] == "balanced" and sanitize({"preset": "early"})["preset"] == "balanced"
    for name, exp in EXPECT.items():
        cfg = default_cfg(name)
        for k, v in exp.items():
            assert cfg[k] == v, f"{name}.{k}: {cfg[k]!r} != {v!r}"
        assert cfg["ask_before"] is False and cfg["rug_filter"] is True and cfg["ai_gate"] is (name == "librarian")
        # saved configs keep old keys and fill missing from the current preset
        migrated = sanitize({"preset": name, "size": 0.3, "mc_min": 1})
        assert migrated["size"] == 0.3 and migrated["mc_min"] == 1
        assert migrated["min_holders"] == exp["min_holders"]
        assert migrated["pause_losses"] == 4
        assert migrated["ai_gate"] is (name == "librarian")

    cfg = default_cfg("aggressive")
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
    test_hall_of_fame_top_volume_and_h1()


def test_hall_of_fame_top_volume_and_h1():
    from app.agent import top_volume_mints
    toks = {"a": {"vol_h24": 900}, "b": {"vol_h24": 5000}, "c": {"vol_h24": 100}, "d": {"vol_h24": 3000},
            "e": {"vol_h24": 9999, "source": "sample"}, "f": {}}
    assert top_volume_mints(toks, 3) == ["b", "d", "a"]
    cfg = default_cfg("hall_of_fame")
    assert cfg["sources"] == ["top_volume"] and cfg["top_vol_n"] == 3
    tok = {"mc_usd": 500000, "liq_usd": 90000, "holders": 400, "top10": 20, "dev_pct": 1, "vol_m5": 5000,
           "buys_m5": 60, "sells_m5": 40, "chg_m5": -3, "chg_h1": 4.0, "created_ms": time.time() * 1000 - 3600000}
    assert evaluate(tok, cfg)["pass"], evaluate(tok, cfg)["fails"]
    red = evaluate(dict(tok, chg_h1=-2.0), cfg)
    assert not red["pass"] and "1h change too low" in red["fails"]
    unk = evaluate({k: v for k, v in tok.items() if k != "chg_h1"}, cfg)
    assert not unk["pass"] and "1h change unknown" in unk["fails"]
    # other presets do not use the 1h filter
    assert evaluate({k: v for k, v in tok.items() if k != "chg_h1"}, default_cfg("balanced"))["fails"].count("1h change unknown") == 0
    print("PASS test_hall_of_fame_top_volume_and_h1")
