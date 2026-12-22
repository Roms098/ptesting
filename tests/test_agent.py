"""Mocked-feed test: the server-side paper agent makes one entry and one exit. No network, no Telegram."""
import asyncio
import os
import tempfile
import time

os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""

from app.agent import AgentEngine  # noqa: E402
from app.store import Store  # noqa: E402

# Fixture config for the mock token (fresh launch, loose filters). Presets themselves are only Calm/Balanced/Aggressive.
EARLY = {"sources": ["new"], "size": 0.1, "max_open": 5, "tp1": 60, "tp1_sell": 50, "tp2": 160, "sl": 25,
         "trail": 22, "max_hold_min": 8, "min_score": 60, "cooldown_s": 8, "mc_min": 5520, "mc_max": 45000,
         "liq_min": 6000, "min_holders": 12, "min_vol_m5": 700, "min_buy_ratio": 56, "chg_m5_min": 0,
         "chg_m5_max": 100, "min_age_s": 20, "max_age_min": 12, "max_top10": 38, "max_dev": 9,
         "max_snipers": 16, "max_insiders": 18, "max_bundlers": 22, "require_socials": False,
         "take_profit_usd": 0, "reentry": False}

MINT = "MockMint1111111111111111111111111111111pump"


class FakeFeed:
    def __init__(self):
        self.sol_usd = 150.0
        self.status = {"source": "mock"}
        self.quote_cache = {}
        self.tokens = {}
        self.lists = {"new": [], "stretch": [], "migrated": []}
        self.gt_px = {}
        self.set_price(0.00001)

    def set_price(self, usd):
        t = {"mint": MINT, "symbol": "MOCK", "name": "Mock", "image": None, "price_usd": usd,
             "price_sol": usd / self.sol_usd, "price_ts": time.time(), "mc_usd": usd * 1e9, "liq_usd": 20000,
             "holders": 60, "top10": 20, "dev_pct": 2, "twitter": "x", "buys": 80, "sells": 20,
             "vol_usd": 5000, "vol_m5": 5000, "buys_m5": 80, "sells_m5": 20, "chg_m5": 12, "created_ms": time.time() * 1000 - 120000, "source": "pumpportal",
             "bonding": 40, "complete": False}
        self.tokens[MINT] = t
        self.lists["new"] = [MINT]

    async def quote(self, mint, max_age=10):
        t = self.tokens.get(mint)
        return dict(t, price_ts=time.time()) if t else None

    async def prices(self, mints):
        return {m: self.tokens[m]["price_usd"] for m in mints if m in self.tokens}


def test_agent_one_entry_one_exit():
    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed = Store(os.path.join(d, "t.db")), FakeFeed()
            uid = 42
            store.user(uid)
            eng = AgentEngine(store, feed)
            eng.rugs._cache[MINT] = (time.time(), {"mint_auth": False, "freeze_auth": False, "top10": 20, "whale_pct": 2, "rugcheck": "ok"})
            eng.save_cfg(uid, {"verify_entry": False, **EARLY, "confirm_s": 0, "tp_again": False})
            eng.set_running(uid, True)
            await eng.tick()
            pos = [p for p in store.positions(uid) if p["source"] == "agent"]
            assert len(pos) == 1, eng.logs(uid)
            bal_after_buy = store.user(uid)["balance_sol"]
            feed.set_price(0.00001 * 3.0)  # +200% → beyond TP2 (160%)
            await eng.tick()
            assert not [p for p in store.positions(uid) if p["source"] == "agent"], eng.logs(uid)
            kinds = [l["kind"] for l in eng.logs(uid)]
            assert "enter" in kinds and "tp2" in kinds, kinds
            assert store.user(uid)["balance_sol"] > bal_after_buy
            # SL path on a second token-less tick: nothing re-entered (agent_seen) and day stats work
            v = eng.view(uid)
            assert v["stats"]["closed"] == 1 and v["stats"]["win_rate"] == 100
            for l in reversed(eng.logs(uid)):
                print(time.strftime("%H:%M:%S", time.localtime(l["ts"])), l["kind"], l["msg"])
            store.db.close()
    asyncio.run(run())


