"""Optional Helius mainnet RPC for holder count and top-10 share.

Enabled only when HELIUS_API_KEY is set. Read-only JSON-RPC (getTokenSupply,
getTokenLargestAccounts, DAS getTokenAccounts). Never logs the key.
Skipped quietly when the key is unset.
"""
from __future__ import annotations

import logging
import os
import time
from typing import Any

import httpx

log = logging.getLogger("helius")

CACHE_S = 180
MAX_PER_MIN = 30


class Helius:
    def __init__(self):
        self.key = (os.environ.get("HELIUS_API_KEY") or "").strip()
        self.enabled = bool(self.key)
        self._url = f"https://mainnet.helius-rpc.com/?api-key={self.key}" if self.key else ""
        self._cache: dict[str, tuple[float, dict]] = {}
        self._window: list[float] = []
        self.client: httpx.AsyncClient | None = None
        if self.enabled:
            self.client = httpx.AsyncClient(timeout=15, headers={"Content-Type": "application/json"})
            log.info("Helius holder lookups enabled")
        else:
            log.debug("HELIUS_API_KEY unset; skipping Helius")

    def status(self) -> dict[str, Any]:
        return {"enabled": self.enabled, "cached": len(self._cache)}

    async def close(self):
        if self.client:
            await self.client.aclose()

    async def _rpc(self, method: str, params) -> dict | None:
        if not self.enabled or not self.client:
            return None
        now = time.monotonic()
        self._window = [t for t in self._window if now - t < 60]
        if len(self._window) >= MAX_PER_MIN:
            return None
        self._window.append(now)
        try:
            r = await self.client.post(self._url, json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params})
            r.raise_for_status()
            j = r.json()
            if j.get("error"):
                log.warning("Helius %s error: %s", method, j["error"].get("message", "error"))
                return None
            return j.get("result")
        except Exception as e:  # noqa: BLE001
            log.warning("Helius %s failed: %s", method, type(e).__name__)
            return None

    async def holders(self, mint: str) -> dict | None:
        """Return {holders, top10, supply} or None. Cached."""
        if not self.enabled:
            return None
        hit = self._cache.get(mint)
        if hit and time.time() - hit[0] < CACHE_S:
            return hit[1]
        supply_r = await self._rpc("getTokenSupply", [mint])
        supply = 0.0
        if supply_r:
            val = (supply_r.get("value") or {})
            supply = float(val.get("uiAmount") or 0) or float(val.get("amount") or 0) / (10 ** int(val.get("decimals") or 0) or 1)
        largest = await self._rpc("getTokenLargestAccounts", [mint])
        top10 = None
        if largest and supply > 0:
            accs = (largest.get("value") if isinstance(largest, dict) else largest) or []
            amounts = []
            for a in accs[:10]:
                ui = a.get("uiAmount")
                if ui is None and a.get("amount") is not None:
                    ui = float(a["amount"]) / (10 ** int(a.get("decimals") or 0) or 1)
                amounts.append(float(ui or 0))
            if amounts:
                top10 = round(min(100.0, 100.0 * sum(amounts) / supply), 1)
        das = await self._rpc("getTokenAccounts", {"mint": mint, "page": 1, "limit": 1})
        holders = None
        if isinstance(das, dict) and das.get("total") is not None:
            holders = int(das["total"])
        if holders is None and largest:
            accs = (largest.get("value") if isinstance(largest, dict) else largest) or []
            # not a full count; leave holders unset rather than lie
        out = {"holders": holders, "top10": top10, "supply": supply or None}
        if holders is None and top10 is None:
            return None
        self._cache[mint] = (time.time(), out)
        return out
