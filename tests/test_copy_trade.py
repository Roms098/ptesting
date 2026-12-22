"""Copy Trade preset: smart-wallet-only paper copies + mirror-sell. No network."""
import asyncio
import json
import os
import tempfile
import time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""

from app.agent import PRESETS, PRESET_LABELS, SNAP_KEYS, AgentEngine, default_cfg, evaluate, sanitize
from app.smart import SmartTracker
from app.store import Store

W1 = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM"
W2 = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU"
MINT = "CopyMint1111111111111111111111111111111pump"
OTHER = "OtherMint111111111111111111111111111111pump"


class Helius:
    enabled = True


class Feed:
    def __init__(self):
        self.tokens, self.lists, self.sol_usd, self.helius = {}, {"new": [], "stretch": [], "migrated": []}, 150.0, Helius()
        self.quote_cache, self.status = {}, {}

    async def prices(self, mints):
        return {}

    async def quote(self, mint, max_age=5.0):
        return self.tokens.get(mint)


def coin(mint, now, **kw):
    t = {"mint": mint, "symbol": mint[:4], "source": "smart", "mc_usd": 60000, "liq_usd": 30000, "holders": 120,
         "top10": 20, "dev_pct": 2, "price_usd": 0.00006, "price_sol": 0.0000004, "price_ts": now,
         "created_ms": now * 1000 - 600000, "buys_m5": 40, "sells_m5": 20, "vol_m5": 3000}
    t.update(kw)
    return t


def setup(d, wallets=(W1,)):
    st, f = Store(os.path.join(d, "t.db")), Feed()
    tr = SmartTracker(st, f)
    for i, w in enumerate(wallets):
        tr.add_wallet(w, "whale" + str(i + 1))
    eng = AgentEngine(st, f)
    eng.smart_tracker = tr
    st.user(1)
    return st, f, tr, eng


def test_copy_preset_defaults_and_sanitize():
    assert "copy" in PRESETS and PRESET_LABELS["copy"] == "🪞 Copy Trade"
    c = default_cfg("copy")
    assert c["sources"] == ["smart"] and c["smart_only"] is True and c["copy_mode"] is True and c["copy_sell"] is True
    assert c["copy_min_wallets"] == 1 and c["copy_max_age_s"] == 180
    assert c["rug_filter"] is True and c["liq_min"] > 0 and c["sl"] > 0 and c["tp1"] > 0
    assert c["require_more_buys"] is False and c["require_socials"] is False and c["min_txns_m5"] == 0
    assert c["no_socials_mode"] == "off" and c["confirm_s"] == 0 and c["alert_mode"] is False
    assert "copy_sell" in SNAP_KEYS
    for p in PRESETS:
        if p != "copy":
            o = default_cfg(p)
            assert o["copy_mode"] is False and o["copy_sell"] is (p == "gmgn"), p     # the GMGN guide also sells with the smart wallets
    s = sanitize({"preset": "copy", "copy_min_wallets": 0, "copy_max_age_s": 1, "copy_sell": 0, "copy_mode": "1"})
    assert s["copy_min_wallets"] == 1 and s["copy_max_age_s"] == 15 and s["copy_sell"] is False and s["copy_mode"] is True
    assert sanitize({"preset": "copy", "copy_min_wallets": 99, "copy_max_age_s": 10 ** 9})["copy_max_age_s"] == 86400
    assert sanitize({"preset": "copy"})["sources"] == ["smart"]
    # switching to the copy preset replaces the config; switching away drops copy mode
    with tempfile.TemporaryDirectory() as d:
        st, f, tr, eng = setup(d)
        eng.save_cfg(1, {"preset": "balanced"})
        cfg = eng.save_cfg(1, {"preset": "copy"})
        assert cfg["preset"] == "copy" and cfg["copy_mode"] and cfg["sources"] == ["smart"]
        cfg = eng.save_cfg(1, {"preset": "balanced"})
        assert not cfg["copy_mode"] and not cfg["copy_sell"]
        st.db.close()


