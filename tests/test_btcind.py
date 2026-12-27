"""₿ BTC tab: the three extra indicators and the longer coin list. No network."""
import pytest

from app import btcai as A
from app import btcdesk as B
from app import btcind as I
from tests.test_btcdesk import candles, four_hours


@pytest.mark.parametrize("name", I.RUN)
def test_signals_never_change_when_later_candles_arrive(name):
    bars, h4 = candles(), four_hours()
    full, part = (B.analyse(b, h4, 900, 9e12)["ind"][name] for b in (bars, bars[:500]))
    assert len(part["trades"]) > 2
    for k in ("stop", "bull", "mark", "up", "dn", "way", "quality"):
        if k in full:
            assert full[k][:300] == part[k], k
    for k in full["lines"]:
        assert full["lines"][k][:300] == part["lines"][k]
    early = [t for t in full["trades"] if t["i"] < 300]
    assert [(t["i"], t["side"], t["entry"], t["score"]) for t in early] == [(t["i"], t["side"], t["entry"], t["score"]) for t in part["trades"]]


@pytest.mark.parametrize("name", I.RUN)
def test_a_candle_that_is_still_forming_gives_no_signal(name):
    bars, h4 = candles(), four_hours()
    t = next(t for t in B.analyse(bars, h4, 900, 9e12)["ind"][name]["trades"] if t["i"] > 20)
    cut = bars[:200 + t["i"] + 1]
    forming = B.analyse(cut, h4, 900, cut[-1][0] + 10)["ind"][name]["trades"]
    assert t["i"] not in [x["i"] for x in forming]


def test_the_result_of_a_trade_counts_costs_on_both_sides():
    t = I.new_trade(0, "S", 100.0, 2.0, 80)
    I.close_trade(t, 1, 98.0)
    assert t["stop"] == 102 and t["gross"] == 1 and t["r"] == pytest.approx((2 - 198 * I.COST) / 2)


def test_a_cheap_coin_keeps_its_decimals():
    bars = [[b[0], *(v / 1_000_000 for v in b[1:5]), b[5]] for b in candles()]      # about $0.05, like DOGE
    d = B.analyse(bars, four_hours(), 900, 9e12)
    assert d["trades"] and all(0 < abs(t["entry"] - t["stop"]) < 0.01 for t in d["trades"])
    assert len(set(d["e20"])) > 100 and min(d["atr"]) > 0
    p = A.plan(d, 300, "L")
    assert p["stop"] < p["entry"] < p["t2"]
    assert [B.digits(x) for x in (50_000, 60, 1.6, 0.048)] == [2, 2, 4, 6]


def test_every_coin_has_a_name_for_the_news_and_a_past_and_only_three_cost_money_by_themselves():
    assert set(B.NAMES) == set(B.COINS) == set(A.PAST) and A.AUTO == ("BTC", "ETH", "SOL")
    assert not B.NAMES["BTC"].search("Bitcoin Cash jumps") and B.NAMES["BCH"].search("Bitcoin Cash jumps")
    assert not B.NAMES["NEAR"].search("Bitcoin near $50K") and not B.NAMES["LINK"].search("a link to")
    for name in I.RUN:
        assert set(I.PAST[name]) == set(B.TFS.values())
