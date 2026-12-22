"""DualDex preset values load correctly; a new market filter rejects a candidate. No network, no Telegram."""
import os, tempfile, time

os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""

from app.agent import PRESETS, default_cfg, sanitize, evaluate  # noqa: E402
from app.store import Store  # noqa: E402
from app.agent import AgentEngine  # noqa: E402

EXPECT = {name: {k: v for k, v in PRESETS[name].items()} for name in ("calm", "balanced", "aggressive")}


def test_presets_and_filter():
    assert list(PRESETS) == ["calm", "balanced", "aggressive", "alert", "scalper", "quality", "arena1", "arena1rug", "orderflow", "gmgn", "copy", "copylab"]
    assert default_cfg()["preset"] == "balanced" and sanitize({"preset": "early"})["preset"] == "balanced"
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

    cfg = default_cfg("aggressive")
    tok = {"mc_usd": 10000, "liq_usd": 12000, "holders": 60, "top10": 20, "dev_pct": 2, "twitter": "x",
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
    test_removed_sources_and_presets_migrate()


def test_removed_sources_and_presets_migrate():
    from app.agent import ACTIVE_SOURCES
    assert ACTIVE_SOURCES == ("new", "stretch", "migrated", "smart", "trending", "momentum", "heaters", "liquidity", "social", "early")
    # saved configs: whale/volume merge into momentum, top_volume drops, liquidity/social are valid again (lab presets), alert:* chips never valid
    assert sanitize({"sources": ["whale", "volume", "social", "top_volume", "liquidity", "alert:early", "new"]})["sources"] == ["momentum", "social", "liquidity", "new"]
    assert sanitize({"sources": ["social", "liquidity"]})["sources"] == ["social", "liquidity"]
    for old in ("hall_of_fame", "librarian"):
        c = sanitize({"preset": old, "sources": ["social"], "size": 5})
        assert c["preset"] == "balanced" and c["size"] == PRESETS["balanced"]["size"] and c["sources"] == PRESETS["balanced"]["sources"]
    assert "momentum" in default_cfg("aggressive")["sources"] and not set(default_cfg("aggressive")["sources"]) - set(ACTIVE_SOURCES)
    assert not set(default_cfg("alert")["sources"]) - set(ACTIVE_SOURCES)
