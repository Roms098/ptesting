"""The Trade page's Buy button: the browser must accept the amounts and slippage the page itself fills in."""
import re


def test_the_browser_accepts_every_amount_on_the_trade_page():
    html = open("web/index.html", encoding="utf-8").read()
    for i in ("buyAmt", "buySlip", "quickAmt"):
        tag = re.search(rf'<input id="{i}"[^>]*>', html).group(0)
        assert 'step="any"' in tag, i          # min + step made 0.5 SOL and 15% "not a valid value", so Buy sent nothing
