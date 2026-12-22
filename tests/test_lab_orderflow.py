import pytest
"""📊 Orderflow lab trader: buys only on the desk's BUY NOW call, sells on SELL NOW / SL / TP / time; footprints come
from the live tape first and GeckoTerminal only with spare calls. Local only, no network."""
import asyncio
import os
import random
import sqlite3
import tempfile
import time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")

from app import labpresets, labsim, lablive, orderflow
from app.agent import sanitize


@pytest.fixture(autouse=True)
def buy_at_once(monkeypatch):
    monkeypatch.setenv("LAB_WATCH", "0")          # these test the BUY NOW calls; the watch has its own tests


@pytest.fixture(autouse=True)
def _no_live_flow(monkeypatch):
    """These tests check the BUY NOW / copy-buy triggers alone: switch the 🌊 live-flow trigger off."""
    monkeypatch.setattr(labsim, "FLOW_BR_MIN", 2.0)


M = "LabOrderflowMint1111111111111111111111pump"


def cand(**kw):
    now = time.time()
    # busy enough for Bot #11's rules (the lab copies its live settings in: e.g. buy share >= 74%, >= 80 trades in 5m)
    t = {"mint": M, "symbol": "OFL", "price_usd": 0.0001, "mc_usd": 40000, "liq_usd": 20000, "source": "live",
         "created_ms": (now - 600) * 1000, "vol_m5": 8000, "buys_m5": 70, "sells_m5": 20, "chg_m5": 12}
    t.update(kw)
    return labsim.make_candidate(t, now)


P = labsim.default_params("of1m")


def test_trader_is_registered_with_valid_defaults_and_tunes():
    rng = random.Random(1)
    for t in ("of1m", "of15m", "of1h"):
        assert t in labsim.ORDER and labsim.LABELS[t].startswith("Bot #11 + Orderflow")
        d = labsim.default_params(t)
        assert labsim._valid(t, d)
        for _ in range(20):
            p, ch = labsim.mutate(t, d, rng)
            assert labsim._valid(t, p) and set(ch) <= set(labsim.SPECS[t])
            p2, _ = labsim.reset_params(t, d, rng, None)
            assert labsim._valid(t, p2)


def test_buys_only_on_a_fresh_buy_now():
    assert labsim.entry_check("of1m", P, cand()) == (False, "no BUY NOW / copy buy")
    assert labsim.entry_check("of1m", P, cand(of_now="wait", of_ts=time.time())) == (False, "no BUY NOW / copy buy")
    assert labsim.entry_check("of1m", P, cand(of_now="buy", of_ts=time.time() - 300)) == (False, "stale BUY NOW")
    assert labsim.entry_check("of1m", P, cand(of_now="buy", of_ts=time.time())) == (True, "")
    # the coin filters still apply
    assert labsim.entry_check("of1m", P, cand(of_now="buy", of_ts=time.time(), liq_usd=1500))[1] == "liq"
    assert labsim.entry_check("of1m", P, cand(of_now="buy", of_ts=time.time(), vol_m5=10))[1] == "traction"


def test_sells_on_fresh_sell_now_and_on_stops():
    now = time.time()
    pos = {"entry_mark": 0.0001, "entry_ts": now - 60, "state": {}}
    assert labsim.exit_actions("of1m", P, pos, cand(of_now="sell", of_ts=now), now) == [(1.0, "of-sell")]
    assert labsim.exit_actions("of1m", P, pos, cand(of_now="sell", of_ts=now - 600), now) == []
    assert labsim.exit_actions("of1m", dict(P, of_exit=0), pos, cand(of_now="sell", of_ts=now), now) == []
    assert labsim.exit_actions("of1m", P, pos, cand(price_usd=0.00008, mc_usd=32000), now) == [(1.0, "sl")]
    assert labsim.exit_actions("of1m", P, pos, cand(price_usd=0.000135, mc_usd=54000), now) == [(1.0, "tp")]


