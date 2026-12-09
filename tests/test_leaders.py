"""Leaders: FIFO PnL, style tags, rank change, quality flags, snapshot rank change, replace-weak, signal weighting. No network."""
import os, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""

from app.leaders import (fifo_closes, period_stats, style_tag, rank_change, quality, is_bot, Leaders, TZ)
from app.smart import SmartTracker
from app.store import Store

NOW = 1_800_000_000.0
A = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM"
B = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU"
C = "DcmLjQ1aE4FXx8dJh9T3y6Z2QpVn7sRtWuYb5GkAkQn1"


def sw(ts, side, mint, sol, tok):
    return {"ts": ts, "side": side, "mint": mint, "sol": sol, "tokens": tok, "sig": f"{ts}{side}{mint}"}


def test_fifo_pnl_and_stats():
    s = [sw(100, "buy", "M", 1.0, 1000), sw(200, "buy", "M", 3.0, 1000), sw(400, "sell", "M", 5.0, 1500),
         sw(500, "sell", "X", 9.0, 10)]  # X sell has no basis: skipped
    cl = fifo_closes(s)
    assert len(cl) == 1
    # sells 1500: first 1000 cost 1.0, next 500 cost 1.5 -> cost 2.5, proceeds 5.0, pnl 2.5
    assert abs(cl[0]["pnl_sol"] - 2.5) < 1e-9 and abs(cl[0]["cost_sol"] - 2.5) < 1e-9
    assert abs(cl[0]["hold_s"] - (300 * 1000 + 200 * 500) / 1500) < 1e-6
    st = period_stats(cl, s, 600, None, 100.0)
    assert st["pnl_usd"] == 250.0 and st["ret_pct"] == 100.0 and st["win_rate"] == 100 and st["trades"] == 4
    assert st["top_win"]["mint"] == "M"
    assert period_stats(cl, s, 600, 3600, 100.0)["pnl_usd"] == 250.0
    assert period_stats(cl, s, 10_000, 100, 100.0)["closed"] == 0  # sell outside window


def test_style_tags():
    scalp = []
    for i in range(20):
        scalp += [sw(i * 100, "buy", f"m{i}", 1, 10), sw(i * 100 + 60, "sell", f"m{i}", 1.1, 10)]
    assert style_tag(scalp, fifo_closes(scalp)) == "Scalper"
    conv = [sw(0, "buy", "a", 5, 10), sw(30 * 3600, "sell", "a", 9, 10), sw(0, "buy", "b", 5, 10), sw(40 * 3600, "sell", "b", 9, 10)]
    assert style_tag(conv, fifo_closes(conv)) == "Conviction"
    swing = [sw(0, "buy", "a", 1, 10), sw(7200, "sell", "a", 2, 10)] * 1
    assert style_tag(swing, fifo_closes(swing)) == "Swing"
    snipe = [sw(1000 + i, "buy", f"s{i}", 1, 10) for i in range(6)]
    assert style_tag(snipe, [], age_fn=lambda m, ts: 30) == "Sniper"
    assert style_tag(snipe, [], age_fn=lambda m, ts: 9999) != "Sniper"


def test_rank_change_and_bot():
    assert rank_change(5, 2) == {"dir": "up", "n": 3}
    assert rank_change(2, 5) == {"dir": "down", "n": 3}
    assert rank_change(4, 4)["dir"] == "same" and rank_change(None, 1)["dir"] == "new"
    spam = [sw(i, "buy", f"m{i}", 1, 1) for i in range(100)]  # 100 swaps in 100s
    assert is_bot(spam, [])


def test_quality_flags():
    good = {"pnl_usd": 500, "win_rate": 60, "closed": 8, "trades": 20}
    q = quality(good, NOW - 3600, False, NOW)
    assert not q["weak"] and q["score"] >= 70
    assert "losing" in quality({**good, "pnl_usd": -5}, NOW - 3600, False, NOW)["flags"]
    assert "win<40%" in quality({**good, "win_rate": 30}, NOW - 3600, False, NOW)["flags"]
    assert "inactive" in quality(good, NOW - 4 * 86400, False, NOW)["flags"]
    assert quality(good, NOW - 10, True, NOW)["flags"] == ["bot"]
    assert quality(None, None, False, NOW) is None


class F:
    def __init__(self): self.tokens, self.helius, self.sol_usd = {}, None, 100.0


def mk(tmp_path):
    store = Store(str(tmp_path / "t.db"))
    smart = SmartTracker(store, F())
    ld = Leaders(store, smart.feed, smart)
    smart.leaders = ld
    return store, smart, ld


def seed(ld, addr, swaps, source="found"):
    with ld.store.lock:
        ld.store.db.execute("INSERT OR REPLACE INTO leaders_wallets(address, source, first_seen, last_fetch, last_ts) VALUES(?,?,?,?,?)",
                            (addr, source, NOW, NOW, NOW))
        ld.store.db.commit()
    ld.store_swaps(addr, swaps, max(s["ts"] for s in swaps))


