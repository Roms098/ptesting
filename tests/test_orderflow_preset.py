"""📊 Orderflow preset: entry and exit triggers on footprint bars of real swaps, config plumbing. No network."""
import asyncio
import json
import os
import tempfile
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app import orderflow as of
from app.agent import PRESETS, PRESET_LABELS, SNAP_KEYS, default_cfg, sanitize

CFG = dict(of.OF_DEFAULTS)
TK = 100.0


def T(ts, side, usd, mc):
    return {"ts": ts, "side": side, "usd": usd, "mc": mc}


def fp_of(trades):
    return of.footprint(trades, 60, tick=TK)


def buying_bar(t0, base=10000):
    # rising price, buys lifting each level, small sells: strong positive delta + diagonal buy imbalances
    return [T(t0 + i, "buy", 60, base + 50 + i * 100) for i in range(4)] + [T(t0 + 5 + i, "sell", 5, base + 50 + i * 100) for i in range(2)]


def selling_bar(t0, base=10300):
    return [T(t0 + i, "sell", 60, base + 50 - i * 100) for i in range(4)] + [T(t0 + 5 + i, "buy", 5, base + 50 - i * 100) for i in range(2)]


def test_preset_registered_and_sane():
    assert "orderflow" in PRESETS and PRESET_LABELS["orderflow"] == "📊 Orderflow"
    c = default_cfg("orderflow")
    assert c["of_gate"] and c["of_exit"] and c["sl"] > 0 and c["liq_min"] >= 5000 and c["budget_sol"] == 5.0
    assert c["rug_filter"] and c["verify_entry"]          # desk safety rules stay on
    assert not default_cfg("balanced")["of_gate"] and not default_cfg("balanced")["of_exit"]   # other presets untouched
    for k in ("of_exit", "of_tf", "of_exit_sell_imb", "of_exit_delta_pct", "of_poc_break_pct"):
        assert k in SNAP_KEYS                              # an open position keeps its orderflow exit rules
    s = sanitize({"preset": "orderflow", "of_min_trades": 99999, "of_tf": "7", "of_gate": 0, "of_min_delta_pct": "20"})
    assert s["of_min_trades"] == 1000 and s["of_tf"] == "1" and s["of_gate"] is False and s["of_min_delta_pct"] == 20


def test_entry_aggressive_buying():
    tr = buying_bar(0) + buying_bar(60, 10400) + buying_bar(120, 10800)
    ok, why = of.entry_signal(fp_of(tr), CFG)
    assert ok and why.startswith("aggressive buying"), why


def test_entry_skips_thin_tape_and_selling():
    ok, why = of.entry_signal(fp_of(buying_bar(0)), CFG)               # 6 swaps < 12
    assert not ok and "only 6 swaps" in why
    ok, why = of.entry_signal(fp_of([]), CFG)
    assert not ok
    tr = buying_bar(0) + buying_bar(60, 10400) + selling_bar(120, 10700)
    ok, why = of.entry_signal(fp_of(tr), CFG)
    assert not ok and "orderflow" in why, why


def test_entry_buy_absorption():
    # bar 1: heavy net selling at one level but price closes up and at/above POC -> absorbed; bar 2: delta positive
    b1 = [T(60, "buy", 5, 10010)] + [T(61 + i, "sell", 50, 10020) for i in range(6)] + [T(70, "buy", 5, 10080)]
    b2 = [T(120 + i, "buy", 15, 10060) for i in range(4)] + [T(125, "sell", 10, 10060)]
    cfg = dict(CFG, of_min_buy_imb=5)                                  # imbalance route off -> must be absorption
    ok, why = of.entry_signal(fp_of(b1 + b2), cfg)
    assert ok and why.startswith("buy absorption"), why
    ok, _ = of.entry_signal(fp_of(b1 + b2), dict(cfg, of_absorb=False))
    assert not ok


def test_entry_veto_under_poc():
    tr = buying_bar(0) + buying_bar(60, 10400) + buying_bar(120, 10800)
    ok, why = of.entry_signal(fp_of(tr), CFG, price=5000)
    assert not ok and "POC" in why


def test_exit_aggressive_selling():
    tr = buying_bar(0) + selling_bar(60, 10700)
    why = of.exit_signal(fp_of(tr), CFG)
    assert why and why.startswith("aggressive selling"), why


def test_exit_delta_flip():
    up = [T(i, "buy", 30, 10050) for i in range(6)]
    d1 = [T(60 + i, "sell", 30, 10050) for i in range(3)] + [T(64, "buy", 10, 10050)]
    d2 = [T(120 + i, "sell", 30, 10050) for i in range(3)] + [T(124, "buy", 10, 10050)]
    cfg = dict(CFG, of_exit_sell_imb=50)                               # isolate the flip trigger
    why = of.exit_signal(fp_of(up + d1 + d2), cfg)
    assert why and "flipped negative" in why, why


