"""Pulse hides coins the rug filter calls RUG (owner can show them again); risky coins stay with their badge."""
import json
import os
import subprocess

JS = open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web", "app.js")).read()


def _fn():
    a = JS.index("  function rugHidden(")
    return JS[a:JS.index("\n  }\n", a) + 4]


def test_rug_hidden_only_for_rug_level_when_on():
    out = subprocess.check_output(["node", "-e", "var hideRugs = true;" + _fn() + """
      var r = [rugHidden({rug:{level:"rug"}}), rugHidden({rug:{level:"risky"}}), rugHidden({rug:{level:"ok"}}), rugHidden({})];
      hideRugs = false; r.push(rugHidden({rug:{level:"rug"}})); console.log(JSON.stringify(r));"""], text=True)
    assert json.loads(out) == [True, False, False, False, False]


def test_rows_filter_and_meta_toggle():
    rows = JS.split("function rowsFor(")[1].split("function applyPulseLayout")[0]
    assert "rugHidden(t)" in rows
    assert "data-rugtoggle" in JS and "ddp_hide_rugs" in JS
