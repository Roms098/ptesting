"""🧠 Agent Skills check (Agent setting skill_check, off by default): the Skills page's checks run by themselves before the Agent buys on paper.

It can only say no. It never buys. A check can take half a minute (the dev's history), so it runs in its own task: the buy waits, the
Agent's stop losses never do. What could not be read is named in the log and left to the normal rug checks, never called a pass.
Also reads one tracked wallet at a time, each about once a day, and says in the chat when one turned bad."""
from __future__ import annotations

import asyncio
import logging
import time

from . import skills, walletcheck

log = logging.getLogger("ddp.skillgate")
KEEP_S, RETRY_S = 600, 120       # an answer is used this long; one that failed is tried again sooner
MAX_S, MAX_BUSY = 45, 3          # longest check, and how many at once
MIN_SCORE = 40                   # due diligence under this = "do not buy"
BLOCK = {"copy": "real or copy", "devscore": "Dev Score", "pool": "liquidity pool"}
TICK_S, WALLET_EVERY_S = 600, 86400
CREDIT_FLOOR = 1500              # the wallet check stops here, so the rest of the day's Helius credits stay for the dev checks


def judge(r: dict | None) -> dict:
    """skills.run's answer -> {"no": why not to buy or None, "note": one line for the log}."""
    if not r or r.get("state") != "ok":
        return {"no": None, "note": "nothing could be read, your normal rug checks decide", "read": False}
    rows, dd = {x["id"]: x for x in r["rows"]}, r["dd"]
    no = [f"{name}: {rows[k]['text']}" for k, name in BLOCK.items() if rows[k]["state"] == "bad"]
    if dd["score"] < MIN_SCORE and (not dd["weak"] or dd["cap"]):
        no.insert(0, f"due diligence {dd['score']}/100" + (f", {dd['cap']}" if dd["cap"] else f", {dd['lost'][0]['why']}" if dd["lost"] else ""))
    unknown = [name for k, name in {**BLOCK, "safety": "safety"}.items() if rows[k]["state"] == "unknown"]
    note = "no due diligence score, too little could be read" if dd["weak"] else f"due diligence {dd['score']}/100"
    return {"no": "; ".join(no)[:300] or None, "note": note + (f". Not known: {', '.join(unknown)}, your normal rug checks decide" if unknown else ""), "read": True}


class SkillGate:
    def __init__(self, chat, engine, smart=None):
        self.chat, self.engine, self.smart = chat, engine, smart
        self._got: dict[str, tuple[float, dict]] = {}
        self._busy: dict[str, asyncio.Task] = {}
        self._task: asyncio.Task | None = None
        with chat.store.lock:
            chat.store.db.execute("CREATE TABLE IF NOT EXISTS skill_wallets(address TEXT PRIMARY KEY, ts REAL, verdict TEXT)")
            chat.store.db.commit()

    def ask(self, uid: int, mint: str) -> dict | None:
        """The answer for this coin, or None while it is being checked. Never waits."""
        hit = self._got.get(mint)
        if hit and time.time() - hit[0] < (KEEP_S if hit[1]["read"] else RETRY_S):
            return hit[1]
        if mint not in self._busy and len(self._busy) < MAX_BUSY:
            self._busy[mint] = asyncio.create_task(self._check(uid, mint), name="skillgate")
        return None

    async def _check(self, uid: int, mint: str) -> None:
        r = None
        try:
            r = await asyncio.wait_for(skills.run(self.chat, uid, mint, quick=True), MAX_S)
        except Exception as e:  # noqa: BLE001
            log.warning("skills check: %s", type(e).__name__)
        finally:
            self._busy.pop(mint, None)
        if len(self._got) > 300:
            self._got.clear()
        self._got[mint] = (time.time(), judge(r))

    # ---- tracked wallets, once a day
    async def wallet_tick(self, now: float | None = None) -> str | None:
        """Check the tracked wallet that waited longest. Returns its address, or None when nothing was due."""
        now = now or time.time()
        uids = [u for u in self.engine.running_uids() if self.engine.cfg(u)[0].get("skill_check")]
        leaders = self.chat.leaders
        if not uids or self.smart is None or leaders is None or leaders.budget_left() < CREDIT_FLOOR:
            return None
        db, lock = self.chat.store.db, self.chat.store.lock
        with lock:
            seen = {r["address"]: r for r in db.execute("SELECT address, ts, verdict FROM skill_wallets")}
        ws = self.smart.wallets()
        due = sorted((seen[w["address"]]["ts"] if w["address"] in seen else 0, i) for i, w in enumerate(ws))
        if not due or now - due[0][0] < WALLET_EVERY_S:
            return None
        w = ws[due[0][1]]
        a = w["address"]
        r = await asyncio.wait_for(walletcheck.run(leaders, self.chat.feed, a), MAX_S)
        with lock:                                       # not read: again in an hour, so one wallet never blocks the others
            db.execute("INSERT OR REPLACE INTO skill_wallets(address, ts, verdict) VALUES(?,?,?)",
                       (a, now, r["verdict"]) if r else (a, now - WALLET_EVERY_S + 3600, seen[a]["verdict"] if a in seen else None))
            db.commit()
        if r and r["state"] == "bad" and (a not in seen or seen[a]["verdict"] != r["verdict"]):
            name = (w.get("label") or "").strip() or f"{a[:4]}…{a[-4:]}"
            for u in uids:
                self.chat.post(u, "vega", f"Daily wallet check: {name} is now DO NOT COPY. {r['why']} You can remove it from your tracked wallets.")
        return a

    async def run(self) -> None:
        while True:
            await asyncio.sleep(TICK_S)
            try:
                await self.wallet_tick()
            except Exception as e:  # noqa: BLE001
                log.warning("wallet check: %s", type(e).__name__)

    def start(self) -> None:
        if not self._task:
            self._task = asyncio.create_task(self.run(), name="skillgate_wallets")

    async def stop(self) -> None:
        tasks = [t for t in [self._task, *self._busy.values()] if t]
        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        self._task = None
