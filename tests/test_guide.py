"""📘 GMGN Guide preset: ordered filters, missing data waits, guide exits. No network."""
import asyncio
import os
import tempfile
import time

os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app import guide  # noqa: E402
from app.agent import AgentEngine, PRESETS, default_cfg, evaluate, sanitize  # noqa: E402
from app.coin import report_facts  # noqa: E402
from app.rugfilter import RugFilter, _parse_mint  # noqa: E402
from app.store import Store  # noqa: E402
from tests.test_agent import FakeFeed, MINT  # noqa: E402

SOL = 150.0


def coin(**kw):
    t = {"mint": MINT, "symbol": "MOCK", "price_usd": 1e-4, "mc_usd": 100000, "liq_usd": 30000, "holders": 400, "guide_top10": 18.0,
         "guide_top1": 4.0, "mint_auth": False, "freeze_auth": False, "sell_tax_pct": 0.0, "no_sell": "", "lp_locked_pct": 100.0,
         "complete": True, "buys_m5": 60, "sells_m5": 40, "vol_m5": 9000, "chg_m5": 5, "created_ms": time.time() * 1000 - 3600e3,
         "guide_at": time.time()}
    t.update(kw)
    return t


def walk(**kw):
    return guide.walk(coin(**kw), default_cfg("gmgn"), SOL)


# ---- safety data
def mint_info(program="spl-token", ext=None):
    return {"value": {"data": {"program": program, "parsed": {"info": {"mintAuthority": None, "freezeAuthority": None, "supply": "1000",
                                                                       "decimals": 0, "extensions": ext or []}}}}}


def parsed(*a):
    info = {}
    _parse_mint(info, mint_info(*a))
    return info


def test_sell_tax_and_cannot_sell_from_the_chain_record():
    assert parsed()["sell_tax_pct"] == 0 and parsed()["no_sell"] == ""
    fee = [{"extension": "transferFeeConfig", "state": {"newerTransferFee": {"transferFeeBasisPoints": 700},
                                                        "olderTransferFee": {"transferFeeBasisPoints": 0}}}]
    assert parsed("spl-token-2022", fee)["sell_tax_pct"] == 7.0
    assert parsed("spl-token-2022", [{"extension": "metadataPointer", "state": {}}])["sell_tax_pct"] == 0
    for ext in ({"extension": "nonTransferable"}, {"extension": "defaultAccountState", "state": {"accountState": "frozen"}},
                {"extension": "permanentDelegate", "state": {"delegate": "Abc"}}):
        assert parsed("spl-token-2022", [ext])["no_sell"], ext
    ok = [{"extension": "defaultAccountState", "state": {"accountState": "initialized"}}, {"extension": "permanentDelegate", "state": {"delegate": None}}]
    assert parsed("spl-token-2022", ok)["no_sell"] == ""
    tok = {"mint": "M"}
    RugFilter().apply(tok, parsed("spl-token-2022", fee))
    assert tok["sell_tax_pct"] == 7.0 and tok["no_sell"] == ""
    RugFilter().apply(tok, {"sell_tax_pct": None})            # a failed re-check keeps what we knew
    assert tok["sell_tax_pct"] == 7.0


def test_report_facts_leave_the_pool_out():
    rep = {"markets": [{"pubkey": "POOL", "liquidityA": "VA", "lp": {"lpLockedPct": 99.5}}],
           "topHolders": [{"owner": "POOL", "address": "VA", "pct": 40}, {"owner": "a", "pct": 6}, {"owner": "b", "pct": 5}]}
    assert report_facts(rep, {}) == {"top1": 6.0, "top10": 11.0, "lp_locked_pct": 99.5}
    assert report_facts(None, {}) == {"top1": None, "top10": None, "lp_locked_pct": None}
    assert report_facts({"markets": [], "topHolders": None}, {})["top1"] is None


# ---- the walk
def test_clean_coin_passes_every_step():
    w = walk()
    assert w["pass"] and w["stop"] is None and [s["n"] for s in w["steps"]] == [1, 2, 3, 4]


def test_each_rule_stops_with_its_number():
    old = time.time() * 1000 - 25 * 3600e3
    cases = [(1, "25", {"created_ms": old}), (1, "20 SOL", {"liq_usd": 3000}), (2, "mint", {"mint_auth": True}), (2, "freeze", {"freeze_auth": True}),
             (2, "honeypot", {"no_sell": "tokens cannot be transferred"}), (2, "7%", {"sell_tax_pct": 7.0}), (2, "40%", {"lp_locked_pct": 40.0}),
             (2, "16%", {"guide_top1": 16.0}), (2, "only buys", {"buys_m5": 200, "sells_m5": 0}), (3, "31%", {"guide_top10": 31.0}),
             (3, "49", {"holders": 49}), (3, "30%", {"bundlers": 30.0}), (3, "21%", {"snipers": 21.0})]
    for n, text, kw in cases:
        w = walk(**kw)
        assert not w["pass"] and w["stop"]["status"] == "fail" and w["stop"]["n"] == n, (kw, w["stop"])
        assert text in w["stop"]["text"] and w["stop"]["text"].startswith(f"Step {n} ✗"), (kw, w["stop"]["text"])