def test_entry_gating_fresh_one_wallet_buy_passes_stale_and_nonsmart_fail():
    now = time.time()
    cfg = default_cfg("copy")
    fresh = coin(MINT, now, smart_n=1, smart_last_ts=now - 20)          # one tracked wallet, no multi-wallet "smart" flag
    assert "smart" not in fresh
    ev = evaluate(fresh, cfg)
    assert ev["pass"], ev["fails"]
    stale = coin(MINT, now, smart_n=1, smart_last_ts=now - 600)
    ev = evaluate(stale, cfg)
    assert not ev["pass"] and "smart buy too old" in ev["fails"], ev["fails"]
    plain = coin(OTHER, now)
    ev = evaluate(plain, cfg)
    assert not ev["pass"] and "not a smart-wallet buy" in ev["fails"], ev["fails"]
    # min wallets is configurable
    ev = evaluate(fresh, {**cfg, "copy_min_wallets": 2})
    assert not ev["pass"] and "not a smart-wallet buy" in ev["fails"]
    ev = evaluate(coin(MINT, now, smart_n=2, smart_last_ts=now - 5), {**cfg, "copy_min_wallets": 2})
    assert ev["pass"], ev["fails"]
    # freshness is configurable
    assert evaluate(stale, {**cfg, "copy_max_age_s": 900})["pass"]
    # safety backstops still apply: thin liquidity / rug-risk data
    assert not evaluate(coin(MINT, now, smart_n=1, smart_last_ts=now - 5, liq_usd=100), cfg)["pass"]


def test_candidates_use_tracker_and_copy_window():
    now = time.time()
    with tempfile.TemporaryDirectory() as d:
        st, f, tr, eng = setup(d, (W1, W2))
        tr.record_buy(W1, MINT, now - 30)                 # fresh, 1 wallet
        tr.record_buy(W1, OTHER, now - 900)               # stale (15 min)
        tr.recent_buys(now=now)
        tr.recompute(now=now)
        assert "smart" not in f.tokens[MINT]              # one wallet: not the multi-wallet signal
        f.tokens[MINT].update(coin(MINT, now))
        f.tokens[OTHER].update(coin(OTHER, now))
        eng.save_cfg(1, {"preset": "copy", "verify_entry": False})
        cands = {c["mint"]: c for c in eng.candidates(1)}
        assert cands[MINT]["pass"], cands[MINT]["fails"]
        assert OTHER not in cands or not cands[OTHER]["pass"]
        # a non-smart coin from another list is never a copy candidate (sources = smart only)
        f.tokens["Zz"] = coin("Zz", now)
        f.lists["new"] = ["Zz"]
        assert "Zz" not in {c["mint"] for c in eng.candidates(1)}
        st.db.close()


def test_tick_buys_fresh_copy_and_skips_stale():
    now = time.time()
    with tempfile.TemporaryDirectory() as d:
        st, f, tr, eng = setup(d)
        tr.record_buy(W1, MINT, now - 10)
        tr.record_buy(W1, OTHER, now - 1200)
        tr.recent_buys(now=now)
        f.tokens[MINT].update(coin(MINT, now))
        f.tokens[OTHER].update(coin(OTHER, now))
        eng.save_cfg(1, {"preset": "copy", "verify_entry": False, "rug_filter": False})
        eng.set_running(1, True)
        asyncio.run(eng.tick_user(1))
        held = {p["mint"] for p in st.positions(1)}
        assert MINT in held, eng.logs(1)
        assert OTHER not in held
        st.db.close()


def _open_copy_position(st, f, eng, opened_at, preset="copy", **patch):
    eng.save_cfg(1, {"preset": preset, "verify_entry": False, **patch})
    eng.set_running(1, True)
    tok = f.tokens[MINT]
    st.buy(1, tok, 0.1, 30, f.sol_usd, source="agent")
    cfg = eng.cfg(1)[0]
    with st.lock:
        st.db.execute("INSERT OR REPLACE INTO agent_pos(user_id, mint, entry_usd, peak_usd, tp1_done, opened_at) VALUES(?,?,?,?,0,?)",
                      (1, MINT, tok["price_usd"], tok["price_usd"], opened_at))
        st.db.execute("UPDATE agent_pos SET snap=? WHERE user_id=? AND mint=?", (json.dumps(eng.snap_for(cfg)), 1, MINT))
        st.db.commit()


def _sells(eng):
    return [l for l in eng.logs(1) if "Copy sell" in l["msg"]]


