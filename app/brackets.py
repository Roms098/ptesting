"""🦺 Paper buy with take profit and stop loss, 📉 trailing stop on a coin you hold: one Chat line buys with play money and the desk sells at your levels. Paper only, always.

Layout from GMGN's public "Buy with Take Profit & Stop Loss" skill: each level has its own trigger and the % of what is still held to sell.
A buy needs a coin you do not hold, a trailing stop one that you bought yourself, so neither touches a trade your Agent manages. A closed or re-opened position drops its order."""
from __future__ import annotations

import asyncio
import json
import logging
import re
import time

from .feeds import GT_SELL, set_gt_prio
from .store import TradeError

log = logging.getLogger("ddp.brackets")
TICK_S = 5.0
MAX_OPEN = 10            # orders per user: each one needs its own price read
EXIT_SLIP = 20.0         # sell tolerance, like the Agent's
FORCE_AFTER = 3          # a stop loss that keeps failing on slippage is sold anyway, at the worse price
BUY_RE = re.compile(r"^\s*buy\s+\$?(?P<sym>[A-Za-z0-9]{2,44})\b.*?\bwith\s+(?P<sol>\d+(?:\.\d+)?)\s*sol\b", re.I | re.S)
_SELL = re.compile(r"\bsell\s+(?:(\d+(?:\.\d+)?)\s*%|(?:the\s+)?(?:remaining|rest|all))[^,;%]*?\bat\s*([+\-−]?)\s*(\d+(?:\.\d+)?)\s*%", re.I)
_STOP = re.compile(r"\bstop[- ]?loss\s+(?:(\d+(?:\.\d+)?)\s*%\s+|all\s+)?[^,;%\d]*?(\d+(?:\.\d+)?)\s*%", re.I)

_TRAIL = re.compile(r"\btrailing stop(?:[- ]?loss)?\b[^,;%\d]*?(\d+(?:\.\d+)?)\s*%(?:\s+from (?:the )?peak)?", re.I)
TRAIL_RE = re.compile(r"\b(?:set|add|put|use)\b.*?\btrailing stop(?:[- ]?loss)?\s+(?:on|for)\s+(?:my\s+)?\$?(?P<sym>[A-Za-z0-9]{2,44})\b(?P<rest>.*)", re.I | re.S)


def parse_trail(text: str) -> dict | None:
    """{"sym", "level"} for "set a trailing stop loss on my X: sell all when it drops 30% from the peak". level None = no usable number."""
    m = TRAIL_RE.search(text or "")
    if not m:
        return None
    sell, drop = re.search(r"\bsell\s+(\d+(?:\.\d+)?)\s*%", m["rest"], re.I), re.search(r"\b(?:drops?|falls?|pulls? back|down|at|by)\D{0,8}(\d+(?:\.\d+)?)\s*%", m["rest"], re.I)
    return {"sym": m["sym"], "level": {"trail": float(drop[1]), "sell": float(sell[1]) if sell else 100.0} if drop else None}


def parse(text: str) -> dict | None:
    """{"sym", "sol", "levels": [{"at": +100 | -65, "sell": 50}]} or None when it is not a buy line."""
    m = BUY_RE.match(text or "")
    if not m:
        return None
    trail = [{"trail": float(x), "sell": 100.0} for x in _TRAIL.findall(text)]
    text = _TRAIL.sub("", text)
    lv = [{"at": float(b) * (-1 if s in ("-", "−") else 1), "sell": float(a) if a else 100.0} for a, s, b in _SELL.findall(text)]
    lv += [{"at": -float(b), "sell": float(a) if a else 100.0} for a, b in _STOP.findall(text)]
    return {"sym": m["sym"], "sol": float(m["sol"]), "levels": sorted(lv, key=lambda x: x["at"]) + trail[:1]}


