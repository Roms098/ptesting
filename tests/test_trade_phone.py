"""Trade tab on a phone: Buy/Sell sits right under the chart; risk rows in one panel; empty Clusters hidden."""
import os

WEB = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web")


def test_phone_order_and_empty_clusters():
    css = open(os.path.join(WEB, "app.css")).read()
    assert ".trade-grid > .chart-col { display: contents; }" in css and ".trade-grid > .side-panel { order: 3;" in css
    assert ".cd-sec.is-empty { display: none; }" in css
    js = open(os.path.join(WEB, "coin.js")).read()
    assert 'sec.classList.toggle("is-empty"' in js
