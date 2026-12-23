"""Quality and Copy Trade left the desk for good (Dec 24): no buys, no tuning, on no list, but they sell what they hold. 🏁🛡 Arena #1 + rug, a
variant of Quality, stays and buys on. The 20-bot Orderflow arena is gone too, its old trades stay saved. No network."""
import time

from app import copyview, lablive, labreport, labsim
from tests.test_lablive import FakeFeed

NOW = time.time()


def lab(tmp_path, monkeypatch):
    monkeypatch.setattr(lablive, "seed_if_missing", lambda p: False)
    ll = lablive.LabLive(FakeFeed({}, {}), path=str(tmp_path / "l.db"))
    ll.open()
    return ll


def coin(now=NOW, **kw):
    return {**labsim.make_candidate({"mint": "aaa", "symbol": "AAA", "price_usd": 0.0001, "mc_usd": 30000, "liq_usd": 15000, "source": "live", "holders": 300,
                                     "top10": 20, "created_ms": (now - 1800) * 1000, "vol_m5": 20000, "buys_m5": 160, "sells_m5": 40, "chg_m5": 10}, now), **kw}


def bots(ll):
    e = ll.engine
    rug = next(v for v in e.v.values() if v.seeded)
    return e, e.champion("quality"), e.champion("copy"), rug


def test_only_arena_1_plus_rug_buys_on(tmp_path, monkeypatch):
    e, quality, copy, rug = bots(lab(tmp_path, monkeypatch))
    quality.params = dict(rug.params)                       # the same rules: only the removal keeps it from buying
    assert labsim.entry_check("quality", rug.params, coin())[0]
    e.tick(NOW, {"aaa": coin()})
    assert "aaa" in rug.positions and not quality.positions and not copy.positions


def test_a_removed_bot_still_sells_what_it_holds(tmp_path, monkeypatch):
    e, quality, _, rug = bots(lab(tmp_path, monkeypatch))
    e._buy(quality, coin(), NOW)
    e.tick(NOW + 60, {"aaa": coin(NOW + 60, price=0.00005, mc=15000)})
    assert not quality.positions and e.store.q("SELECT COUNT(*) n FROM trades WHERE pid=?", quality.pid)[0]["n"] == 1


def test_arena_1_plus_rug_is_never_judged_and_survives_a_restart(tmp_path, monkeypatch):
    ll = lab(tmp_path, monkeypatch)
    e, _, _, rug = bots(ll)
    for i in range(80):                                     # as a Quality challenger it would be thrown out for this
        e.store.x("INSERT INTO trades(pid,trader,role,mint,pnl,pnl_pct,hold_s,exit_ts,reason) VALUES(?,'quality','challenger',?,-0.001,-1,5,?,'sl')", rug.pid, f"m{i}", NOW)
    ll.conn.close()
    e, _, _, again = bots(lab(tmp_path, monkeypatch))
    e.tick(NOW, {"aaa": coin()})
    assert again.pid == rug.pid and again.role == "challenger" and "aaa" in again.positions


def test_arena_1_plus_rug_starts_even_when_quality_had_a_test_version(tmp_path):
    ll = lablive.LabLive(FakeFeed({}, {}), path=str(tmp_path / "l.db"))         # the Lab history that comes with the desk has one
    ll.open()
    assert sum(v.seeded for v in ll.engine.v.values()) == 1


def test_what_the_page_and_the_report_show(tmp_path, monkeypatch):
    ll = lab(tmp_path, monkeypatch)
    e, _, _, rug = bots(ll)
    v = ll.view()
    assert not {"quality", "copy"} & {t["trader"] for t in v["traders"]} and v["arena_rug"]["pid"] == rug.pid
    names = [b["name"] for b in labreport.build(ll.store, ll.arena)["bots"]]
    assert "Arena #1 + rug" in names and not {"Quality", "Copy Trade"} & set(names)
    assert copyview._state(e, "arenarug", "quality", rug, e.rugs, NOW) == (True, "")            # not "removed in the Lab"


def test_old_orderflow_arena_trades_are_kept(tmp_path, monkeypatch):
    import sqlite3
    c = sqlite3.connect(tmp_path / "l.db")
    c.executescript("CREATE TABLE ofa_trades(id INTEGER PRIMARY KEY, bot INTEGER, mint TEXT, exit_ts REAL, pnl REAL, pnl_pct REAL, hold_s REAL, reason TEXT); INSERT INTO ofa_trades(bot,pnl) VALUES(1,0.5);")
    c.close()
    ll = lab(tmp_path, monkeypatch)
    ll.step()
    assert ll.store.q("SELECT pnl FROM ofa_trades") == [{"pnl": 0.5}]


def test_the_page_can_still_stop_copying_a_removed_bot():
    js = open("web/lab.js", encoding="utf-8").read()
    gone = js[js.index("var GONE ="):js.index("function removedCard(")]
    assert 'quality: "Quality", copy: "Copy Trade" }' in gone and "labMirrorBtn(k)" in gone and "syncBtn(k)" in gone and "goneCard();" in js
