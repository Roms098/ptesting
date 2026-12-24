"""The Trade page's Buy button: the browser must accept the amounts and slippage the page itself fills in."""
import re


def test_the_browser_accepts_every_amount_on_the_trade_page():
    html = open("web/index.html", encoding="utf-8").read()
    for i in ("buyAmt", "buySlip", "quickAmt"):
        tag = re.search(rf'<input id="{i}"[^>]*>', html).group(0)
        assert 'step="any"' in tag, i          # min + step made 0.5 SOL and 15% "not a valid value", so Buy sent nothing


def test_a_percent_only_picks_the_size_and_the_sell_button_sells():
    js = open("web/app.js", encoding="utf-8").read()
    pick = js[js.index('var sp = e.target.closest("[data-spct]")'):]
    assert "doSell" not in pick[:pick.index("return;")]
    assert 'if (state.tradeSide === "sell") doSell(state.mint, state.sellPct' in js
