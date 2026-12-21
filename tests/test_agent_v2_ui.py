"""Agent tab v2 (DualDex-style): vision radar, Report, Strategy race, Scam shield are wired up (display only)."""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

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


def test_vision_card_opens_only_on_tap():
    js = (WEB / "vision.js").read_text()
    assert "autoFocus" not in js
    tap = js[js.index("function onTap"):js.index("function showTip")]
    assert "showTip(" in tap


@pytest.mark.skipif(not shutil.which("node"), reason="needs node")
def test_vision_folds_copycats_but_never_hides_a_passing_coin():
    coins = [
        {"mint": "copy", "symbol": "CAT", "name": "Lucky Cat", "image": "x", "created_ms": 200},
        {"mint": "orig", "symbol": "NFTC", "name": "NFT Cat", "image": "x", "created_ms": 100},
        {"mint": "renamed", "symbol": "$nftc", "name": "NFT-Cat", "image": "y", "created_ms": 300},
        {"mint": "ticker_only", "symbol": "NFTC", "name": "Other project", "image": "z", "created_ms": 400},
        {"mint": "noname1", "symbol": "A", "name": None, "image": None}, {"mint": "noname2", "symbol": "A", "name": None, "image": None},
        {"mint": "p1", "symbol": "DOG", "name": "Dog", "pass": True}, {"mint": "p2", "symbol": "DOG", "name": "Dog", "pass": True},
    ]
    js = ("global.window = {}; require(process.argv[1]);"
          "console.log(JSON.stringify(window.DDVision._collapse(JSON.parse(process.argv[2])).map(c => c.mint)))")
    out = subprocess.run(["node", "-e", js, str(WEB / "vision.js"), json.dumps(coins)], capture_output=True, text=True, check=True).stdout
    assert json.loads(out) == ["orig", "ticker_only", "noname1", "noname2", "p1", "p2"]