def test_agent_rugs_on_drained_liquidity():
    """Fix 3: a drained-looking DexScreener pool alone is NOT a rug. A write-off needs GeckoTerminal (2nd source)
    to agree on 2 checks >= 20s apart, then it happens exactly once and the coin is never re-entered."""
    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed = Store(os.path.join(d, "t.db")), FakeFeed()
            uid = 7
            store.user(uid)
            eng = AgentEngine(store, feed)
            eng.rugs._cache[MINT] = (time.time(), {"mint_auth": False, "freeze_auth": False, "top10": 20, "whale_pct": 2, "rugcheck": "ok"})
            eng.save_cfg(uid, {"verify_entry": False, **EARLY, "confirm_s": 0, "tp_again": False})
            eng.set_running(uid, True)
            await eng.tick()
            pos = [p for p in store.positions(uid) if p["source"] == "agent"]
            assert len(pos) == 1, eng.logs(uid)
            feed.set_price(0.00001 * 0.05)
            feed.tokens[MINT].update(liq_usd=0.01, dead_pool=True)   # DexScreener: pool drained
            for _ in range(3):
                await eng.tick()
            assert store.positions(uid), "DexScreener alone must not write a position off"
            assert not [l for l in eng.logs(uid) if l["kind"] == "rug"]
            now = time.time()
            feed.gt_px[MINT] = {"price": 0.00001 * 0.05, "reserve": 3.0, "ts": now - 25}
            await eng.tick()
            # our own exit attempts were already blocked by ~100% simulated impact (drained-pool hint), so ONE GeckoTerminal
            # reading is enough here; without that hint it still needs two checks (see test_rug_writeoff.py)
            assert not store.positions(uid), eng.logs(uid)
            feed.gt_px[MINT] = {"price": 0.00001 * 0.05, "reserve": 3.0, "ts": now}
            await eng.tick()
            assert not store.positions(uid), eng.logs(uid)
            kinds = [l["kind"] for l in eng.logs(uid)]
            assert kinds.count("rug") == 1, kinds
            msg = [l["msg"] for l in eng.logs(uid) if l["kind"] == "rug"][0]
            assert msg.startswith("RUG MOCK") and "GeckoTerminal" in msg, msg
            trades = [t for t in store.trades(uid) if t["side"] == "sell"]
            assert len(trades) == 1 and trades[0]["reason"] == "RUG" and trades[0]["pnl_sol"] <= 0
            await eng.tick()
            assert not store.positions(uid)
            assert [l["kind"] for l in eng.logs(uid)].count("rug") == 1
            store.db.close()
    asyncio.run(run())


def test_no_false_rug_when_only_the_quote_is_missing():
    """JOSE case: DexScreener stops quoting but GeckoTerminal shows a healthy pool -> hold; only after 30 min with
    no price from ANY source is it written off, with that reason in the log."""
    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed = Store(os.path.join(d, "t.db")), FakeFeed()
            uid = 9
            store.user(uid)
            eng = AgentEngine(store, feed)
            eng.rugs._cache[MINT] = (time.time(), {"mint_auth": False, "freeze_auth": False, "top10": 20, "whale_pct": 2, "rugcheck": "ok"})
            eng.save_cfg(uid, {"verify_entry": False, **EARLY, "confirm_s": 0, "tp_again": False})
            eng.set_running(uid, True)
            await eng.tick()
            assert store.positions(uid)
            feed.tokens[MINT]["price_ts"] = time.time() - 600            # no fresh quote at all
            feed.gt_px[MINT] = {"price": 0.00001, "reserve": 16000, "ts": time.time()}
            for _ in range(3):
                await eng.tick()
            assert store.positions(uid) and not [l for l in eng.logs(uid) if l["kind"] == "rug"]
            eng._fail[(uid, MINT)] -= 1801
            await eng.tick()
            assert not store.positions(uid)
            assert "no price from any source" in [l["msg"] for l in eng.logs(uid) if l["kind"] == "rug"][0]
            store.db.close()
    asyncio.run(run())


def test_writeoff_manual():
    with tempfile.TemporaryDirectory() as d:
        store, feed = Store(os.path.join(d, "t.db")), FakeFeed()
        uid = 8
        store.user(uid)
        tok = feed.tokens[MINT]
        store.buy(uid, tok, 0.1, 50, feed.sol_usd, source="manual")
        tok = dict(tok, liq_usd=0.01)
        try:
            store.sell(uid, tok, 100, 30, feed.sol_usd)
            raise SystemExit("sell should have failed")
        except Exception as e:
            from app.store import TradeError
            assert isinstance(e, TradeError) and e.impact_pct >= 95
        r = store.write_off(uid, tok, feed.sol_usd, source="manual")
        assert r["reason"] == "RUG" and not store.positions(uid)
        print("PASS test_writeoff_manual")
        store.db.close()

