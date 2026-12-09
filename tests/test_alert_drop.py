"""Auto-drop of dying alerts: chart-aware (recovery signs keep a coin), counts as a miss in hit rate, hidden from the feed by default."""
import os, tempfile, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app.store import Store
from app.alerts import AlertTracker

NOW = 1_800_000_000.0


class Eng:
    def __init__(self, held=()): self.lines, self.held = [], set(held)
    def running_users(self): return [1]
    def log(self, uid, kind, msg): self.lines.append((kind, msg))


class Feed:
    def __init__(self): self.tokens = {}


def mk(held=()):
    st = Store(os.path.join(tempfile.mkdtemp(), "t.db"))
    eng = Eng()
    tr = AlertTracker(st, Feed(), eng)
    tr.feed.tokens["A"] = {"source": "live", "symbol": "AAA", "mc_usd": 3000, "price_usd": 1e-6}
    assert tr.record("A", "early", mc=3000, price=1e-6, now=NOW)
    return st, eng, tr


def check(tr, mc, at, q=None):
    rows = tr.due(NOW + at + 10_000)  # always due
    r = [x for x in rows if x["mint"] == "A"]
    r = r or [dict(x) for x in tr.store.db.execute("SELECT * FROM alerts")]
    quotes = {"A": {"mc": mc, "price": mc / 3e9, "liq": 9000, **(q or {})}}
    tr.apply(r, quotes, NOW + at)
    return dict(tr.store.db.execute("SELECT * FROM alerts").fetchone())


def test_dead_coin_dropped_after_two_checks_and_counts_as_miss():
    st, eng, tr = mk()
    row = check(tr, 1400, 400, {"buys": 2, "sells": 9, "vol_m5": 50, "vol_h1": 4000})   # <= 50% of $3K, sellers only
    assert not row["dropped"] and row["status"] == "tracking" and row["drop_strikes"] == 1   # first strike, not dropped yet
    row = check(tr, 1100, 460, {"buys": 1, "sells": 8, "vol_m5": 40, "vol_h1": 4000})
    assert row["dropped"] == 1 and row["status"] == "dropped" and "dead" in row["drop_reason"]
    assert tr.due(NOW + 99999) == [] or all(r["mint"] != "A" for r in tr.due(NOW + 500))    # no more polling
    tr.log_drops()
    assert any("dropped" in m and "$3K → $1K" in m for _, m in eng.lines), eng.lines
    # hidden by default, shown with the toggle, still counted in the stats as a miss
    f = tr.feed_view(now=NOW + 500)
    assert f["rows"] == [] and f["hidden_dropped"] == 1
    f2 = tr.feed_view(now=NOW + 500, show_dropped=True)
    assert f2["rows"][0]["state"] == "dropped"
    s = tr.stats(NOW + 500)["sources"]["early"]["24h"]
    assert s["n"] == 1 and s["x2"] == 0.0 and s["x1.5"] == 0.0                              # a miss, no cheating
    assert tr.stats(NOW + 500)["recent"][0]["state"] == "dropped"


def test_recovering_coin_is_kept_and_flagged():
    st, eng, tr = mk()
    rec = {"buys": 30, "sells": 10, "vol_m5": 2500, "vol_h1": 6000}                            # buys 75%, volume rising
    for i, mc in enumerate((1400, 1300, 1250)):
        row = check(tr, mc, 400 + 60 * i, rec)
    assert not row["dropped"] and row["recovering"] == 1 and row["status"] == "tracking"
    f = tr.feed_view(now=NOW + 700)
    assert f["rows"][0]["state"] == "recovering"
    # a later check without signs starts the strikes; recovered above the dead zone clears the flag
    row = check(tr, 2900, 800, rec)
    assert row["recovering"] == 0 and row["drop_strikes"] == 0


def test_stale_rule_needs_30_minutes_without_new_high():
    st, eng, tr = mk()
    dead = {"buys": 1, "sells": 9, "vol_m5": 10, "vol_h1": 3000}
    assert not check(tr, 1750, 600, dead)["drop_strikes"]            # 58% but only 10 min old: not in the dead zone
    row = check(tr, 1750, 40 * 60, dead)                              # 40 min, no new high, <= 60%
    assert row["drop_strikes"] == 1
    row = check(tr, 1750, 41 * 60, dead)
    assert row["dropped"] == 1


def test_rug_drops_immediately_and_agent_holding_is_logged():
    st, eng, tr = mk()
    st.user(1)
    st.db.execute("INSERT INTO positions(user_id, mint, symbol, tokens, cost_sol, source, opened_at) VALUES(1,'A','AAA',1000,0.1,'agent',?)", (NOW,)); st.db.commit()
    row = check(tr, 200, 300, {"liq": 10})
    assert row["dropped"] == 1 and row["status"] == "rug" and row["drop_reason"] == "rug"
    tr.log_drops()
    assert any("Still holding AAA" in m for _, m in eng.lines), eng.lines
    assert tr.stats(NOW + 400)["sources"]["early"]["24h"]["rugged_pct"] == 100.0


def test_thresholds_are_configurable():
    st, eng, tr = mk()
    tr.drop_cfg.update(ratio=0.3, stale_ratio=0.3)
    assert not check(tr, 1400, 400, {"buys": 1, "sells": 9})["drop_strikes"]      # 47% is fine at a 30% line
    tr.drop_cfg.update(ratio=0.5, strikes=1)
    assert check(tr, 1400, 460, {"buys": 1, "sells": 9})["dropped"] == 1
