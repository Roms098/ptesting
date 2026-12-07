"""Smart wallets: address validation, buy parsing, signal threshold. No network."""
import os, tempfile, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""

from app.smart import check_address, parse_buys, signal_counts, SmartTracker, SOL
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
    assert parse_buys(tx(W1, 1000, 0, 1_500_000_000, 2_000_000_000), W1) == []  # sell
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
        cfg = sanitize({"preset": "early", "sources": ["smart"]})
        assert cfg["sources"] == ["smart"]
        assert "smart" not in sanitize({"preset": "early"})["sources"]
        f.lists = {"new": [], "stretch": [], "migrated": []}
        eng = AgentEngine(st, f)
        eng.smart_tracker = tr
        eng.rugs._cache[MINT] = (now, {"mint_auth": False, "freeze_auth": False, "top10": 20, "whale_pct": 2, "rugcheck": "ok"})
        # Smart source includes 1-wallet buys; Early (new only) does not pull the smart list
        f.tokens[M2].update({"symbol": "TWO", "source": "smart", "mc_usd": 10000, "liq_usd": 20000, "holders": 60,
                             "top10": 20, "dev_pct": 2, "twitter": "x", "chg_m5": 12, "vol_m5": 2000,
                             "buys_m5": 80, "sells_m5": 20, "created_ms": now * 1000 - 120000})
        st.user(1)
        eng.save_cfg(1, {"preset": "early", "sources": ["smart"]})
        cands = eng.candidates(1)
        assert any(c["mint"] == M2 and c["source"] == "smart" for c in cands), cands
        eng.save_cfg(1, {"preset": "early", "sources": ["new"]})  # Early default, no Smart source
        cands2 = eng.candidates(1)
        assert not any(c["source"] == "smart" for c in cands2), cands2
        print("PASS test_smart")
        st.db.close()


if __name__ == "__main__":
    test_smart()