def test_reentry_winners_only():
    """Re-entry (opt-in) allows a second buy only after a winning close and cooldown; losses and RUGs stay blocked."""
    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed = Store(os.path.join(d, "t.db")), FakeFeed()
            uid = 9
            store.user(uid)
            eng = AgentEngine(store, feed)
            eng.rugs._cache[MINT] = (time.time(), {"mint_auth": False, "freeze_auth": False, "top10": 20, "whale_pct": 2, "rugcheck": "ok"})
            eng.save_cfg(uid, {"verify_entry": False, **EARLY, "confirm_s": 0, "reentry": True, "reentry_cooldown_s": 0, "cooldown_s": 0, "tp_again": False})
            eng.set_running(uid, True)
            await eng.tick()
            assert store.positions(uid), eng.logs(uid)
            feed.set_price(0.00001 * 3.0)
            await eng.tick()
            # cooldown 0: a winner may re-enter on the same tick as the close
            if not store.positions(uid):
                feed.set_price(0.00001)
                await eng.tick()
            assert len(store.positions(uid)) == 1, eng.logs(uid)
            assert any("Re-entry: MOCK" in l["msg"] and "last trade" in l["msg"] and "+" in l["msg"] for l in eng.logs(uid)), eng.logs(uid)
            # close at a loss (well under SL) — losers stay blocked, even with cooldown 0
            px = feed.tokens[MINT]["price_usd"]
            feed.set_price(px * 0.4)
            await eng.tick()
            assert not store.positions(uid), eng.logs(uid)
            n = len([l for l in eng.logs(uid) if "Re-entry:" in l["msg"]])
            await eng.tick()
            assert not store.positions(uid), eng.logs(uid)
            assert len([l for l in eng.logs(uid) if "Re-entry:" in l["msg"]]) == n
            # RUG stays blocked even with re-entry on (fresh mint-less: use write_off path after a new token? same mint already lost)
            # default OFF does not re-enter: already covered by one_entry test. Cooldown not elapsed:
            store2, feed2 = Store(os.path.join(d, "t2.db")), FakeFeed()
            store2.user(11)
            eng2 = AgentEngine(store2, feed2)
            eng2.rugs._cache[MINT] = (time.time(), {"mint_auth": False, "freeze_auth": False, "top10": 20, "whale_pct": 2, "rugcheck": "ok"})
            eng2.save_cfg(11, {"verify_entry": False, **EARLY, "confirm_s": 0, "reentry": True, "reentry_cooldown_s": 120, "cooldown_s": 0, "tp_again": False})
            eng2.set_running(11, True)
            await eng2.tick()
            feed2.set_price(0.00001 * 3.0)
            await eng2.tick()
            assert not store2.positions(11)
            await eng2.tick()
            assert not store2.positions(11), eng2.logs(11)  # still in 120s cooldown
            print("PASS test_reentry_winners_only")
            store.db.close()
            store2.db.close()
    asyncio.run(run())

if __name__ == "__main__":
    test_agent_one_entry_one_exit()
    test_agent_rugs_on_drained_liquidity()
    test_writeoff_manual()
    test_reentry_winners_only()


def test_new_search_nodes():
    from app.agent import (sanitize, whale_mints, volume_breakout_mints, liquidity_inflow_mints, SOURCES)
    now = time.time()
    toks = {
        "W": {"whale_sol": 8.0, "whale_last_ts": now - 30},
        "Wold": {"whale_sol": 9.0, "whale_last_ts": now - 5000},
        "V": {"vol_m5": 6000, "vol_h1": 12000, "chg_m5": 5},          # 6000 / (12000/12) = 6x
        "Vdown": {"vol_m5": 6000, "vol_h1": 12000, "chg_m5": -5},
        "Vsmall": {"vol_m5": 100, "vol_h1": 120, "chg_m5": 5},
        "L": {"liq_hist": [[now - 300, 10000], [now - 5, 16000]]},     # +60%
        "Lflat": {"liq_hist": [[now - 300, 10000], [now - 5, 10500]]},
        "Lshort": {"liq_hist": [[now - 10, 10000], [now - 5, 20000]]},
    }
    assert whale_mints(toks, now) == ["W"]
    assert volume_breakout_mints(toks) == ["V"]
    assert liquidity_inflow_mints(toks, now) == ["L"]
    assert sanitize({"sources": ["whale", "bogus", "whale", "volume"]})["sources"] == ["momentum"]
    assert sanitize({"sources": ["bogus"]})["sources"] == ["new"]
    assert set(SOURCES) >= {"trending", "momentum"}


def test_agent_scans_whale_source():
    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed = Store(os.path.join(d, "t.db")), FakeFeed()
            feed.lists["new"] = []
            feed.tokens[MINT]["whale_sol"], feed.tokens[MINT]["whale_last_ts"] = 10.0, time.time()
            uid = 9
            store.user(uid)
            eng = AgentEngine(store, feed)
            eng.save_cfg(uid, {"verify_entry": False, **EARLY, "sources": ["momentum"]})
            assert [c["mint"] for c in eng.candidates(uid)] == [MINT]
            eng.save_cfg(uid, {"verify_entry": False, "sources": ["new"]})
            assert eng.candidates(uid) == []
            store.db.close()
    asyncio.run(run())


