"""Entry verification gate: every agent buy needs a fresh 2-source price, a held confirmation window, no chase,
and a fresh rug recheck. One log line per decision: '✅ verified' or '⛔ skipped: why'."""
import asyncio, os, tempfile, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""
import tests.test_agent as ta
from app import entrygate as eg
from app.agent import AgentEngine, default_cfg, sanitize, PRESETS
from app.store import Store

OKRUG = {"mint_auth": False, "freeze_auth": False, "top10": 20, "whale_pct": 2, "rugcheck": "ok"}


def _eng(d, uid, rug=OKRUG, **cfg):
    store, feed = Store(os.path.join(d, "t.db")), ta.FakeFeed()
    store.user(uid)
    eng = AgentEngine(store, feed)
    eng.rugs._cache[ta.MINT] = (time.time(), dict(rug))
    eng.save_cfg(uid, {**ta.EARLY, "confirm_s": 0, "tp_again": False, "verify_entry": True, "entry_confirm_s": 45, **cfg})
    eng.set_running(uid, True)
    return store, feed, eng


def _gt(feed, px=0.00001, reserve=20000):
    feed.gt_px[ta.MINT] = {"price": px, "reserve": reserve, "ts": time.time()}


def _age_window(eng, uid, s=50):
    eng._vg[(uid, ta.MINT)]["t0"] -= s


def lines(eng, uid):
    return [l["msg"] for l in eng.logs(uid) if l["msg"].startswith(("✅", "⛔"))]


def test_price_check_rules():
    now = 1000.0
    tok = {"price_usd": 1e-5, "price_ts": now - 5, "liq_usd": 9000}
    cfg = {"liq_min": 6000}
    assert eg.price_check(tok, {"price": 1.1e-5, "reserve": 9000, "ts": now}, cfg, now)[0] is None
    assert "differ" in eg.price_check(tok, {"price": 1.4e-5, "reserve": 9000, "ts": now}, cfg, now)[0]
    assert eg.price_check(tok, None, cfg, now)[0].startswith("wait:")
    assert "old" in eg.price_check({**tok, "price_ts": now - 30}, None, cfg, now)[0]
    assert "suspect" in eg.price_check({**tok, "suspect": True}, None, cfg, now)[0]
    assert "liquidity" in eg.price_check({**tok, "liq_usd": 3000}, None, cfg, now)[0]
    assert "reserve" in eg.price_check(tok, {"price": 1e-5, "reserve": 2000, "ts": now}, cfg, now)[0]
    assert "5m change" in eg.chase_check({"chg_m5": 120, "price_usd": 1}, {}, now)
    assert "15m low" in eg.chase_check({"chg_m5": 10, "price_usd": 3, "spark": [[now - 600, 1.0], [now - 60, 2.5]]}, {}, now)
    assert eg.chase_check({"chg_m5": 10, "price_usd": 1.5, "spark": [[now - 600, 1.0]]}, {}, now) is None


def test_verified_after_window_then_buys():
    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed, eng = _eng(d, 31)
            _gt(feed)
            await eng.tick()
            assert not store.positions(31) and (31, ta.MINT) in eng._vg       # window started, nothing bought yet
            await eng.tick()
            assert not store.positions(31) and not lines(eng, 31)             # waiting is silent
            _age_window(eng, 31)
            feed.tokens[ta.MINT].update(buys=95, price_ts=time.time())       # trades still coming in
            _gt(feed)
            await eng.tick()
            assert store.positions(31), eng.logs(31)
            ln = lines(eng, 31)
            assert len(ln) == 1 and ln[0].startswith("✅ verified MOCK: 2 sources agree") and "rug check ok" in ln[0], ln
    asyncio.run(run())


def test_skips_price_drop_selling_stall_chase_and_no_second_source():
    async def case(mutate, expect, gt=True, age=50):
        with tempfile.TemporaryDirectory() as d:
            store, feed, eng = _eng(d, 32)
            if gt:
                _gt(feed)
            await eng.tick()
            if age:
                _age_window(eng, 32, age)
            mutate(feed)
            if gt:
                _gt(feed, feed.tokens[ta.MINT]["price_usd"])
            await eng.tick()
            assert not store.positions(32), eng.logs(32)
            ln = lines(eng, 32)
            assert len(ln) == 1 and ln[0].startswith("⛔ skipped MOCK: ") and expect in ln[0], ln
            await eng.tick()                                                  # skipped coins are not re-checked
            assert len(lines(eng, 32)) == 1
    def drop(f):
        f.set_price(0.00001 * 0.95); f.tokens[ta.MINT]["buys"] = 95
    def selling(f):
        f.tokens[ta.MINT].update(buys=95, buys_m5=20, sells_m5=40, price_ts=time.time())
    def stall(f):
        f.tokens[ta.MINT]["price_ts"] = time.time()
    def chase(f):
        f.tokens[ta.MINT].update(chg_m5=95, buys=95, price_ts=time.time())
    asyncio.run(case(drop, "fell to 95%"))
    asyncio.run(case(stall, "trading stalled"))
    asyncio.run(case(chase, "chasing: 5m change +95% > +80%", age=0))
    asyncio.run(case(lambda f: f.tokens[ta.MINT].update(price_ts=time.time()), "no GeckoTerminal price", gt=False, age=200))


def test_sellers_taking_over_drops_the_window():
    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed, eng = _eng(d, 34)
            _gt(feed)
            await eng.tick()
            _age_window(eng, 34)
            feed.tokens[ta.MINT].update(buys=95, buys_m5=20, sells_m5=40, price_ts=time.time())
            await eng.tick()
            assert not store.positions(34) and (34, ta.MINT) not in eng._vg
            assert eg.window_check({"t0": 0, "px0": 1, "low": 1, "tx24_0": 1}, {"price_usd": 1, "buys_m5": 20, "sells_m5": 40, "buys": 5},
                                   {"entry_confirm_s": 45}, 100)[0].startswith("5m buys no longer beat sells")
    asyncio.run(run())


def test_rug_recheck_right_before_buy():
    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed, eng = _eng(d, 33, rug={**OKRUG, "freeze_auth": True})
            _gt(feed)
            await eng.tick()
            _age_window(eng, 33)
            feed.tokens[ta.MINT].update(buys=95, price_ts=time.time())
            _gt(feed)
            await eng.tick()
            assert not store.positions(33)
            assert lines(eng, 33) == ["⛔ skipped MOCK: rug check (freeze authority on)"], lines(eng, 33)
    asyncio.run(run())


def test_scalper_lab_preset():
    import json
    from app import labpresets
    lab = json.load(open(labpresets.PATH))["presets"]["scalper"]["lab_params"]
    c = sanitize(default_cfg("scalper"))
    assert (c["mc_min"], c["mc_max"], c["liq_min"], c["min_vol_m5"], c["min_txns_m5"], c["min_buy_ratio"], c["chg_m5_min"]) == \
        (lab["mc_min"], lab["mc_max"], lab["liq_min"], lab["vol_m5_min"], lab["min_tx_m5"], round(lab["buy_ratio_min"] * 100), lab["chg_m5_min"])
    assert c["min_age_s"] == round(lab["age_min_m"] * 60) and c["max_age_min"] == lab["age_max_m"] and c["max_hold_min"] == lab["max_hold_m"]
    # gross lab exits; the entry verification gate is off for this preset
    assert c["tp1"] == lab["tp_pct"] and c["tp1_sell"] == 100 and c["sl"] == lab["sl_pct"] and c["usd_scale"] is False and c["verify_entry"] is False
    assert "scalper" in PRESETS
