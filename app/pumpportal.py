"""PumpPortal data websocket (read-only). PAPER trading only — no trading endpoints.

Connects once to wss://pumpportal.fun/api/data (no API key).
Free streams: subscribeNewToken, subscribeMigration.
subscribeTokenTrade is documented as metered and requiring a PumpPortal API key
since May 2026. We try it without a key for on-screen / held mints; if the server
refuses, we stop and use DexScreener prices plus create-event reserves instead.
We never open a PumpPortal trading connection or send a PumpPortal key.
"""
from __future__ import annotations

import asyncio
import os
import json
import logging
import time
from collections.abc import Awaitable, Callable
from typing import Any

log = logging.getLogger("pumpportal")

WS_URL = os.environ.get("PUMPPORTAL_WS", "wss://pumpportal.fun/api/data")
MAX_TRADE_SUBS = 60
CREATE_TYPES = {"create", "createandbuy", "launch"}
MIGRATE_TYPES = {"migrate", "migration", "complete", "create_pool", "createpool"}
TRADE_TYPES = {"buy", "sell"}
# pump.fun curve: ~30 virtual SOL at launch, ~85 SOL deposited by graduation (~115 virtual).
VSOL_START, VSOL_SPAN = 30.0, 85.0
MC_START, MC_GRAD = 28.0, 410.0


def _f(v, default=None):
    try:
        if v is None:
            return default
        return float(v)
    except (TypeError, ValueError):
        return default


def bonding_from_event(d: dict) -> float | None:
    if str(d.get("txType") or d.get("type") or "").lower().replace("_", "") in MIGRATE_TYPES:
        return 100.0
    if d.get("pool") in ("pump-amm", "pumpswap", "raydium", "pumpswap-amm"):
        return 100.0
    vsol = _f(d.get("vSolInBondingCurve"))
    if vsol is not None:
        return round(max(0.0, min(100.0, (vsol - VSOL_START) / VSOL_SPAN * 100)), 1)
    mc = _f(d.get("marketCapSol"))
    if mc is not None:
        return round(max(0.0, min(100.0, (mc - MC_START) / (MC_GRAD - MC_START) * 100)), 1)
    return None


def price_sol_from_event(d: dict) -> float | None:
    vsol, vtok = _f(d.get("vSolInBondingCurve")), _f(d.get("vTokensInBondingCurve"))
    if vsol and vtok:
        return vsol / vtok
    sol, tok = _f(d.get("solAmount")), _f(d.get("tokenAmount"))
    if sol and tok:
        if tok > 1e12:  # raw amount with 6 decimals
            tok = tok / 1e6
        if tok:
            return sol / tok
    mc = _f(d.get("marketCapSol"))
    if mc and mc > 0:
        return mc / 1e9  # standard 1B supply
    return None


def classify(d: dict) -> str | None:
    if not isinstance(d, dict):
        return None
    t = str(d.get("txType") or d.get("type") or "").lower().replace(" ", "")
    t = t.replace("_", "")
    if t in {x.replace("_", "") for x in CREATE_TYPES} or (d.get("name") and d.get("mint") and t == "create"):
        return "create"
    if t in {x.replace("_", "") for x in MIGRATE_TYPES}:
        return "migrate"
    if t in TRADE_TYPES:
        return t
    # some servers send method/error acks
    if d.get("message") or d.get("error") or d.get("errors"):
        return "notice"
    return "other" if d.get("mint") else "notice"


def refused_backoff(n: int) -> float:
    """Seconds to wait after the n-th refusal in a row: 60, 120, 240, 480, then 900 (15 min) max."""
    return float(min(900, 60 * 2 ** max(0, n - 1)))


