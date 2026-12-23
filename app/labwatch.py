"""⏱ Signal test (default, LAB_WATCH=log): bots buy at once. A coin that passes a bot's rules is watched for MIN_S on the side, each
signal in SIGNALS says yes or no, and the price CHECK_S later tells which signal picks better coins. Nothing here changes a buy.
A signal counts as a win only with MIN_COINS coins and a difference far outside luck (Z). Turn one into a buy rule only after that.

Watch before buying (LAB_WATCH=1): the first try, off since Dec 23: on 45 min of live prices it did no better than buying at once.
A coin that passes a Lab bot's rules is watched for at least MIN_S before that bot may buy it. It buys as soon as the short price path agrees (holding or rising, buyers and pool still there), skips when the coin falls, runs away or
loses its pool, and gives up after MAX_S. This is a short filter, not a forecast: nobody can know the next move. So every verdict is
logged with the price CHECK_S later, for bought AND skipped coins, and the Lab page shows both. If skipped coins do as well as bought
ones, the watch does not help.

Not used by arena Bot #11 (owner's choice) or the Feature of the day pair (a test on a frozen copy of #11). LAB_WATCH=0 turns all of it off.
"""
from __future__ import annotations

import os
import statistics

MIN_S = float(os.environ.get("LAB_WATCH_S", "10"))     # never buys sooner than this after the rules first passed
MAX_S = 45.0          # no clear answer by then = skip
READS = 2             # new prices needed after the first one (a repeated old price tells nothing)
GAP_S = 25.0          # not looked at for this long (bot was full, coin left the rules): start again
REST_S = 120.0        # a skipped coin is left alone this long by that bot
FALL_PCT = 3.0        # skip: this far under the price at the start of the watch
RUN_PCT = 12.0        # skip: already this far above it, buying now is chasing
POOL_PCT = 8.0        # skip: the pool shrank this much
HOLD_PCT = 0.0        # buy: at least this much above the start ...
STEP_PCT = -0.5       # ... and the newest step is not down more than this
BUYERS_DROP = 0.05    # ... and the buy share did not fall more than this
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

SCHEMA = """CREATE TABLE IF NOT EXISTS lab_watch(id INTEGER PRIMARY KEY AUTOINCREMENT, ts REAL, bot TEXT, mint TEXT, symbol TEXT,
  verdict TEXT, why TEXT, wait_s REAL, start_px REAL, px REAL, after_pct REAL);
CREATE INDEX IF NOT EXISTS ix_lab_watch_ts ON lab_watch(ts);
CREATE TABLE IF NOT EXISTS lab_signal(id INTEGER PRIMARY KEY AUTOINCREMENT, ts REAL, mint TEXT, symbol TEXT, wait_s REAL,
  start_px REAL, px REAL, deep INTEGER, grow INTEGER, after_pct REAL);
CREATE INDEX IF NOT EXISTS ix_lab_signal_ts ON lab_signal(ts);"""


def mode() -> str:
    """"log" = buy at once and test the signals on the side, "buy" = watch before buying, "" = off."""
    v = os.environ.get("LAB_WATCH", "log").strip().lower()
    return "" if v in ("0", "false", "off", "no") else "buy" if v in ("1", "true", "on", "yes", "buy") else "log"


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


def verdict(path: list[tuple], age_s: float) -> tuple[str, str]:
    """path = [(ts, price, pool, buy share)], oldest first, one entry per NEW price. -> ("buy" | "skip" | "wait", why)."""
    (_, p0, liq0, br0), (_, px, liq, br) = path[0], path[-1]
    move = (px / p0 - 1) * 100
    if liq0 and liq is not None and liq <= liq0 * (1 - POOL_PCT / 100):
        return "skip", "pool shrinking"
    if move <= -FALL_PCT:
        return "skip", "falling"
    if move >= RUN_PCT:
        return "skip", "ran away"
    if age_s >= MIN_S and len(path) > READS:
        step = (px / path[-2][1] - 1) * 100
        if move >= HOLD_PCT and step >= STEP_PCT and (br is None or br0 is None or br >= br0 - BUYERS_DROP):
            return "buy", f"{move:+.1f}% in {age_s:.0f}s"
    return ("skip", "no clear move") if age_s >= MAX_S else ("wait", "")


