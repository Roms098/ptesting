"""🚀 Runner score, snapshot at alert time, daily refit, 🔭 Ultra early tier, feed/coin exposure. No network."""
import asyncio, json, os, tempfile
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app import runner as rn
from app.store import Store
from app.alerts import AlertTracker

NOW = 1_800_000_000.0


class Feed:
    def __init__(self): self.tokens, self.pairs = {}, []
    async def ds_tokens(self, mints): return self.pairs


def tok(**kw):
    """A QC-style token: tiny market cap, 10 minutes old, heavy buy flow."""
    t = {"source": "live", "symbol": "QC", "created_ms": (NOW - 10 * 60) * 1000, "mc_usd": 3000, "price_usd": 3e-6, "liq_usd": 1700,
         "buys_m5": 59, "sells_m5": 33, "vol_m5": 1500, "chg_m5": 40}
    t.update(kw)
    return t


def mk():
    st = Store(os.path.join(tempfile.mkdtemp(), "t.db"))
    return st, AlertTracker(st, Feed())


def row(st, **kw):
    return dict(st.db.execute("SELECT * FROM alerts WHERE mint=?", (kw.get("mint", "A"),)).fetchone())


def test_score_matches_the_runner_fingerprint():
    qc = rn.score(rn.snapshot(tok(), NOW), None)
    assert qc["score"] >= 60 and "trades/5m" in qc["why"] and "room to run" in qc["why"]
    full = rn.score(rn.snapshot(tok(buyers_m5=30, dev_pct=3, top10=28, holders=60, smart_n=2), NOW))
    assert full["score"] >= rn.TAG_MIN and full["tag"] and full["known"] == 1.0                    # 🚀 Runner-like
    junk = rn.score(rn.snapshot(tok(mc_usd=45000, buys_m5=12, sells_m5=11, vol_m5=300, chg_m5=1, liq_usd=40000,
                                    created_ms=(NOW - 3600) * 1000), NOW))
    assert junk["score"] < 40 and not junk["tag"]
    assert qc["score"] > junk["score"] + 20
    # unknown fields are neutral and called out
    assert "partial data" in rn.score({"mc": 3000, "tx_m5": 92, "buy_pct": 64})["why"]
    # bad dev / crowded top10 pull the score down
    assert rn.score(rn.snapshot(tok(dev_pct=60, top10=80), NOW))["score"] < qc["score"]


def test_feature_snapshot_is_stored_at_alert_time():
    st, tr = mk()
    tr.feed.tokens["A"] = tok(buyers_m5=21, holders=44, top10=31, dev_pct=2.5, smart_n=1)
    assert tr.record("A", "heaters", now=NOW)
    r = row(st)
    f = json.loads(r["feat"])
    for k in ("mc", "age_min", "vol_m5", "tx_m5", "buy_pct", "buyers_m5", "holders", "top10", "dev_pct", "liq", "smart_n", "chg_m5", "source"):
        assert k in f, k
    assert f["tx_m5"] == 92 and f["buy_pct"] == 64.1 and f["age_min"] == 10.0 and f["buyers_m5"] == 21 and f["smart_n"] == 1
    assert r["runner_score"] is not None and r["runner_why"] and r["tier"] is None