def test_search_prompt_sets_sources():
    from app.agent import parse_prompt, social_mints
    r = parse_prompt("Socials, whale buys and volume breakout")
    assert r["sources"] == ["social", "momentum"] and r["require_socials"] is True   # social is a scan source again (lab lists)
    assert parse_prompt("hello") == {}
    assert parse_prompt("dex migration")["sources"] == ["migrated"]
    assert social_mints({"A": {"twitter": "x", "created_ms": 1}, "B": {}, "C": {"telegram": "t", "created_ms": 5}}) == ["C", "A"]
    with tempfile.TemporaryDirectory() as d:
        store = Store(os.path.join(d, "t.db"))
        eng = AgentEngine(store, FakeFeed())
        store.user(5)
        cfg = eng.save_cfg(5, {"verify_entry": False, "prompt": "socials, whale"})
        assert cfg["sources"] == ["social", "momentum"] and cfg["require_socials"] is True
        cfg = eng.save_cfg(5, {"verify_entry": False, **cfg, "sources": ["new"]})   # prompt unchanged: manual chips win
        assert cfg["sources"] == ["new"]
        store.db.close()


def test_watchlist_keeps_best_match_and_waits_for_opportunity():
    with tempfile.TemporaryDirectory() as d:
        store, feed = Store(os.path.join(d, "t.db")), FakeFeed()
        eng = AgentEngine(store, feed)
        eng.rugs._cache[MINT] = (time.time(), {"mint_auth": False, "freeze_auth": False, "top10": 20, "whale_pct": 2, "rugcheck": "ok"})
        # a near-miss token (too few holders) and a second token that matches the search words
        near = dict(feed.tokens[MINT], mint="NearMiss", symbol="NEAR", name="Near", holders=2, description="")
        doge = dict(feed.tokens[MINT], mint="DogeMint", symbol="DOGEX", name="Doge Extra", description="dog coin")
        feed.tokens.update({"NearMiss": near, "DogeMint": doge})
        feed.lists["new"] = [MINT, "NearMiss", "DogeMint"]
        uid = 21
        store.user(uid)
        eng.save_cfg(uid, {"verify_entry": False, **EARLY, "confirm_s": 60, "watch_max": 2, "prompt": "dog"})
        eng.set_running(uid, True)
        asyncio.run(eng.tick())
        wl = eng.view(uid)["watchlist"]
        assert len(wl) == 2 and wl[0]["symbol"] == "DOGEX" and wl[0]["match"], wl      # best match to the prompt first
        assert wl[0]["state"] == "confirming" and not store.positions(uid)            # waiting, not buying yet
        eng.save_cfg(uid, {"verify_entry": False, "watch_max": 0})
        asyncio.run(eng.tick())
        assert eng.view(uid)["watchlist"] == []                                        # size 0 turns it off
        store.db.close()


def test_preset_slippage_scales_with_risk():
    from app.agent import PRESETS
    b = [PRESETS[k]["slippage"] for k in ("calm", "balanced", "aggressive")]
    x = [PRESETS[k]["exit_slippage"] for k in ("calm", "balanced", "aggressive")]
    assert b == [3.0, 5.0, 10.0] and all(e >= 2 * s for s, e in zip(b, x))


def test_calm_balanced_aggressive_presets():
    from app.agent import PRESETS, default_cfg, sanitize
    for k in ("calm", "balanced", "aggressive"):
        c = sanitize(default_cfg(k))
        assert c["preset"] == k and c["sources"] and c["budget_sol"] == 1.0 and c["day_loss_pct"] == 20
        assert c["rug_filter"] is True                       # safety defaults stay on
        assert c["size"] * c["max_open"] <= c["budget_sol"]   # never plans past its own budget
    assert PRESETS["calm"]["sources"] == ["migrated"] and PRESETS["calm"]["size"] < PRESETS["aggressive"]["size"]
    assert PRESETS["calm"]["sl"] == 8 and PRESETS["balanced"]["sl"] == 10 and PRESETS["balanced"]["sl"] < PRESETS["aggressive"]["sl"]
    assert PRESETS["balanced"]["tp2"] == 30          # net TP ladder (fix 5)
    assert PRESETS["calm"]["tp1"] == PRESETS["balanced"]["tp1"] == 15 and PRESETS["calm"]["tp1_sell"] == PRESETS["balanced"]["tp1_sell"] == 100
    assert "momentum" in PRESETS["aggressive"]["sources"]


