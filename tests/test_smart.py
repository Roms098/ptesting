"""Smart wallets: address validation, buy parsing, signal threshold. No network."""
import os, tempfile, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""

from app.smart import check_address, parse_buys, signal_counts, SmartTracker, SOL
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
        print("PASS test_smart")
        st.db.close()


if __name__ == "__main__":
    test_smart()
