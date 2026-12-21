"""Daily trade routine (PAPER desk): today's result against your own limits, a checklist, and a 7 / 30 day review.

Everything is computed from the desk's own trades table. Display only: it never places, blocks or changes a trade.
Days start at local midnight, like the Agent's day loss limit. "By hand" = every trade the Agent did not make.
"""
from __future__ import annotations

import json
import math
import time
from datetime import datetime, timedelta

LIMITS = {"loss_sol": 0.2, "max_coins": 5, "streak": 3}          # hand trades, per day; 0 = that limit is off
RANGES = {"loss_sol": (0, 1000), "max_coins": (0, 500), "streak": (0, 50)}
CHECKS = (
    ("news", "before", "Check for big US news in the next few hours"),
    ("market", "before", "Check where SOL and Bitcoin are heading"),
    ("plan", "before", "Decide your entry, stop and size before you buy"),
    ("rested", "before", "Rested and calm, not chasing a loss"),
    ("open", "after", "Go through every open position"),
    ("cost", "after", "Look at what cost you the most this week"),
    ("lesson", "after", "Pick one thing to do better tomorrow"),
)
CHECK_IDS = {c[0] for c in CHECKS}
WEEK_DAYS, HOUR_DAYS, HOUR_BLOCK, MIN_SELLS = 7, 30, 4, 10
REASONS = {"sl": "Stop loss", "trail": "Trailing stop", "timeout": "Max hold", "RUG": "Rug write-off", "rug_guard": "Rug guard",
           "rug_early": "Early rug exit", "breakeven": "Breakeven stop", "ladder_lock": "Ladder lock", "stale": "Stale exit",
           "orderflow": "Orderflow exit", "fade": "Fade exit", "tpusd": "Take profit $"}


def _midnight(now: float, days_back: int = 0) -> datetime:
    d = datetime.fromtimestamp(now).replace(hour=0, minute=0, second=0, microsecond=0)
    return d - timedelta(days=days_back)


def _reason(r: dict) -> str:
    k = r.get("reason") or ""
    if not k:
        return "Sold by hand" if r.get("source") != "agent" else "Other exit"
    return REASONS.get(k) or k.replace("_", " ").capitalize()


def _sum(sells: list[dict]) -> dict:
    n, w = len(sells), sum(1 for r in sells if r["pnl_sol"] > 0)
    return {"sells": n, "wins": w, "win_rate": round(100 * w / n) if n else None, "pnl_sol": sum(r["pnl_sol"] for r in sells)}


def _streak(sells: list[dict]) -> int:
    n = 0
    for r in reversed(sells):
        if r["pnl_sol"] >= 0:
            break
        n += 1
    return n


def status(hand: dict, limits: dict) -> dict:
    """Stop / careful / ok for hand trades today, with the reasons in plain words."""
    stop, warn = [], []
    loss, lim = -hand["pnl_sol"], limits["loss_sol"]
    if lim and loss >= lim - 1e-9:
        stop.append(f"down {loss:.3f} SOL, your limit is {lim:g}")
    elif lim and loss >= 0.5 * lim:
        warn.append(f"down {loss:.3f} of your {lim:g} SOL limit")
    n, mx = hand["coins"], limits["max_coins"]
    if mx and n >= mx:
        stop.append(f"{n} coins bought, your limit is {mx}")
    elif mx > 1 and n == mx - 1:
        warn.append("one coin left today")
    s, ms = hand["streak"], limits["streak"]
    if ms and s >= ms:
        stop.append(f"{s} losing sells in a row")
    return {"level": "stop" if stop else "careful" if warn else "ok", "why": stop or warn}


