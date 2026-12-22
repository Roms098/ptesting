"""📘 GMGN Guide on screen: every preset has a name and text, steps and journal are drawn, user text is escaped."""
import os
import re

os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app.agent import PRESETS, PRESET_LABELS  # noqa: E402

JS = open(os.path.join(os.path.dirname(__file__), "..", "web", "agent.js"), encoding="utf-8").read()


def test_every_preset_has_a_label_and_description():
    names = re.search(r"var PRESET_NAMES = \{(.*?)\};", JS, re.S).group(1)
    info = re.search(r"var PRESET_INFO = \{(.*?)\n  \};", JS, re.S).group(1)
    for p in PRESETS:
        assert re.search(rf"\b{p}: \"", names) and re.search(rf"\b{p}: \"", info) and p in PRESET_LABELS, p


def test_steps_and_journal_are_wired_and_escaped():
    assert "stepsHtml(c.steps)" in JS and "stepsHtml(d.steps)" in JS and JS.count("journalCard() +") == 2
    assert "esc(r.symbol)" in JS and "esc(r.why" in JS and "esc(c.fail_why[0])" in JS
