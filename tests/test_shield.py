"""Scam shield: coins the Agent skipped for rug reasons, and how many of those later really rugged."""
import sqlite3
import threading

from app import shield


class _Store:
    def __init__(self):
        self.db = sqlite3.connect(":memory:", check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.lock = threading.RLock()


def setup_function(_):
    shield.reset()


def test_skip_then_rug_counts_as_dodged():
    shield.attach(_Store())
    shield.note_skip(1, "M1", "AAA", 0.25, now=100)
    shield.note_skip(1, "M2", "BBB", 0.25, now=101)
    shield.note_rug("M1", now=200)
    v = shield.view(1)
    assert v["skipped"] == 2
    assert v["later_rugged"] == 1
    assert v["sol_kept"] == 0.25
    assert v["recent"][0]["symbol"] == "AAA"


def test_rug_without_skip_is_ignored_and_view_per_user():
    shield.attach(_Store())
    shield.note_rug("ZZ", now=5)
    shield.note_skip(2, "M1", "AAA", 0.1, now=6)
    assert shield.view(1)["skipped"] == 0
    assert shield.view(2)["later_rugged"] == 0


def test_survives_restart():
    st = _Store()
    shield.attach(st)
    shield.note_skip(1, "M1", "AAA", 0.2, now=1)
    shield.note_rug("M1", now=2)
    shield.reset()
    shield.attach(st)
    assert shield.view(1)["later_rugged"] == 1


def test_no_store_is_safe():
    shield.note_skip(1, "M1", "AAA", 0.2)
    shield.note_rug("M1")
    assert shield.view(1)["skipped"] == 0