class Routine:
    def __init__(self, store):
        self.store = store
        with store.lock:
            store.db.executescript("""
            CREATE TABLE IF NOT EXISTS routine_cfg(user_id INTEGER PRIMARY KEY, limits TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS routine_checks(user_id INTEGER, day TEXT, item TEXT, PRIMARY KEY(user_id, day, item));
            """)
            store.db.commit()

    def limits(self, uid: int) -> dict:
        with self.store.lock:
            r = self.store.db.execute("SELECT limits FROM routine_cfg WHERE user_id=?", (uid,)).fetchone()
        return {**LIMITS, **(json.loads(r["limits"]) if r else {})}

    def save_limits(self, uid: int, patch: dict) -> dict:
        clean = {}
        for k, v in patch.items():
            if k not in RANGES:
                raise ValueError(f"Unknown limit: {k}")
            try:
                v = float(v)
            except (TypeError, ValueError):
                raise ValueError("Limits must be numbers") from None
            if not math.isfinite(v):
                raise ValueError("Limits must be numbers")
            lo, hi = RANGES[k]
            v = max(lo, min(hi, v))
            clean[k] = round(v, 4) if k == "loss_sol" else int(v)
        with self.store.lock:            # read and write under one lock, so two saves can't undo each other
            out = {**self.limits(uid), **clean}
            self.store.db.execute("INSERT INTO routine_cfg(user_id, limits) VALUES(?,?) "
                                  "ON CONFLICT(user_id) DO UPDATE SET limits=excluded.limits", (uid, json.dumps(out)))
            self.store.db.commit()
        return out

    def check(self, uid: int, item: str, done: bool, now: float | None = None) -> None:
        if item not in CHECK_IDS:
            raise ValueError("Unknown checklist item")
        day = _midnight(now or time.time()).strftime("%Y-%m-%d")
        q = "INSERT OR IGNORE INTO routine_checks VALUES(?,?,?)" if done else "DELETE FROM routine_checks WHERE user_id=? AND day=? AND item=?"
        with self.store.lock:
            self.store.db.execute(q, (uid, day, item))
            self.store.db.commit()

    def _trades(self, uid: int, since: float) -> list[dict]:
        with self.store.lock:
            return [dict(r) for r in self.store.db.execute(
                "SELECT mint, symbol, side, pnl_sol, ts, source, reason FROM trades WHERE user_id=? AND ts>=? ORDER BY ts, id",
                (uid, since))]

    def view(self, uid: int, now: float | None = None) -> dict:
        now = now or time.time()
        today = _midnight(now)
        rows = self._trades(uid, _midnight(now, HOUR_DAYS - 1).timestamp())
        sells = [r for r in rows if r["side"] == "sell" and r["pnl_sol"] is not None]
        t0, w0 = today.timestamp(), _midnight(now, WEEK_DAYS - 1).timestamp()
        limits = self.limits(uid)

        day = [r for r in sells if r["ts"] >= t0]
        mine = [r for r in day if r["source"] != "agent"]
        hand = {**_sum(mine), "streak": _streak(mine),
                "coins": len({r["mint"] for r in rows if r["side"] == "buy" and r["source"] != "agent" and r["ts"] >= t0})}

        week = [r for r in sells if r["ts"] >= w0]
        days = []
        for back in range(WEEK_DAYS):
            a, b = _midnight(now, back), _midnight(now, back - 1)
            days.append({"day": a.strftime("%a %d %b"), "today": back == 0,
                         **_sum([r for r in week if a.timestamp() <= r["ts"] < b.timestamp()])})
        by: dict[str, list[dict]] = {}
        for r in week:
            by.setdefault(_reason(r), []).append(r)
        costs = sorted(({"reason": k, **_sum(v)} for k, v in by.items()), key=lambda x: x["pnl_sol"])
        blocks: dict[int, list[dict]] = {}
        for r in sells:
            blocks.setdefault(datetime.fromtimestamp(r["ts"]).hour // HOUR_BLOCK, []).append(r)
        hours = [{"from": b * HOUR_BLOCK, "to": (b + 1) * HOUR_BLOCK, **_sum(v)}
                 for b, v in sorted(blocks.items()) if len(v) >= MIN_SELLS]

        with self.store.lock:
            done = {r["item"] for r in self.store.db.execute("SELECT item FROM routine_checks WHERE user_id=? AND day=?",
                                                             (uid, today.strftime("%Y-%m-%d")))}
        return {"day": today.strftime("%a %d %b"), "limits": limits, "status": status(hand, limits), "hand": hand,
                "agent": _sum([r for r in day if r["source"] == "agent"]),
                "checks": [{"id": i, "when": w, "text": t, "done": i in done} for i, w, t in CHECKS],
                "week": {**_sum(week), "days": days, "costs": [c for c in costs if c["pnl_sol"] < 0][:3]},
                "hours": hours, "hours_days": HOUR_DAYS, "hours_min": MIN_SELLS}