def trades_win(t0, n, gain):
    out = []
    for i in range(n):
        out += [sw(t0 + i * 10, "buy", f"w{i}{t0}", 1, 100), sw(t0 + i * 10 + 5, "sell", f"w{i}{t0}", gain, 100)]
    return out


def test_board_rank_change_replace_and_gate(tmp_path):
    store, smart, ld = mk(tmp_path)
    t = NOW - 3600
    seed(ld, A, trades_win(t, 6, 2.0))            # big earner
    seed(ld, B, trades_win(t, 6, 1.2))            # small earner
    seed(ld, C, trades_win(t, 6, 0.5))            # loser (tracked below)
    smart.add_wallet(C, "weak one")
    ld.sync_tracked()
    v = ld.recompute(NOW)
    assert [r["address"] for r in v["periods"]["24h"]] == [A, B]       # loser not on board
    assert v["periods"]["24h"][0]["chg"]["dir"] == "new"
    info = ld.smart_info(C)
    assert info["weak"] and "losing" in info["flags"]
    assert not ld.is_good(C) and ld.is_good(A)
    # next day: B overtakes A -> A down 1, B up 1
    with store.lock:
        store.db.execute("DELETE FROM leaders_swaps WHERE address=?", (A,))
        store.db.commit()
    seed(ld, A, trades_win(t, 6, 1.1))
    v2 = ld.recompute(NOW + 86400)
    top = {r["address"]: r for r in v2["periods"]["7d"]}
    assert top[B]["rank"] == 1 and top[B]["chg"] == {"dir": "up", "n": 1}
    assert top[A]["chg"] == {"dir": "down", "n": 1}
    # replace weak: C (losing) swaps for best non-tracked earner
    r = ld.replace_weak()
    assert r["swapped"] == 1 and C not in {w["address"] for w in smart.wallets()}
    assert B in {w["address"] for w in smart.wallets()}
    from app.smart import MAX_WALLETS
    assert len(smart.wallets()) <= MAX_WALLETS


def test_signal_quality_weighting(tmp_path):
    store, smart, ld = mk(tmp_path)
    t = NOW - 3600
    seed(ld, A, trades_win(t, 6, 2.0)); seed(ld, C, trades_win(t, 6, 0.5))
    smart.add_wallet(A); smart.add_wallet(C)
    ld.recompute(NOW)
    smart.save_cfg({"min_wallets": 2, "solo_top10": 0})
    now = time.time()
    smart.record_buy(A, "MINT1", now - 60, "s1"); smart.record_buy(C, "MINT1", now - 30, "s2")
    assert "MINT1" not in smart.recompute()["counts"]       # weak wallet doesn't count -> 1 good wallet only
    smart.save_cfg({"quality_gate": 0})
    assert smart.recompute()["counts"].get("MINT1") == 2
    smart.save_cfg({"quality_gate": 1, "solo_top10": 1})
    assert smart.recompute()["counts"].get("MINT1", 0) >= 2  # A is top-10 and good: counts alone


def test_fetch_wallet_parses_gtfa(tmp_path):
    import asyncio
    import app.leaders as L
    L.CALL_GAP_S = 0
    store, smart, ld = mk(tmp_path)
    M = "MockMint1111111111111111111111111111111pump"

    def tx(sig, bt, pre_t, post_t, pre_sol, post_sol):
        return {"blockTime": bt, "transaction": {"signatures": [sig], "message": {"accountKeys": [{"pubkey": A}]}},
                "meta": {"err": None, "preBalances": [pre_sol], "postBalances": [post_sol],
                         "preTokenBalances": [{"owner": A, "mint": M, "uiTokenAmount": {"uiAmount": pre_t}}],
                         "postTokenBalances": [{"owner": A, "mint": M, "uiTokenAmount": {"uiAmount": post_t}}]}}

    class R:
        status_code = 200
        def json(self): return {"result": {"data": [tx("s2", 2000, 100, 0, 1_000_000_000, 3_000_000_000),
                                                      tx("s1", 1000, 0, 100, 2_000_000_000, 1_000_000_000)], "paginationToken": None}}

    class C:
        calls = []
        async def post(self, url, json=None, timeout=None):
            C.calls.append(json["method"]); return R()

    class H:
        enabled = True; client = C(); _url = "https://x"; used = 0
        def can_spend(self, n): return True
        def _charge(self, n): H.used += n
    smart.feed.helius = ld.helius = H()
    res = asyncio.run(ld.fetch_wallet(A, 0, True))
    swaps, newest = res
    assert newest == 2000 and {s["side"] for s in swaps} == {"buy", "sell"}
    assert C.calls == ["getTransactionsForAddress"] and H.used == 10 and ld.credits_used() == 10
    cl = fifo_closes(swaps)
    assert abs(cl[0]["pnl_sol"] - 1.0) < 1e-9   # paid 1 SOL, got 2 SOL
