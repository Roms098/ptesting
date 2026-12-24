"""🪜 Runner 3, 🎣 Quick Dip, 📋 the Lab report and the replay tool. Paper, no network."""
import json
import time

import pytest

from app import copyview, labreport, labsim
from tests.test_lab_new_bots import NOW, acts, good
from tests.test_rug_guard import cand, mk
from tools import live_replay

BE = (labsim.BREAK_EVEN_X - 1) * 100


def test_runner3_sells_half_then_never_waits_below_break_even():
    assert acts("runner3", 19) == [] and acts("runner3", 21) == [(0.5, "half")] and acts("runner3", -16) == [(1.0, "sl")]
    half = {"half": True}
    assert acts("runner3", BE + 1, state=half) == [] and acts("runner3", BE - 0.1, state=half) == [(1.0, "trail")]
    assert acts("runner3", 59, state={**half, "peak": 0.0002}) == [(1.0, "trail")] and acts("runner3", 61, state={**half, "peak": 0.0002}) == []
    assert acts("runner3", 1, 61) == [(1.0, "flat")] and acts("runner3", 30, 361, state=half) == [(1.0, "time")]


def test_runner3_trade_that_reached_20_percent_ends_as_a_win_and_follows_runner():
    e = labsim.Engine(mk())
    e._set_params(e.champion("runner"), {**e.champion("runner").params, "liq_min": 30000})
    for i, x in enumerate((1, 1.21, 1.1, 1.05)):
        e.tick(NOW + 6 * i, {"aaa": good("runner3", price=0.0001 * x, mc=100000 * x)})
    t = e.store.q("SELECT * FROM trades WHERE trader='runner3'")
    assert len(t) == 1 and t[0]["reason"] == "trail" and t[0]["pnl"] > 0
    assert e.champion("runner3").params["liq_min"] == 30000 and e.champion("runner3").balance == pytest.approx(1 + t[0]["pnl"])
    assert [x["kind"] for x in e.events if x["trader"] == "runner3"] == ["buy", "part", "sell"]      # Copy buys sells the same half


def ticks(e, prices, step=6):
    for i, x in enumerate(prices):
        e.tick(NOW + step * i, {"aaa": good("quickdip", price=0.0001 * x, mc=100000 * x)})
    return "aaa" in e.champion("quickdip").positions


def test_quick_dip_needs_two_minutes_a_dip_and_a_turn_up():
    flat = [1.2] * 21
    assert ticks(labsim.Engine(mk()), flat + [1.0, 1.02])                      # 15% under the high, 2% up again
    assert not ticks(labsim.Engine(mk()), [1.2] * 5 + [1.0, 1.02])             # watched too short
    assert not ticks(labsim.Engine(mk()), flat + [1.0, 1.0])                   # not turning up
    assert not ticks(labsim.Engine(mk()), flat + [1.14, 1.16])                 # only 3% under
    assert not ticks(labsim.Engine(mk()), flat + [0.8, 0.82])                  # 32% under
    p = labsim.default_params("quickdip")
    assert labsim.entry_check("quickdip", p, good("quickdip", rug_level="rug"))[1] == "rug badge"
    assert copyview.nearly("quickdip", p, good("quickdip", path=None)) is None


def test_the_verdict_counts_coins_and_needs_more_than_luck():
    j = labreport.judge
    good_ = [(f"c{i}", 20 if i % 3 else -5) for i in range(60)]
    assert j(good_)["result"] == "proven" and j(good_[:40])["result"] == "not proven"
    assert j([("one", 20)] * 500)["result"] == "not proven" and j([("one", 20)] * 500)["coins"] == 1
    assert j([(f"c{i}", -9 + i % 5) for i in range(30)])["result"] == "losing"
    moon = [(f"c{i}", -3 + i % 5) for i in range(59)] + [("moon", 9000)]
    assert j(moon)["avg"] > 100 and j(moon)["result"] == "not proven"
    r = j([("a", 20), ("b", 20), ("c", -60)])
    assert r["win"] == 67 and r["need"] == 75                                 # wins two of three and still loses
    assert j([])["result"] == "no trades"


def test_the_report_covers_every_bot_and_its_text_can_be_pasted():
    e = labsim.Engine(mk())
    pid = e.champion("scalper").pid
    for i in range(36):
        e.store.x("INSERT INTO trades(pid,trader,mint,pnl,pnl_pct,hold_s,exit_ts,reason,meta) VALUES(?,?,?,?,?,?,?,?,?)", pid, "scalper", f"m{i}", -0.02,
                  -20 - i % 3, 5, NOW, "sl", json.dumps({"liq": 1000 * (i + 1), "mc": 50000, "buy_ratio": 0.6}))
    r = labreport.build(e.store, now=NOW)
    assert len(r["bots"]) == len(labsim.ORDER) - len(labsim.RETIRED) and r["count"]["losing"] == 1
    s = next(b for b in r["bots"] if b["name"] == "Scalper")
    assert s["result"] == "losing" and s["stop_set"] == 15 and s["stop_got"] == -21
    assert {t["name"] for t in r["thirds"]} == {"liquidity", "market cap", "buyers %", "liquidity / market cap"}
    assert "Scalper | 36/36" in r["text"] and "liquidity: 1000..12K" in r["text"] and "Runner 3" not in r["text"]