def bad(levels: list[dict]) -> str | None:
    if not levels:
        return "Add your levels, like: sell 50% at +100%, sell remaining at +300%, stop-loss all at -65%."
    if any(not 0 < x["sell"] <= 100 for x in levels):
        return "Each sell must be 1% to 100%."
    if any("trail" in x and not 1 <= x["trail"] < 100 for x in levels):
        return "A trailing stop must be 1% to 99%."
    if any("at" in x and (x["at"] == 0 or x["at"] <= -100) for x in levels):
        return "A stop loss must be between -1% and -99%, a take profit above 0%."
    return None


def _name(x: dict) -> str:
    return f"Trailing stop {x['trail']:g}% under the peak" if "trail" in x else ("Stop loss " if x["at"] < 0 else "Take profit ") + f"{x['at']:+g}%"


def level_text(levels: list[dict]) -> str:
    return ", ".join(_name(x).lower() + " sells " + ("all" if x["sell"] >= 100 else f"{x['sell']:g}%") for x in levels)


def due(levels: list[dict], gain: float, drop: float = 0.0) -> dict | None:
    """The one level to run now: a stop first, then the trailing stop (drop = % under the peak), else the lowest take profit reached."""
    stops = [x for x in levels if x.get("at", 0) < 0 and gain <= x["at"]]
    if stops:
        return max(stops, key=lambda x: x["at"])
    trail = next((x for x in levels if "trail" in x and drop >= x["trail"] - 1e-9), None)
    if trail:
        return trail
    tps = [x for x in levels if x.get("at", 0) > 0 and gain >= x["at"]]
    return min(tps, key=lambda x: x["at"]) if tps else None