def test_engine_seeds_the_trader_and_buys_on_buy_now():
    st = labsim.Store(sqlite3.connect(os.path.join(tempfile.mkdtemp(), "lab.db")))
    eng = labsim.Engine(st)
    champ = eng.champion("of1m")
    assert champ is not None
    now = time.time()
    eng.tick(now, {M: cand()})
    assert M not in champ.positions                      # no call yet
    eng.tick(now + 1, {M: cand(of_now="buy", of_ts=now)})
    assert M in champ.positions


class FakeLimiter:
    def __init__(self, ok):
        self.ok = ok

    def background_ok(self, spare):
        return self.ok


class FakeFeed:
    def __init__(self, toks, gt_ok=True):
        self.tokens, self.lists = toks, {"migrated": list(toks)}
        self.gt_limit = FakeLimiter(gt_ok)


class FakeCoin:
    """Footprint source: fp built from a fixed set of aggressive-buy swaps."""
    def __init__(self, live=False):
        self.calls, self.live = [], live

    def tape(self, mint):
        now = time.time()
        return [{"ts": now - 19 + i, "side": "buy"} for i in range(20)] if self.live else []

    async def orderflow_fp(self, mint, tf, bars):
        self.calls.append(mint)
        self.tfs = getattr(self, "tfs", []) + [tf]
        return {"fake": True}


def _lab(feed, coin):
    lab = lablive.LabLive(feed, None, None, path=os.path.join(tempfile.mkdtemp(), "lab.db"))
    lab.open()
    lab.of_src = coin
    return lab


def test_live_lab_builds_calls_and_the_trader_buys(monkeypatch):
    now = time.time()
    # busy enough for Bot #11's rules (the lab copies its live settings in: e.g. buy share >= 74%, >= 80 trades in 5m)
    t = {"mint": M, "symbol": "OFL", "price_usd": 0.0001, "mc_usd": 40000, "liq_usd": 20000, "source": "live",
         "created_ms": (now - 600) * 1000, "vol_m5": 8000, "buys_m5": 70, "sells_m5": 20, "chg_m5": 12}
    coin = FakeCoin(live=True)
    lab = _lab(FakeFeed({M: t}), coin)
    monkeypatch.setattr(orderflow, "now_call", lambda fp, cfg: {"action": "buy", "why": "aggressive buying"})
    lab.step(now)                                       # first step: remembers the candidates
    assert asyncio.run(lab.of_refresh(now)) == 1 and coin.calls == [M]
    c = lab.candidates(now)[M]
    assert c["of"] == "buy" and c["of_age_s"] is not None
    lab.step(now + 1)
    assert M in lab.engine.champion("of1m").positions
    assert asyncio.run(lab.of_refresh(now + 2)) == 0     # rebuilt at most every OF_TTL_S


def test_no_geckoterminal_call_without_spare_tokens_but_live_tape_still_works(monkeypatch):
    now = time.time()
    # busy enough for Bot #11's rules (the lab copies its live settings in: e.g. buy share >= 74%, >= 80 trades in 5m)
    t = {"mint": M, "symbol": "OFL", "price_usd": 0.0001, "mc_usd": 40000, "liq_usd": 20000, "source": "live",
         "created_ms": (now - 600) * 1000, "vol_m5": 8000, "buys_m5": 70, "sells_m5": 20, "chg_m5": 12}
    monkeypatch.setattr(orderflow, "now_call", lambda fp, cfg: {"action": "wait", "why": "x"})
    coin = FakeCoin(live=False)
    lab = _lab(FakeFeed({M: t}, gt_ok=False), coin)
    lab.step(now)
    assert asyncio.run(lab.of_refresh(now)) == 0 and coin.calls == []
    coin.live = True
    assert asyncio.run(lab.of_refresh(now)) == 1


