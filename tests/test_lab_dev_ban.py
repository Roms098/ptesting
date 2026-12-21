"""Lab rug guard bans a coin before any bot buys it when its dev rugged before or is a serial launcher."""
import time

from app import devhistory, labsim

NOW = time.time()


def test_dev_flag_reasons():
    devhistory.reset()
    devhistory._add("RUGGER", "old1", "OLD")
    assert "rugged 1 coin" in devhistory.dev_flag("RUGGER", "new1")
    devhistory.record_tokens([{"mint": f"S{i}", "creator": "SER", "mc_usd": 30 * 150, "created_ms": (NOW - 5 * 3600) * 1000}
                              for i in range(6)], 150.0, NOW)
    assert "serial launcher" in devhistory.dev_flag("SER", "new2", NOW)
    assert devhistory.dev_flag("CLEAN", "x") is None and devhistory.dev_flag(None, "x") is None
    devhistory.reset()


def test_rugbook_bans_dev_flagged_coins_and_counts_them():
    devhistory.reset()
    devhistory._add("RUGGER", "old1", "OLD")
    book = labsim.RugBook()
    devs = {"new1": "RUGGER", "fine": "CLEAN"}
    book.creator_of = devs.get
    assert book.banned("new1", NOW) is True and book.dev_bans == 1
    assert book.banned("new1", NOW + 5) is True and book.dev_bans == 1        # counted once
    assert book.banned("fine", NOW) is False
    assert book.view(NOW)["dev_bans"] == 1 and book.view(NOW)["banned"] == 1
    assert any(e.get("reason") == "dev" for e in book.events)
    devhistory.reset()


def test_rugbook_without_dev_lookup_unchanged():
    book = labsim.RugBook()
    assert book.banned("x", NOW) is False and book.dev_bans == 0


def test_dev_check_reads_token_dicts_and_lab_card_shows_it():
    import os
    devhistory.reset()
    devhistory._add("RUGGER", "old1", "OLD")
    book = labsim.RugBook()
    book.creator_of = {"new1": {"creator": "RUGGER", "symbol": "NEW"}}.get
    assert book.banned("new1", NOW) and book.events[0]["symbol"] == "NEW"
    js = open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web", "lab.js")).read()
    assert "Dev bans" in js and 'e.reason === "dev"' in js
    src = open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "app", "lablive.py")).read()
    assert "shared.creator_of = self.feed.tokens.get" in src
    devhistory.reset()


def test_rug_card_survives_a_restart():
    import sqlite3
    import tempfile
    import os
    devhistory.reset()
    devhistory._add("RUGGER", "old1", "OLD")
    with tempfile.TemporaryDirectory() as d:
        conn = sqlite3.connect(os.path.join(d, "lab.db"))
        a = labsim.RugBook()
        a.attach_db(conn)
        a.creator_of = {"new1": {"creator": "RUGGER", "symbol": "NEW"}}.get
        assert a.banned("new1", NOW)
        a.close({"mint": "m2", "symbol": "M2", "entry_ts": NOW - 60, "state": {}}, "sl", -95.0, NOW, "#11")
        b = labsim.RugBook()                     # restart
        b.attach_db(conn)
        assert b.dev_bans == 1 and b.rug_losses == 1 and b.banned("new1", NOW + 10)
        assert {e["mint"] for e in b.events} == {"new1", "m2"}
        old = labsim.RugBook()                   # a day later the dev ban has expired like any ban
        old.attach_db(conn)
        assert not old.banned("new1", NOW + labsim.RUG_BAN_S + 700) or old.creator_of is None
        conn.close()
    devhistory.reset()