class PumpPortal:
    def __init__(self, on_event: Callable[[dict], Awaitable[None] | None]):
        self.on_event = on_event
        self.connected = False
        self.last_event = 0.0
        self.last_error = ""
        self.counts = {"create": 0, "migrate": 0, "buy": 0, "sell": 0, "notice": 0, "other": 0}
        self.trade_subs: set[str] = set()
        self.trade_subs_ok = True  # flipped off if the server requires a key
        self._wanted: set[str] = set()
        self._ws = None
        self._task: asyncio.Task | None = None
        self._stop = asyncio.Event()
        self.refused = 0          # consecutive 403/401 refusals (reset on a good connect)
        self.next_retry = 0.0

    @property
    def healthy(self) -> bool:
        return self.connected and (time.time() - self.last_event < 90 or self.last_event == 0 and self.connected)

    def status(self) -> dict[str, Any]:
        return {
            "connected": self.connected,
            "healthy": self.healthy,
            "last_event": self.last_event,
            "last_error": self.last_error[:160],
            "refused": self.refused,
            "next_retry": round(self.next_retry) if self.next_retry else None,
            "counts": dict(self.counts),
            "trade_subs": len(self.trade_subs),
            "trade_subs_ok": self.trade_subs_ok,
        }

    def start(self):
        if not self._task:
            self._task = asyncio.create_task(self._run(), name="pumpportal")

    async def stop(self):
        self._stop.set()
        if self._ws:
            try:
                await self._ws.close()
            except Exception:  # noqa: BLE001
                pass
        if self._task:
            self._task.cancel()

    async def set_trade_mints(self, mints: list[str]):
        self._wanted = set(list(dict.fromkeys(m for m in mints if m))[:MAX_TRADE_SUBS])
        await self._sync_trade_subs()

    async def _sync_trade_subs(self):
        ws = self._ws
        if not ws or not self.trade_subs_ok or not self.connected:
            return
        add = list(self._wanted - self.trade_subs)
        drop = list(self.trade_subs - self._wanted)
        try:
            if add:
                await ws.send(json.dumps({"method": "subscribeTokenTrade", "keys": add}))
                self.trade_subs.update(add)
            if drop:
                await ws.send(json.dumps({"method": "unsubscribeTokenTrade", "keys": drop}))
                self.trade_subs.difference_update(drop)
        except Exception as e:  # noqa: BLE001
            log.warning("trade subscribe failed: %s", type(e).__name__)

    def _maybe_disable_trades(self, d: dict):
        blob = json.dumps(d).lower()
        if any(s in blob for s in ("api key", "api-key", "requires a key", "metered", "fund your wallet", "0.02 sol")):
            if self.trade_subs_ok:
                log.info("PumpPortal token-trade stream needs a paid key; skipping it (new/migration streams stay on)")
            self.trade_subs_ok = False
            self.trade_subs.clear()

    async def _run(self):
        import websockets
        delay = 1.0
        while not self._stop.is_set():
            refused_now = False
            try:
                async with websockets.connect(
                    WS_URL,
                    open_timeout=20,
                    close_timeout=5,
                    max_size=2**22,
                    ping_interval=20,
                    ping_timeout=20,
                    additional_headers={"User-Agent": "DualDeskPaper/1.0 (paper desk; read-only data)",
                                        **({"Origin": "https://pumpportal.fun"} if "pumpportal.fun" in WS_URL else {})},
                ) as ws:
                    self._ws = ws
                    self.connected = True
                    self.last_error = ""
                    delay = 1.0
                    self.refused = 0
                    await ws.send(json.dumps({"method": "subscribeNewToken"}))
                    await ws.send(json.dumps({"method": "subscribeMigration"}))
                    self.trade_subs.clear()
                    await self._sync_trade_subs()
                    log.info("PumpPortal websocket connected")
                    async for raw in ws:
                        if self._stop.is_set():
                            return
                        try:
                            d = json.loads(raw)
                        except (TypeError, json.JSONDecodeError):
                            continue
                        kind = classify(d)
                        if kind == "notice":
                            self.counts["notice"] += 1
                            self._maybe_disable_trades(d)
                            continue
                        if not d.get("mint"):
                            continue
                        self.last_event = time.time()
                        if kind in self.counts:
                            self.counts[kind] += 1
                        ev = {**d, "_kind": kind or "other"}
                        ev["_bonding"] = bonding_from_event(d)
                        ev["_price_sol"] = price_sol_from_event(d)
                        res = self.on_event(ev)
                        if asyncio.iscoroutine(res):
                            await res
            except asyncio.CancelledError:
                raise
            except Exception as e:  # noqa: BLE001
                self.last_error = f"{type(e).__name__}: {e}"
                refused_now = "403" in self.last_error or "401" in self.last_error
                if refused_now:
                    # Refused (403/401): this network is blocked, retrying fast only spams. Back off 60s, 2m, 4m ... 15m;
                    # the feed keeps running on DexScreener/GeckoTerminal meanwhile. Log the 1st and every 5th refusal.
                    self.refused += 1
                    if self.refused == 1 or self.refused % 5 == 0:
                        log.warning("PumpPortal refused (%sx): %s; next try in %ds", self.refused, self.last_error,
                                    int(refused_backoff(self.refused)))
                else:
                    log.warning("PumpPortal disconnected: %s", self.last_error)
            finally:
                self.connected = False
                self._ws = None
            if self._stop.is_set():
                return
            if refused_now:
                wait = refused_backoff(self.refused)
            else:
                wait, delay = delay, min(60.0, delay * 2)
            self.next_retry = time.time() + wait
            await asyncio.sleep(wait)