def test_recent_sells_helper():
    now = time.time()
    with tempfile.TemporaryDirectory() as d:
        st, f, tr, eng = setup(d, (W1, W2))
        tr.record_trade(W1, "sell", MINT, now - 100, "s1", 1.0, 10)
        tr.record_trade(W2, "sell", MINT, now - 10, "s2", 1.0, 10)
        tr.record_trade(W1, "buy", MINT, now - 5, "b1", 1.0, 10)
        got = tr.recent_sells(MINT, now - 50)
        assert [g["wallet"] for g in got] == [W2] and got[0]["label"] == "whale2"
        assert tr.latest_sell_for(MINT, now - 200)["wallet"] == W2
        assert tr.latest_sell_for(MINT, now) is None
        assert tr.recent_sells(MINT, now - 500, wallets=[W1])[0]["wallet"] == W1
        tr.remove_wallet(W2)                              # untracked wallets no longer count
        assert tr.latest_sell_for(MINT, now - 50) is None
        st.db.close()


def test_mirror_sell_after_entry_only():
    now = time.time()
    # sell AFTER entry -> paper sell with "Copy sell: <label> sold"
    with tempfile.TemporaryDirectory() as d:
        st, f, tr, eng = setup(d)
        f.tokens[MINT] = coin(MINT, now)
        _open_copy_position(st, f, eng, now - 60)
        tr.record_trade(W1, "sell", MINT, now - 30, "s1", 1.0, 10)
        asyncio.run(eng.tick_user(1))
        assert not st.position(1, MINT)
        logs = _sells(eng)
        assert logs and "whale1 sold" in logs[0]["msg"], eng.logs(1)
        # no double sell on the next tick
        asyncio.run(eng.tick_user(1))
        assert len(_sells(eng)) == 1
        st.db.close()
    # sell BEFORE entry -> ignored
    with tempfile.TemporaryDirectory() as d:
        st, f, tr, eng = setup(d)
        f.tokens[MINT] = coin(MINT, now)
        tr.record_trade(W1, "sell", MINT, now - 300, "s0", 1.0, 10)
        _open_copy_position(st, f, eng, now - 60)
        asyncio.run(eng.tick_user(1))
        assert st.position(1, MINT) and not _sells(eng), eng.logs(1)
        st.db.close()
    # copy_sell off -> ignored even if the wallet sold after entry
    with tempfile.TemporaryDirectory() as d:
        st, f, tr, eng = setup(d)
        f.tokens[MINT] = coin(MINT, now)
        _open_copy_position(st, f, eng, now - 60, copy_sell=False)
        tr.record_trade(W1, "sell", MINT, now - 30, "s1", 1.0, 10)
        asyncio.run(eng.tick_user(1))
        assert st.position(1, MINT) and not _sells(eng), eng.logs(1)
        st.db.close()


def test_stop_loss_still_backstop_with_copy_sell():
    now = time.time()
    with tempfile.TemporaryDirectory() as d:
        st, f, tr, eng = setup(d)
        f.tokens[MINT] = coin(MINT, now)
        _open_copy_position(st, f, eng, now - 60)
        f.tokens[MINT]["price_usd"] *= 0.5
        f.tokens[MINT]["price_sol"] *= 0.5
        asyncio.run(eng.tick_user(1))
        assert not st.position(1, MINT)
        assert any(l["kind"] == "sl" for l in eng.logs(1)), eng.logs(1)
        st.db.close()


def test_existing_smart_only_behaviour_unchanged():
    now = time.time()
    cfg = sanitize({"preset": "aggressive", "sources": ["smart"], "smart_only": True})
    assert not cfg["copy_mode"]
    one = coin(MINT, now, smart_n=1, smart_last_ts=now - 5)       # one wallet only: not smart-flagged
    assert "not smart-flagged" in evaluate(one, cfg)["fails"]
    two = coin(MINT, now, smart=2, smart_n=2, smart_last_ts=now - 5)
    assert "not smart-flagged" not in evaluate(two, cfg)["fails"]
    # smart_only off: nothing new blocks
    off = sanitize({"preset": "aggressive", "sources": ["smart"]})
    assert "not smart-flagged" not in evaluate(one, off)["fails"]


def test_copy_note_when_not_configured():
    with tempfile.TemporaryDirectory() as d:
        st, f, tr, eng = setup(d, ())
        for w in tr.wallets():
            tr.remove_wallet(w["address"])
        tr.helius = None
        cfg = default_cfg("copy")
        note = eng.copy_note(cfg)
        assert note and "Helius" in note
        assert eng.copy_note(default_cfg("balanced")) is None
        v = eng.view(1)
        assert v["smart"] == {"helius": False, "wallets": 0}
        tr.add_wallet(W1, "a")
        assert "Helius" in eng.copy_note(cfg)
        tr.helius = Helius()
        assert eng.copy_note(cfg) is None
        st.db.close()