def test_coins_failing_the_cheap_filters_get_no_footprint():
    now = time.time()
    t = {"mint": M, "symbol": "OFL", "price_usd": 0.0001, "mc_usd": 100000, "liq_usd": 500, "source": "live",
         "created_ms": (now - 600) * 1000, "vol_m5": 8000, "buys_m5": 70, "sells_m5": 20, "chg_m5": 3}
    coin = FakeCoin(live=True)
    lab = _lab(FakeFeed({M: t}), coin)
    lab.step(now)
    assert asyncio.run(lab.of_refresh(now)) == 0 and coin.calls == []


def test_now_call_sell_wins_and_no_footprint_is_none(monkeypatch):
    assert orderflow.now_call(None, {}) is None
    monkeypatch.setattr(orderflow, "exit_signal", lambda fp, cfg, price=None: "aggressive selling")
    assert orderflow.now_call({"bars": []}, {})["action"] == "sell"
    monkeypatch.setattr(orderflow, "exit_signal", lambda fp, cfg, price=None: None)
    monkeypatch.setattr(orderflow, "entry_signal", lambda fp, cfg, price=None: (True, "orderflow: aggressive buying"))
    assert orderflow.now_call({"bars": []}, {}) == {"action": "buy", "why": "aggressive buying"}


def test_copy_to_agent_maps_to_the_orderflow_preset():
    m = labpresets.map_lab_trader("of1m", dict(P, of_exit=0, tp_pct=30, mc_min=9000))
    cfg = sanitize(m)
    assert cfg["preset"] == "orderflow" and cfg["of_gate"] is True and cfg["of_exit"] is False
    assert cfg["tp1"] == 30 and cfg["mc_min"] == 9000 and cfg["min_age_s"] == 60 and cfg["max_age_min"] == 30
    assert cfg["of_tf"] == "1"
    c1h = sanitize(labpresets.map_lab_trader("of1h", labsim.default_params("of1h")))
    assert c1h["of_tf"] == "60" and c1h["min_age_s"] == 6 * 3600 and c1h["max_age_min"] == 0


def test_picks_like_the_scalper_any_coin_strongest_5m_move_first():
    now = time.time()
    base = {"price_usd": 0.0001, "mc_usd": 40000, "liq_usd": 20000, "source": "live",
            "created_ms": (now - 600) * 1000, "buys_m5": 70, "sells_m5": 20, "vol_m5": 8000}
    T, B = "TrendMint11111111111111111111111111111pump", "MoveMint111111111111111111111111111111pump"
    toks = {T: dict(base, mint=T, symbol="TRD", chg_m5=10), B: dict(base, mint=B, symbol="MOV", chg_m5=25)}
    feed = FakeFeed(toks)
    feed.lists = {"trending": [T], "migrated": [B]}
    lab = _lab(feed, FakeCoin(live=True))
    lab.step(now)
    assert lab._of_wanted(now)[:2] == [B, T]                    # trending is no priority; the bigger 5m move goes first
    assert "trending_only" not in labsim.SPECS["of1m"]
    hi, lo = cand(chg_m5=25), cand(chg_m5=10)
    assert labsim.entry_score("of1m", hi) > labsim.entry_score("of1m", lo)


def test_live_tape_coins_are_checked_in_bulk_but_only_one_geckoterminal_call_per_tick(monkeypatch):
    now = time.time()
    monkeypatch.setattr(orderflow, "now_call", lambda fp, cfg: {"action": "wait", "why": "x"})
    base = {"price_usd": 0.0001, "mc_usd": 40000, "liq_usd": 20000, "source": "live",
            "created_ms": (now - 600) * 1000, "buys_m5": 70, "sells_m5": 20, "vol_m5": 8000, "chg_m5": 12}
    toks = {f"Coin{i:02d}" + "1" * 34 + "pump": dict(base, symbol=f"C{i}") for i in range(20)}
    for m, t in toks.items():
        t["mint"] = m
    coin = FakeCoin(live=True)
    lab = _lab(FakeFeed(toks), coin)
    lab.step(now)
    assert asyncio.run(lab.of_refresh(now)) == lablive.OF_PER_STEP          # free live-tape checks
    coin2 = FakeCoin(live=False)
    lab2 = _lab(FakeFeed(toks, gt_ok=True), coin2)
    lab2.step(now)
    assert asyncio.run(lab2.of_refresh(now)) == lablive.OF_GT_PER_STEP == 1  # GeckoTerminal calls stay rare


