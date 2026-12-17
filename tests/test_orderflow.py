"""Orderflow / footprint: bucketing, bid/ask split, delta, total, POC, imbalances, profile, big trades, zones,
position lines, and the /api/coin/{mint}/orderflow endpoint. No network."""
import asyncio
import json
import os
import tempfile
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app import orderflow as of
from app.coin import CoinData

TICK = 100.0


def T(ts, side, usd, mc, tx=None):
    return {"ts": ts, "side": side, "usd": usd, "mc": mc, "tx": tx or f"{ts}{side}{usd}{mc}"}


def test_nice_tick_and_level():
    assert of.nice_tick(10000, 12400, 24) == 100
    assert of.nice_tick(0.5, 0.74, 24) == 0.01
    assert of.nice_tick(1000, 1000, 24) > 0              # flat range still gives a step
    assert of.nice_tick(None, 5) is None
    assert of.level_of(10099.99, 100) == 10000 and of.level_of(10100, 100) == 10100
    assert of.level_of(0.3, 0.1) == 0.3                   # float noise does not drop a level


def test_footprint_bucketing_split_delta_total_poc():
    tr = [T(600, "buy", 50, 10050), T(610, "sell", 20, 10020), T(620, "buy", 30, 10150), T(650, "sell", 5, 10180),
          T(665, "buy", 10, 10010),                   # next 1m bar
          T(630, "buy", 0, 10000), T(631, "add", 9, 10000), T(632, "buy", 9, None)]   # junk ignored
    fp = of.footprint(tr, 60, tick=TICK)
    assert [b["t"] for b in fp["bars"]] == [600, 660]
    b = fp["bars"][0]
    assert b["n"] == 4 and b["buy"] == 80 and b["sell"] == 25 and b["delta"] == 55 and b["total"] == 105, b
    assert [lv["p"] for lv in b["levels"]] == [10100, 10000]          # high -> low ladder
    hi, lo = b["levels"]
    assert (hi["sell"], hi["buy"]) == (5, 30) and (lo["sell"], lo["buy"]) == (20, 50)
    assert b["poc"] == 10000                                            # 70 > 35
    assert (b["o"], b["c"], b["h"], b["l"]) == (10050, 10180, 10180, 10020)
    assert fp["bars"][1]["delta"] == 10 and fp["bars"][1]["poc"] == 10000


def test_footprint_contiguous_levels_and_auto_tick():
    tr = [T(0, "buy", 10, 10000), T(1, "sell", 10, 10400)]
    b = of.footprint(tr, 60, tick=TICK)["bars"][0]
    assert [lv["p"] for lv in b["levels"]] == [10400, 10300, 10200, 10100, 10000]   # gaps filled with empty levels
    assert b["levels"][2] == {"p": 10200, "buy": 0, "sell": 0, "buy_imb": False, "sell_imb": False, "delta": 0}
    fp = of.footprint(tr, 60)                                            # tick picked from the price range
    assert fp["tick"] and fp["tick"] > 0


def test_diagonal_imbalances_and_stacks():
    # buy at p compared with sell one level below; sell at p compared with buy one level above
    lv = [{"p": 300, "buy": 90, "sell": 1}, {"p": 200, "buy": 50, "sell": 30}, {"p": 100, "buy": 10, "sell": 20},
          {"p": 0, "buy": 0, "sell": 40}]
    of.imbalances(lv, 100, 3.0, 5)
    assert [x["buy_imb"] for x in lv] == [True, False, False, False]   # 90 >= 3*30 ; 50 < 3*20 ; 10 < 3*40 ; 0
    assert [x["sell_imb"] for x in lv] == [False, False, False, True]  # 40 >= 3*buy@100 (10) and >= min
    assert lv[0]["buy_imb"]
    # stacked: 3 buy imbalances in a row
    tr = [T(0, "buy", 100, 10350), T(1, "buy", 100, 10250), T(2, "buy", 100, 10150), T(3, "sell", 2, 10050)]
    b = of.footprint(tr, 60, tick=TICK)["bars"][0]
    assert b["buy_imb"] == 3 and b["sell_imb"] == 0
    assert b["stacks"] == [{"side": "buy", "lo": 10100, "hi": 10400, "n": 3}]
    # tiny prints never count as aggressive
    b2 = of.footprint([T(0, "buy", 1, 10000)], 60, tick=TICK)["bars"][0]
    assert b2["buy_imb"] == 0


def test_no_ticks_bars_from_candles_and_empty():
    cs = [[540, 9900, 10100, 9800, 10000, 50], [600, 10000, 10300, 9990, 10200, 80]]
    fp = of.footprint([T(605, "buy", 20, 10250)], 60, tick=TICK, candles=cs)
    b0, b1 = fp["bars"]
    assert b0["no_ticks"] and b0["levels"] == [] and b0["total"] == 0 and b0["poc"] is None and b0["c"] == 10000
    assert not b1["no_ticks"] and b1["o"] == 10000 and b1["c"] == 10200       # candle OHLC wins when present
    assert of.footprint([], 60) == {"tick": None, "step": 60, "bars": []}
    assert of.stats({"bars": []})["cum_delta"] is None
    assert of.volume_profile([], 100)["poc"] is None
    assert of.big_trades([])["trades"] == []