def test_per_source_logs_and_stats():
    from app.agent import scan_summary
    txt = scan_summary({"new": {"found": 5, "pass": 2}}, ["new", "momentum"])
    assert "new 5 found/2 pass" in txt and "momentum 0 (" in txt

    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed = Store(os.path.join(d, "t.db")), FakeFeed()
            uid = 11
            store.user(uid)
            eng = AgentEngine(store, feed)
            eng.rugs._cache[MINT] = (time.time(), {"mint_auth": False, "freeze_auth": False, "top10": 20, "whale_pct": 2, "rugcheck": "ok"})
            eng.save_cfg(uid, {"verify_entry": False, **EARLY, "confirm_s": 0, "tp_again": False})
            eng.set_running(uid, True)
            await eng.tick()
            logs = [l["msg"] for l in eng.logs(uid)]
            assert any("Entered" in m and "via new (balanced)" in m for m in logs), logs
            assert any(m.startswith("Agent started: balanced preset, scanning new") for m in logs), logs
            assert any(m.startswith("balanced · 1/1 pass") and "\nSources: new 1 found" in m for m in logs), logs
            feed.set_price(0.00001 * 3.0)
            await eng.tick()
            st = {x["src"]: x for x in eng.view(uid)["src_stats"]}
            assert st["new"]["trades"] == 1 and st["new"]["win_rate"] == 100 and st["new"]["pnl_sol"] > 0, st
            store.db.close()
    asyncio.run(run())


def test_whale_estimate_without_trade_stream():
    from app.agent import whale_mints, compute_signals
    now = time.time()
    toks = {
        "Big": {"vol_m5": 3000, "buys_m5": 10, "sells_m5": 4, "chg_m5": 6},      # ~2.1K buys, ~214 avg buy
        "Small": {"vol_m5": 3000, "buys_m5": 60, "sells_m5": 40, "chg_m5": 6},   # lots of small buys
        "Dump": {"vol_m5": 3000, "buys_m5": 10, "sells_m5": 4, "chg_m5": -8},    # price falling
        "Sells": {"vol_m5": 3000, "buys_m5": 5, "sells_m5": 20, "chg_m5": 2},    # sell-heavy
        "Exact": {"whale_sol": 8.0, "whale_last_ts": now - 10, "vol_m5": 3000, "buys_m5": 10, "sells_m5": 4, "chg_m5": 6},
    }
    assert whale_mints(toks, now) == ["Exact", "Big"]                            # real whale data ranks first
    sg = compute_signals(toks, now)
    assert sg["Exact"]["whale"] == "8.0 SOL" and sg["Big"]["whale"].startswith("~$")


def test_compute_signals_for_pulse_badges():
    from app.agent import compute_signals
    now = time.time()
    toks = {
        "A": {"whale_sol": 8.04, "whale_last_ts": now - 10, "vol_m5": 6000, "vol_h1": 12000, "chg_m5": 4,
              "liq_hist": [[now - 300, 10000], [now - 5, 14000]]},
        "B": {"vol_m5": 10, "vol_h1": 12000, "chg_m5": 4},
    }
    s = compute_signals(toks, now)
    assert s == {"A": {"whale": "8.0 SOL", "volume": "6x", "liquidity": "+40%"}}, s


def test_entry_watch_waits_then_confirms_and_restarts_on_spike():
    from app.agent import watch_update, default_cfg
    cfg = default_cfg("aggressive")
    w, st, _ = watch_update(None, 1.0, True, cfg, 100.0)
    assert st == "wait"
    w, st, _ = watch_update(w, 1.02, True, cfg, 110.0)
    assert st == "wait"                        # not enough time yet
    w, st, _ = watch_update(w, 1.03, True, cfg, 145.0)
    assert st == "ok"                          # held >= confirm_s, calm, stats loaded
    w, st, why = watch_update(w, 1.60, True, cfg, 150.0)
    assert st == "restart" and "spiked" in why  # chased spike restarts the clock
    w2, st, _ = watch_update(None, 1.0, False, cfg, 0.0)
    w2, st, why = watch_update(w2, 1.0, False, cfg, 30.0)
    w2, st, why = watch_update(w2, 1.0, False, cfg, 60.0)
    assert st == "wait" and "stats" in why     # never buys blind


def test_aggressive_takes_usd_profit_and_reenters():
    from app.agent import default_cfg, sanitize
    c = sanitize(default_cfg("aggressive"))
    assert c["take_profit_usd"] == 4.5 and c["reentry"] is True and c["reentry_cooldown_s"] == 30
    assert sanitize(default_cfg("balanced"))["take_profit_usd"] == 0


def test_watch_restarts_on_liquidity_drop():
    from app.agent import watch_update, default_cfg
    w, _, _ = watch_update(None, 1.0, True, default_cfg("aggressive"), 0, 10000)
    _, st, why = watch_update(w, 1.0, True, default_cfg("aggressive"), 10, 7000)
    assert st == "restart" and "liquidity" in why