def test_fit_learns_from_runners_and_stays_near_priors_when_small():
    st, tr = mk()
    t = NOW - 5 * 3600
    def add(mint, sym, mc, buys, sells, liq, peak, ts=t):
        st.db.execute("INSERT INTO alerts(mint,symbol,source,alert_ts,alert_mc,alert_liq,peak_mc,last_mc,status,alert_buys,alert_sells) "
                      "VALUES(?,?,?,?,?,?,?,?,'tracking',?,?)", (mint, sym, "early", ts, mc, liq, peak, peak, buys, sells))
    add("R1", "RUN", 2900, 59, 33, 1700, 2900 * 30)
    for i in range(10):
        add(f"D{i}", f"D{i}", 14000, 20, 10, 9000, 14000 * 1.1)
    st.db.commit()
    m = tr.refit(NOW, force=True)
    assert m["n_runners"] == 1 and m["n_duds"] == 10 and m["runners"][0]["symbol"] == "RUN" and m["runners"][0]["mult"] == 30.0
    assert 0 < m["shrink"] < 0.2                                                                # one runner: stay close to the priors
    assert all(0.25 * rn.PRIOR[k] <= v <= 3 * rn.PRIOR[k] for k, v in m["weights"].items())
    assert m["weights"]["tx"] > rn.PRIOR["tx"] and m["weights"]["room"] > rn.PRIOR["room"]       # runner had more trades, lower MC
    top = {s["key"] for s in m["separators"][:3]}
    assert {"tx", "room"} <= top
    # persisted, and old rows were scored from their legacy columns
    tr2 = AlertTracker(st, Feed())
    assert tr2.model["fit_ts"] == int(NOW) and tr2.weights() == m["weights"]
    r = row(st, mint="R1")
    assert r["runner_score"] is not None and json.loads(r["feat"])["legacy"]
    # daily: no refit inside 24h, refit after
    assert tr.refit(NOW + 3600)["fit_ts"] == int(NOW)
    assert tr.refit(NOW + 25 * 3600)["fit_ts"] == int(NOW + 25 * 3600)


def test_more_runners_move_weights_further():
    def build(n_run):
        st, tr = mk()
        for i in range(n_run):
            st.db.execute("INSERT INTO alerts(mint,symbol,source,alert_ts,alert_mc,peak_mc,status,alert_buys,alert_sells,alert_liq) VALUES(?,?,?,?,?,?,?,?,?,?)",
                          (f"R{i}", "R", "early", NOW - 5 * 3600, 3000, 30000, "tracking", 70, 30, 2000))
        for i in range(20):
            st.db.execute("INSERT INTO alerts(mint,symbol,source,alert_ts,alert_mc,peak_mc,status,alert_buys,alert_sells,alert_liq) VALUES(?,?,?,?,?,?,?,?,?,?)",
                          (f"D{i}", "D", "early", NOW - 5 * 3600, 20000, 21000, "tracking", 15, 15, 9000))
        st.db.commit()
        return tr.refit(NOW, force=True)
    a, b = build(1), build(10)
    assert b["shrink"] > a["shrink"] and b["weights"]["room"] > a["weights"]["room"]


def test_ultra_early_tier_gates():
    def u(**kw): return rn.ultra_early(tok(**kw), NOW)
    assert u() and u()["tier"] == "ultra"                                       # QC-style at $3K: the $8K floor would have missed it
    assert u(mc_usd=2400) is None and u(mc_usd=8000) is None                    # $2.5K..$8K only
    assert u(mint_auth=True) is None and u(freeze_auth=True) is None and u(rug_ok=False) is None   # no rug
    assert u(dev_pct=35) is None and u(dev_pct=10)                              # dev <= 20%
    assert u(chg_m5=-2) is None                                                 # buys rising: price up
    assert u(buys_m5=30, sells_m5=30) is None                                   # buy share
    assert u(buyers_m5=4) is None and u(buyers_m5=25)                           # unique buyers when known
    assert u(top10=75) is None and u(liq_usd=500) is None
    assert u(buys_m5=12, sells_m5=3) is None and u(vol_m5=200) is None
    assert u(created_ms=(NOW - 3600) * 1000) is None                            # too old
    os.environ["ULTRA_EARLY_MIN_SCORE"] = "95"
    try:
        assert u() is None                                                      # threshold configurable via env
    finally:
        del os.environ["ULTRA_EARLY_MIN_SCORE"]
    os.environ["ULTRA_EARLY_MIN_MC"] = "3500"
    try:
        assert u() is None
    finally:
        del os.environ["ULTRA_EARLY_MIN_MC"]


