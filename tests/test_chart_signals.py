"""Chart BUY/SELL signals: causal (no repaint), closed bars only, debounced, API shape. No network."""
import os
import tempfile
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app import signals as sg

STEP = 60
T0 = 1_700_000_000 // 60 * 60


def candles_from(closes, vols=None):
    out, prev = [], closes[0]
    for i, c in enumerate(closes):
        o = prev
        out.append([T0 + i * STEP, o, max(o, c) * 1.002, min(o, c) * 0.998, c, (vols[i] if vols else 1000)])
        prev = c
    return out


def wave():
    # down, up, down, up: produces EMA crosses both ways
    cl = [10000 - 40 * i for i in range(30)]
    cl += [cl[-1] + 90 * i for i in range(1, 26)]
    cl += [cl[-1] - 80 * i for i in range(1, 26)]
    cl += [cl[-1] + 100 * i for i in range(1, 26)]
    return cl


def T(ts, side, usd, mc):
    return {"ts": ts, "side": side, "usd": usd, "mc": mc}


def end(cs):
    return cs[-1][0] + STEP + 1


def test_empty_and_short():
    assert sg.chart_signals([], [], STEP, T0) == []
    assert sg.chart_signals(None, None, STEP, T0) == []
    cs = candles_from([10000, 10010, 10020])
    assert sg.chart_signals(cs, [], STEP, end(cs)) == []


def test_candle_signals_alternate_and_debounced():
    cs = candles_from(wave())
    s = sg.chart_signals(cs, [], STEP, end(cs))
    assert s, "trend reversals should produce signals"
    assert {x["side"] for x in s} == {"buy", "sell"}
    idx = {c[0]: i for i, c in enumerate(cs)}
    for a, b in zip(s, s[1:]):
        assert a["side"] != b["side"]
        assert idx[b["time"]] - idx[a["time"]] >= sg.MIN_GAP_BARS
    for x in s:
        assert set(x) >= {"time", "price", "side", "source", "reason", "low", "high"}
        assert x["source"] == "candle" and x["reason"]


def test_causal_no_repaint_candles():
    cs = candles_from(wave())
    full = sg.chart_signals(cs, [], STEP, end(cs))
    for k in range(sg.WARMUP, len(cs) + 1):
        part = cs[:k]
        got = sg.chart_signals(part, [], STEP, end(part))
        want = [x for x in full if x["time"] <= part[-1][0]]
        assert got == want, k


def test_forming_bar_never_signals():
    cs = candles_from(wave())
    now = cs[-1][0] + 10          # last bar still forming
    s = sg.chart_signals(cs, [], STEP, now)
    assert all(x["time"] != cs[-1][0] for x in s)
    assert s == sg.chart_signals(cs[:-1], [], STEP, now)


def buying_bar(t0, base):
    return [T(t0 + i, "buy", 60, base + 50 + i * 100) for i in range(4)] + [T(t0 + 5 + i, "sell", 5, base + 50 + i * 100) for i in range(2)]


def selling_bar(t0, base):
    return [T(t0 + i, "sell", 60, base + 50 - i * 100) for i in range(4)] + [T(t0 + 5 + i, "buy", 5, base + 50 - i * 100) for i in range(2)]


def of_case():
    cs = candles_from([10000 + 30 * i for i in range(12)] + [10330 - 60 * i for i in range(6)])
    tape = []
    for i in range(6, 12):
        tape += buying_bar(cs[i][0], 10000 + 30 * i)
    for i in range(12, 16):
        tape += selling_bar(cs[i][0], 10330 - 60 * (i - 12))
    return cs, sorted(tape, key=lambda t: t["ts"])


def test_orderflow_buy_then_sell():
    cs, tape = of_case()
    s = sg.chart_signals(cs, tape, STEP, end(cs))
    ofs = [x for x in s if x["source"] == "orderflow"]
    assert ofs and ofs[0]["side"] == "buy", s
    assert any(x["side"] == "sell" and x["source"] == "orderflow" for x in ofs), s


def test_orderflow_causal():
    cs, tape = of_case()
    full = sg.chart_signals(cs, tape, STEP, end(cs))
    for k in range(1, len(cs) + 1):
        part = cs[:k]
        cut = part[-1][0] + STEP
        got = sg.chart_signals(part, [t for t in tape if t["ts"] < cut], STEP, cut + 1)
        assert got == [x for x in full if x["time"] <= part[-1][0]], k
        # future swaps appended must not change earlier signals either
        assert sg.chart_signals(part, tape, STEP, cut + 1) == got, k


def test_chart_endpoint_has_signals():
    from fastapi.testclient import TestClient
    import app.main as main

    cs = candles_from(wave())

    class FakeCoin:
        async def candles(self, mint, tf="15", ui=False):
            return {"tf": tf, "step": STEP, "candles": [list(c) for c in cs]}

        def tape(self, mint):
            return []

        async def signals(self, mint, tf, chart):
            return sg.chart_signals(chart["candles"], [], STEP, end(cs))

    old = main.coin
    main.coin = FakeCoin()
    try:
        main.app.dependency_overrides[main.current_user] = lambda: {"id": 1, "auth": "test"}
        c = TestClient(main.app)
        r = c.get("/api/coin/So11111111111111111111111111111111111111112/chart?tf=1")
        assert r.status_code == 200, r.text
        j = r.json()
        assert isinstance(j["signals"], list) and j["signals"]
        assert {"time", "price", "side", "source", "reason"} <= set(j["signals"][0])
    finally:
        main.coin = old
        main.app.dependency_overrides.pop(main.current_user, None)