def test_entry_needs_more_buys_than_sells():
    from app.agent import evaluate, default_cfg
    cfg = default_cfg("aggressive")
    base = {"mc_usd": 20000, "liq_usd": 20000, "holders": 60, "top10": 20, "twitter": "x", "vol_m5": 3000,
            "chg_m5": 10, "created_ms": time.time() * 1000 - 120000}
    assert evaluate({**base, "buys_m5": 40, "sells_m5": 20}, cfg)["pass"]
    assert not evaluate({**base, "buys_m5": 20, "sells_m5": 20}, cfg)["pass"]      # tie is not enough
    assert not evaluate({**base, "buys_m5": 30, "sells_m5": 40}, cfg)["pass"]
    assert not evaluate({**base, "buys_m5": 6, "sells_m5": 1}, cfg)["pass"]        # too few txns
    assert not evaluate(dict(base), cfg)["pass"]                                    # unknown = no entry


def test_choosing_a_preset_loads_exactly_its_defaults():
    with tempfile.TemporaryDirectory() as d:
        eng = AgentEngine(Store(os.path.join(d, "t.db")), FakeFeed())
        c = eng.save_cfg(1, {"preset": "aggressive"})
        assert c["take_profit_usd"] == 4.5 and c["reentry"] is True
        c = eng.save_cfg(1, {"preset": "calm"})           # nothing left over from the previous preset
        assert c["take_profit_usd"] == 0 and c["reentry"] is False and c["sources"] == ["migrated"]


# ---------------------------------------------------------------- optional momentum gate (EMA cross + RSI)
def test_indicator_math():
    from app.indicators import ema, rsi_series, candle_closes
    assert ema([], 5) == [] and ema([2.0], 5) == [2.0]
    e = ema([1, 2, 3, 4, 5], 3)
    assert len(e) == 5 and all(e[i] < e[i + 1] for i in range(4))
    up = rsi_series([float(i) for i in range(1, 20)], 7)
    assert up[:7] == [None] * 7 and up[-1] == 100.0
    down = rsi_series([float(i) for i in range(20, 1, -1)], 7)
    assert down[-1] == 0.0
    flat = rsi_series([1.0] * 12, 7)
    assert flat[-1] == 50.0
    # last tick of each 15s bucket is the close
    ticks = [(0, 1.0), (5, 1.1), (14, 1.2), (15, 2.0), (31, 3.0)]
    assert candle_closes(ticks, 15) == [1.2, 2.0, 3.0]


def test_momentum_gate_decisions():
    from app.indicators import momentum_gate
    from app.agent import default_cfg
    cfg = default_cfg("balanced")
    ok, why = momentum_gate([1.0, 1.1, 1.2], cfg)
    assert ok is None and "candles" in why          # waits, never buys blind
    steady = [1.0]
    for i in range(1, 40):
        steady.append(steady[-1] + (-0.01 if i % 3 == 0 else 0.02))  # grinding up with regular pullbacks
    assert momentum_gate(steady, cfg)[0] is True
    falling = [2.0 - 0.02 * i for i in range(40)]
    ok, why = momentum_gate(falling, cfg)
    assert ok is False and "EMA" in why
    pump = [1.0] * 30 + [1.0 + 0.2 * i for i in range(1, 8)]  # straight-line spike: RSI pinned near 100
    ok, why = momentum_gate(pump, cfg)
    assert ok is False and "overheated" in why
    rolled = pump + [pump[-1] * 0.97, pump[-1] * 0.94]         # spike then rolling over, still above slow EMA
    ok, why = momentum_gate(rolled, cfg)
    assert ok is False and ("rolling over" in why or "overheated" in why)


def test_gate_defaults_off_and_sanitized():
    from app.agent import default_cfg, sanitize, PRESETS
    for p in PRESETS:
        assert default_cfg(p)["ind_gate"] is False
    c = sanitize({"ind_gate": 1, "ind_ema_fast": 1, "ind_ema_slow": 9999, "ind_rsi_max": "abc", "ind_candle_s": 1})
    assert c["ind_gate"] is True and c["ind_ema_fast"] == 2 and c["ind_ema_slow"] == 100
    assert c["ind_rsi_max"] == 80 and c["ind_candle_s"] == 5


def _gate_engine(d):
    store, feed = Store(os.path.join(d, "g.db")), FakeFeed()
    uid = 7
    store.user(uid)
    eng = AgentEngine(store, feed)
    eng.rugs._cache[MINT] = (time.time(), {"mint_auth": False, "freeze_auth": False, "top10": 20, "whale_pct": 2, "rugcheck": "ok"})
    eng.save_cfg(uid, {"verify_entry": False, **EARLY, "confirm_s": 0, "ind_gate": True})
    eng.set_running(uid, True)
    return store, feed, eng, uid


def _preload(eng, closes, candle_s=15):
    now = time.time()
    n = len(closes)
    for i, px in enumerate(closes):
        eng.book.record(MINT, px, now - (n - i) * candle_s)