def test_exit_poc_break():
    base = [T(i, "buy", 40, 10050) for i in range(4)] + [T(5 + i, "sell", 40, 10050) for i in range(4)]
    last = [T(60, "sell", 20, 9450), T(61, "buy", 15, 9450)]
    cfg = dict(CFG, of_exit_sell_imb=50, of_exit_flip_bars=3)
    why = of.exit_signal(fp_of(base + last), cfg, price=9450)
    assert why and "POC support" in why, why


def test_exit_holds_on_healthy_or_thin_flow():
    tr = buying_bar(0) + buying_bar(60, 10400) + buying_bar(120, 10800)
    assert of.exit_signal(fp_of(tr), CFG) is None
    assert of.exit_signal(fp_of([T(0, "sell", 500, 10000)]), CFG) is None    # 1 swap never forces a sell
    assert of.exit_signal({"bars": []}, CFG) is None


def test_engine_gate_and_exit_cfg():
    from app.store import Store
    from app.agent import AgentEngine
    from tests.fakefeed import FakeFeed
    with tempfile.TemporaryDirectory() as d:
        st = Store(os.path.join(d, "t.db"))
        eng = AgentEngine(st, FakeFeed())
        cfg = default_cfg("orderflow")
        ok, why = asyncio.run(eng._of_entry("M", cfg))                 # no source -> skip, never a yes
        assert not ok and "no swap data" in why
        t0 = int(__import__("time").time() // 60 * 60) - 180     # fresh swaps: stale ones are never a buy
        tr = buying_bar(t0) + buying_bar(t0 + 60, 10400) + buying_bar(t0 + 120, 10800)

        async def src(mint, tf, bars):
            fp = of.footprint(tr, 60, tick=TK)
            fp["price"] = tr[-1]["mc"]
            return fp
        eng.orderflow_fp = src
        ok, why = asyncio.run(eng._of_entry("M", cfg))
        assert ok, why
        # exit check: throttled per coin
        assert asyncio.run(eng._of_exit("M", cfg, 1000.0)) is None
        assert asyncio.run(eng._of_exit("M", cfg, 1001.0)) is None and eng._of_last["M"] == 1000.0
        # a position snapshotted before orderflow existed keeps orderflow exits off after a preset switch
        old_snap = {k: cfg[k] for k in ("preset", "tp1", "tp2", "sl", "trail", "max_hold_min")}
        e = eng._exit_cfg(1, "M", {"snap": json.dumps(old_snap)}, cfg)
        assert e["of_exit"] is False
        e2 = eng._exit_cfg(1, "M", {"snap": json.dumps(eng.snap_for(cfg))}, cfg)
        assert e2["of_exit"] is True


def test_preset_includes_migrated_and_trending_sources():
    c = default_cfg("orderflow")
    assert "migrated" in c["sources"] and "trending" in c["sources"]
    assert c["sources"][0] == "migrated"
    assert c["mc_max"] >= 2_000_000 and c["max_age_min"] >= 1440


def test_entry_reversal_and_forming_bar_resilience():
    # Bar 1 had net selling (-16%), bars 2-3 flipped strongly bullish (+8%, +45%) -> recent_cum > 0 should enter
    b1 = [T(0 + i, "sell", 55, 10200 - i * 100) for i in range(3)] + [T(10 + i, "buy", 35, 10050 + i * 100) for i in range(3)]
    b2 = [T(60 + i, "buy", 45, 10050 + i * 100) for i in range(4)] + [T(70 + i, "sell", 30, 10050 + i * 100) for i in range(4)]
    b3 = [T(120 + i, "buy", 60, 10150 + i * 100) for i in range(4)] + [T(130, "sell", 15, 10150)]
    ok, why = of.entry_signal(fp_of(b1 + b2 + b3), CFG)
    assert ok and why.startswith("aggressive buying"), why

    # Newly opened forming bar with 1 small buy after a moderately bullish closed bar combines cleanly
    closed = [T(60 + i, "buy", 40, 10050 + i * 100) for i in range(4)] + [T(70 + i, "sell", 34, 10050 + i * 100) for i in range(4)]
    forming = [T(121, "buy", 40, 10350), T(122, "buy", 20, 10450)]
    ok, why = of.entry_signal(fp_of(closed + forming), CFG)
    assert ok and why.startswith("aggressive buying"), why

    # Flat/wash-bot flow (~0.5% delta) still rejects
    wash = ([T(60 + i, "buy", 100, 10050 + (i % 3) * 100) for i in range(6)]
            + [T(70 + i, "sell", 99, 10050 + (i % 3) * 100) for i in range(6)])
    ok, why = of.entry_signal(fp_of(wash), CFG)
    assert not ok and "delta" in why, why
