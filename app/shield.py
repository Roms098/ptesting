"""Scam shield: remembers coins the Agent skipped for rug reasons and counts how many of them later really rugged.

Read-only bookkeeping: it never blocks or allows a trade. rugrisk calls note_rug() when a coin hits a hard rug signal."""
from __future__ import annotations

import logging
import time

log = logging.getLogger("shield")
KEEP_ROWS = 2000            # rows kept per user
RECENT_N = 6

SCHEMA = """
CREATE TABLE IF NOT EXISTS shield_skips(
  user_id INTEGER, mint TEXT, symbol TEXT, size_sol REAL, ts REAL, rugged_ts REAL,
  PRIMARY KEY(user_id, mint));
"""

_store = None


def reset() -> None:
    global _store
    _store = None


def attach(store) -> None:
    global _store
    with store.lock:
        store.db.executescript(SCHEMA)
        store.db.commit()
    _store = store


def note_skip(uid: int, mint: str, symbol: str, size_sol: float, now: float | None = None) -> None:
    if _store is None or not mint:
        return
    now = time.time() if now is None else now
    try:
        with _store.lock:
            _store.db.execute("INSERT OR IGNORE INTO shield_skips(user_id, mint, symbol, size_sol, ts) VALUES(?,?,?,?,?)",
                              (uid, mint, symbol or "?", float(size_sol or 0), now))
            _store.db.execute("DELETE FROM shield_skips WHERE user_id=? AND rowid NOT IN "
                              "(SELECT rowid FROM shield_skips WHERE user_id=? ORDER BY ts DESC LIMIT ?)", (uid, uid, KEEP_ROWS))
            _store.db.commit()
    except Exception:  # noqa: BLE001 — bookkeeping must never break a trade decision
        log.exception("shield note_skip failed")


def note_rug(mint: str, now: float | None = None) -> None:
    if _store is None or not mint:
        return
    now = time.time() if now is None else now
    try:
        with _store.lock:
            _store.db.execute("UPDATE shield_skips SET rugged_ts=? WHERE mint=? AND rugged_ts IS NULL", (now, mint))
            _store.db.commit()
    except Exception:  # noqa: BLE001
        log.exception("shield note_rug failed")


def view(uid: int) -> dict:
    out = {"skipped": 0, "later_rugged": 0, "sol_kept": 0.0, "recent": []}
    if _store is None:
        return out
    with _store.lock:
        r = _store.db.execute("SELECT COUNT(*) n, SUM(rugged_ts IS NOT NULL) r, "
                              "SUM(CASE WHEN rugged_ts IS NOT NULL THEN size_sol ELSE 0 END) s "
                              "FROM shield_skips WHERE user_id=?", (uid,)).fetchone()
        rec = _store.db.execute("SELECT symbol, size_sol, ts, rugged_ts FROM shield_skips WHERE user_id=? AND rugged_ts IS NOT NULL "
                                "ORDER BY rugged_ts DESC LIMIT ?", (uid, RECENT_N)).fetchall()
    out["skipped"] = int(r[0] or 0)
    out["later_rugged"] = int(r[1] or 0)
    out["sol_kept"] = round(float(r[2] or 0), 4)
    out["recent"] = [dict(x) for x in rec]
    return out
