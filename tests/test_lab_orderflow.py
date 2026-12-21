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

M = "LabOrderflowMint1111111111111111111111pump"


def cand(**kw):
    now = time.time()
    t = {"mint": M, "symbol": "OFL", "price_usd": 0.0001, "mc_usd": 100000, "liq_usd": 20000, "source": "live",
         "created_ms": (now - 600) * 1000, "vol_m5": 5000, "buys_m5": 40, "sells_m5": 20, "chg_m5": 3}
    t.update(kw)
    return labsim.make_candidate(t, now)


P = labsim.default_params("of1m")


def test_trader_is_registered_with_valid_defaults_and_tunes():
    rng = random.Random(1)
    for t in ("of1m", "of15m", "of1h"):
        assert t in labsim.ORDER and labsim.LABELS[t].startswith("Orderflow")
        d = labsim.default_params(t)
        assert labsim._valid(t, d)
        for _ in range(20):
            p, ch = labsim.mutate(t, d, rng)
            assert labsim._valid(t, p) and set(ch) <= set(labsim.SPECS[t])
            p2, _ = labsim.reset_params(t, d, rng, None)
            assert labsim._valid(t, p2)


def test_buys_only_on_a_fresh_buy_now():
    assert labsim.entry_check("of1m", P, cand()) == (False, "no BUY NOW")
    assert labsim.entry_check("of1m", P, cand(of_now="wait", of_ts=time.time())) == (False, "no BUY NOW")
    assert labsim.entry_check("of1m", P, cand(of_now="buy", of_ts=time.time() - 300)) == (False, "stale BUY NOW")
    assert labsim.entry_check("of1m", P, cand(of_now="buy", of_ts=time.time())) == (True, "")
    # the coin filters still apply
    assert labsim.entry_check("of1m", P, cand(of_now="buy", of_ts=time.time(), liq_usd=1000))[1] == "liq"
    assert labsim.entry_check("of1m", P, cand(of_now="buy", of_ts=time.time(), vol_m5=10))[1] == "traction"


def test_sells_on_fresh_sell_now_and_on_stops():
    now = time.time()
    pos = {"entry_mark": 0.0001, "entry_ts": now - 60, "state": {}}
    assert labsim.exit_actions("of1m", P, pos, cand(of_now="sell", of_ts=now), now) == [(1.0, "of-sell")]
    assert labsim.exit_actions("of1m", P, pos, cand(of_now="sell", of_ts=now - 600), now) == []
    assert labsim.exit_actions("of1m", dict(P, of_exit=0), pos, cand(of_now="sell", of_ts=now), now) == []
    assert labsim.exit_actions("of1m", P, pos, cand(price_usd=0.00008, mc_usd=80000), now) == [(1.0, "sl")]
    assert labsim.exit_actions("of1m", P, pos, cand(price_usd=0.00013, mc_usd=130000), now) == [(1.0, "tp")]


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
    t = {"mint": M, "symbol": "OFL", "price_usd": 0.0001, "mc_usd": 100000, "liq_usd": 20000, "source": "live",
         "created_ms": (now - 600) * 1000, "vol_m5": 5000, "buys_m5": 40, "sells_m5": 20, "chg_m5": 3}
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
    t = {"mint": M, "symbol": "OFL", "price_usd": 0.0001, "mc_usd": 100000, "liq_usd": 20000, "source": "live",
         "created_ms": (now - 600) * 1000, "vol_m5": 5000, "buys_m5": 40, "sells_m5": 20, "chg_m5": 3}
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
         "created_ms": (now - 600) * 1000, "vol_m5": 5000, "buys_m5": 40, "sells_m5": 20, "chg_m5": 3}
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


def test_trending_only_variant_and_trending_coins_get_footprints_first():
    tc = labsim.make_candidate({"mint": M, "symbol": "OFL", "price_usd": 0.0001, "mc_usd": 100000, "liq_usd": 20000,
                                "source": "live", "created_ms": (time.time() - 600) * 1000, "vol_m5": 5000,
                                "buys_m5": 40, "sells_m5": 20, "of_now": "buy", "of_ts": time.time()},
                               time.time(), tags=["disc", "trending"])
    p = dict(P, trending_only=1)
    assert labsim.entry_check("of1m", p, tc) == (True, "")
    assert labsim.entry_check("of1m", p, cand(of_now="buy", of_ts=time.time())) == (False, "not trending")
    assert labsim.entry_check("of1m", P, cand(of_now="buy", of_ts=time.time())) == (True, "")   # default: any coin
    # queue order: a quieter trending coin is checked before a busier non-trending one
    now = time.time()
    base = {"price_usd": 0.0001, "mc_usd": 100000, "liq_usd": 20000, "source": "live",
            "created_ms": (now - 600) * 1000, "buys_m5": 40, "sells_m5": 20}
    T, B = "TrendMint11111111111111111111111111111pump", "BusyMint111111111111111111111111111111pump"
    toks = {T: dict(base, mint=T, symbol="TRD", vol_m5=2000), B: dict(base, mint=B, symbol="BSY", vol_m5=9000)}
    feed = FakeFeed(toks)
    feed.lists = {"trending": [T], "migrated": [B]}
    lab = _lab(feed, FakeCoin(live=True))
    lab.step(now)
    assert "trending" in lab._last_c[T]["tags"] and "trending" not in lab._last_c[B]["tags"]
    assert lab._of_wanted(now)[:2] == [T, B]


def test_copy_to_agent_trending_only_scans_trending():
    assert sanitize(labpresets.map_lab_trader("of1m", dict(P, trending_only=1)))["sources"] == ["trending"]
    assert "sources" not in labpresets.map_lab_trader("of1m", P)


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
         "created_ms": (now - 8 * 3600) * 1000, "vol_m5": 5000, "buys_m5": 40, "sells_m5": 20, "chg_m5": 3}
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
        return labsim.make_candidate({"mint": M, "symbol": "OFL", "price_usd": 0.0001, "mc_usd": 100000, "liq_usd": 30000,
                                      "source": "live", "created_ms": (now - age_m * 60) * 1000, "vol_m5": 5000,
                                      "buys_m5": 40, "sells_m5": 20, "of_now": "buy", "of_ts": now}, now)
    take = {t: [a for a in (10, 120, 600) if labsim.entry_check(t, labsim.default_params(t), c_at(a))[0]]
            for t in ("of1m", "of15m", "of1h")}
    assert take == {"of1m": [10], "of15m": [120], "of1h": [600]}
