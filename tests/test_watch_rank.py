"""Blocked watchlist coins used to tie at the 50 cap; now they rank by real score and how many hard filters they fail."""
import time

from app.watchlife import HARD_FAIL_PTS, tradeability

NOW = time.time()
T = {"mc_usd": 40000, "created_ms": (NOW - 240) * 1000, "vol_m5": 5000}
CFG = {"min_score": 60}


def _c(score, fails, ok=False):
    return {"score": score, "fails": fails, "pass": ok, "checks": []}


def test_blocked_coins_rank_by_real_score():
    hi = tradeability(_c(82, ["dev holds too much"]), T, CFG, None, 0, NOW)
    lo = tradeability(_c(61, ["dev holds too much"]), T, CFG, None, 0, NOW)
    assert hi["score"] == lo["score"]                    # the gate still caps both (unchanged)
    assert hi["can_pass"] > lo["can_pass"]


def test_fewer_hard_fails_rank_higher():
    one = tradeability(_c(70, ["buy ratio low"]), T, CFG, None, 0, NOW)
    two = tradeability(_c(70, ["buy ratio low", "dev holds too much"]), T, CFG, None, 0, NOW)
    assert one["can_pass"] - two["can_pass"] == HARD_FAIL_PTS


def test_passing_coin_rank_unchanged():
    ok = tradeability(_c(75, [], ok=True), T, CFG, None, 0, NOW)
    assert ok["can_pass"] == 75 + 20


def test_ui_shows_real_score_and_hides_core_card():
    import os
    js = open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web", "agent.js")).read()
    assert '"/100 · blocked"' in js and "SHOW_CORE_CARD = false" in js


def test_watchlist_reason_shows_the_exact_numbers():
    from app.agent import fail_text
    assert fail_text({"fail_why": ["buy ratio 61% < 74%"], "fails": ["buy ratio low"]}) == "buy ratio 61% < 74%"
    assert fail_text({"fails": ["buy ratio low"]}) == "buy ratio low"
    assert fail_text({}) == "not passing yet"