def test_gate_blocks_entry_without_momentum_then_allows_it():
    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed, eng, uid = _gate_engine(d)
            await eng.tick()  # no history yet: gate waits, no entry
            assert not [p for p in store.positions(uid) if p["source"] == "agent"], eng.logs(uid)
            assert "candles" in eng._gate_why.get((uid, MINT), "")
            eng.book.clear()
            _preload(eng, [2e-5 - 2e-7 * i for i in range(40)])  # downtrend history, then a new tick
            await eng.tick()
            assert not [p for p in store.positions(uid) if p["source"] == "agent"]
            assert "EMA" in eng._gate_why[(uid, MINT)]
            eng.book.clear()
            up = [1e-5]
            for i in range(1, 40):
                up.append(up[-1] * (0.99 if i % 3 == 0 else 1.02))
            _preload(eng, up)
            feed.set_price(up[-1])
            await eng.tick()
            assert [p for p in store.positions(uid) if p["source"] == "agent"], (eng.logs(uid), eng._gate_why)
            store.db.close()
    asyncio.run(run())


def test_gate_off_does_not_record_or_block():
    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed, eng, uid = _gate_engine(d)
            eng.save_cfg(uid, {"verify_entry": False, "ind_gate": False})
            await eng.tick()
            assert [p for p in store.positions(uid) if p["source"] == "agent"], eng.logs(uid)
            assert not eng.book._t
            store.db.close()
    asyncio.run(run())


# ---------------------------------------------------------------- spark seeding + dip-recovery mode
def _ticks(series, end=1000.0, step=5.0):
    """(ts, px) ticks, one every `step` s, the last one at `end`."""
    n = len(series)
    return [(end - (n - 1 - i) * step, p) for i, p in enumerate(series)]


def _v_shape(rec_to=0.99, bounce_len=24):
    """flat 1.00, peak 1.02, drop to 0.90, then a wiggly climb to rec_to (the wiggles keep RSI realistic)."""
    s = [1.00] * 10 + [1.02] + [0.98, 0.95, 0.92, 0.90]
    step = (rec_to - 0.90) / bounce_len
    px = 0.90
    for i in range(1, bounce_len + 1):
        px = 0.90 + step * i + (-0.006 if i % 3 == 0 else 0.0)
        s.append(px)
    s[-1] = rec_to
    return s


def test_dip_gate_decisions():
    from app.indicators import dip_gate, candle_closes
    from app.agent import default_cfg
    cfg = {**default_cfg("balanced"), "ind_gate": True, "ind_mode": "dip"}

    def run(series):
        t = _ticks(series)
        return dip_gate(t, candle_closes(t, 15), cfg)
    ok, why = run(_v_shape())
    assert ok is True, why
    assert "recovered" in why
    ok, why = run([1.0 + 0.001 * i for i in range(60)])                  # climbing, never dipped
    assert ok is False and "no dip" in why
    ok, why = run([1.0] * 10 + [1.02] + [0.98, 0.95, 0.92, 0.90] + [0.90 - 0.002 * i for i in range(1, 25)])  # falling knife
    assert ok is False
    ok, why = run(_v_shape(rec_to=0.94))                                  # dead-cat: only ~1/3 of the drop back
    assert ok is False and ("recovered only" in why or "bounce" in why)
    ok, why = run(_v_shape(bounce_len=6))                                 # bounce is too young
    assert ok is None and "bounce" in why
    ok, why = dip_gate(_ticks([1.0, 0.9]), [1.0, 0.9], cfg)
    assert ok is None                                                     # waits for history, never buys blind


def test_tickbook_seeds_from_spark_once():
    from app.indicators import TickBook
    b = TickBook()
    spark = [[100.0 + 20 * i, 1.0 + 0.01 * i] for i in range(30)]
    b.seed("M", spark)
    assert len(b.ticks("M")) == 30
    b.seed("M", [[5000.0, 9.9]])           # already has history: ignored
    assert len(b.ticks("M")) == 30
    b.seed("X", [["bad", None]])           # junk never raises or leaves a half-built entry
    assert b.ticks("X") == []


def test_dip_mode_config_and_watch_does_not_restart_on_dip():
    from app.agent import default_cfg, sanitize, watch_update
    c = sanitize({"ind_mode": "nope", "dip_drop_pct": 0, "dip_bounce_s": 99999})
    assert c["ind_mode"] == "trend" and c["dip_drop_pct"] == 1 and c["dip_bounce_s"] == 900
    assert sanitize({"ind_mode": "dip"})["ind_mode"] == "dip"
    cfg = default_cfg("balanced")
    w, _, _ = watch_update(None, 1.0, True, cfg, 0.0)
    w, st, why = watch_update(w, 0.80, True, cfg, 10.0)                  # -20% from the watch high
    assert st == "restart" and "dropped" in why                          # normal mode restarts the clock
    cfg = {**cfg, "ind_gate": True, "ind_mode": "dip"}
    w, _, _ = watch_update(None, 1.0, True, cfg, 0.0)
    w, st, _ = watch_update(w, 0.80, True, cfg, 10.0)
    assert st != "restart"                                               # dip mode keeps watching the dip