def test_limits_are_inclusive_like_the_guide():
    assert walk(sell_tax_pct=5.0, guide_top1=15.0, guide_top10=25.0, holders=50, liq_usd=30 * SOL, bundlers=29.9)["pass"]


def test_missing_safety_data_waits_and_known_failure_wins():
    for k in ("mint_auth", "freeze_auth", "sell_tax_pct", "no_sell", "lp_locked_pct", "guide_top1", "holders", "created_ms", "liq_usd"):
        w = walk(**{k: None})
        assert not w["pass"] and w["stop"]["status"] == "wait" and "not known yet" in w["stop"]["text"], k
    assert walk(sell_tax_pct=None, guide_top10=60.0)["stop"]["n"] == 3
    assert walk(bundlers=None, snipers=None)["pass"]                   # often never reported: shown, not blocking
    assert walk(complete=False, bonding=50, lp_locked_pct=None)["pass"]  # bonding curve: no pool to pull


def test_quick_holder_check_never_decides():
    """It guesses which wallet is the pool: it can show the pool as a 40% whale, or drop a real whale as "the pool"."""
    for whale in (40.0, 2.0):
        assert walk(guide_top1=None, guide_top10=None, whale_pct=whale, top10=whale)["stop"]["status"] == "wait"
    assert walk(whale_pct=40.0, top10=60.0)["pass"]


def test_smart_wallets_are_a_bonus_never_a_block():
    cfg = {**default_cfg("gmgn"), "sol_usd": SOL}
    a, b, c = (evaluate(coin(smart_hold=n), cfg) for n in (0, 2, 3))
    assert a["pass"] and b["pass"] and c["pass"] and a["score"] == b["score"] < c["score"]


def test_evaluate_reports_one_reason_and_other_presets_are_untouched():
    ev = evaluate(coin(guide_top10=60.0, holders=3), default_cfg("gmgn"))
    assert not ev["pass"] and len(ev["fails"]) == 1 and ev["fail_why"][0].startswith("Step 3 ✗ ") and ev["steps"]
    ev = evaluate(coin(chg_m5=150), default_cfg("gmgn"))               # the desk's own rail still holds
    assert not ev["pass"] and ev["fail_why"][0].startswith("Step 5 ✗ ")
    assert evaluate(coin(created_ms=time.time() * 1000 - 30 * 3600e3), default_cfg("gmgn"))["fails"] == ["too old"]
    for name in PRESETS:
        if name != "gmgn":
            assert default_cfg(name)["guide_on"] is False and default_cfg(name)["bleed_pct"] == 0
            assert "steps" not in evaluate(coin(), default_cfg(name))


def test_preset_values_survive_saving():
    c = sanitize(default_cfg("gmgn"))
    assert c == default_cfg("gmgn")
    assert (c["size"], c["max_open"], c["tp1"], c["tp1_sell"], c["sl"], c["bleed_pct"], c["bleed_min"]) == (0.1, 5, 60, 100, 25, 15, 5)
    assert c["budget_sol"] * c["day_loss_pct"] / 100 == 1.0 and c["sources"] == ["trending"]


def test_liquidity_rule_follows_the_live_sol_price():
    from app.agent import scaled_cfg
    t = coin(liq_usd=30 * 200)                                         # $6000
    for sol, ok in ((100.0, True), (200.0, True), (300.0, False), (None, False)):
        cfg = {**scaled_cfg(default_cfg("gmgn"), sol), "liq_floor": 0}
        assert evaluate(t, cfg)["pass"] is ok, sol


# ---- the engine
class Desk:
    def __init__(self, d, preset="gmgn", **tok):
        self.store, self.feed, self.uid = Store(os.path.join(d, "t.db")), FakeFeed(), 7
        self.store.user(self.uid)
        self.feed.tokens[MINT] = coin(price_sol=1e-4 / SOL, price_ts=time.time(), source="x", **tok)
        self.feed.lists = {"new": [], "stretch": [], "migrated": [], "trending": [MINT]}
        self.eng = AgentEngine(self.store, self.feed)
        self.eng.rugs._cache[MINT] = (time.time(), {"mint_auth": False, "freeze_auth": False, "rugcheck": "ok", "whale_pct": 40.0, "top10": 60.0})
        self.eng.save_cfg(self.uid, {"preset": preset})
        self.eng.save_cfg(self.uid, {"verify_entry": False})
        self.eng.set_running(self.uid, True)

    def tick(self):
        asyncio.run(self.eng.tick_user(self.uid))

    def held(self):
        return [p for p in self.store.positions(self.uid) if p["source"] == "agent"]

    def move(self, pct, age_s=None):
        t = self.feed.tokens[MINT]
        e = self.eng._apos(self.uid)[MINT]["entry_usd"]
        t.update(price_usd=e * (1 + pct / 100), price_sol=e * (1 + pct / 100) / SOL, price_ts=time.time())
        if age_s is not None:
            self.eng._pos_update(self.uid, MINT, {"opened_at": time.time() - age_s})

    def reasons(self):
        return [l["msg"] for l in self.eng.logs(self.uid)]


