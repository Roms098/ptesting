"""Dev rug history (PAPER desk). When the rug filter sees a coin actually rug (a hard reason: pool drained, liquidity
crashed, dev dumped its bag, alert tracker marked it), the coin's dev wallet is remembered. rugrisk.assess then flags
that dev's other coins: "dev rugged N coin(s) before" (hard), so Pulse hides them and the Agent's rug filter skips them.

Only coins the desk itself saw are counted; the book starts empty and grows. A coin flagged only by this history is
never recorded as a rug itself (no chain reactions)."""
from __future__ import annotations

import logging
import time

log = logging.getLogger("devhistory")

HISTORY_REASON = "rugged"          # text in the hard reason this module adds (used to skip chain recording)
_book: dict[str, list[tuple[str, str]]] = {}   # creator -> [(mint, symbol)]
_seen: set[str] = set()                         # mints already recorded
_store = None


def attach(store) -> None:
    """Use the desk database (table dev_rugs) and load what was recorded before."""
    global _store
    _store = store
    with store.lock:
        store.db.execute("CREATE TABLE IF NOT EXISTS dev_rugs (mint TEXT PRIMARY KEY, creator TEXT NOT NULL, symbol TEXT,"
                         " ts REAL, why TEXT)")
        store.db.execute("CREATE INDEX IF NOT EXISTS dev_rugs_creator ON dev_rugs(creator)")
        store.db.commit()
        rows = store.db.execute("SELECT mint, creator, symbol FROM dev_rugs").fetchall()
    for r in rows:
        _add(r["creator"], r["mint"], r["symbol"] or "?")


def reset() -> None:
    """Forget everything in memory (tests, restart)."""
    global _store
    _book.clear()
    _seen.clear()
    _store = None


def _add(creator: str, mint: str, symbol: str) -> None:
    if mint in _seen:
        return
    _seen.add(mint)
    _book.setdefault(creator, []).append((mint, symbol))


def note_rug(t: dict, hard: list[str]) -> None:
    """Record a coin that rugged, by its dev wallet. Ignores coins flagged only by dev history."""
    creator, mint = t.get("creator"), t.get("mint")
    real = [h for h in hard or [] if not h.startswith("dev " + HISTORY_REASON)]
    if not creator or not mint or not real or mint in _seen:
        return
    sym = t.get("symbol") or "?"
    _add(creator, mint, sym)
    if _store is not None:
        try:
            with _store.lock:
                _store.db.execute("INSERT OR IGNORE INTO dev_rugs (mint, creator, symbol, ts, why) VALUES (?, ?, ?, ?, ?)",
                                  (mint, creator, sym, time.time(), real[0][:160]))
                _store.db.commit()
        except Exception:  # noqa: BLE001  never break a badge over a history write
            log.exception("dev history write")


def prior_rugs(creator: str | None, mint: str | None) -> list[tuple[str, str]]:
    """Coins this dev rugged before (other than this one)."""
    if not creator:
        return []
    return [x for x in _book.get(creator, []) if x[0] != mint]
