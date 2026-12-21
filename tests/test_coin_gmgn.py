"""GMGN-style token page extras: sniper / top-trader holder tags, LP + authority safety line, 4h / 1d candles."""
from app import coin


def test_holder_tags_mark_snipers_and_top_traders():
    h = {"owner": "W1", "address": "A1"}
    assert coin.holder_tags(h, set(), None, set(), snipers={"W1"}, top={"W1"}) == ["Sniper", "Top"]


def test_holder_tags_default_args_keep_old_behaviour():
    assert coin.holder_tags({"owner": "D", "insider": True}, set(), "D", set()) == ["Dev", "Insider"]


def test_early_buyers_only_buys_inside_the_launch_window():
    created = 1000.0
    trades = [
        {"ts": 1005, "side": "buy", "wallet": "fast"},
        {"ts": 1010, "side": "sell", "wallet": "seller"},
        {"ts": 1000 + coin.SNIPER_WINDOW_S + 1, "side": "buy", "wallet": "late"},
        {"ts": 1002, "side": "buy", "wallet": None},
    ]
    assert coin.early_buyers(trades, created) == {"fast"}


def test_early_buyers_without_launch_time_is_empty():
    assert coin.early_buyers([{"ts": 1, "side": "buy", "wallet": "x"}], None) == set()


def test_safety_reads_lp_lock_and_authorities():
    rep = {"mintAuthority": None, "freezeAuthority": "F", "markets": [{"lp": {"lpLockedPct": 40}}, {"lp": {"lpLockedPct": 99.6}}]}
    assert coin.safety(rep, {}) == {"lp_locked_pct": 99.6, "mint_auth": False, "freeze_auth": True}


def test_safety_falls_back_to_feed_flags_and_unknowns():
    assert coin.safety(None, {"mint_auth": True}) == {"lp_locked_pct": None, "mint_auth": True, "freeze_auth": None}


def test_four_hour_and_daily_candles_exist():
    assert coin.TF["240"] == ("hour", 4) and coin.TF["1440"] == ("day", 1)
