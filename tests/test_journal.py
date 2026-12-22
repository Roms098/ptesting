"""📓 Guide journal: one row per coin and rule, and what the price did after."""
import os
import tempfile

os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app.journal import Journal  # noqa: E402
from app.store import Store  # noqa: E402

T = 1_000_000.0


def make():
    s = Store(os.path.join(tempfile.mkdtemp(), "j.db"))
    return s, Journal(s)


def rules(j, now):
    j._views.clear()
    return {g["rule"]: g for g in (j.view(1, now) or {"rules": []})["rules"]}


def test_one_row_per_coin_and_rule_and_waits_end_with_a_decision():
    s, j = make()
    assert j.view(1, T) is None
    j._views.clear()
    for _ in range(3):
        j.note(1, "A", "AAA", "wait", 2, "Sell tax", "tax?", 1000, T)
    assert rules(j, T)["Missing: Sell tax"]["n"] == 1
    j.note(1, "A", "AAA", "skip", 3, "Top 10", "60%", 1000, T + 1)
    j.note(1, "A", "AAA", "buy", 5, "Bought", "ok", 1000, T + 2)
    assert set(rules(j, T + 2)) == {"Top 10", "Bought"}                 # skip then buy: both kept, the wait is gone
    assert Journal(s)._known == j._known                                # survives a restart


def test_outcome_is_whichever_level_came_first():
    _, j = make()
    for m in ("UP", "DOWN", "FLAT", "LOST", "RUG", "ODD"):
        j.note(1, m, m, "skip", 2, "Top wallet", "x", 1000, T)
    toks = {m: {"mc_usd": 1000} for m in ("UP", "DOWN", "FLAT", "RUG", "ODD")}
    toks["UP"]["mc_usd"], toks["DOWN"]["mc_usd"] = 1600, 750
    toks["ODD"].update(mc_usd=99999, suspect=True)                      # a price the desk does not trust decides nothing
    j.track(toks, T + 60, {"RUG"})
    toks["UP"]["mc_usd"], toks["DOWN"]["mc_usd"] = 100, 9000            # later moves do not change it
    j.track(toks, T + 6 * 3600 - 10)
    g = rules(j, T + 6 * 3600)["Top wallet"]
    assert (g["n"], g["up"], g["down"], g["open"]) == (6, 1, 2, 3)
    toks["FLAT"]["mc_usd"] = 5000                                       # after 6 h: too late to count
    j.track(toks, T + 6 * 3600 + 60)
    g = rules(j, T + 6 * 3600 + 60)["Top wallet"]
    assert (g["up"], g["down"], g["flat"], g["unknown"], g["open"]) == (1, 2, 1, 2, 0)


def test_old_rows_go_and_can_be_noted_again():
    _, j = make()
    j.note(1, "A", "A", "skip", 1, "Age", "old", None, T)
    j.track({}, T + 15 * 86400)
    assert not rules(j, T + 15 * 86400)
    j.note(1, "A", "A", "skip", 1, "Age", "old", None, T + 15 * 86400)
    assert rules(j, T + 15 * 86400)["Age"]["n"] == 1
