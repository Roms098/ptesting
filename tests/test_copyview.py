"""🪞 Copy Lab card: what the copied bots hold and might buy next. Display only, no network."""
import random
import time
import types

from app import copyview, labarena, labsim
from tests.test_copy_lab_preset import MINT, SLOT, bot_buys, desk, tick
from tests.test_rug_guard import cand, mk

NOW = time.time()
P = labsim.default_params("scalper")


def shown(a, cands, seats=(1,), mine=(), tokens=None):
    return copyview.view(list(seats), [], a, None, cands, tokens or {}, set(mine), NOW, str)


def test_one_missing_rule_is_near_and_two_are_not():
    assert copyview.nearly("scalper", P, cand("a")) == ("", 0.0)
    why, gap = copyview.nearly("scalper", P, cand("a", vol_m5=P["vol_m5_min"] * 0.8))
    assert "5m volume" in why and "needs" in why and 0.15 < gap < 0.25
    assert copyview.nearly("scalper", P, cand("a", vol_m5=P["vol_m5_min"] * 0.8, buy_ratio=P["buy_ratio_min"] - 0.02)) is None
    assert copyview.nearly("scalper", P, cand("a", vol_m5=P["vol_m5_min"] * 0.1)) is None        # far away
    assert copyview.nearly("scalper", P, cand("a", age_s=P["age_max_m"] * 60 + 60)) is None       # too old never comes right
    assert copyview.nearly("scalper", P, cand("a", buy_ratio=None)) is None                       # not known is not nearly
    for bad in ({"rug": True}, {"dropped": True}, {"dev_pct": 40}):
        assert copyview.nearly("scalper", P, cand("a", **bad)) is None


def test_signals_a_bot_waits_for():
    p = labsim.default_params("momentum")
    c = cand("a", vol_m5=50000, buys_m5=400, buy_ratio=0.9, ret60=50, mc=(p["mc_min"] + p["mc_max"]) / 2)
    assert copyview.nearly("momentum", p, c)[0] == "waiting for a new alert"
    p = dict(labsim.default_params("copy"))
    c = cand("a", mc=(p["mc_min"] + p["mc_max"]) / 2, liq=1e6)
    assert "smart wallet" in copyview.nearly("copy", p, c)[0]


def test_ready_always_agrees_with_the_bots_own_check_for_every_bot():
    rnd, hits = random.Random(4), 0
    for _ in range(200 * len(labsim.ORDER)):
        t = rnd.choice(labsim.ORDER)
        kind = rnd.choice([[], ["early"], ["heaters"]])
        c = cand("a", mc=rnd.choice([3e3, 3e4, 9e4, 5e5]), liq=rnd.choice([None, 5e3, 3e4]), age_s=rnd.choice([None, 60, 600, 9e3, 9e4]),
                 vol_m5=rnd.choice([None, 100, 5e3, 9e4]), tx_m5=rnd.choice([None, 5, 300]), buys_m5=rnd.choice([None, 5, 200]),
                 buy_ratio=rnd.choice([None, 0.4, 0.55, 0.8]), chg_m5=rnd.choice([None, -9, 3, 40]), ret60=rnd.choice([None, -2, 9]),
                 holders=rnd.choice([None, 10, 900]), top10=rnd.choice([None, 10, 60]), vol_h1=rnd.choice([None, 10, 1e6]),
                 tx_h1=rnd.choice([None, 1, 5000]), chg_h1=rnd.choice([None, -50, 20]), alert_kinds=kind,
                 alert_age_s=rnd.choice([None, 5, 9e3]), alert_mult=rnd.choice([None, 1, 50]))
        p = labsim.default_params(t)
        got, ok = copyview.nearly(t, p, c), labsim.entry_check(t, p, c)[0]
        assert (got == ("", 0.0)) is ok
        hits += got is not None and not ok
    assert hits > 50


def test_card_lists_coins_without_changing_the_lab():
    a = labarena.Arena(mk())
    b = a.bots[1]
    b.params.update(P)
    b.losers.add("lost")
    b.last_exit["sold"] = (NOW - 5, "tp", 0.1)
    a.rugs.ban["banned"] = NOW
    a.rugs.creator_of = lambda m: 1 / 0                         # the card must not run the dev check, that one adds bans
    c = {m: cand(m) for m in ("good", "lost", "sold", "banned", "own")}
    c["near"] = cand("near", vol_m5=P["vol_m5_min"] * 0.8)
    before = dict(a.rugs.ban)
    v = shown(a, c, mine=["own"], tokens={"good": {"mint": "good", "image": "x.png", "dex": "raydium"}})
    assert [(x["mint"], x["ready"]) for x in v["next"]] == [("good", True), ("near", False)]
    assert v["next"][0]["image"] == "x.png" and v["next"][0]["rug"]["partial"] is True      # nothing checked yet: never "clean"
    assert v["next"][1]["rug"] is None and v["next"][0]["dex"] == "raydium"
    assert a.rugs.ban == before and not a.rugs._dev_seen
    a.tick(NOW, {"good": cand("good")})
    v = shown(a, {"near": c["near"]}, mine=["good"])
    assert [(h["mint"], h["mine"]) for h in v["holds"]] == [("good", True)] and v["bots"][0]["open"] == 1
    b.balance = 0.0
    assert shown(a, c)["bots"][0]["can_buy"] is False
    b.balance = 1.0
    b.positions.update({str(i): {"symbol": "X"} for i in range(labsim.MAX_OPEN)})
    assert shown(a, c)["bots"][0]["why"] == "full"


def test_lab_traders_and_missing_lab():
    e = labsim.Engine(mk())
    v = copyview.view([], ["scalper", "of1h"], None, e, {"a": cand("a")}, {}, set(), NOW, lambda n: "L " + n)
    assert [b["name"] for b in v["bots"]] == ["L scalper", "L of1h"]
    v = copyview.view([1], ["scalper"], None, None, {}, {}, set(), NOW, str)
    assert v["bots"] == [] and v["lab_on"] is False


def test_agent_page_has_the_card_only_in_copy_lab(monkeypatch):
    st, f, eng, arena = desk()
    arena.TRADER, arena.rugs = "scalper", labsim.RugBook()
    arena.bots[SLOT] = types.SimpleNamespace(positions={}, params=P, balance=1.0, losers=set(), last_exit={})
    eng.lab_cands = lambda: {"zzz": cand("zzz")}
    bot_buys(arena)
    arena.bots[SLOT].positions[MINT].update(symbol="AAA", entry_ts=NOW)
    tick(eng)
    v = eng.view(1)
    assert v["candidates"] == [] and v["copylab"]["holds"][0]["mine"] and v["copylab"]["next"][0]["mint"] == "zzz"
    monkeypatch.setattr(copyview, "view", lambda *a: 1 / 0)
    assert eng.view(1)["copylab"] is None                       # a broken card never breaks the page
    eng.save_cfg(1, {"preset": "orderflow"})
    assert eng.view(1)["copylab"] is None
