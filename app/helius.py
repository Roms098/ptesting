"""Optional Helius mainnet RPC for top-holder share (and optional holder count).

Enabled only when HELIUS_API_KEY is set. Designed for a shared free plan:
  * Only call sites should request tokens that are on screen or held.
  * Results are cached per mint for HELIUS_CACHE_S seconds (default 10 minutes).
  * Default lookups use the cheap standard RPCs only:
        getTokenSupply            1 credit
        getTokenLargestAccounts   1 credit
      so one refresh is 2 credits and yields top-10 share (not a full holder count).
  * DAS getTokenAccounts costs 10 credits and is OFF unless HELIUS_DAS=1. When on,
    holder count is cached at least as long as the main cache (default 10 minutes).
  * HELIUS_DAILY_CAP (default 20000 credits/day) is enforced with a persisted counter.
    When the cap is hit, or Helius returns 429, we stop and return None (silent fallback).
The API key is never logged.
"""
from __future__ import annotations

import json
import logging
import os
import tempfile
import time
from datetime import date
from typing import Any

import httpx

log = logging.getLogger("helius")

# Documented Helius credit costs (standard RPC = 1, all DAS methods = 10).
CREDIT_COST = {
    "getTokenSupply": 1,
    "getTokenLargestAccounts": 1,
    "getTokenAccounts": 10,  # DAS
}
DEFAULT_CACHE_S = 600          # 10 minutes
DEFAULT_DAILY_CAP = 20_000
MAX_PER_MIN = 10               # well under the free plan's 10 rps
COOLDOWN_429_S = 300
# A lane has its own per-minute limit, so a burst cannot starve other lookups, and leaves a share of the day's credits to them.
LANES = {"snipers": 150}
LANE_RESERVE = 0.25


def _usage_path() -> str:
    if os.environ.get("HELIUS_USAGE_PATH"):
        return os.environ["HELIUS_USAGE_PATH"]
    db = os.environ.get("DB_PATH", "")
    if db:
        return os.path.join(os.path.dirname(os.path.abspath(db)), "helius_usage.json")
    return os.path.join(os.path.dirname(__file__), "..", "data", "helius_usage.json")


class Helius:
    def __init__(self):
        self.key = (os.environ.get("HELIUS_API_KEY") or "").strip()
        self.enabled = bool(self.key)
        self._url = f"https://mainnet.helius-rpc.com/?api-key={self.key}" if self.key else ""
        self.cache_s = max(300, int(os.environ.get("HELIUS_CACHE_S", DEFAULT_CACHE_S)))  # at least 5 min
        self.daily_cap = max(0, int(os.environ.get("HELIUS_DAILY_CAP", DEFAULT_DAILY_CAP)))
        self.use_das = os.environ.get("HELIUS_DAS", "0") == "1"
        self._cache: dict[str, tuple[float, dict]] = {}
        self._window: list[float] = []
        self._lanes: dict[str, list[float]] = {}
        self._cooldown_until = 0.0
        self._usage_file = _usage_path()
        self._day, self._used = self._load_usage()
        self.client: httpx.AsyncClient | None = None
        if self.enabled:
            self.client = httpx.AsyncClient(timeout=15, headers={"Content-Type": "application/json"})
            log.info("Helius holder lookups enabled (cache %ss, cap %s credits/day, DAS %s)",
                     self.cache_s, self.daily_cap, "on" if self.use_das else "off")
        else:
            log.debug("HELIUS_API_KEY unset; skipping Helius")

    def status(self) -> dict[str, Any]:
        self._rollover()
        return {
            "enabled": self.enabled,
            "cached": len(self._cache),
            "cache_s": self.cache_s,
            "daily_cap": self.daily_cap,
            "used_today": self._used,
            "remaining": max(0, self.daily_cap - self._used),
            "das": self.use_das,
            "credits_per_lookup": 2 + (10 if self.use_das else 0),
            "cooldown": self._cooldown_until > time.time(),
        }

    async def close(self):
        if self.client:
            await self.client.aclose()

    def _rollover(self):
        today = date.today().isoformat()
        if self._day != today:
            self._day, self._used = today, 0
            self._save_usage()

    def _load_usage(self) -> tuple[str, int]:
        today = date.today().isoformat()
        try:
            with open(self._usage_file, encoding="utf-8") as f:
                d = json.load(f)
            if d.get("day") == today:
                return today, int(d.get("credits") or 0)
        except (OSError, ValueError, TypeError):
            pass
        return today, 0

    def _save_usage(self):
        try:
            os.makedirs(os.path.dirname(os.path.abspath(self._usage_file)), exist_ok=True)
            payload = json.dumps({"day": self._day, "credits": self._used})
            fd, tmp = tempfile.mkstemp(dir=os.path.dirname(os.path.abspath(self._usage_file)), suffix=".tmp")
            try:
                with os.fdopen(fd, "w") as f:
                    f.write(payload)
                os.replace(tmp, self._usage_file)
            except Exception:
                try:
                    os.unlink(tmp)
                except OSError:
                    pass
                raise
        except OSError:
            pass

    def can_spend(self, cost: int) -> bool:
        self._rollover()
        if time.time() < self._cooldown_until:
            return False
        return self._used + cost <= self.daily_cap

    def _charge(self, cost: int):
        self._rollover()
        self._used += cost
        self._save_usage()

    async def _rpc(self, method: str, params, lane: str | None = None) -> dict | None:
        if not self.enabled or not self.client:
            return None
        cost = CREDIT_COST.get(method, 1)
        if not self.can_spend(cost + (int(self.daily_cap * LANE_RESERVE) if lane else 0)):
            return None
        now = time.monotonic()
        window = [t for t in (self._lanes.get(lane, []) if lane else self._window) if now - t < 60]
        if lane:
            self._lanes[lane] = window
        else:
            self._window = window
        if len(window) >= (LANES[lane] if lane else MAX_PER_MIN):
            return None
        window.append(now)
        try:
            r = await self.client.post(self._url, json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params})
            if r.status_code == 429:
                self._cooldown_until = time.time() + COOLDOWN_429_S
                return None
            r.raise_for_status()
            j = r.json()
            if j.get("error"):
                # don't spam; treat as a miss
                return None
            self._charge(cost)
            return j.get("result")
        except httpx.HTTPStatusError as e:
            if e.response is not None and e.response.status_code == 429:
                self._cooldown_until = time.time() + COOLDOWN_429_S
            return None
        except Exception:  # noqa: BLE001
            return None

    async def holders(self, mint: str) -> dict | None:
        """Return {holders, top10, supply} or None. Cached. No-op if cap/429/unset."""
        if not self.enabled or not mint:
            return None
        hit = self._cache.get(mint)
        if hit and time.time() - hit[0] < self.cache_s:
            return hit[1]
        if not self.can_spend(2 + (10 if self.use_das else 0)):
            return None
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
        holders = None
        if self.use_das:
            das = await self._rpc("getTokenAccounts", {"mint": mint, "page": 1, "limit": 1})
            if isinstance(das, dict) and das.get("total") is not None:
                holders = int(das["total"])
        out = {"holders": holders, "top10": top10, "supply": supply or None}
        if holders is None and top10 is None:
            return None
        self._cache[mint] = (time.time(), out)
        return out