def test_timeframe_by_coin_age():
    assert orderflow.tf_for_age(None) == "1"
    assert orderflow.tf_for_age(5 * 60) == "1" and orderflow.tf_for_age(29 * 60) == "1"
    assert orderflow.tf_for_age(31 * 60) == "15" and orderflow.tf_for_age(5 * 3600) == "15"
    assert orderflow.tf_for_age(7 * 3600) == "60" and orderflow.tf_for_age(30 * 86400) == "60"
    now = time.time()
    assert orderflow.tf_for_token({"created_ms": (now - 3 * 3600) * 1000}, now) == "15"
    assert orderflow.tf_for_token({}, now) == "1"


def test_lab_uses_the_age_timeframe(monkeypatch):
    now = time.time()
    t = {"mint": M, "symbol": "OFL", "price_usd": 0.0001, "mc_usd": 100000, "liq_usd": 20000, "source": "live",
         "created_ms": (now - 8 * 3600) * 1000, "vol_m5": 8000, "buys_m5": 70, "sells_m5": 20, "chg_m5": 12,
         "vol_h1": 50000, "tx_h1": 600, "chg_h1": 10}
    monkeypatch.setattr(orderflow, "now_call", lambda fp, cfg: {"action": "buy", "why": "aggressive buying"})
    coin = FakeCoin(live=True)
    lab = _lab(FakeFeed({M: t}), coin)
    lab.step(now)
    asyncio.run(lab.of_refresh(now))
    assert coin.tfs == ["60"] and lab._of[M]["why"].startswith("1h: ")
    lab.step(now + 1)
    assert M in lab.engine.champion("of1h").positions and M not in lab.engine.champion("of1m").positions


def test_agent_orderflow_preset_picks_timeframe_by_age():
    from app.agent import AgentEngine, default_cfg
    assert default_cfg("orderflow")["of_tf"] == "auto"
    assert sanitize({"of_tf": "auto"})["of_tf"] == "auto" and sanitize({"of_tf": "60"})["of_tf"] == "60"
    assert sanitize({"of_tf": "9"})["of_tf"] == "1"
    eng = AgentEngine.__new__(AgentEngine)
    now = time.time()
    eng.feed = FakeFeed({M: {"created_ms": (now - 2 * 3600) * 1000}})
    got = []

    async def src(mint, tf, bars):
        got.append(tf)
        return {"bars": []}
    eng.orderflow_fp = src
    asyncio.run(eng._of_footprint(M, {"of_tf": "auto", "of_bars": 3}))
    asyncio.run(eng._of_footprint(M, {"of_tf": "5", "of_bars": 3}))
    assert got == ["15", "5"]


def test_each_bot_only_takes_its_own_age_band():
    now = time.time()
    def c_at(age_m):
        return labsim.make_candidate({"mint": M, "symbol": "OFL", "price_usd": 0.0001, "mc_usd": 40000 if age_m < 30 else 100000,
                                      "liq_usd": 30000, "source": "live", "created_ms": (now - age_m * 60) * 1000,
                                      "vol_m5": 8000, "buys_m5": 70, "sells_m5": 20, "chg_m5": 12,
                                      "vol_h1": 50000, "tx_h1": 600, "chg_h1": 10,
                                      "of_now": "buy", "of_ts": now}, now)
    take = {t: [a for a in (10, 120, 600) if labsim.entry_check(t, labsim.default_params(t), c_at(a))[0]]
            for t in ("of1m", "of15m", "of1h")}
    assert take == {"of1m": [10], "of15m": [120], "of1h": [600]}


