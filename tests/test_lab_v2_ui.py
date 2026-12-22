"""Lab tab v2: ranking list, compact cards. Display only: every existing control must still be there."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
JS = (ROOT / "web" / "lab.js").read_text()


def test_ranking_row_opens_and_hides_its_own_details():
    assert "function overviewCard(" in JS and "h += overviewCard(" in JS
    assert "data-labtoggle" in JS and "aria-expanded" in JS
    render = JS.split("  function render() {")[1].split("  function load() {")[0]
    for below in ("traderCard(", "arenaRugCard(", "arenaBotCard("):          # shown only inside the ranking, not again below it
        assert below not in render


def test_all_lab_controls_kept():
    for attr in ("data-labapply", "data-labsync", "data-labmirrorof", "data-labmirror=", "data-arenaapply", "data-labsub", "data-labnotes"):
        assert attr in JS


def test_trade_trigger_is_not_cut_off_in_its_own_column():
    assert "<th>Variant</th>" not in JS
    assert "copy buy" in JS and "BUY NOW" in JS
