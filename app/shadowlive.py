"""Shadow live: for every PAPER Agent trade, ask Jupiter what the same swap would really give and log the gap.

Sends nothing and needs no wallet or key. It is the first step before any real auto-trading: it shows how much of the paper
result survives real fills, network fees and thin pools. Turn it on with the Agent setting "shadow_live"."""
from __future__ import annotations

import asyncio
import logging
import os
import time

import httpx
from fastapi import APIRouter, Depends

from . import real

log = logging.getLogger("shadow")
BASE_FEE_SOL = 0.000005                                              # Solana base fee per signature
PRIORITY_SOL = float(os.environ.get("SHADOW_PRIORITY_SOL", "0.0005"))  # what a real swap would pay in priority fee
ATA_RENT_SOL = 0.00203928                                            # refundable rent for a new token account (buys only)
QUOTE_SLIPPAGE_BPS = 1000

SCHEMA = """
CREATE TABLE IF NOT EXISTS shadow_trades(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, ts REAL, side TEXT, mint TEXT, symbol TEXT, source TEXT,
  paper_sol REAL, paper_tokens REAL, ok INTEGER, jup_sol REAL, jup_tokens REAL, gap_pct REAL, impact_pct REAL,
  route TEXT, net_fee_sol REAL, rent_sol REAL, error TEXT);
CREATE INDEX IF NOT EXISTS shadow_user ON shadow_trades(user_id, id);
"""


class Shadow:
    def __init__(self, store, cfg_for):
        self.store = store
        self.cfg_for = cfg_for            # uid -> agent cfg dict
        self._dec: dict[str, int] = {}
        self._gate = None
        with store.lock:
            store.db.executescript(SCHEMA)
            store.db.commit()
        store.trade_hooks.append(self.on_trade)

    # ---- hook: called by Store after every paper trade
    def on_trade(self, uid: int, source: str, res: dict) -> None:
        if source != "agent" or not res or not self.cfg_for(uid).get("shadow_live"):
            return
        try:
            asyncio.get_running_loop().create_task(self.record(uid, res))
        except RuntimeError:              # no event loop (tests, threads): skip quietly
            return

    async def _decimals(self, client, mint: str) -> int:
        if mint not in self._dec:
            r = await real.rpc(client, "getTokenSupply", [mint])
            self._dec[mint] = int(r["value"]["decimals"])
        return self._dec[mint]

    async def record(self, uid: int, res: dict) -> None:
        if self._gate is None:
            self._gate = asyncio.Semaphore(1)         # the keyless Jupiter API is rate limited: one quote at a time
        row = {"user_id": uid, "ts": time.time(), "side": res["side"], "mint": res["mint"], "symbol": res.get("symbol"), "source": "agent",
               "paper_sol": res["sol"], "paper_tokens": res["tokens"], "ok": 0, "jup_sol": None, "jup_tokens": None, "gap_pct": None,
               "impact_pct": None, "route": None, "net_fee_sol": BASE_FEE_SOL + PRIORITY_SOL,
               "rent_sol": ATA_RENT_SOL if res["side"] == "buy" else 0.0, "error": None}
        try:
            async with self._gate:
                async with httpx.AsyncClient(headers={"User-Agent": "dualdesk/1"}) as c:
                    dec = await self._decimals(c, res["mint"])
                    if res["side"] == "buy":
                        inp, out = real.WSOL, res["mint"]
                        amount = int(max(res["sol"] - (res.get("fee_sol") or 0), 0) * 1e9)
                    else:
                        inp, out = res["mint"], real.WSOL
                        amount = int(res["tokens"] * 10 ** dec)
                    q = await c.get(f"{real.JUP}/quote", params={"inputMint": inp, "outputMint": out, "amount": amount,
                                                                 "slippageBps": QUOTE_SLIPPAGE_BPS}, headers=real.JUP_H, timeout=15)
                    await asyncio.sleep(0.4)
            if q.status_code == 429:
                row["error"] = "Jupiter rate limited (set JUPITER_API_KEY)"
            elif q.status_code != 200:
                row["error"] = "no Jupiter route (a real trade would use PumpPortal, not quoted here)"
            else:
                j = q.json()
                got = int(j.get("outAmount") or 0)
                row["ok"] = 1
                row["impact_pct"] = round(float(j.get("priceImpactPct") or 0) * 100, 3)
                row["route"] = "+".join(str((p.get("swapInfo") or {}).get("label") or "?") for p in (j.get("routePlan") or []))[:80]
                if res["side"] == "buy":
                    row["jup_tokens"] = got / 10 ** dec
                    row["gap_pct"] = round((row["jup_tokens"] / res["tokens"] - 1) * 100, 2) if res["tokens"] else None
                else:
                    row["jup_sol"] = got / 1e9
                    row["gap_pct"] = round((row["jup_sol"] / res["sol"] - 1) * 100, 2) if res["sol"] else None
        except Exception as e:  # noqa: BLE001
            row["error"] = f"{type(e).__name__}: {str(e)[:80]}"
        cols = list(row)
        with self.store.lock:
            self.store.db.execute(f"INSERT INTO shadow_trades({','.join(cols)}) VALUES({','.join('?' * len(cols))})", [row[k] for k in cols])
            self.store.db.commit()

    # ---- numbers for the UI
    def summary(self, uid: int) -> dict:
        with self.store.lock:
            rows = [dict(r) for r in self.store.db.execute("SELECT * FROM shadow_trades WHERE user_id=? ORDER BY id DESC LIMIT 500", (uid,))]
        ok = [r for r in rows if r["ok"] and r["gap_pct"] is not None]

        def avg(side):
            v = [r["gap_pct"] for r in ok if r["side"] == side]
            return round(sum(v) / len(v), 2) if v else None
        buy_gap, sell_gap = avg("buy"), avg("sell")
        sizes = [r["paper_sol"] for r in rows if r["side"] == "buy" and r["paper_sol"]]
        size = sum(sizes) / len(sizes) if sizes else None
        fees = (BASE_FEE_SOL + PRIORITY_SOL) * 2
        drag = None
        if buy_gap is not None and sell_gap is not None and size:
            drag = round(-(buy_gap + sell_gap) + fees / size * 100, 2)    # % of trade size lost per round trip vs paper
        return {"trades": len(rows), "quoted": len(ok), "failed": len(rows) - len(ok), "buy_gap_pct": buy_gap, "sell_gap_pct": sell_gap,
                "round_trip_drag_pct": drag, "fee_per_trade_sol": round(BASE_FEE_SOL + PRIORITY_SOL, 6), "recent": rows[:8]}


def make_router(current_user, shadow: Shadow, cfg_for) -> APIRouter:
    r = APIRouter(prefix="/api/shadow")

    @r.get("")
    async def get_shadow(cu=Depends(current_user)):
        return {"enabled": bool(cfg_for(cu["id"]).get("shadow_live")), **await asyncio.to_thread(shadow.summary, cu["id"])}
    return r