class Brackets:
    def __init__(self, store, feed, chat):
        self.store, self.feed, self.chat = store, feed, chat
        self._fails: dict[tuple, int] = {}
        self._task = None
        with store.lock:
            store.db.execute("CREATE TABLE IF NOT EXISTS brackets(user_id INTEGER, mint TEXT, symbol TEXT, base REAL, levels TEXT, opened_at REAL, peak REAL, "
                             "PRIMARY KEY(user_id, mint))")
            store.db.commit()

    def list(self, uid: int | None = None) -> list[dict]:
        with self.store.lock:
            rows = self.store.db.execute("SELECT * FROM brackets" + (" WHERE user_id=?" if uid is not None else ""), (uid,) if uid is not None else ()).fetchall()
        return [{**dict(r), "levels": json.loads(r["levels"])} for r in rows]

    def drop(self, uid: int, mint: str) -> None:
        self._fails.pop((uid, mint), None)
        with self.store.lock:
            self.store.db.execute("DELETE FROM brackets WHERE user_id=? AND mint=?", (uid, mint))
            self.store.db.commit()

    def _save(self, uid: int, mint: str, levels: list[dict]) -> None:
        with self.store.lock:
            self.store.db.execute("UPDATE brackets SET levels=? WHERE user_id=? AND mint=?", (json.dumps(levels), uid, mint))
            self.store.db.commit()

    def buy(self, uid: int, tok: dict, sol: float, levels: list[dict], slippage: float) -> dict:
        """Paper buy plus its order. Raises TradeError with a plain reason."""
        why = bad(levels)
        if why:
            raise TradeError(why)
        if self.store.position(uid, tok["mint"]):
            raise TradeError("You already hold this coin. Sell it first, then buy it with levels")
        if len([b for b in self.list(uid) if self.store.position(uid, b["mint"])]) >= MAX_OPEN:
            raise TradeError(f"You already have {MAX_OPEN} orders open")
        r = self.store.buy(uid, tok, sol, slippage, self.feed.sol_usd, reason="Chat: buy with take profit and stop loss")
        pos = self.store.position(uid, tok["mint"])
        with self.store.lock:
            self.store.db.execute("INSERT OR REPLACE INTO brackets VALUES(?,?,?,?,?,?,?)", (uid, tok["mint"], tok.get("symbol"), r["fill_price_sol"], json.dumps(levels), pos["opened_at"], tok["price_sol"]))
            self.store.db.commit()
        return r

    def trail(self, uid: int, tok: dict, level: dict) -> None:
        """Put (or replace) a trailing stop on a coin the user bought. The peak starts at the price now."""
        why = bad([level])
        if why:
            raise TradeError(why)
        mint, pos = tok["mint"], self.store.position(uid, tok["mint"])
        if not pos:
            raise TradeError("You do not hold this coin")
        if pos["source"] == "agent":
            raise TradeError("Your Agent bought this coin and already moves its own stop. Change it on the Agent page")
        old = next((b for b in self.list(uid) if b["mint"] == mint and abs(b["opened_at"] - pos["opened_at"]) <= 1e-3), None)
        levels = [x for x in (old["levels"] if old else []) if "trail" not in x] + [level]
        with self.store.lock:
            self.store.db.execute("INSERT OR REPLACE INTO brackets VALUES(?,?,?,?,?,?,?)", (uid, mint, pos["symbol"], old["base"] if old else tok["price_sol"], json.dumps(levels), pos["opened_at"], tok["price_sol"]))
            self.store.db.commit()

    async def tick(self) -> None:
        set_gt_prio(GT_SELL)                 # take profit / stop loss prices go first in the GeckoTerminal line
        for b in self.list():
            try:
                await self._one(b)
            except Exception:  # noqa: BLE001
                log.exception("bracket %s", b.get("mint"))

    async def _one(self, b: dict) -> None:
        uid, mint = b["user_id"], b["mint"]
        pos = self.store.position(uid, mint)
        if not pos or abs(pos["opened_at"] - b["opened_at"]) > 1e-3:
            return self.drop(uid, mint)
        tok = await self.feed.quote(mint, max_age=TICK_S)
        if not tok or not tok.get("price_sol") or not b["base"]:
            return
        gain = (tok["price_sol"] / b["base"] - 1) * 100
        peak = max(b["peak"] or 0, tok["price_sol"])
        if peak > (b["peak"] or 0):
            with self.store.lock:
                self.store.db.execute("UPDATE brackets SET peak=? WHERE user_id=? AND mint=?", (peak, uid, mint))
                self.store.db.commit()
        x = due(b["levels"], gain, (1 - tok["price_sol"] / peak) * 100)
        if x is None:
            return
        if not any(y == x for z in self.list(uid) if z["mint"] == mint for y in z["levels"]):
            return                                        # cancelled while the price was read
        what, n = _name(x), self._fails.get((uid, mint), 0)
        try:
            r = self.store.sell(uid, tok, x["sell"], EXIT_SLIP, self.feed.sol_usd, reason=what)
        except TradeError as e:
            self._fails[(uid, mint)] = n = n + 1
            if x.get("at", -1) > 0 or n < FORCE_AFTER or not str(e).startswith("Slippage exceeded"):
                if n == 1:
                    self.chat.post(uid, "ori", f"{what} on ${b['symbol'] or '?'} was reached, but the paper sell failed: {e}. I keep trying.", mint, b["symbol"])
                return
            r = self.store.sell(uid, tok, x["sell"], EXIT_SLIP, self.feed.sol_usd, force=True, reason=f"{what}, thin pool")
        self._fails.pop((uid, mint), None)
        rest = [y for y in b["levels"] if y != x]
        if rest and self.store.position(uid, mint):
            self._save(uid, mint, rest)
        else:
            rest = []
            self.drop(uid, mint)
        pnl = r.get("pnl_sol")
        self.chat.post(uid, "ori", f"{what} reached on ${b['symbol'] or '?'} (now {gain:+.0f}% from the start price): sold {'all' if x['sell'] >= 100 else format(x['sell'], 'g') + '%'} on paper"
                       + (f", {pnl:+.3f} SOL" if isinstance(pnl, (int, float)) else "") + "." + (f" Still waiting: {level_text(rest)}." if rest else ""), mint, b["symbol"])

    async def run(self) -> None:
        while True:
            await self.tick()
            await asyncio.sleep(TICK_S)

    def start(self) -> None:
        if not self._task:
            self._task = asyncio.create_task(self.run(), name="brackets")

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)
            self._task = None
