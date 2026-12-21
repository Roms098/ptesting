"""GMGN-style copy of picked wallets: copy_wallets limits Copy Trade buys and copy sells to the wallets the owner chose."""
import asyncio
import tempfile
import time

from app.agent import default_cfg, sanitize
from tests.test_copy_trade import MINT, OTHER, W1, W2, _open_copy_position, _sells, coin, setup


def test_copy_wallets_default_empty_and_sanitized():
    assert default_cfg("copy")["copy_wallets"] == []
    s = sanitize({"preset": "copy", "copy_wallets": [W1, "not-an-address", W1, W2, 5]})
    assert s["copy_wallets"] == [W1, W2]
    many = sanitize({"preset": "copy", "copy_wallets": [W1] + [W2] * 3 + ["x"] * 20})
    assert many["copy_wallets"] == [W1, W2]
    assert sanitize({"preset": "copy", "copy_wallets": "nope"})["copy_wallets"] == []


def test_buys_by_returns_only_picked_wallets_inside_window():
    now = time.time()
    with tempfile.TemporaryDirectory() as d:
        st, f, tr, eng = setup(d, (W1, W2))
        tr.record_buy(W1, MINT, now - 30)
        tr.record_buy(W2, OTHER, now - 20)
        tr.record_buy(W1, OTHER, now - 900)
        assert tr.buys_by([W1], now - 180) == [MINT]
        assert tr.buys_by([W1, W2], now - 180) == [OTHER, MINT]
        assert tr.buys_by([], now - 180) == []
        st.db.close()


def test_candidates_only_copy_picked_wallet_buys():
    now = time.time()
    with tempfile.TemporaryDirectory() as d:
        st, f, tr, eng = setup(d, (W1, W2))
        tr.record_buy(W1, MINT, now - 30)
        tr.record_buy(W2, OTHER, now - 20)
        tr.recent_buys(now=now)
        f.tokens[MINT].update(coin(MINT, now))
        f.tokens[OTHER].update(coin(OTHER, now))
        eng.save_cfg(1, {"preset": "copy", "verify_entry": False, "copy_wallets": [W2]})
        mints = {c["mint"] for c in eng.candidates(1)}
        assert OTHER in mints and MINT not in mints
        eng.save_cfg(1, {"copy_wallets": []})            # empty list = old behaviour: every tracked wallet
        assert {MINT, OTHER} <= {c["mint"] for c in eng.candidates(1)}
        st.db.close()


def test_copy_sell_ignores_wallets_not_picked():
    now = time.time()
    with tempfile.TemporaryDirectory() as d:
        st, f, tr, eng = setup(d, (W1, W2))
        f.tokens[MINT] = coin(MINT, now)
        _open_copy_position(st, f, eng, now - 60, copy_wallets=[W1])
        tr.record_trade(W2, "sell", MINT, now - 30, "s2", 1.0, 10)    # not a picked wallet
        asyncio.run(eng.tick_user(1))
        assert st.position(1, MINT) and not _sells(eng), eng.logs(1)
        tr.record_trade(W1, "sell", MINT, now - 10, "s1", 1.0, 10)    # picked wallet sells
        asyncio.run(eng.tick_user(1))
        assert not st.position(1, MINT) and _sells(eng)
        st.db.close()


def test_ui_has_copy_wallet_button_and_remove_chip():
    import os
    web = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web")
    ld = open(os.path.join(web, "leaders.js")).read()
    ag = open(os.path.join(web, "agent.js")).read()
    assert "data-ldcopyw" in ld and "copy_wallets: next" in ld and "/api/leaders/add" in ld
    assert "data-aacw" in ag and "copy_wallets: left" in ag
