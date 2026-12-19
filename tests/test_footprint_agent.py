"""Order flow reaches the Lab agent: candidate fields, entry gate, exit."""
import os, sys
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app import labsim
from app.footprint import Book


def base(**kw):
    c = {"mint": "M", "symbol": "M", "price": 1.0, "mc": 30000, "liq": 15000, "holders": 100, "top10": 20, "dev_pct": None,
         "age_s": 1200, "vol_m5": 5000, "buys_m5": 40, "sells_m5": 15, "tx_m5": 55, "buy_ratio": 0.72, "chg_m5": 12,
         "rug": False, "dropped": False, "tags": [], "suspect": False}
    c.update(kw)
    return c


def test_candidate_carries_fp_fields_and_none_when_missing():
    tok = {"mint": "M", "price_usd": 0.0001, "mc_usd": 30000, "buys_m5": 40, "sells_m5": 15}
    c = labsim.make_candidate(tok, 1000.0, fp={"action": "buy", "delta": 450, "total": 900, "stacked_buy": True})
    assert c["fp_action"] == "buy" and c["fp_delta"] == 450 and c["fp_buy_stack"] is True
    c2 = labsim.make_candidate(tok, 1000.0)
    assert c2["fp_action"] is None and c2["fp_delta"] is None and c2["fp_sell_stack"] is False


def test_gate_off_by_default_changes_nothing():
    p = labsim.default_params("quality")
    a = labsim.entry_check("quality", p, base(fp_action="sell", fp_delta=-900))
    b = labsim.entry_check("quality", p, base())
    assert a == b


def test_gate_blocks_sell_caution_and_low_delta_but_passes_missing_data():
    p = dict(labsim.default_params("quality"), fp_gate=1, fp_delta_min=100)
    assert labsim.entry_check("quality", p, base(fp_action="sell", fp_delta=-5))[1] == "orderflow sell"
    assert labsim.entry_check("quality", p, base(fp_action="caution", fp_delta=500))[1] == "orderflow caution"
    assert labsim.entry_check("quality", p, base(fp_action="wait", fp_delta=50))[1] == "orderflow delta"
    assert labsim.entry_check("quality", p, base(fp_action="buy", fp_delta=500))[1] != "orderflow delta"
    ok_missing = labsim.entry_check("quality", p, base())            # no footprint yet -> not blocked by order flow
    assert not str(ok_missing[1]).startswith("orderflow")
    p["fp_buy_only"] = 1
    assert labsim.entry_check("quality", p, base(fp_action="wait", fp_delta=500))[1] == "orderflow no buy setup"


def test_exit_on_stacked_sell_only_when_enabled():
    p = dict(labsim.default_params("quality"))
    pos = {"entry_mark": 1.0, "entry_ts": 1000.0, "state": {}}
    c = base(fp_action="sell", fp_sell_stack=True)
    assert labsim.exit_actions("quality", p, pos, c, 1100.0) == []
    p["fp_exit"] = 1
    assert labsim.exit_actions("quality", p, pos, c, 1100.0) == [(1.0, "orderflow-sell")]
    assert labsim.exit_actions("quality", p, pos, c, 1010.0) == []     # held < 30s


def test_book_summary_feeds_agent():
    b = Book(60)
    rows = [(1.00, "buy", 200), (1.00, "sell", 100), (1.01, "buy", 50)]
    for i, (pr, s, u) in enumerate(rows):
        b.on_trade("M", {"ts": 1000 + i, "side": s, "usd": u, "price": pr})
    for i, pr in enumerate((1.02, 1.03, 1.04, 1.05)):
        b.on_trade("M", {"ts": 1060 + i * 2, "side": "sell", "usd": 20, "price": pr})
        b.on_trade("M", {"ts": 1061 + i * 2, "side": "buy", "usd": 200, "price": pr})
    s = b.summary("M")
    assert s["action"] == "buy" and s["stacked_buy"] and s["delta"] > 0
    assert b.summary("none") is None


def test_mutation_can_tune_fp_delta():
    import random
    p = dict(labsim.default_params("quality"), fp_gate=1, fp_delta_min=300)
    q, ch = labsim.mutate("quality", p, random.Random(1))
    assert q["fp_gate"] == 1