def test_bot11_rules_come_first():
    now = time.time()
    ok = dict(of_now="buy", of_ts=now)
    assert labsim.entry_check("of1m", P, cand(**ok)) == (True, "")
    assert labsim.entry_check("of1m", P, cand(buys_m5=20, sells_m5=40, **ok))[1] == "buy ratio"
    assert labsim.entry_check("of1m", P, cand(chg_m5=1, **ok))[1] == "no momentum"
    assert labsim.entry_check("of1m", P, cand(mc_usd=200000, **ok))[1] == "mc"


def test_copy_buy_is_the_other_trigger():
    now = time.time()
    fresh = [{"wallet": "W1", "ts": now - 30}]
    assert labsim.entry_check("of1m", P, cand(smart_buys=fresh)) == (True, "")
    assert labsim.entry_check("of1m", P, cand(smart_buys=[{"wallet": "W1", "ts": now - 3000}]))[1] == "no BUY NOW / copy buy"
    assert labsim.entry_check("of1m", dict(P, copy_buy=0), cand(smart_buys=fresh))[1] == "no BUY NOW"
    # Bot #11's rules still apply to a copy buy
    assert labsim.entry_check("of1m", P, cand(smart_buys=fresh, chg_m5=1))[1] == "no momentum"
    assert labsim.copy_wallets({"copy_n": 2, "copy_age_s": 20}, 180) == 2
    assert labsim.copy_wallets({"copy_n": 2, "copy_age_s": 900}, 180) == 0


def test_seeded_from_bot11_once_per_band():
    st = labsim.Store(sqlite3.connect(os.path.join(tempfile.mkdtemp(), "lab.db")))
    eng = labsim.Engine(st, random.Random(3))
    b11 = dict(labsim.default_params("scalper"), buy_ratio_min=0.74, min_tx_m5=80, vol_m5_min=6500, chg_m5_min=4,
               mc_min=5000, mc_max=60000, liq_min=6000, tp_pct=30, sl_pct=14, max_hold_m=15, age_min_m=4, age_max_m=90)
    assert eng.seed_of_from_bot11(b11, 77) == ["of1m", "of15m", "of1h"]
    p1, p15 = eng.champion("of1m").params, eng.champion("of15m").params
    assert p1["buy_ratio_min"] == 0.74 and p1["min_tx_m5"] == 80 and p1["mc_max"] == 60000 and p1["max_hold_m"] == 15
    assert "age_min_m" not in p1 and p1["copy_buy"] == 1
    # older bands: Bot #11's flow + exits, their own coin size and hold time
    assert p15["buy_ratio_min"] == 0.74 and p15["sl_pct"] == 14 and p15["mc_max"] == labsim.default_params("of15m")["mc_max"]
    assert p15["max_hold_m"] == labsim.default_params("of15m")["max_hold_m"]
    assert labsim.pkey(p1) == st.q("SELECT params FROM param_sets WHERE pid=?", eng.champion("of1m").pid)[0]["params"]
    # only once: a later Bot #11 change does not overwrite what the tuner does
    assert eng.seed_of_from_bot11(dict(b11, buy_ratio_min=0.52)) == []
    assert eng.champion("of1m").params["buy_ratio_min"] == 0.74
    assert labsim.Engine(st, random.Random(3)).champion("of1m").params["buy_ratio_min"] == 0.74
    for t in ("of1m", "of15m", "of1h"):
        d = eng.champion(t).params
        assert labsim._valid(t, d) and set(d) == set(labsim.SPECS[t])
        labsim.mutate(t, d, random.Random(1))


def test_old_param_sets_are_topped_up_and_without_bot11_use_defaults():
    st = labsim.Store(sqlite3.connect(os.path.join(tempfile.mkdtemp(), "lab.db")))
    eng = labsim.Engine(st, random.Random(3))
    v = eng.champion("of1h")
    eng._set_params(v, {"mc_min": 50000, "mc_max": 20000000, "liq_min": 20000, "vol_m5_min": 3000, "min_tx_m5": 10,
                        "of_max_age_s": 300, "of_exit": 1, "tp_pct": 40, "sl_pct": 18, "max_hold_m": 240})
    assert eng.seed_of_from_bot11(None) == ["of1m", "of15m", "of1h"]
    assert eng.champion("of1h").params == labsim.default_params("of1h")
    eng._set_params(v, {k: x for k, x in v.params.items() if k != "copy_buy"})
    eng.seed_of_from_bot11(None)
    assert set(eng.champion("of1h").params) == set(labsim.SPECS["of1h"])