def test_replay_runs_the_real_bots_on_a_recording(tmp_path):
    f = tmp_path / "r.jsonl"
    path = [1.2] * 21 + [1.0, 1.02, 1.05, 1.2, 1.4]
    with open(f, "w") as out:
        for i, x in enumerate(path):
            out.write(json.dumps([NOW + 6 * i, "aaa", "AAA", "pumpswap", (NOW - 9e4) * 1000, 1e-4 * x, 1e5 * x, 40000, 60, 20, 9000, -12, 900, 90000, 5]) + "\n")
        out.write('[17, "cut')
    t = live_replay.replay([str(f)]).q("SELECT * FROM trades WHERE trader='quickdip'")
    assert len(t) == 1 and t[0]["reason"] == "tp" and t[0]["pnl"] > 0
    assert "Quick Dip | 1/1 | 100" in live_replay.run([str(f)])


def test_a_restart_right_after_the_half_sale_remembers_it():
    e = labsim.Engine(mk())
    e.tick(NOW, {"aaa": good("runner3")})
    e.tick(NOW + 6, {"aaa": good("runner3", price=0.000121, mc=121000)})
    again = labsim.Engine(e.store).champion("runner3")
    assert again.positions["aaa"]["state"].get("half") is True


def test_quick_dip_never_buys_on_a_price_from_before_a_hole():
    h = [(NOW - 900 + 6 * i, 1.2) for i in range(50)] + [(NOW - 500, 1.0)]        # then gone from every list for 8 minutes
    assert labsim.quick_dip({"price": 1.02, "path": (NOW, h + [(NOW, 1.02)])}) is None
    full = [(NOW - 300 + 6 * i, 1.2) for i in range(45)] + [(NOW - 24, 1.0)]
    assert labsim.quick_dip({"price": 1.02, "path": (NOW, full + [(NOW, 1.02)])}) == pytest.approx((-15, 2))


def test_the_page_can_read_a_coin_while_the_lab_thread_changes_its_history():
    e = labsim.Engine(mk())
    c = good("quickdip")
    e.tick(NOW, {"aaa": c})
    assert c["path"][1] is not e.hist["aaa"]


def test_the_verdict_is_about_the_settings_in_use():
    e = labsim.Engine(mk())
    now_, old = e.champion("scalper").pid, 999
    for i in range(60):
        e.store.x("INSERT INTO trades(pid,trader,mint,pnl,pnl_pct,hold_s,exit_ts,reason) VALUES(?,?,?,?,?,?,?,?)", old, "scalper", f"m{i}", -0.02, -20 - i % 3, 5, NOW, "sl")
    e.store.x("INSERT INTO trades(pid,trader,mint,pnl,pnl_pct,hold_s,exit_ts,reason) VALUES(?,?,?,?,?,?,?,?)", now_, "scalper", "new", 0.02, 20, 5, NOW, "tp")
    s = next(b for b in labreport.build(e.store, now=NOW)["bots"] if b["name"] == "Scalper")
    assert (s["trades"], s["result"], s["stop_got"]) == (1, "not proven", None) and s["all_coins"] == 61 and s["all_avg"] < -19


@pytest.mark.parametrize("t", labsim.FOLLOW)
def test_a_test_bot_out_of_play_sol_gets_more_and_keeps_its_settings(t):
    e = labsim.Engine(mk())
    b = e.champion(t)
    pid, p = b.pid, dict(b.params)
    e._set(b, balance=0.45)
    e.tick(NOW, {})
    b = e.champion(t)
    assert (b.pid, b.params, b.balance) == (pid, p, 1.0)


def test_replay_leaves_the_lab_limits_alone(tmp_path):
    (tmp_path / "r").write_text("")
    live_replay.replay([str(tmp_path / "r")])
    assert (labsim.MAX_OPEN, labsim.LAB_OPEN) == (4, 8)


def test_copy_report_is_above_the_long_ranking():
    page = open("web/lab.js", encoding="utf-8").read()
    draw = page[page.index("  function render() {"):]
    assert page.count('data-labreport="copy"') == 1 and draw.index('data-labreport="copy"') < draw.index("overviewCard(")


def test_ranking_always_lists_the_pinned_bot():
    """Copy buys for bot #11 sits in its Ranking row, so the row must stay when the bot is not in the top 3."""
    page = open("web/lab.js", encoding="utf-8").read()
    pick = page[page.index("var top = arena &&"):].split("\n")[0]
    assert "i < 3 ||" in pick and "arena.pinned" in pick
