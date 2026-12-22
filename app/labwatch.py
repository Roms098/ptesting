"""⏱ Watch before buying: a coin that passes a Lab bot's rules is watched for at least MIN_S before that bot may buy it.

It buys as soon as the short price path agrees (holding or rising, buyers and pool still there), skips when the coin falls, runs away or
loses its pool, and gives up after MAX_S. This is a short filter, not a forecast: nobody can know the next move. So every verdict is
logged with the price CHECK_S later, for bought AND skipped coins, and the Lab page shows both. If skipped coins do as well as bought
ones, the watch does not help.

Not used by arena Bot #11 (owner's choice) or the Feature of the day pair (a test on a frozen copy of #11). LAB_WATCH=0 turns it off.
"""
from __future__ import annotations

import os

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

SCHEMA = """CREATE TABLE IF NOT EXISTS lab_watch(id INTEGER PRIMARY KEY AUTOINCREMENT, ts REAL, bot TEXT, mint TEXT, symbol TEXT,
  verdict TEXT, why TEXT, wait_s REAL, start_px REAL, px REAL, after_pct REAL);
CREATE INDEX IF NOT EXISTS ix_lab_watch_ts ON lab_watch(ts);"""


def on() -> bool:
    return os.environ.get("LAB_WATCH", "1").strip().lower() not in ("0", "false", "off", "no")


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
    def __init__(self, store):
        self.store = store
        store.db.executescript(SCHEMA)
        store.db.commit()
        self.w: dict[tuple, dict] = {}          # (bot, mint) -> {"t0", "seen", "path", "symbol"}
        self.rest: dict[tuple, float] = {}
        self._swept = 0.0

    def ready(self, bot: str, ok: list[dict], now: float) -> list[dict]:
        """ok = coins that pass every rule of `bot` now. -> the ones it may buy now. The rest are watched or skipped."""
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

    def _log(self, bot, mint, x, v, why, now) -> None:
        """One line per coin and verdict in CHECK_S: many bots watch the same coin and would count it many times."""
        if self.store.q("SELECT 1 FROM lab_watch WHERE mint=? AND verdict=? AND ts>?", mint, v, now - CHECK_S):
            return
        self.store.x("INSERT INTO lab_watch(ts,bot,mint,symbol,verdict,why,wait_s,start_px,px) VALUES(?,?,?,?,?,?,?,?,?)",
                     now, bot, mint, x["symbol"], v, why, round(now - x["t0"], 1), x["path"][0][1], x["path"][-1][1])

    def check(self, now: float, price) -> None:
        """Fill in what happened CHECK_S after each verdict. price(mint) -> a usable price, 0 for an empty pool, None = unknown."""
        for r in self.store.q("SELECT id, mint, px FROM lab_watch WHERE after_pct IS NULL AND ts<=? AND ts>?", now - CHECK_S, now - CHECK_S - 120):
            px = price(r["mint"])
            if px is not None and r["px"]:
                self.store.x("UPDATE lab_watch SET after_pct=? WHERE id=?", round((px / r["px"] - 1) * 100, 2), r["id"])
        if now - self._swept > 60:
            self._swept = now
            self.rest = {k: t for k, t in self.rest.items() if t > now}
            self.w = {k: x for k, x in self.w.items() if now - x["seen"] <= 600}
            self.store.x("DELETE FROM lab_watch WHERE ts<?", now - KEEP_S)

    def mints(self, now: float) -> set[str]:
        """Coins being watched now: the feed refreshes them first, so there are new prices to judge."""
        return {k[1] for k, x in list(self.w.items()) if now - x["seen"] <= GAP_S}

    def view(self, now: float) -> dict:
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
        return {"min_s": MIN_S, "now": sorted(rows.values(), key=lambda r: -r["age_s"])[:6], "total": len(rows), "check_m": int(CHECK_S / 60), "result": res}
