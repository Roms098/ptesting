"""Portfolio v2 (DualDex-style): achievements, realized-PnL curve, CSV export, 50% / Sell all. Display only."""
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"


def test_portfolio_sections_exist():
    html = (WEB / "index.html").read_text()
    for el in ('id="pfAch"', 'id="pfChart"', 'id="pfExport"'):
        assert el in html


def test_portfolio_js_builds_cards_and_keeps_sell_buttons():
    js = (WEB / "app.js").read_text()
    assert "function pfAchHtml(" in js and "function pfChartHtml(" in js and "function pfExport(" in js
    assert 'data-pct="50">50%' in js and 'data-pct="100">Sell all' in js   # same sell endpoints, new labels
    assert "text/csv" in js
