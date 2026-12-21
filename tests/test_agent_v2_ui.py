"""Agent tab v2 (DualDex-style): vision radar, Report, Strategy race, Scam shield are wired up (display only)."""
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"


def test_vision_script_loads_before_agent():
    html = (WEB / "index.html").read_text()
    assert html.index('src="vision.js"') < html.index('src="agent.js"')


def test_agent_mounts_persistent_vision_and_cards():
    js = (WEB / "agent.js").read_text()
    assert 'id="agVisionSlot"' in js and "DDVision.node()" in js and "DDVision.update(data)" in js
    for fn in ("reportCard()", "raceCard()", "shieldCard()"):
        assert fn in js
    assert "/api/lab/apply" in js and "window.confirm(" in js      # "Use" only after the user confirms


def test_vision_never_calls_trade_endpoints():
    js = (WEB / "vision.js").read_text()
    assert "api(" not in js and "fetch(" not in js


def test_snapshot_exposes_shield_dex_liq():
    src = (Path(__file__).resolve().parent.parent / "app" / "agent.py").read_text()
    assert '"shield": shield.view(uid)' in src and '"dev_record": _dev_record()' in src
    assert '"dex": t.get("dex")' in src and '"liq_usd": t.get("liq_usd")' in src
