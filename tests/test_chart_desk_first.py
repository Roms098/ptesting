"""Trade page: the desk chart always shows first; GeckoTerminal loads only when tapped (it lagged the phone)."""
import os

WEB = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web")
COIN = open(os.path.join(WEB, "coin.js")).read()
APP = open(os.path.join(WEB, "app.js")).read()


def test_desk_first_no_auto_switch():
    assert 'function pref() { return "desk"; }' in COIN
    auto = COIN.split("function checkAuto()")[1].split("function loadOv")[0]
    assert 'setSrc("gt"' not in auto and "slowDesk = true" in auto


def test_gt_frame_unloaded_on_desk_and_old_chart_never_loaded():
    assert 'fr.removeAttribute("src")' in COIN
    body = APP.split('var frame = $("chart");')[1].split("function setChgEl")[0]
    assert "frame.src = src" not in body
