"""The 🧠 Smart wallets panel moved from Pulse to Agent → 🏆 Top; the 🧠 badges on Pulse token rows stay."""
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"


def test_smart_panel_is_in_top_traders_not_pulse():
    html = (WEB / "index.html").read_text()
    agent = (WEB / "agent.js").read_text()
    assert 'id="smartBox"' not in html and "🧠 Smart wallets <span" not in html
    assert 'id="smartTop"' in agent and 'id="smartBody"' in agent and 'tab === "traders"' in agent
    assert "🧠 Smart buys" in html                       # Pulse sub-tab stays
    assert "smart-b" in (WEB / "app.js").read_text()     # 🧠 badge on token rows stays