def test_profile_poc_value_area():
    tr = [T(i, "buy" if i % 2 else "sell", 10, 10050) for i in range(10)]            # 100 at 10000
    tr += [T(20, "buy", 30, 10150), T(21, "sell", 5, 10250), T(22, "sell", 20, 9950)]
    p = of.volume_profile(tr, TICK)
    assert p["poc"] == 10000 and p["total"] == 155
    assert [lv["p"] for lv in p["levels"]] == [10200, 10100, 10000, 9900]
    assert p["levels"][2]["buy"] == 50 and p["levels"][2]["sell"] == 50
    assert p["val"] <= 10000 < p["vah"]


def test_big_trades_threshold():
    tr = [T(i, "buy", 10, 10000) for i in range(20)] + [T(30, "sell", 400, 10100), T(31, "buy", 250, 10200)]
    bt = of.big_trades(tr)
    assert bt["threshold"] >= 30
    assert [(t["side"], t["usd"]) for t in bt["trades"]] == [("sell", 400), ("buy", 250)]
    assert of.big_trades(tr[:5])["threshold"] is None                                # too few trades: no call


def test_zones_and_stats():
    tr = [T(0, "buy", 100, 10350), T(1, "buy", 100, 10250), T(2, "buy", 100, 10150), T(3, "sell", 2, 10050),
          T(61, "sell", 30, 10050), T(62, "buy", 4, 10050)]
    fp = of.footprint(tr, 60, tick=TICK)
    z = of.zones(fp, of.volume_profile(tr, TICK))
    imb = [x for x in z if x["kind"] == "buy_imb"]
    assert len(imb) == 1 and imb[0]["label"] == "∞x | 3" and imb[0]["lo"] == 10100
    s = of.stats(fp)
    assert s["bars"] == 2 and s["cum_delta"] == round(300 - 2 + 4 - 30, 2) and s["last_delta"] == -26
    assert s["buy_imb"] == 3 and s["last_poc"] == 10000


def test_position_levels():
    pos = {"tokens": 1e6, "cost_sol": 0.1, "source": "agent"}
    ap = {"entry_usd": 0.00001, "tp1_done": 0, "be_armed": 0}
    lv = of.position_levels(pos, ap, {"sl": 10, "tp1": 20, "tp2": 40, "exit_gross": True}, 1e9, 200)
    assert lv["entry_mc"] == 10000 and lv["sl_mc"] == 9000 and lv["tp_mc"] == 12000 and lv["tp2_mc"] == 14000
    assert lv["basis"] == "price"
    lv = of.position_levels(pos, dict(ap, be_armed=1), {"sl": 10, "tp1": 20, "tp2": 20}, 1e9, 200)
    assert lv["sl_mc"] == lv["entry_mc"] and lv["tp2_mc"] is None and lv["basis"] == "net"
    man = of.position_levels({"tokens": 1e6, "cost_sol": 0.05}, None, None, 1e9, 200)   # 0.05*200/1e6 = 1e-5
    assert man["entry_mc"] == 10000 and man["sl_mc"] is None and man["tp_mc"] is None
    assert of.position_levels(None, None, None, 1e9, 200) is None and of.position_levels(pos, ap, None, None, 200) is None


class F:
    def __init__(self):
        self.tokens = {"MINT": {"pool": "solana_POOL", "price_usd": 0.00001, "mc_usd": 10000}}
        self.sol_usd = 200.0


def gt_trade(kind, usd, px, iso, tx):
    a = {"kind": kind, "volume_in_usd": str(usd), "block_timestamp": iso, "tx_from_address": "W" + tx, "tx_hash": tx}
    a["price_to_in_usd" if kind == "buy" else "price_from_in_usd"] = str(px)
    return {"attributes": a}


def fake_coin(trades_pages):
    cd = CoinData(F())
    pages = list(trades_pages)

    async def gt(path, params=None):
        if path.endswith("/trades"):
            return {"data": pages.pop(0) if len(pages) > 1 else pages[0]}
        return {"data": {"attributes": {"ohlcv_list": []}}}
    cd.gt = gt
    return cd


def test_tape_accumulates_and_dedupes():
    p1 = [gt_trade("buy", 50, 0.0000101, "2026-12-09T13:00:05Z", "a"), gt_trade("sell", 20, 0.0000100, "2026-12-09T13:00:01Z", "b")]
    p2 = [gt_trade("buy", 30, 0.0000102, "2026-12-09T13:01:05Z", "c")] + p1         # overlaps the first page
    cd = fake_coin([p1, p2])
    now = coin_mod_now = 1796821300.0      # 2026-12-09T13:01:40Z
    import app.coin as coin_mod
    assert cd.remember_trades("MINT", coin_mod.parse_trades(p1, 1e9), now) == 2
    assert cd.remember_trades("MINT", coin_mod.parse_trades(p2, 1e9), now) == 3
    assert cd.remember_trades("MINT", [], now + coin_mod.TAPE_MAX_S + 100) == 0      # old swaps expire


