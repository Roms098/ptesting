"""The 12-coin breakout checker: judged once, on the first 100 closed trades."""
from app import breakout as bo
from tools import breakout_check as bc


def closed(n, r):
    return [("BTC", {"side": 1, "out_t": i, "r": r(i)}) for i in range(n)]


def test_it_waits_for_100_then_judges_only_the_first_100(monkeypatch):
    monkeypatch.setattr(bo, "random_mean", lambda *a: 0.0)
    assert bc.judge(closed(99, lambda i: 1.0), {}, 0) == "collecting: 99 of 100 closed trades"
    good = lambda i: 2.0 if i % 2 else -1.0  # noqa: E731
    assert bc.judge(closed(100, good), {}, 0).startswith("PASSED")
    assert bc.judge(closed(150, lambda i: good(i) if i < 100 else -50.0), {}, 0).startswith("PASSED")
    assert bc.judge(closed(100, lambda i: -good(i)), {}, 0).startswith("FAILED")


def test_beating_zero_is_not_enough_if_random_entries_did_better(monkeypatch):
    monkeypatch.setattr(bo, "random_mean", lambda *a: 9.0)
    assert bc.judge(closed(100, lambda i: 2.0 if i % 2 else -1.0), {}, 0).startswith("FAILED")


def test_the_desk_test_is_untouched():
    assert bo.COINS == ("BTC", "ETH", "SOL") and bo.NEED == 90 and bc.COINS[:3] == bo.COINS
