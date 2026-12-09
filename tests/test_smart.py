"""Smart wallets: address validation, buy parsing, signal threshold. No network."""
import os, tempfile, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""

from app.smart import check_address, parse_buys, parse_trades, sell_pnl, signal_counts, SmartTracker, SOL
from app.agent import AgentEngine, sanitize
from app.store import Store

W1 = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM"
W2 = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU"
MINT = "MockMint1111111111111111111111111111111pump"


def tx(wallet, pre_tok, post_tok, pre_sol, post_sol, err=None):
    return {"meta": {"err": err, "preBalances": [pre_sol], "postBalances": [post_sol],
                     "preTokenBalances": [{"owner": wallet, "mint": MINT, "uiTokenAmount": {"uiAmount": pre_tok}}],
                     "postTokenBalances": [{"owner": wallet, "mint": MINT, "uiTokenAmount": {"uiAmount": post_tok}}]},
            "transaction": {"message": {"accountKeys": [{"pubkey": wallet}]}}}


class F:
    def __init__(self): self.tokens, self.helius = {}, None


def test_smart():
    assert check_address(W1) is None
    assert check_address("abc") and check_address("word " * 12)
    assert check_address("5" * 88)  # private-key length rejected
    assert check_address("0OIl" * 10)  # non-base58
    assert parse_buys(tx(W1, 0, 1000, 2_000_000_000, 1_500_000_000), W1) == [MINT]
    assert parse_buys(tx(W1, 1000, 0, 1_500_000_000, 2_000_000_000), W1) == []  # sell is not a buy
    sells = parse_trades(tx(W1, 1000, 0, 1_500_000_000, 2_000_000_000), W1)
    assert len(sells) == 1 and sells[0]["side"] == "sell" and sells[0]["mint"] == MINT
    assert abs(sells[0]["sol_amount"] - 0.5) < 1e-9 and sells[0]["token_amount"] == 1000
    buys = parse_trades(tx(W1, 0, 1000, 2_000_000_000, 1_500_000_000), W1)
    assert buys[0]["side"] == "buy" and abs(buys[0]["sol_amount"] - 0.5) < 1e-9
    # 2.10 SOL in for 1000, 3.05 SOL out for 1000 → +45%
    assert abs(sell_pnl([(2.10, 1000)], 3.05, 1000) - 45.238) < 0.02
    assert sell_pnl([], 3.05, 1000) is None
    assert sell_pnl([(2.10, 1000)], None, 1000) is None
    assert parse_buys(tx(W1, 0, 1000, 2_000_000_000, 1_500_000_000, err={"x": 1}), W1) == []
    wsol = {"meta": {"err": None, "preBalances": [5], "postBalances": [5],
                     "preTokenBalances": [{"owner": W1, "mint": SOL, "uiTokenAmount": {"uiAmount": 2}}],
                     "postTokenBalances": [{"owner": W1, "mint": SOL, "uiTokenAmount": {"uiAmount": 1}},
                                           {"owner": W1, "mint": MINT, "uiTokenAmount": {"uiAmount": 50}}]},
            "transaction": {"message": {"accountKeys": [W1]}}}
    assert parse_buys(wsol, W1) == [MINT]
    now = time.time()
    assert signal_counts([(W1, MINT, now), (W1, MINT, now)], 2, 1800, now) == {}
    assert signal_counts([(W1, MINT, now), (W2, MINT, now - 60)], 2, 1800, now) == {MINT: 2}
    assert signal_counts([(W1, MINT, now), (W2, MINT, now - 3600)], 2, 1800, now) == {}
    with tempfile.TemporaryDirectory() as d:
        st, f = Store(os.path.join(d, "t.db")), F()
        tr = SmartTracker(st, f)
        tr.add_wallet(W1, "a"); tr.add_wallet(W2, "b")
        try:
            tr.add_wallet("5" * 88); raise SystemExit("accepted a key")
        except ValueError:
            pass
        tr.record_buy(W1, MINT, now); tr.record_buy(W2, MINT, now)
        tr.recompute()
        assert f.tokens[MINT]["smart"] == 2 and tr.status()["note"] == "Helius key needed"
        # 24h list: even 1 wallet, newest first
        M2 = "SecondMint1111111111111111111111111111111"
        tr.record_buy(W1, M2, now + 10)
        lst = tr.recent_buys(hours=24, now=now + 10)
        assert [x["mint"] for x in lst] == [M2, MINT], lst
        assert lst[0]["count"] == 1 and lst[0]["wallets"][0] == "a"
        assert lst[1]["count"] == 2
        assert tr.window_mints(now=now + 10) == [M2, MINT]
        # outside the 30m window
        tr.record_buy(W1, "OldMint11111111111111111111111111111111", now - 31 * 60)
        assert "OldMint11111111111111111111111111111111" not in tr.window_mints(now=now)
        cfg = sanitize({"preset": "aggressive", "sources": ["smart"]})
        assert cfg["sources"] == ["smart"]
        assert "smart" not in sanitize({"preset": "aggressive"})["sources"]
        f.lists = {"new": [], "stretch": [], "migrated": []}
        eng = AgentEngine(st, f)
        eng.smart_tracker = tr
        eng.rugs._cache[MINT] = (now, {"mint_auth": False, "freeze_auth": False, "top10": 20, "whale_pct": 2, "rugcheck": "ok"})
        # Smart source includes 1-wallet buys; Early (new only) does not pull the smart list
        f.tokens[M2].update({"symbol": "TWO", "source": "smart", "mc_usd": 10000, "liq_usd": 20000, "holders": 60,
                             "top10": 20, "dev_pct": 2, "twitter": "x", "chg_m5": 12, "vol_m5": 2000,
                             "buys_m5": 80, "sells_m5": 20, "created_ms": now * 1000 - 120000})
        st.user(1)
        eng.save_cfg(1, {"verify_entry": False, "preset": "aggressive", "sources": ["smart"]})
        cands = eng.candidates(1)
        assert any(c["mint"] == M2 and c["source"] == "smart" for c in cands), cands
        eng.save_cfg(1, {"verify_entry": False, "preset": "aggressive", "sources": ["new"]})  # no Smart source
        cands2 = eng.candidates(1)
        assert not any(c["source"] == "smart" for c in cands2), cands2
        tr.record_trade(W1, "buy", MINT, now - 60, "sigb", 2.10, 1000)
        pnl = tr.record_trade(W1, "sell", MINT, now, "sigs", 3.05, 1000)
        assert pnl is not None and abs(pnl - 45.238) < 0.02
        act = tr.activity()
        assert act[0]["side"] == "sell" and act[0]["label"] == "a" and abs(act[0]["pnl_pct"] - 45.238) < 0.02
        # hold alert: once per 10 min, no auto-sell
        class Eng:
            def __init__(self): self.msgs = []
            def log(self, uid, kind, msg): self.msgs.append((uid, kind, msg))
        class StHolds(Store):
            def positions(self, uid):
                return [{"mint": MINT, "source": "agent", "symbol": "MOCK"}]
        # reuse same db user
        tr.engine = Eng()
        tr.store.positions = lambda uid: [{"mint": MINT, "source": "agent", "symbol": "MOCK"}]
        st.user(1)
        tr._alert_hold_sale(W1, MINT)
        tr._alert_hold_sale(W1, MINT)  # deduped
        assert len(tr.engine.msgs) == 1 and "sold" in tr.engine.msgs[0][2] and "you hold" in tr.engine.msgs[0][2]
        print("PASS test_smart")
        st.db.close()


if __name__ == "__main__":
    test_smart()
