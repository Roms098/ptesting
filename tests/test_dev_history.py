"""Dev rug history: a coin the rug filter saw rug (hard reason) is remembered by its dev wallet; that dev's next
coin is flagged RUG ("dev rugged N coin(s) before"), so Pulse hides it and the Agent's rug filter skips it."""
import os
import tempfile
import time

from app import devhistory, rugrisk
from app.store import Store

NOW = time.time()


def tok(mint, creator="DEV1", **kw):
    t = {"mint": mint, "symbol": mint.upper(), "creator": creator, "mc_usd": 20000, "liq_usd": 15000,
         "created_ms": (NOW - 600) * 1000, "top10": 20, "dev_pct": 2, "source": "live"}
    t.update(kw)
    return t


def test_records_a_rug_and_flags_the_devs_next_coin():
    with tempfile.TemporaryDirectory() as d:
        devhistory.attach(Store(os.path.join(d, "t.db")))
        rugged = tok("old1", alert_rug=True)
        rr = rugrisk.assess_tok(rugged, NOW)
        assert rr["level"] == "rug"
        assert devhistory.prior_rugs("DEV1", "new1") == [("old1", "OLD1")]
        nxt = rugrisk.assess(tok("new1"), NOW)
        assert nxt["level"] == "rug" and any("rugged 1 coin" in h for h in nxt["hard"])
        clean = rugrisk.assess(tok("other", creator="DEV2"), NOW)
        assert any(s["k"] == "dev_history" and s["status"] == "ok" for s in clean["signals"])
        devhistory.reset()


def test_history_survives_a_restart_and_does_not_chain():
    with tempfile.TemporaryDirectory() as d:
        p = os.path.join(d, "t.db")
        devhistory.attach(Store(p))
        rugrisk.assess_tok(tok("old1", dead_pool=True), NOW)
        devhistory.reset()
        devhistory.attach(Store(p))                       # restart: loaded from the database
        assert devhistory.prior_rugs("DEV1", "x") == [("old1", "OLD1")]
        rugrisk.assess_tok(tok("new1"), NOW)              # flagged only by history: not recorded as a rug itself
        assert devhistory.prior_rugs("DEV1", "zzz") == [("old1", "OLD1")]
        devhistory.reset()


def test_unknown_dev_is_unknown_not_ok():
    devhistory.reset()
    sig = [s for s in rugrisk.assess(tok("a", creator=None), NOW)["signals"] if s["k"] == "dev_history"]
    assert sig and sig[0]["status"] == "unknown"


def test_echo_names_the_dev_history_in_chat():
    from app import deskroom as dr
    import tempfile as tf
    with tf.TemporaryDirectory() as d:
        devhistory.attach(Store(os.path.join(d, "t.db")))
        rugrisk.assess_tok(tok("old1", alert_rug=True), NOW)
        lines = dr.signal_thread(tok("new1", whale_sol=5.0), ["new", "whale"], NOW)
        echo = [x for w, x in lines if w == "echo"][0]
        assert "already rugged 1 coin" in echo and "skip" in echo.lower(), echo
        assert "SKIP" in lines[-1][1]
        assert "dev wallet" not in [x for w, x in lines if w == "mira"][0]      # Mira doesn't repeat Echo
        devhistory.reset()
