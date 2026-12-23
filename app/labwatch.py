"""⏱ Signal test: bots buy at once. A coin that passes a bot's rules is watched for MIN_S on the side, each
signal in SIGNALS says yes or no, and the price CHECK_S later tells which signal picks better coins. Nothing here changes a buy.
A signal counts as a win only with MIN_COINS coins and a difference far outside luck (Z). Turn one into a buy rule only after that.

Not used by arena Bot #11 (owner's choice) or the Feature of the day pair (a test on a frozen copy of #11). LAB_WATCH=0 turns it off.
"""
from __future__ import annotations

import os
import statistics

MIN_S = float(os.environ.get("LAB_WATCH_S", "10"))     # a coin is watched at least this long
MAX_S = 45.0          # not enough new prices by then = not judged
READS = 2             # new prices needed after the first one (a repeated old price tells nothing)
GAP_S = 25.0          # not seen for this long: dropped
CHECK_S = 300.0       # the price this long after the verdict tells if it was right
KEEP_S = 7 * 86400
MIN_COINS, MIN_SIDE = 100, 25     # different coins needed in all, and on each side, before a signal is judged
Z = 2.6                           # 99%: three signals are looked at again and again, so 95% would find luck too often
CLIP = 50.0                       # one coin counts for at most this many %, so a single moonshot can't decide it
FOLLOW_MAX = 40                   # coins kept fresh for the test at most

# start / end = the coin when it passed the rules / at the end of the watch
SIGNALS = {
    "deep": ("Deep pool", "pool is 15% or more of the market cap",
             lambda a, b: b["liq"] >= 0.15 * b["mc"] if b.get("liq") is not None and b.get("mc") else None),
    "grow": ("Growing buying", "more new buys than new sells during the watch",
             lambda a, b: b["buys_m5"] - a["buys_m5"] > b["sells_m5"] - a["sells_m5"]
             if None not in (a.get("buys_m5"), a.get("sells_m5"), b.get("buys_m5"), b.get("sells_m5")) else None),
}

SCHEMA = """CREATE TABLE IF NOT EXISTS lab_signal(id INTEGER PRIMARY KEY AUTOINCREMENT, ts REAL, mint TEXT, symbol TEXT, wait_s REAL,
  start_px REAL, px REAL, deep INTEGER, grow INTEGER, after_pct REAL);
CREATE INDEX IF NOT EXISTS ix_lab_signal_ts ON lab_signal(ts);"""


def on() -> bool:
    return os.environ.get("LAB_WATCH", "log").strip().lower() not in ("0", "false", "off", "no")


def judge(rows: list[tuple]) -> dict:
    """rows = [(mint, yes?, % after)]. One value per coin and side, so a coin seen ten times counts once."""
    side = {True: {}, False: {}}
    for m, yes, pct in rows:
        side[bool(yes)].setdefault(m, []).append(max(-CLIP, min(CLIP, pct)))
    a, b = ([statistics.mean(v) for v in side[k].values()] for k in (True, False))
    out = {"yes": {"n": len(a), "avg": round(statistics.mean(a), 1) if a else None},
           "no": {"n": len(b), "avg": round(statistics.mean(b), 1) if b else None}, "result": "collecting"}
    if len({r[0] for r in rows}) >= MIN_COINS and min(len(a), len(b)) >= MIN_SIDE:
        diff = statistics.mean(a) - statistics.mean(b)
        err = Z * (statistics.variance(a) / len(a) + statistics.variance(b) / len(b)) ** 0.5
        out["result"] = "wins" if diff > err else "worse" if diff < -err else "no clear difference"
    return out


class Watch:
    def __init__(self, store):
        self.store = store
        self.test: dict[str, dict] = {}         # mint -> {"t0", "seen", "ts", "n", "start"}: coins in the signal test now
        self._view: tuple[float, dict] | None = None
        store.db.executescript(SCHEMA)
        store.db.commit()
        self._swept = 0.0

    def note(self, ok: list[dict], now: float) -> None:
        """ok = coins that pass every rule of a bot now: follow the new ones."""
        for c in ok:
            if c["mint"] not in self.test and len(self.test) < FOLLOW_MAX:
                self.test[c["mint"]] = {"t0": now, "seen": now, "ts": c.get("px_ts") or now, "n": 0, "start": dict(c)}

    def step(self, now: float, cands: dict[str, dict]) -> None:
        """Follow the coins in the signal test, whether a bot bought them or not."""
        for m, x in list(self.test.items()):
            c = cands.get(m)
            if c:
                x["seen"], ts = now, c.get("px_ts") or now
                if ts > x["ts"] + 1:
                    x["ts"], x["n"] = ts, x["n"] + 1
                if now - x["t0"] >= MIN_S and x["n"] >= READS:
                    self.test.pop(m)
                    if not self.store.q("SELECT 1 FROM lab_signal WHERE mint=? AND ts>?", m, now - CHECK_S):
                        s = {k: f(x["start"], c) for k, (_, _, f) in SIGNALS.items()}
                        self.store.x("INSERT INTO lab_signal(ts,mint,symbol,wait_s,start_px,px,deep,grow) VALUES(?,?,?,?,?,?,?,?)", now, m,
                                     c.get("symbol"), round(now - x["t0"], 1), x["start"]["price"], c["price"], s["deep"], s["grow"])
                    continue
            if now - x["seen"] > GAP_S or now - x["t0"] > MAX_S:
                self.test.pop(m)                # no new prices: nothing to judge

    def check(self, now: float, price) -> None:
        """Fill in what happened CHECK_S after each note. price(mint) -> a usable price, 0 for an empty pool, None = unknown."""
        for r in self.store.q("SELECT id, mint, px FROM lab_signal WHERE after_pct IS NULL AND ts<=? AND ts>?", now - CHECK_S, now - CHECK_S - 120):
            px = price(r["mint"])
            if px is not None and r["px"]:
                self.store.x("UPDATE lab_signal SET after_pct=? WHERE id=?", round((px / r["px"] - 1) * 100, 2), r["id"])
        if now - self._swept > 60:
            self._swept = now
            self.store.x("DELETE FROM lab_signal WHERE ts<?", now - KEEP_S)

    def mints(self, now: float) -> set[str]:
        """Coins being watched now, or waiting for their later price: the feed refreshes them first."""
        wait = self.store.q("SELECT DISTINCT mint FROM lab_signal WHERE after_pct IS NULL AND ts>? ORDER BY ts LIMIT ?", now - CHECK_S - 120, FOLLOW_MAX)
        return set(self.test) | {r["mint"] for r in wait}

    def view(self, now: float) -> dict:
        if self._view and 0 <= now - self._view[0] < 30:
            return self._view[1]
        rows = self.store.q("SELECT mint, deep, grow, after_pct, ts FROM lab_signal")
        done = [r for r in rows if r["after_pct"] is not None]
        out = {"mode": "log", "min_s": MIN_S, "check_m": int(CHECK_S / 60), "need": MIN_COINS, "coins": len({r["mint"] for r in done}),
               "lost": sum(r["after_pct"] is None and r["ts"] < now - CHECK_S - 120 for r in rows), "total": len(self.test),
               "signals": [{"key": k, "label": label, "about": about, **judge([(r["mint"], r[k], r["after_pct"]) for r in done if r[k] is not None])}
                           for k, (label, about, _) in SIGNALS.items()]}
        self._view = (now, out)
        return out