def test_orderflow_endpoint():
    from fastapi.testclient import TestClient
    import app.main as main
    from app.store import Store
    from app.agent import AgentEngine
    import time as _t
    base = int(_t.time()) // 60 * 60 - 120
    iso = lambda s: _t.strftime("%Y-%m-%dT%H:%M:%SZ", _t.gmtime(s))
    page = [gt_trade("buy", 60, 0.0000101, iso(base + 5), "a"), gt_trade("sell", 20, 0.0000100, iso(base + 10), "b"),
            gt_trade("buy", 40, 0.0000103, iso(base + 65), "c")]
    cd = fake_coin([page])
    mint = "So11111111111111111111111111111111111111112"
    cd.feed.tokens[mint] = cd.feed.tokens.pop("MINT")
    with tempfile.TemporaryDirectory() as d:
        st = Store(os.path.join(d, "t.db"))
        st.user(1)
        eng = AgentEngine(st, cd.feed)
        st.db.execute("INSERT INTO positions(user_id, mint, symbol, name, image, tokens, cost_sol, opened_at, source) "
                      "VALUES(1,?,'T','T','',1000000,0.05,0,'agent')", (mint,))
        st.db.execute("INSERT INTO agent_pos(user_id, mint, entry_usd, peak_usd, opened_at, snap) VALUES(1,?,?,?,0,?)",
                      (mint, 0.00001, 0.00001, json.dumps({"sl": 10, "tp1": 20, "tp2": 20, "exit_gross": True})))
        st.db.commit()
        old = (main.coin, main.store, main.engine)
        main.coin, main.store, main.engine = cd, st, eng
        try:
            main.app.dependency_overrides[main.current_user] = lambda: {"id": 1, "auth": "test"}
            c = TestClient(main.app)
            r = c.get(f"/api/coin/{mint}/orderflow?tf=1")
            assert r.status_code == 200, r.text
            j = r.json()
            assert j["coverage"]["source"] == "geckoterminal_pool_trades" and j["coverage"]["trades"] == 3
            live = [b for b in j["bars"] if not b["no_ticks"]]
            assert len(live) == 2 and live[0]["delta"] == 40 and live[0]["total"] == 80 and live[1]["total"] == 40
            assert j["stats"]["cum_delta"] == 80 and j["profile"]["total"] == 120
            pos = j["position"]
            assert pos["entry_mc"] == 10000 and pos["sl_mc"] == 9000 and pos["tp_mc"] == 12000 and pos["basis"] == "price"
            assert c.get("/api/coin/not-a-mint/orderflow").status_code == 400
            r2 = c.get(f"/api/coin/{mint}/orderflow?tf=99").json()
            assert r2["tf"] == "1"
        finally:
            main.coin, main.store, main.engine = old
            main.app.dependency_overrides.clear()


def test_orderflow_no_tape_is_explicit():
    cd = fake_coin([[]])
    j = asyncio.run(cd.orderflow("MINT", "1"))
    assert all(b["no_ticks"] and b["levels"] == [] for b in j["bars"])      # a live candle may show, never invented levels
    assert j["coverage"]["trades"] == 0 and j["coverage"]["note"]
    assert j["stats"]["cum_delta"] is None and j["big"]["trades"] == []


def test_portal_swaps_feed_tape_and_skip_redundant_gt():
    import asyncio
    import time as _t
    from app.feeds import Feed

    feed = Feed()
    feed.sol_usd = 200.0
    cd = CoinData(feed)
    feed.on_trade = lambda mint, tr: cd.remember_trades(mint, [tr])

    gt_calls = 0

    async def gt(path, params=None):
        nonlocal gt_calls
        gt_calls += 1
        return None
    cd.gt = gt

    mint = "PumpSwapMint1111111111111111111111111111111"
    for i in range(14):
        feed.apply_portal_event({
            "txType": "buy" if i % 4 else "sell",
            "mint": mint,
            "solAmount": 0.25,
            "marketCapSol": 50.0 + i * 0.5,
            "signature": f"sig{i}",
            "traderPublicKey": f"trader{i}",
            "_kind": "buy" if i % 4 else "sell",
            "_price_sol": 0.00005,
        })
    assert len(cd.tape(mint)) == 14
    fp = asyncio.run(cd.orderflow_fp(mint, "1", 3))
    assert fp is not None and fp["price"] is not None
    assert sum(b["n"] for b in fp["bars"]) == 14
    assert gt_calls == 0  # fresh PumpPortal live tape served without burning a GeckoTerminal call