def test_ultra_alert_recorded_and_goes_through_auto_drop():
    st, tr = mk()
    tr.feed.tokens["A"] = tok()
    tr.feed.tokens["B"] = tok(mc_usd=3000, buys_m5=9, sells_m5=0, vol_m5=300)   # junk, no ultra
    assert tr.scan_signals(NOW) == 1
    r = row(st)
    assert r["source"] == "early" and r["tier"] == "ultra" and r["runner_score"] >= 60 and r["heat_score"] == r["runner_score"]
    assert json.loads(r["feat"])["tier"] == "ultra"
    # dead after two checks without recovery -> dropped like any other alert
    for at in (400, 460):
        rows = [dict(x) for x in st.db.execute("SELECT * FROM alerts")]
        tr.apply(rows, {"A": {"mc": 1300, "price": 1.3e-6, "liq": 900, "buys": 1, "sells": 9, "vol_m5": 40, "vol_h1": 4000}}, NOW + at)
    r = row(st)
    assert r["dropped"] == 1 and "dead" in r["drop_reason"]
    v = tr.feed_view(now=NOW + 500, show_dropped=True)["rows"][0]
    assert v["tier"] == "ultra" and v["state"] == "dropped"


def test_feed_exposes_runner_score_sort_and_filter():
    st, tr = mk()
    tr.feed.tokens["A"] = tok(buyers_m5=30, dev_pct=3, top10=28, holders=60, smart_n=2)
    tr.feed.tokens["B"] = tok(mc_usd=22000, buys_m5=40, sells_m5=25, vol_m5=2500, chg_m5=3, liq_usd=20000, price_usd=2.2e-5)
    tr.feed.tokens["C"] = tok(mc_usd=15000, buys_m5=30, sells_m5=14, chg_m5=9, liq_usd=15000, price_usd=1.5e-5)
    for i, m in enumerate("ABC"):
        assert tr.record(m, "heaters", now=NOW + i)
    f = tr.feed_view(sort="runner", now=NOW + 10)
    scores = [r["runner_score"] for r in f["rows"]]
    assert f["rows"][0]["mint"] == "A" and scores == sorted(scores, reverse=True) and None not in scores
    assert f["rows"][0]["runner_tag"] and f["rows"][0]["runner_why"] and not f["rows"][-1]["runner_tag"]
    only = tr.feed_view(min_runner=rn.TAG_MIN, now=NOW + 10)["rows"]
    assert [r["mint"] for r in only] == ["A"]
    assert tr.stats(NOW + 10)["recent"][0]["runner_score"] is not None
    assert all("runner_score" in r for r in tr.fresh(["heaters"], 0, 3600, NOW + 20))      # for the filter lab


def test_coin_page_runner_score_and_report():
    st, tr = mk()
    tr.feed.tokens["A"] = tok(buyers_m5=30, dev_pct=3, top10=28, holders=60, smart_n=2)
    tr.record("A", "early", now=NOW)
    c = tr.coin_runner("A", NOW + 5)
    assert c["at_alert"] and c["tag"] and c["why"] and c["score"] >= rn.TAG_MIN
    tr.feed.tokens["Z"] = tok()                                                             # never alerted: live score
    z = tr.coin_runner("Z", NOW)
    assert z and not z["at_alert"] and z["score"] is not None
    assert tr.coin_runner("nope", NOW) is None
    rep = tr.runner_report(NOW + 5)
    assert rep["top"][0]["mint"] == "A" and rep["ultra"]["min_mc"] == 2500 and rep["tag_min"] == rn.TAG_MIN


def test_runner_score_via_step_refits_once_a_day():
    st, tr = mk()
    tr.feed.tokens["A"] = tok()
    tr.feed.pairs = []
    asyncio.run(tr.step(NOW))
    assert tr.model and tr.model["fit_ts"] == int(NOW)
    asyncio.run(tr.step(NOW + 60))
    assert tr.model["fit_ts"] == int(NOW)
