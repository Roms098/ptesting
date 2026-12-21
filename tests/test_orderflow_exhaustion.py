"""Finished-auction (exhaustion) detection in the footprint and its use by the Orderflow preset."""
from app import orderflow as of

T0 = 1_000_020   # bar-aligned for 60 s steps (1_000_020 % 60 == 0)


def sw(ts, side, usd, mc):
    return {"ts": ts, "side": side, "usd": usd, "mc": mc}


def seller_exhaustion_bar(t0=T0):
    """Reel pattern: heavy selling stepping down (668 / 577 / 446), then almost none at the low (22 sold x 0 bought)."""
    rows = [sw(t0 + 1, "buy", 120, 10400), sw(t0 + 2, "sell", 80, 10400),
            sw(t0 + 3, "sell", 577, 10300), sw(t0 + 4, "buy", 531, 10300),
            sw(t0 + 5, "sell", 668, 10200), sw(t0 + 6, "buy", 390, 10200),
            sw(t0 + 7, "sell", 446, 10100), sw(t0 + 8, "buy", 230, 10100),
            sw(t0 + 9, "sell", 22, 10000)]
    return rows


def fp(rows):
    return of.footprint(rows, 60, tick=100)


def test_detects_sellers_exhausted_at_the_low():
    bar = fp(seller_exhaustion_bar())["bars"][-1]
    assert bar["exhaust"] == "sell"


def test_detects_buyers_exhausted_at_the_high():
    rows = [sw(T0 + 1, "sell", 40, 10000), sw(T0 + 2, "buy", 300, 10100), sw(T0 + 3, "buy", 520, 10200),
            sw(T0 + 4, "sell", 200, 10200), sw(T0 + 5, "buy", 610, 10300), sw(T0 + 6, "buy", 9, 10400)]
    assert fp(rows)["bars"][-1]["exhaust"] == "buy"


def test_no_exhaustion_on_thin_or_one_sided_trend_bars():
    assert fp([sw(T0 + 1, "sell", 500, 10100), sw(T0 + 2, "sell", 10, 10000)])["bars"][-1]["exhaust"] is None   # < 4 levels
    steady = [sw(T0 + i, "sell", 300, 10400 - 100 * i) for i in range(5)]                                      # selling all the way down
    assert fp(steady)["bars"][-1]["exhaust"] is None
    bounce = [sw(T0 + i, "buy", 150 + 40 * i, 10100 + 100 * i) for i in range(4)] + [sw(T0 + 6, "sell", 60, 10200)]
    assert fp(bounce)["bars"][-1]["exhaust"] is None                                                         # buyers in charge, 1 stray sell


def test_entry_buys_seller_exhaustion_only_when_switched_on_and_price_holds():
    rows = seller_exhaustion_bar() + [sw(T0 + 61, "buy", 90, 10100), sw(T0 + 62, "buy", 60, 10200)]
    f = fp(rows)
    cfg = dict(of.OF_DEFAULTS, of_bars=2, of_min_trades=8, of_absorb=False, of_min_buy_imb=99)   # only exhaustion can say yes
    assert of.entry_signal(f, cfg, price=10200)[0] is False
    ok, why = of.entry_signal(f, dict(cfg, of_exhaust=True), price=10200)
    assert ok and "seller exhaustion" in why
    assert of.entry_signal(f, dict(cfg, of_exhaust=True), price=9800)[0] is False      # lost the low: no buy


def test_exit_on_buyer_exhaustion_only_when_switched_on():
    rows = [sw(T0 + 1, "sell", 40, 10000), sw(T0 + 2, "buy", 300, 10100), sw(T0 + 3, "buy", 520, 10200),
            sw(T0 + 4, "sell", 200, 10200), sw(T0 + 5, "buy", 610, 10300), sw(T0 + 6, "buy", 9, 10400)]
    f = fp(rows)
    cfg = dict(of.OF_DEFAULTS, of_min_trades=4)
    assert of.exit_signal(f, cfg) is None
    assert "buyer exhaustion" in (of.exit_signal(f, dict(cfg, of_exhaust=True)) or "")


def test_orderflow_preset_turns_it_on():
    from app.agent import default_cfg
    assert default_cfg("orderflow")["of_exhaust"] is True and default_cfg("balanced")["of_exhaust"] is False