def test_dip_mode_enters_after_confirmed_bounce():
    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed, eng, uid = _gate_engine(d)
            eng.save_cfg(uid, {"verify_entry": False, "ind_mode": "dip", "chg_m5_min": -50})
            now = time.time()
            series = _v_shape()
            # 1) still falling / young bounce: seeded via the token's spark list, no entry, shown on the watchlist
            young = series[:17]
            feed.tokens[MINT]["spark"] = [[now - (len(young) - i) * 5, 1e-5 * p] for i, p in enumerate(young)]
            feed.set_price(1e-5 * young[-1])
            feed.tokens[MINT]["spark"] = [[now - (len(young) - i) * 5, 1e-5 * p] for i, p in enumerate(young)]
            await eng.tick()
            assert not [p for p in store.positions(uid) if p["source"] == "agent"], eng._gate_why
            # 2) full V with a held bounce: Ready -> enters
            eng.book.clear()
            feed.set_price(1e-5 * series[-1])
            feed.tokens[MINT]["spark"] = [[now - (len(series) - i) * 5, 1e-5 * p] for i, p in enumerate(series)]
            await eng.tick()
            assert [p for p in store.positions(uid) if p["source"] == "agent"], (eng._gate_why, eng.logs(uid))
            store.db.close()
    asyncio.run(run())


# ---------------------------------------------------------------- pullback-in-an-uptrend mode
def _uptrend_pullback(low=1.05, bounce_to=1.075, bounce_len=9, run=30, flat=12):
    """flat 1.00, wiggly run-up to 1.10, pullback to `low`, then a wiggly bounce to `bounce_to`."""
    s = [1.00] * flat
    px = 1.00
    for i in range(run):
        px = 1.00 + 0.10 * (i + 1) / run + (-0.004 if i % 4 == 3 else 0.0)
        s.append(px)
    s[-1] = 1.10
    s += [1.09 + (low - 1.09) * k / 3 for k in (1, 2, 3)]
    for i in range(1, bounce_len + 1):
        s.append(low + (bounce_to - low) * i / bounce_len + (-0.003 if i % 4 == 0 else 0.0))
    s[-1] = bounce_to
    return s


def test_pullback_gate_decisions():
    from app.indicators import pullback_gate, candle_closes
    from app.agent import default_cfg
    cfg = {**default_cfg("balanced"), "ind_gate": True, "ind_mode": "pullback"}

    def run(series):
        t = _ticks(series)
        return pullback_gate(t, candle_closes(t, 15), cfg)
    ok, why = run(_uptrend_pullback())
    assert ok is True, why
    assert "pullback" in why
    ok, why = run([1.0 + 0.002 * i for i in range(60)])                    # straight up, no pullback
    assert ok is False and "pullback" in why
    ok, why = run(_uptrend_pullback(low=0.92, bounce_to=0.96))              # -16%: that is a deep dip, not a pullback
    assert ok is False and "too deep" in why
    ok, why = run([1.0] * 30 + [1.012, 1.0, 0.97, 0.95, 0.96, 0.965] + [0.965] * 24)  # flat, no real run-up
    assert ok is False and "no uptrend" in why
    ok, why = run(_uptrend_pullback(bounce_len=3, bounce_to=1.07))          # bounce too young
    assert ok is None and "bounce" in why
    ok, why = pullback_gate(_ticks([1.0, 0.9]), [1.0, 0.9], cfg)
    assert ok is None                                                       # waits for history, never buys blind


def test_pullback_mode_config_and_engine_entry():
    from app.agent import sanitize
    assert sanitize({"ind_mode": "pullback"})["ind_mode"] == "pullback"
    c = sanitize({"pb_min_pct": 0, "pb_max_pct": 999, "pb_hold_s": 1})
    assert c["pb_min_pct"] == 0.5 and c["pb_max_pct"] == 90 and c["pb_hold_s"] == 10

    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed, eng, uid = _gate_engine(d)
            eng.save_cfg(uid, {"verify_entry": False, "ind_mode": "pullback", "chg_m5_min": -50})
            now = time.time()
            series = _uptrend_pullback()
            feed.set_price(1e-5 * series[-1])
            feed.tokens[MINT]["spark"] = [[now - (len(series) - i) * 5, 1e-5 * p] for i, p in enumerate(series)]
            await eng.tick()
            assert [p for p in store.positions(uid) if p["source"] == "agent"], (eng._gate_why, eng.logs(uid))
            store.db.close()
    asyncio.run(run())
