"""BUY NOW / SELL NOW / WAIT on the coin page uses the Orderflow preset's own entry/exit rules."""
import os
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app import orderflow as of
from app.main import _of_now
from tests.test_orderflow_exhaustion import T0, sw, seller_exhaustion_bar


def payload(rows):
    fp = of.footprint(rows, 60, tick=100)
    return {"tick": fp["tick"], "bars": fp["bars"]}


def test_buy_now_after_seller_exhaustion_holds():
    rows = seller_exhaustion_bar() + [sw(T0 + 61, "buy", 90, 10100), sw(T0 + 62, "buy", 60, 10200)]
    n = _of_now(payload(rows))
    assert n["action"] == "buy" and "exhaustion" in n["why"]


def test_sell_now_on_buyer_exhaustion():
    rows = [sw(T0 + 1, "sell", 40, 10000), sw(T0 + 2, "buy", 300, 10100), sw(T0 + 3, "buy", 520, 10200),
            sw(T0 + 4, "sell", 200, 10200), sw(T0 + 5, "buy", 610, 10300), sw(T0 + 6, "buy", 9, 10400),
            sw(T0 + 7, "sell", 30, 10300), sw(T0 + 8, "buy", 25, 10200)]
    n = _of_now(payload(rows))
    assert n["action"] == "sell"


def test_wait_on_thin_tape_never_buy():
    n = _of_now(payload([sw(T0 + 1, "buy", 50, 10000), sw(T0 + 2, "buy", 40, 10100)]))
    assert n["action"] == "wait" and "swaps" in n["why"]
    assert _of_now({"tick": None, "bars": []})["action"] == "wait"