def test_buy_trigger_is_recorded_and_shown():
    now = time.time()
    assert labsim.of_trigger(P, cand(of_now="buy", of_ts=now)) == "buynow"
    assert labsim.of_trigger(P, cand(smart_buys=[{"wallet": "W1", "ts": now - 20}])) == "copy"
    assert labsim.of_trigger(dict(P, copy_buy=0), cand(smart_buys=[{"wallet": "W1", "ts": now - 20}])) is None
    T = {"mint": M, "symbol": "OFL", "price_usd": 0.0001, "mc_usd": 40000, "liq_usd": 20000, "source": "live",
         "created_ms": (now - 600) * 1000, "vol_m5": 8000, "buys_m5": 70, "sells_m5": 20, "chg_m5": 12,
         "smart_n": 1, "smart_last_ts": now - 20, "smart_wallets": ["W1"]}     # as the live feed carries it
    lab = _lab(FakeFeed({M: T}), FakeCoin(live=False))
    lab.step(now)
    row = next(x for x in lab.view()["traders"] if x["trader"] == "of1m")
    assert row["champion_params"]["copy_buy"] == 1
    assert [o["trigger"] for o in row["open"]] == ["copy"]


def test_1h_band_filters_on_the_last_hour_and_old_dbs_switch_once():
    now = time.time()
    st = labsim.Store(sqlite3.connect(os.path.join(tempfile.mkdtemp(), "lab.db")))
    eng = labsim.Engine(st, random.Random(3))
    v = eng.champion("of1h")
    # what an earlier seed copied in from Bot #11 (new-coin 5m filters) + the tag that marks it seeded
    strict = {k: x for k, x in labsim.default_params("of1h").items() if k not in labsim.OF1H_LOOSE}
    strict.update(buy_ratio_min=0.74, min_tx_m5=80, vol_m5_min=6500, chg_m5_min=4, mc_min=50000, liq_min=20000,
                  tp_pct=30, sl_pct=14)
    eng._set_params(v, strict)
    st.event(now, "of1h", v.pid, labsim.OF_SEED_TAG + ": old")
    old_coin = labsim.make_candidate({"mint": M, "symbol": "OLD", "price_usd": 0.001, "mc_usd": 400000, "liq_usd": 40000,
                                      "source": "live", "created_ms": (now - 10 * 3600) * 1000, "vol_m5": 300,
                                      "buys_m5": 3, "sells_m5": 2, "chg_m5": -0.5, "vol_h1": 25000, "tx_h1": 180,
                                      "chg_h1": 4, "of_now": "buy", "of_ts": now}, now)
    eng.seed_of_from_bot11({"buy_ratio_min": 0.74, "tp_pct": 35})
    p = eng.champion("of1h").params
    assert set(p) == set(labsim.SPECS["of1h"]) and "min_tx_m5" not in p
    assert p["vol_h1_min"] == 10000 and p["tx_h1_min"] == 100 and p["buy_ratio_min"] == 0.52 and p["mc_min"] == 30000
    assert p["tp_pct"] == 30 and p["sl_pct"] == 14          # exits kept
    # a quiet 5 minutes is fine: the last hour decides
    assert labsim.entry_check("of1h", p, old_coin) == (True, "")
    assert labsim.entry_check("of1h", p, dict(old_coin, ret60=-1.0)) == (True, "")     # 1-min dip is noise on 1h
    assert labsim.entry_check("of1h", p, dict(old_coin, vol_h1=3000))[1] == "1h traction"
    assert labsim.entry_check("of1h", p, dict(old_coin, chg_h1=-12))[1] == "1h falling"
    assert labsim.entry_check("of1h", p, dict(old_coin, vol_h1=None))[1] == "no 1h data"
    eng._set_params(eng.champion("of1h"), dict(p, tx_h1_min=200))                      # the tuner moves it later
    eng.seed_of_from_bot11(None)
    assert eng.champion("of1h").params["tx_h1_min"] == 200                             # only once
    fresh = labsim.Engine(labsim.Store(sqlite3.connect(os.path.join(tempfile.mkdtemp(), "l2.db"))), random.Random(1))
    fresh.seed_of_from_bot11({"buy_ratio_min": 0.74, "min_tx_m5": 80, "tp_pct": 35})
    f1h = fresh.champion("of1h").params
    assert f1h["tx_h1_min"] == 100 and f1h["buy_ratio_min"] == 0.52 and f1h["tp_pct"] == 35