def desk(**kw):
    return Desk(tempfile.mkdtemp(), **kw)


def test_buys_a_clean_coin_and_not_a_waiting_one():
    d = desk()
    d.tick()
    assert len(d.held()) == 1, d.reasons()
    d = desk(sell_tax_pct=None)
    d.tick()
    assert not d.held()


def test_lookup_fills_the_gaps_and_a_dead_source_keeps_waiting():
    d = desk(sell_tax_pct=None, guide_top1=None, guide_top10=None, guide_at=None)
    d.eng.rugs._cache.clear()
    calls = []

    async def inspect(m, tok=None, client=None, max_age=None):
        calls.append(m)
        tok.update(sell_tax_pct=0.0)
        return {}

    async def report(m):
        return {"markets": [{"pubkey": "P", "lp": {"lpLockedPct": 100}}], "topHolders": [{"owner": "a", "pct": 3}]}

    async def dead(*a, **k):
        raise OSError("down")
    d.eng.rugs.inspect, d.eng.guide_report = inspect, report
    asyncio.run(d.eng.guide_fetch(MINT))
    t = d.feed.tokens[MINT]
    assert t["guide_top1"] == 3.0 and guide.walk(t, default_cfg("gmgn"), SOL)["pass"] and calls == [MINT]
    t.update(sell_tax_pct=None, guide_at=None)
    d.eng.rugs.inspect = d.eng.guide_report = dead
    asyncio.run(d.eng.guide_fetch(MINT))
    d.tick()
    assert not d.held() and t["guide_top1"] == 3.0
    w = guide.walk(t, default_cfg("gmgn"), SOL)
    assert not guide.wants_data(t, w, time.time()) and guide.wants_data(t, w, time.time() + guide.RETRY_S + 1)


def test_take_profit_sells_all_even_with_a_saved_ladder():
    d = desk()
    d.eng.save_cfg(d.uid, {"tp_ladder": [[20, 25]], "hold_strong": True})
    d.tick()
    d.move(30)
    d.tick()
    assert len(d.held()) == 1                                         # no ladder step, no breakeven, no free ride
    d.move(3)
    d.tick()
    assert len(d.held()) == 1
    d.move(61)
    d.tick()
    assert not d.held(), d.reasons()
    assert d.eng.cfg(d.uid)[0]["tp_ladder"] == [[20.0, 25.0]]         # the owner's ladder is still saved


def test_five_minute_bleed_and_stop():
    for pct, age, sold in ((-16, 120, True), (-16, 360, False), (-26, 360, True), (-10, 60, False)):
        d = desk()
        d.tick()
        d.move(pct, age)
        d.tick()
        assert (not d.held()) is sold, (pct, age, d.reasons())


def test_trades_opened_before_the_switch_keep_their_exits():
    d = desk(preset="balanced")
    old = d.eng.snap_for(default_cfg("balanced"))
    for k in ("bleed_pct", "bleed_min"):
        old.pop(k)
    import json
    ex = d.eng._exit_cfg(d.uid, MINT, {"snap": json.dumps(old)}, default_cfg("gmgn"))
    assert ex["bleed_pct"] == 0 and ex["sl"] == default_cfg("balanced")["sl"]


def test_holding_counts_drop_wallets_that_sold():
    from app.smart import SmartTracker
    s = Store(os.path.join(tempfile.mkdtemp(), "s.db"))
    tr = SmartTracker(s, FakeFeed())
    now = time.time()
    with s.lock:
        s.db.execute("DELETE FROM smart_wallets")
        for w in "abc":
            s.db.execute("INSERT INTO smart_wallets(address, label, added_at) VALUES(?,?,?)", (w, w, now))
            s.db.execute("INSERT INTO smart_buys VALUES(?,?,?,?)", (w, "M", now - 600, w))
        s.db.execute("INSERT INTO smart_buys VALUES('zz','M',?,'z')", (now,))          # not tracked
        s.db.execute("INSERT INTO smart_trades(wallet, side, mint, ts, sig) VALUES('a','sell','M',?,'x')", (now - 60,))
        s.db.commit()
    assert tr.holding_counts(now) == {"M": 2}
