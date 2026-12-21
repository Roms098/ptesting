"""The 20-bot Orderflow arena is closed unless LAB_OFARENA=1 (it slowed the desk on the phone)."""
import os
import tempfile

from app import lablive


def _open(tmp):
    lab = lablive.LabLive(type("F", (), {"tokens": {}, "lists": {}})(), None, None, path=os.path.join(tmp, "lab.db"))
    lab.open()
    return lab


def test_orderflow_arena_closed_by_default(monkeypatch):
    monkeypatch.delenv("LAB_OFARENA", raising=False)
    with tempfile.TemporaryDirectory() as tmp:
        lab = _open(tmp)
        assert lab.ofarena is None and lab.arena is not None
        lab.conn.close()


def test_orderflow_arena_opens_with_switch(monkeypatch):
    monkeypatch.setenv("LAB_OFARENA", "1")
    with tempfile.TemporaryDirectory() as tmp:
        lab = _open(tmp)
        assert lab.ofarena is not None
        lab.conn.close()
