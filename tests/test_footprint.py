from app.footprint import Book

def feed(b, rows, t=1000):
    for i, (p, s, u) in enumerate(rows):
        b.on_trade("M", {"ts": t + i, "side": s, "usd": u, "price": p})

def test_bid_ask_sides():
    b = Book(60)
    feed(b, [(1.00, "buy", 50), (1.00, "sell", 20)])
    lv = b.get("M")[0]["levels"][0]
    assert lv["ask"] == 50 and lv["bid"] == 20
    assert b.get("M")[0]["delta"] == 30

def test_candle_split_and_drop():
    b = Book(60)
    feed(b, [(1, "buy", 10)], t=1000); feed(b, [(1, "buy", 10)], t=1100)
    assert len(b.get("M")) == 2
    b.on_trade("M", {"side": "buy", "usd": 5})          # no price
    b.on_trade("M", {"side": "x", "usd": 5, "price": 1})
    assert b.dropped == 2

def test_price_from_tokens_and_fn():
    b = Book(60, price_fn=lambda m: 2.0)
    b.on_trade("M", {"ts": 1, "side": "buy", "usd": 10, "tokens": 5})
    b.on_trade("M", {"ts": 2, "side": "buy", "usd": 10})
    assert {l["price"] for l in b.get("M")[0]["levels"]} == {2.0}

def test_stacked_buy_signal():
    b = Book(60)
    prev = [(1.00, "buy", 200), (1.00, "sell", 100), (1.01, "buy", 50)]
    cur = []
    for k, p in enumerate((1.02, 1.03, 1.04, 1.05)):
        cur += [(p, "sell", 20), (p, "buy", 200)]
    feed(b, prev, 1000); feed(b, cur, 1060)
    c = b.candles["M"][-1]
    assert c.stacked()["buy"] and c.delta > 0
    assert b.signal("M")["action"] == "buy"

def test_divergence_and_thin():
    b = Book(60)
    feed(b, [(1.0, "buy", 400)], 1000)
    feed(b, [(1.1, "sell", 500), (1.1, "buy", 50)], 1060)
    assert b.signal("M")["action"] == "caution"
    b2 = Book(60)
    feed(b2, [(1, "buy", 5)], 1000); feed(b2, [(1, "buy", 5)], 1060)
    assert b2.signal("M")["reason"] == "thin volume"
