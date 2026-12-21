"""Lab tab v2: ranking list, compact cards. Display only: every existing control must still be there."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
JS = (ROOT / "web" / "lab.js").read_text()


def test_ranking_lists_shown_bots_and_jumps_to_their_card():
    assert "function overviewCard(" in JS and "h += overviewCard(" in JS
    assert "data-labjump" in JS and "scrollIntoView" in JS


def test_all_lab_controls_kept():
    for attr in ("data-labapply", "data-labsync", "data-labmirrorof", "data-labmirror=", "data-arenaapply", "data-labsub", "data-labnotes"):
        assert attr in JS


def test_trade_trigger_is_not_cut_off_in_its_own_column():
    assert "<th>Variant</th>" not in JS
    assert "copy buy" in JS and "BUY NOW" in JS
