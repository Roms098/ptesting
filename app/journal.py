"""📓 Decision journal for the GMGN Guide preset: which rule skipped each coin, and what the price did next.

Bookkeeping only, it never changes a trade. One row per coin and rule, with the market cap at that moment. For 6 hours the
first of +60% (the guide's take profit) or -25% (its stop) is recorded, so a rule that filters out winners shows up."""
from __future__ import annotations

import logging
import time

log = logging.getLogger("journal")
UP, DOWN = 1.60, 0.75
WATCH_S = 6 * 3600
KEEP_S = 14 * 86400
LOST_S = 1800             # price not seen for this long before the 6 h ended = outcome unknown
TRACK_EVERY_S = 15
RECENT_N = 30


class Journal:
    def __init__(self, store):
        self.store = store
        with store.lock:
            store.db.executescript("""
            CREATE TABLE IF NOT EXISTS guide_journal(user_id INTEGER, mint TEXT, rule TEXT, symbol TEXT, verdict TEXT, step INTEGER,
              why TEXT, mc REAL, ts REAL, outcome TEXT, PRIMARY KEY(user_id, mint, rule));
            CREATE INDEX IF NOT EXISTS guide_journal_ts ON guide_journal(user_id, ts);
            """)
            store.db.commit()
            rows = store.db.execute("SELECT user_id, mint, rule, verdict, mc, ts, outcome FROM guide_journal").fetchall()
        self._known = {(r["user_id"], r["mint"], r["rule"]): r["verdict"] for r in rows}
        self._open = {(r["user_id"], r["mint"], r["rule"]): {"mc": r["mc"], "ts": r["ts"], "seen": r["ts"]}
                      for r in rows if r["outcome"] is None and r["mc"]}
        self._tracked = self._pruned = 0.0
        self._views: dict[int, tuple] = {}

    def note(self, uid, mint, sym, verdict, step, rule, why, mc, now) -> None:
        self.note_many(uid, [{"mint": mint, "sym": sym, "verdict": verdict, "step": step, "rule": rule, "why": why, "mc": mc}], now)

    def note_many(self, uid: int, rows: list[dict], now: float) -> None:
        """Rows already known are ignored, so a scan every few seconds costs nothing. All new ones share one commit."""
        new = [r for r in rows if self._key(uid, r) not in self._known]
        if not new:
            return
        try:
            with self.store.lock:
                for r in new:
                    key = self._key(uid, r)
                    if r["verdict"] != "wait":        # decided: the coin's "not known yet" rows are over
                        for k in [k for k, v in self._waits(uid, r["mint"])]:
                            self.store.db.execute("DELETE FROM guide_journal WHERE user_id=? AND mint=? AND rule=?", k)
                            self._known.pop(k, None)
                            self._open.pop(k, None)
                    self.store.db.execute("INSERT OR IGNORE INTO guide_journal VALUES(?,?,?,?,?,?,?,?,?,NULL)",
                                          (*key, r["sym"] or "?", r["verdict"], r["step"], r["why"], r["mc"], now))
                    self._known[key] = r["verdict"]
                    if r["mc"]:
                        self._open[key] = {"mc": r["mc"], "ts": now, "seen": now}
                self.store.db.commit()
        except Exception:  # noqa: BLE001 — bookkeeping must never break a trade decision
            log.exception("journal note")

    @staticmethod
    def _key(uid, r):
        return (uid, r["mint"], ("Missing: " if r["verdict"] == "wait" else "") + r["rule"])

    def _waits(self, uid, mint):
        return [(k, v) for k, v in self._known.items() if v == "wait" and k[0] == uid and k[1] == mint]

    def track(self, tokens: dict, now: float, rugged=frozenset()) -> None:
        if now - self._tracked < TRACK_EVERY_S:
            return
        self._tracked = now
        done = []
        for key, o in self._open.items():
            t = tokens.get(key[1]) or {}
            mc, age = t.get("mc_usd"), now - o["ts"]
            out = None
            if age > WATCH_S:
                out = "flat" if o["ts"] + WATCH_S - o["seen"] < LOST_S else "unknown"
            elif key[1] in rugged:
                out = "down"
            elif mc and not t.get("suspect"):
                o["seen"] = now
                out = "up" if mc >= o["mc"] * UP else "down" if mc <= o["mc"] * DOWN else None
            if out:
                done.append((out, *key))
        try:
            with self.store.lock:
                self.store.db.executemany("UPDATE guide_journal SET outcome=? WHERE user_id=? AND mint=? AND rule=?", done)
                if now - self._pruned > 3600:
                    self._pruned = now
                    old = self.store.db.execute("SELECT user_id, mint, rule FROM guide_journal WHERE ts < ?", (now - KEEP_S,)).fetchall()
                    for r in old:
                        self._known.pop(tuple(r), None)
                        self._open.pop(tuple(r), None)
                    self.store.db.execute("DELETE FROM guide_journal WHERE ts < ?", (now - KEEP_S,))
                self.store.db.commit()
        except Exception:  # noqa: BLE001
            log.exception("journal track")
            return
        for _, *key in done:
            self._open.pop(tuple(key), None)

    def view(self, uid: int, now: float | None = None) -> dict | None:
        """Totals per rule, most skips first, and the newest decisions. None while the journal is empty. Cached 30 s."""
        now = time.time() if now is None else now
        hit = self._views.get(uid)
        if hit and 0 <= now - hit[0] < 30:
            return hit[1]
        with self.store.lock:
            rows = [dict(r) for r in self.store.db.execute(
                "SELECT mint, rule, symbol, verdict, step, why, mc, ts, outcome FROM guide_journal WHERE user_id=? ORDER BY ts DESC", (uid,))]
        rules: dict[str, dict] = {}
        n = {"buy": 0, "skip": 0, "wait": 0}
        for r in rows:
            n[r["verdict"]] += 1
            g = rules.setdefault(r["rule"], {"rule": r["rule"], "step": r["step"], "verdict": r["verdict"], "n": 0, "up": 0, "down": 0,
                                             "flat": 0, "unknown": 0, "open": 0})
            g["n"] += 1
            g[(r["outcome"] or ("open" if r["mc"] else "unknown"))] += 1
        out = {**n, "rules": sorted(rules.values(), key=lambda g: (g["verdict"] != "buy", g["verdict"] == "wait", -g["n"])),
               "recent": rows[:RECENT_N]} if rows else None
        self._views[uid] = (now, out)
        return out