class Watch:
    def __init__(self, store, gate: bool = False):
        self.store, self.gate = store, gate
        self.test: dict[str, dict] = {}         # mint -> {"t0", "seen", "ts", "n", "start"}: coins in the signal test now
        self._view: tuple[float, dict] | None = None
        store.db.executescript(SCHEMA)
        store.db.commit()
        self.w: dict[tuple, dict] = {}          # (bot, mint) -> {"t0", "seen", "path", "symbol"}
        self.rest: dict[tuple, float] = {}
        self._swept = 0.0

    def ready(self, bot: str, ok: list[dict], now: float) -> list[dict]:
        """ok = coins that pass every rule of `bot` now. -> the ones it may buy now. The rest are watched or skipped."""
        if not self.gate:
            for c in ok:
                if c["mint"] not in self.test and len(self.test) < FOLLOW_MAX:
                    self.test[c["mint"]] = {"t0": now, "seen": now, "ts": c.get("px_ts") or now, "n": 0, "start": dict(c)}
            return ok
        keep, out = {c["mint"] for c in ok}, []
        for k in [k for k in self.w if k[0] == bot and k[1] not in keep]:
            x = self.w.pop(k)                   # stopped passing the bot's own rules while watched
            if now - x["seen"] <= GAP_S:
                self._log(bot, k[1], x, "skip", "left the bot's rules", now)
        for c in ok:
            k = (bot, c["mint"])
            if now < self.rest.get(k, 0):
                continue
            x, ts = self.w.get(k), c.get("px_ts") or now
            point = (ts, c["price"], c.get("liq"), c.get("buy_ratio"))
            if x is None or now - x["seen"] > GAP_S:
                self.w[k] = {"t0": now, "seen": now, "path": [point], "symbol": c.get("symbol")}
                continue
            x["seen"] = now
            if ts > x["path"][-1][0] + 1:
                x["path"].append(point)
            v, why = verdict(x["path"], now - x["t0"])
            if v == "buy":
                x["why"] = why
                out.append(c)
            elif v == "skip":
                self.w.pop(k)
                self.rest[k] = now + REST_S
                self._log(bot, c["mint"], x, "skip", why, now)
        return out

    def bought(self, bot: str, c: dict, now: float) -> None:
        x = self.w.pop((bot, c["mint"]), None)
        if x:
            self._log(bot, c["mint"], x, "buy", x.get("why", ""), now)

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

    def _log(self, bot, mint, x, v, why, now) -> None:
        """One line per coin and verdict in CHECK_S: many bots watch the same coin and would count it many times."""
        if self.store.q("SELECT 1 FROM lab_watch WHERE mint=? AND verdict=? AND ts>?", mint, v, now - CHECK_S):
            return
        self.store.x("INSERT INTO lab_watch(ts,bot,mint,symbol,verdict,why,wait_s,start_px,px) VALUES(?,?,?,?,?,?,?,?,?)",
                     now, bot, mint, x["symbol"], v, why, round(now - x["t0"], 1), x["path"][0][1], x["path"][-1][1])

    def check(self, now: float, price) -> None:
        """Fill in what happened CHECK_S after each verdict. price(mint) -> a usable price, 0 for an empty pool, None = unknown."""
        for t in ("lab_watch", "lab_signal"):
            for r in self.store.q(f"SELECT id, mint, px FROM {t} WHERE after_pct IS NULL AND ts<=? AND ts>?", now - CHECK_S, now - CHECK_S - 120):
                px = price(r["mint"])
                if px is not None and r["px"]:
                    self.store.x(f"UPDATE {t} SET after_pct=? WHERE id=?", round((px / r["px"] - 1) * 100, 2), r["id"])
        if now - self._swept > 60:
            self._swept = now
            self.rest = {k: t for k, t in self.rest.items() if t > now}
            self.w = {k: x for k, x in self.w.items() if now - x["seen"] <= 600}
            self.store.x("DELETE FROM lab_watch WHERE ts<?", now - KEEP_S)
            self.store.x("DELETE FROM lab_signal WHERE ts<?", now - KEEP_S)

    def mints(self, now: float) -> set[str]:
        """Coins being watched now, or waiting for their later price: the feed refreshes them first."""
        if not self.gate:
            wait = self.store.q("SELECT DISTINCT mint FROM lab_signal WHERE after_pct IS NULL AND ts>? ORDER BY ts LIMIT ?", now - CHECK_S - 120, FOLLOW_MAX)
            return set(self.test) | {r["mint"] for r in wait}
        return {k[1] for k, x in list(self.w.items()) if now - x["seen"] <= GAP_S}

    def signal_view(self, now: float) -> dict:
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

    def view(self, now: float) -> dict:
        if not self.gate:
            return self.signal_view(now)
        rows = {}
        for k, x in list(self.w.items()):
            if now - x["seen"] <= GAP_S:
                r = rows.setdefault(k[1], {"mint": k[1], "symbol": x["symbol"], "age_s": 0, "move_pct": 0.0, "bots": 0})
                r["bots"] += 1
                if now - x["t0"] >= r["age_s"]:
                    r.update(age_s=int(now - x["t0"]), move_pct=round((x["path"][-1][1] / x["path"][0][1] - 1) * 100, 1))
        res = {v: {"n": 0, "avg": None, "up": None} for v in ("buy", "skip")}
        for r in self.store.q("SELECT verdict, COUNT(*) n, AVG(after_pct) a, AVG(after_pct>0)*100 u FROM lab_watch WHERE after_pct IS NOT NULL GROUP BY verdict"):
            res[r["verdict"]] = {"n": r["n"], "avg": round(r["a"], 1), "up": round(r["u"])}
        return {"mode": "buy", "min_s": MIN_S, "now": sorted(rows.values(), key=lambda r: -r["age_s"])[:6], "total": len(rows), "check_m": int(CHECK_S / 60), "result": res}
