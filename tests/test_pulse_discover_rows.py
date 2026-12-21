"""Pulse/Discover row redesign: the risk stat strip colours only warnings and shows a dash when data is missing."""
import json
import os
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
JS = open(os.path.join(ROOT, "web", "app.js")).read()


def _run(snippet):
    start = JS.index("  function statCell(")
    end = JS.index("  // Snipers / insiders / bundlers as % of supply")
    script = JS[start:end] + snippet
    return json.loads(subprocess.check_output(["node", "-e", script], text=True))


def test_stat_cell_marks_only_warnings():
    out = _run('console.log(JSON.stringify([statCell("Dev","Dev holds",1.2,1,3,5), statCell("Dev","Dev holds",3.4,1,3,5), statCell("Dev","Dev holds",9.8,1,3,5)]));')
    assert 'class="st"' in out[0] and "1.2%" in out[0]
    assert "hot-yel" in out[1] and "3.4%" in out[1]
    assert "hot-red" in out[2] and "9.8%" in out[2]


def test_stat_cell_shows_dash_when_no_data():
    out = _run('console.log(JSON.stringify([statCell("T10","Top 10",null,0,30,50), statCell("T10","Top 10","",0,30,50), statCell("T10","Top 10","x",0,30,50)]));')
    for cell in out:
        assert 'class="st na"' in cell and "<i>T10</i>—" in cell


def test_quick_buy_label_update_keeps_the_icon():
    body = JS.split("function renderQuickLabels()")[1].split("function sourceLabel")[0]
    assert 'querySelector(".qamt")' in body
    assert JS.count('class="qamt"') >= 2   # Pulse and Discover rows


def test_discover_rows_label_mc_liq_vol():
    body = JS.split("function renderDiscover()")[1].split("function chartSrc")[0]
    for label in ("<i>MC</i>", "<i>Liq</i>", "<i>Vol</i>"):
        assert label in body


def test_discover_has_trending_sort_by_swaps_with_rank():
    html = open(os.path.join(ROOT, "web", "index.html")).read()
    assert '<option value="trend">Trending</option>' in html
    pool = JS.split("function discPool(")[1].split("function renderDiscover")[0]
    assert 'key === "trend"' in pool
    assert 'class="rk"' in JS.split("function renderDiscover()")[1].split("function chartSrc")[0]