def test_1h_bot_trades_the_same_coin_again_but_stops_after_two_losses():
    now = time.time()
    st = labsim.Store(sqlite3.connect(os.path.join(tempfile.mkdtemp(), "lab.db")))
    eng = labsim.Engine(st, random.Random(3))
    v = eng.champion("of1h")
    def c(price, t):
        return labsim.make_candidate({"mint": M, "symbol": "OLD", "price_usd": price, "mc_usd": price * 1e9, "liq_usd": 60000,
                                      "source": "live", "created_ms": (t - 10 * 3600) * 1000, "vol_m5": 300, "buys_m5": 3,
                                      "sells_m5": 2, "chg_m5": 1, "vol_h1": 30000, "tx_h1": 300, "chg_h1": 5,
                                      "of_now": "buy", "of_ts": t}, t)
    t = now
    eng.tick(t, {M: c(0.0001, t)})
    assert M in v.positions
    t += 60
    eng.tick(t, {M: c(0.0002, t)})                     # take profit: a winner
    assert M not in v.positions
    t += 5 * 60
    eng.tick(t, {M: c(0.0002, t)})
    assert M not in v.positions                        # within reentry_m (10 min)
    for _ in range(2):                                 # re-buys, then two stop losses on it
        t += 11 * 60
        eng.tick(t, {M: c(0.0002, t)})
        assert M in v.positions
        t += 60
        eng.tick(t, {M: c(0.0001, t)})
        assert M not in v.positions
    t += 11 * 60
    eng.tick(t, {M: c(0.0002, t)})
    assert M not in v.positions and v.loss_n[M] == 2   # stops after 2 losses on this coin
    # other bots still never re-buy a loser
    assert eng.champion("of1m").loss_n == {}


def test_live_flow_trigger_buys_between_calls(monkeypatch):
    monkeypatch.setattr(labsim, "FLOW_BR_MIN", 0.58)
    p = {"flow_buy": 1, "of_max_age_s": 60, "copy_buy": 0}
    assert labsim.of_trigger(p, {"buy_ratio": 0.7, "chg_m5": 3}) == "flow"
    assert labsim.of_trigger(p, {"buy_ratio": 0.5, "chg_m5": 3}) is None        # sellers lead
    assert labsim.of_trigger(p, {"buy_ratio": 0.7, "chg_m5": -4}) is None       # falling
    assert labsim.of_trigger(dict(p, flow_buy=0), {"buy_ratio": 0.7, "chg_m5": 3}) is None


def test_ofa_saved_strict_filters_are_loosened():
    p = dict(labsim.default_params("ofa"), liq_min=34000, mc_min=43000, buy_ratio_min=0.77, age_min_m=300)
    c = {"rug": False, "dropped": False, "dev_pct": None, "age_s": 120 * 60, "mc": 40000, "liq": 16000,
         "vol_m5": 3000, "tx_m5": 40, "buy_ratio": 0.63, "chg_m5": 5}
    assert labsim.ofa_prefilter(p, c) == (True, "")
