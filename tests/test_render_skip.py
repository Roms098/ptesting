"""FPS: the Agent and Lab tabs refresh every few seconds; they must not rebuild the DOM when nothing changed."""
import os

WEB = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web")


def test_agent_skips_identical_redraws():
    js = open(os.path.join(WEB, "agent.js")).read()
    assert "html === lastHtml" in js and 'tab !== "traders"' in js


def test_lab_skips_identical_redraws():
    js = open(os.path.join(WEB, "lab.js")).read()
    assert "h === lastLabHtml" in js


def test_pulse_skips_rebuild_when_only_ages_moved():
    js = open(os.path.join(WEB, "app.js")).read()
    assert "sig === el._sig" in js
