"""Live public Solana memecoin feeds.

Sources:
  * PumpPortal websocket (wss://pumpportal.fun/api/data, no key) — new tokens, migrations,
    and (if the free connection allows it) trades on tokens currently on screen or held.
  * DexScreener public API — socials, images, fallback prices.
  * GeckoTerminal — cached fallback only, lightly polled, used when PumpPortal is down.
  * CoinGecko / pump.fun — SOL/USD price.
  * Optional Helius (HELIUS_API_KEY) — holder count and top-10 share. Skipped if unset.
If everything is down the feed falls back to clearly labeled SAMPLE data.
"""
from __future__ import annotations

import asyncio
import logging
import os
import random
import time
from collections import deque
from typing import Any

import httpx

from .helius import Helius
from .pumpportal import PumpPortal

log = logging.getLogger("feeds")

GT = "https://api.geckoterminal.com/api/v2/networks/solana"
DS = "https://api.dexscreener.com"
SOL_MINT = "So11111111111111111111111111111111111111112"
UA = {"User-Agent": "DualDeskPaper/1.0 (paper-trading demo)", "Accept": "application/json"}

FEED_REFRESH_S = int(os.environ.get("GT_REFRESH_S", "180"))  # GeckoTerminal fallback sweep
HOLDER_ENRICH_S = int(os.environ.get("HOLDER_ENRICH_S", "6"))   # one holders lookup every N seconds
ENRICH_EVERY_S = float(os.environ.get("ENRICH_EVERY_S", "6"))    # DexScreener stats sweep (was 25s)
ENRICH_BATCH = 90            # tokens per sweep, fetched as parallel chunks of 30
PORTAL_PRICE_FRESH_S = 8     # use PumpPortal trade/create prices younger than this for fills
FINAL_STRETCH_MIN = 35.0     # bonding % to count as "final stretch"
WHALE_SOL = float(os.environ.get("WHALE_SOL", "5"))   # a single buy of at least this many SOL counts as a whale buy
WHALE_WINDOW_S = 900         # whale activity stays "fresh" for this long
LIQ_HIST_S = 900             # keep this much liquidity history for the Liquidity inflow scan


class RateLimiter:
    """Sliding-window limiter (GeckoTerminal free tier is ~30 calls/min)."""

    def __init__(self, per_minute: int):
        self.per_minute = per_minute
        self.calls: deque[float] = deque()
        self.lock = asyncio.Lock()

    async def wait(self):
        async with self.lock:
            while True:
                now = time.monotonic()
                while self.calls and now - self.calls[0] > 60:
                    self.calls.popleft()
                if len(self.calls) < self.per_minute:
                    self.calls.append(now)
                    return
                await asyncio.sleep(60 - (now - self.calls[0]) + 0.05)




def norm_dex(d) -> str:
    """Canonical DexScreener-style dex id (pumpfun, pumpswap, raydium, meteora, orca, ...)."""
    x = (d or "").lower().strip()
    if not x:
        return ""
    if x in ("pump-fun", "pumpfun", "pump_fun", "pump"):
        return "pumpfun"
    if x in ("pumpswap", "pump-amm", "pumpfun-amm", "pump-fun-amm"):
        return "pumpswap"
    if x.startswith("raydium"):
        return "raydium"
    if x.startswith("meteora") or x.startswith("meteor"):
        return "meteora"
    if x in ("orca", "whirlpool", "orca-whirlpool"):
        return "orca"
    if x.startswith("phoenix"):
        return "phoenix"
    if x.startswith("lifinity"):
        return "lifinity"
    return x.replace("_", "-")


def dex_family(d) -> str:
    n = norm_dex(d)
    if n in ("pumpfun", "pumpswap", "raydium", "meteora", "orca"):
        return n
    return "other" if n else ""


def _push_spark(t: dict, px) -> None:
    """Record a real price tick for Discover sparklines. Never invents points."""
    try:
        px = float(px)
    except (TypeError, ValueError):
        return
    if px <= 0:
        return
    now = time.time()
    hist = t.setdefault("spark", [])
    if hist and now - hist[-1][0] < 20:
        hist[-1] = [now, px]
    else:
        hist.append([now, px])
        del hist[:-30]


def _push_liq(t: dict) -> None:
    """Record a real liquidity reading (never invents points) for the Liquidity inflow scan."""
    liq = t.get("liq_usd")
    try:
        liq = float(liq)
    except (TypeError, ValueError):
        return
    if liq <= 0:
        return
    now = time.time()
    hist = t.setdefault("liq_hist", [])
    if hist and now - hist[-1][0] < 15:
        hist[-1] = [now, liq]
    else:
        hist.append([now, liq])
    while hist and now - hist[0][0] > LIQ_HIST_S:
        hist.pop(0)


def _apply_windows(t: dict, chg, vol, txn) -> None:
    for k in ("m5", "h1", "h6", "h24"):
        if chg and chg.get(k) is not None:
            try:
                t[f"chg_{k}"] = float(chg[k])
            except (TypeError, ValueError):
                pass
        if vol and vol.get(k) is not None:
            try:
                t[f"vol_{k}"] = float(vol[k])
            except (TypeError, ValueError):
                pass
        bucket = (txn or {}).get(k) or {}
        if bucket:
            t[f"buys_{k}"] = int(bucket.get("buys") or 0)
            t[f"sells_{k}"] = int(bucket.get("sells") or 0)
            t[f"tx_{k}"] = t[f"buys_{k}"] + t[f"sells_{k}"]
    if t.get("vol_h24") is not None:
        t["vol_usd"] = t["vol_h24"]


def _f(v, default=None):
    try:
        if v is None:
            return default
        return float(v)
    except (TypeError, ValueError):
        return default


def _iso_ms(s: str | None) -> int | None:
    if not s:
        return None
    from datetime import datetime
    try:
        return int(datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp() * 1000)
    except ValueError:
        return None


class Feed:
    def __init__(self):
        self.client = httpx.AsyncClient(timeout=15, headers=UA, follow_redirects=True)
        self.gt_limit = RateLimiter(int(os.environ.get("GT_CALLS_PER_MIN", "12")))
        self.tokens: dict[str, dict] = {}       # mint -> token record
        self.lists: dict[str, list[str]] = {"new": [], "stretch": [], "migrated": [], "trending": []}
        self.sol_usd: float = 0.0
        self.sol_src = "none"
        self.status: dict[str, Any] = {"source": "starting", "updated": 0, "errors": []}
        self.holders_checked: dict[str, float] = {}
        self.quote_cache: dict[str, tuple[float, dict]] = {}
        self.listeners: list = []               # async callbacks after each refresh
        self._tasks: list[asyncio.Task] = []
        self.watch_mints: set[str] = set()      # held positions, updated by the app
        self._last_ds_trend = 0.0
        self._last_gt_sweep = 0.0
        self.scanned = 0                        # unique tokens seen since start
        self.portal = PumpPortal(self.apply_portal_event)
        self.helius = Helius()

    # ------------------------------------------------------------------ http
    async def gt(self, path: str, params: dict | None = None) -> dict | None:
        await self.gt_limit.wait()
        try:
            r = await self.client.get(f"{GT}{path}", params=params)
            if r.status_code == 429:
                log.warning("GeckoTerminal 429 on %s", path)
                await asyncio.sleep(25)
                return None
            r.raise_for_status()
            return r.json()
        except Exception as e:  # noqa: BLE001
            self._err(f"GT {path}: {e}")
            return None

    async def ds_tokens(self, mints: list[str]) -> list[dict]:
        out: list[dict] = []
        for i in range(0, len(mints), 30):
            chunk = mints[i:i + 30]
            try:
                r = await self.client.get(f"{DS}/tokens/v1/solana/{','.join(chunk)}")
                r.raise_for_status()
                data = r.json()
                if isinstance(data, list):
                    out.extend(data)
            except Exception as e:  # noqa: BLE001
                self._err(f"DexScreener tokens: {e}")
        return out

    def _err(self, msg: str):
        log.warning(msg)
        errs = self.status.setdefault("errors", [])
        errs.append({"t": int(time.time()), "msg": msg[:200]})
        del errs[:-10]

    # ------------------------------------------------------------- SOL price
    async def refresh_sol(self):
        for name, url, pick in (
            ("coingecko", "https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd",
             lambda j: j["solana"]["usd"]),
            ("pump.fun", "https://frontend-api-v3.pump.fun/sol-price", lambda j: j["solPrice"]),
            ("dexscreener", f"{DS}/tokens/v1/solana/{SOL_MINT}",
             lambda j: max(j, key=lambda p: (p.get("liquidity") or {}).get("usd", 0))["priceUsd"]),
        ):
            try:
                r = await self.client.get(url)
                r.raise_for_status()
                v = float(pick(r.json()))
                if v > 0:
                    self.sol_usd, self.sol_src = v, name
                    return
            except Exception as e:  # noqa: BLE001
                self._err(f"SOL price via {name}: {e}")
        if not self.sol_usd:
            self.sol_usd, self.sol_src = 150.0, "sample"

    # ---------------------------------------------------------- parse pools
    def _upsert_pool(self, pool: dict, included: dict[str, dict]) -> str | None:
        a = pool.get("attributes", {})
        rel = pool.get("relationships", {})
        base_id = (rel.get("base_token", {}).get("data") or {}).get("id", "")
        quote_id = (rel.get("quote_token", {}).get("data") or {}).get("id", "")
        dex = (rel.get("dex", {}).get("data") or {}).get("id", "")
        mint = base_id.removeprefix("solana_")
        if not mint or mint == SOL_MINT:
            return None
        inc = included.get(base_id, {}).get("attributes", {})
        name = a.get("name", "")
        sym_guess = name.split(" / ")[0] if " / " in name else name
        quote_sym = name.split(" / ")[1] if " / " in name else ""
        t = self.tokens.get(mint) or {"mint": mint}
        tx = (a.get("transactions") or {}).get("h24") or {}
        created = _iso_ms(a.get("pool_created_at"))
        t.update({
            "symbol": inc.get("symbol") or t.get("symbol") or sym_guess,
            "name": inc.get("name") or t.get("name") or sym_guess,
            "image": inc.get("image_url") if inc.get("image_url") not in (None, "missing.png") else t.get("image"),
            "price_usd": _f(a.get("base_token_price_usd"), t.get("price_usd")),
            "mc_usd": _f(a.get("market_cap_usd")) or _f(a.get("fdv_usd"), t.get("mc_usd")),
            "liq_usd": _f(a.get("reserve_in_usd"), t.get("liq_usd")),
            "vol_usd": _f((a.get("volume_usd") or {}).get("h24"), t.get("vol_usd")),
            "buys": tx.get("buys", t.get("buys", 0)),
            "sells": tx.get("sells", t.get("sells", 0)),
            "chg_m5": _f((a.get("price_change_percentage") or {}).get("m5")),
            "chg_h24": _f((a.get("price_change_percentage") or {}).get("h24")),
            "quote": quote_sym or ("SOL" if quote_id.endswith(SOL_MINT) else ""),
            "source": "live",
            "seen": time.time(),
        })
        _apply_windows(t, a.get("price_change_percentage"), a.get("volume_usd"), a.get("transactions"))
        _push_spark(t, t.get("price_usd"))
        _push_liq(t)
        if dex == "pump-fun":
            t["curve_pool"] = a.get("address")
            t.setdefault("created_ms", created)
            if created and (not t.get("created_ms") or created < t["created_ms"]):
                t["created_ms"] = created
            t["pool"] = t.get("pool") if t.get("complete") else a.get("address")
            t["dex"] = t.get("dex") if t.get("complete") else "pumpfun"
        else:
            t["pool"] = a.get("address")
            t["dex"] = norm_dex(dex) or t.get("dex") or ""
            if dex in ("pumpswap", "raydium", "meteora-damm-v2", "raydium-clmm"):
                t["migrated_ms"] = created
                if dex == "pumpswap":
                    t["complete"] = True
                    t["bonding"] = 100.0
            t.setdefault("created_ms", created)
        if (t.get("bonding") is None or t.get("bonding_est")) and not t.get("complete") and t.get("mc_usd") and self.sol_usd:
            t["bonding"] = self._estimate_bonding(t["mc_usd"])
            t["bonding_est"] = True
        self.tokens[mint] = t
        return mint

    def _estimate_bonding(self, mc_usd: float) -> float:
        # pump.fun curve: ~28 SOL MC at launch, ~410 SOL MC at graduation.
        mc_sol = mc_usd / max(self.sol_usd, 1)
        return round(max(0.0, min(100.0, (mc_sol - 28) / (410 - 28) * 100)), 1)

    async def _pools(self, path: str, params: dict) -> list[str]:
        j = await self.gt(path, {**params, "include": "base_token"})
        if not j:
            return []
        inc = {x["id"]: x for x in j.get("included", [])}
        out = []
        for p in j.get("data", []):
            dex = (p.get("relationships", {}).get("dex", {}).get("data") or {}).get("id", "")
            m = self._upsert_pool(p, inc)
            if m:
                out.append((m, dex))
        return out

    # ---------------------------------------------------- PumpPortal events
    def apply_portal_event(self, ev: dict):
        mint = ev.get("mint")
        if not mint:
            return
        kind = ev.get("_kind") or "other"
        t = self.tokens.get(mint) or {"mint": mint, "source": "live"}
        if mint not in self.tokens:
            self.scanned += 1
        t["source"] = "live"
        t["seen"] = time.time()
        if ev.get("symbol"):
            t["symbol"] = ev["symbol"]
        if ev.get("name"):
            t["name"] = ev["name"]
        if ev.get("bondingCurveKey"):
            t["curve_pool"] = ev["bondingCurveKey"]
        if ev.get("uri"):
            t["metadata_uri"] = ev["uri"]
        if ev.get("_bonding") is not None:
            t["bonding"] = ev["_bonding"]
            t["bonding_est"] = False
        price_sol = ev.get("_price_sol")
        if price_sol:
            t["price_sol"] = price_sol
            if self.sol_usd:
                t["price_usd"] = price_sol * self.sol_usd
            t["price_ts"] = time.time()
            self.quote_cache[mint] = (time.time(), t)
        if ev.get("marketCapSol") is not None and self.sol_usd:
            t["mc_usd"] = float(ev["marketCapSol"]) * self.sol_usd
        elif t.get("price_usd") and not t.get("mc_usd"):
            t["mc_usd"] = t["price_usd"] * 1e9
        if kind == "create":
            t.setdefault("created_ms", int(time.time() * 1000))
            t["dex"] = t.get("dex") or "pumpfun"
            if not t.get("complete"):
                t["complete"] = False
        if kind in ("buy", "sell"):
            t["buys"] = (t.get("buys") or 0) + (1 if kind == "buy" else 0)
            t["sells"] = (t.get("sells") or 0) + (1 if kind == "sell" else 0)
            if ev.get("solAmount") and self.sol_usd:
                t["vol_usd"] = (t.get("vol_usd") or 0) + float(ev["solAmount"]) * self.sol_usd
            if kind == "buy" and ev.get("solAmount"):
                try:
                    amt = float(ev["solAmount"])
                except (TypeError, ValueError):
                    amt = 0.0
                if amt >= WHALE_SOL:
                    now_s = time.time()
                    fresh = now_s - (t.get("whale_last_ts") or 0) < WHALE_WINDOW_S
                    t["whale_sol"] = (t.get("whale_sol") or 0.0) * (1 if fresh else 0) + amt
                    t["whale_n"] = (t.get("whale_n") or 0) * (1 if fresh else 0) + 1
                    t["whale_last_ts"] = now_s
        if kind == "migrate":
            t["complete"] = True
            t["bonding"] = 100.0
            t["migrated_ms"] = int(time.time() * 1000)
            t["dex"] = t.get("dex") or "pumpswap"
        self.tokens[mint] = t
        self._rebuild_lists()
        self.status.update(source="live", updated=time.time(), scanned=self.scanned,
                           pumpportal=self.portal.status(), helius=self.helius.status())

    def _rebuild_lists(self):
        now = time.time() * 1000
        new, stretch, migrated = [], [], []
        for m, t in self.tokens.items():
            if t.get("source") == "sample":
                continue
            if t.get("complete"):
                if now - (t.get("migrated_ms") or t.get("created_ms") or now) < 6 * 3600 * 1000:
                    migrated.append(m)
            elif (t.get("bonding") or 0) >= FINAL_STRETCH_MIN:
                stretch.append(m)
            elif t.get("created_ms") and now - t["created_ms"] < 60 * 60e3:
                new.append(m)
        new.sort(key=lambda m: -(self.tokens[m].get("created_ms") or 0))
        stretch.sort(key=lambda m: -(self.tokens[m].get("bonding") or 0))
        migrated.sort(key=lambda m: -(self.tokens[m].get("migrated_ms") or self.tokens[m].get("created_ms") or 0))
        self.lists["new"] = new[:120]
        self.lists["stretch"] = stretch[:80]
        self.lists["migrated"] = migrated[:80]

    # ------------------------------------------------------------ refresh
    async def refresh(self, force_gt: bool = False):
        await self.refresh_sol()
        portal_live = self.portal.healthy and any(self.lists[k] for k in ("new", "stretch", "migrated"))
        if portal_live and not force_gt:
            if time.time() - self._last_ds_trend > 180:
                try:
                    self.lists["trending"] = await self._ds_trending()
                except Exception as e:  # noqa: BLE001
                    self._err(f"trending: {e}")
                self._last_ds_trend = time.time()
            self._rebuild_lists()
            self.status.update(source="live", updated=time.time(),
                               pumpportal=self.portal.status(), helius=self.helius.status())
            self._gc()
            return

        newp: list[tuple[str, str]] = []
        for page in (1,):
            newp += await self._pools("/new_pools", {"page": page})
        curve = await self._pools("/dexes/pump-fun/pools", {"sort": "h24_tx_count_desc"})
        swaps = await self._pools("/dexes/pumpswap/pools", {"sort": "h24_tx_count_desc"})
        trend_mints = await self._ds_trending()
        self._last_ds_trend = time.time()
        self._last_gt_sweep = time.time()

        live = bool(newp or curve or swaps) or any(self.lists[k] for k in ("new", "stretch", "migrated"))
        if not live:
            if not any(self.lists.values()):
                self._load_samples()
            self.status.update(source=self.status.get("source", "sample"), updated=time.time(),
                               pumpportal=self.portal.status(), helius=self.helius.status())
            return

        pump_mints = list(dict.fromkeys(m for m, d in newp + curve + swaps if m.endswith("pump") or d == "pump-fun"))
        await self._launchpad(pump_mints[:60])
        await self._dexscreener_enrich(list(dict.fromkeys(pump_mints[:150] + trend_mints)))

        now = time.time() * 1000
        new_curve = [m for m, d in newp if d == "pump-fun"]
        new_list = [m for m in dict.fromkeys(new_curve) if not self.tokens[m].get("complete")]
        new_list.sort(key=lambda m: -(self.tokens[m].get("created_ms") or 0))
        # keep previously seen fresh pairs (<30 min) so the list doesn't shrink between sweeps
        for m in self.lists.get("new", []):
            t = self.tokens.get(m)
            if t and m not in new_list and not t.get("complete") and now - (t.get("created_ms") or 0) < 30 * 60e3:
                new_list.append(m)
        new_list.sort(key=lambda m: -(self.tokens[m].get("created_ms") or 0))

        stretch = [m for m in dict.fromkeys([m for m, d in curve + newp if d == "pump-fun"])
                   if not self.tokens[m].get("complete") and (self.tokens[m].get("bonding") or 0) >= FINAL_STRETCH_MIN]
        stretch.sort(key=lambda m: -(self.tokens[m].get("bonding") or 0))

        migrated = [m for m in dict.fromkeys([m for m, d in newp + swaps if d == "pumpswap"] +
                                             [m for m in pump_mints if self.tokens[m].get("complete")])
                    if m.endswith("pump") or self.tokens[m].get("complete")]
        migrated.sort(key=lambda m: -(self.tokens[m].get("migrated_ms") or self.tokens[m].get("created_ms") or 0))

        self._rebuild_lists()
        self.lists["trending"] = list(dict.fromkeys(trend_mints))[:40]
        self.status.update(source="live", updated=time.time(),
                           pumpportal=self.portal.status(), helius=self.helius.status())
        self._gc()
        for cb in self.listeners:
            try:
                await cb()
            except Exception as e:  # noqa: BLE001
                log.exception("listener failed: %s", e)

    async def _ds_trending(self) -> list[str]:
        """Discover: DexScreener top boosted + latest profiled Solana tokens (keyless, generous limits)."""
        mints: list[str] = []
        for path in ("/token-boosts/top/v1", "/token-boosts/latest/v1", "/token-profiles/latest/v1"):
            try:
                r = await self.client.get(f"{DS}{path}")
                r.raise_for_status()
                for x in r.json() or []:
                    if x.get("chainId") == "solana" and x.get("tokenAddress"):
                        mints.append(x["tokenAddress"])
            except Exception as e:  # noqa: BLE001
                self._err(f"DexScreener {path}: {e}")
        mints = list(dict.fromkeys(mints))[:60]
        for m in mints:
            self.tokens.setdefault(m, {"mint": m, "source": "live", "seen": time.time()})
        await self._dexscreener_enrich(mints)
        ok = [m for m in mints if self.tokens[m].get("price_usd")]
        for m in ok:
            self.tokens[m]["seen"] = time.time()
        return ok

    async def _launchpad(self, mints: list[str]):
        for i in range(0, len(mints), 30):
            j = await self.gt(f"/tokens/multi/{','.join(mints[i:i + 30])}")
            if not j:
                continue
            for d in j.get("data", []):
                a = d.get("attributes", {})
                t = self.tokens.get(a.get("address"))
                if not t:
                    continue
                lp = a.get("launchpad_details") or {}
                if lp.get("graduation_percentage") is not None:
                    t["bonding"] = round(float(lp["graduation_percentage"]), 1)
                    t["bonding_est"] = False
                if lp.get("completed"):
                    t["complete"] = True
                    t["bonding"] = 100.0
                    t["migrated_ms"] = _iso_ms(lp.get("completed_at")) or t.get("migrated_ms")
                if a.get("image_url") and a["image_url"] != "missing.png":
                    t["image"] = t.get("image") or a["image_url"]

    async def _dexscreener_enrich(self, mints: list[str]):
        pairs = await self.ds_tokens(mints)
        best: dict[str, dict] = {}
        for p in pairs:
            m = (p.get("baseToken") or {}).get("address")
            if not m:
                continue
            if m not in best or (p.get("liquidity") or {}).get("usd", 0) > (best[m].get("liquidity") or {}).get("usd", 0):
                best[m] = p
        for m, p in best.items():
            t = self.tokens.get(m)
            if t:
                self._apply_ds(t, p)

    def _apply_ds(self, t: dict, p: dict):
        info = p.get("info") or {}
        for s in info.get("socials") or []:
            if s.get("type") in ("twitter", "telegram"):
                t[s["type"]] = s.get("url")
        if info.get("websites"):
            t["website"] = info["websites"][0].get("url")
        if info.get("imageUrl"):
            t["image"] = info["imageUrl"]
        h24 = (p.get("txns") or {}).get("h24") or {}
        if h24:
            t["buys"], t["sells"] = h24.get("buys", 0), h24.get("sells", 0)
        if (p.get("volume") or {}).get("h24") is not None:
            t["vol_usd"] = p["volume"]["h24"]
        if p.get("priceUsd"):
            t["price_usd"] = float(p["priceUsd"])
        if p.get("marketCap") or p.get("fdv"):
            t["mc_usd"] = p.get("marketCap") or p.get("fdv")
        if (p.get("liquidity") or {}).get("usd"):
            t["liq_usd"] = p["liquidity"]["usd"]
        t["ds_pair"] = p.get("pairAddress")
        if p.get("dexId"):
            t["dex"] = norm_dex(p.get("dexId"))
        _apply_windows(t, p.get("priceChange"), p.get("volume"), p.get("txns"))
        _push_liq(t)
        t["chg_m5"] = t.get("chg_m5", (p.get("priceChange") or {}).get("m5"))
        t["chg_h24"] = t.get("chg_h24", (p.get("priceChange") or {}).get("h24"))
        _push_spark(t, t.get("price_usd"))
        t.setdefault("symbol", (p.get("baseToken") or {}).get("symbol"))
        t.setdefault("name", (p.get("baseToken") or {}).get("name"))
        if p.get("dexId") == "pumpswap":
            t["complete"] = True
        if not t.get("created_ms") and p.get("pairCreatedAt"):
            t["created_ms"] = p["pairCreatedAt"]

    def _gc(self):
        keep = {m for lst in self.lists.values() for m in lst}
        cutoff = time.time() - 3600
        for m in list(self.tokens):
            if m not in keep and self.tokens[m].get("seen", 0) < cutoff and not self.tokens[m].get("pinned"):
                del self.tokens[m]

    # ---------------------------------------------------- holders enrich
    def _holder_targets(self) -> list[str]:
        """Tokens currently on Pulse or held — the only ones we spend Helius credits on."""
        ids = list(dict.fromkeys(
            self.lists.get("new", [])[:30]
            + self.lists.get("stretch", [])[:20]
            + self.lists.get("migrated", [])[:15]
            + list(self.watch_mints)
        ))
        # held positions first, then tokens whose holder data is still unknown (stable order keeps newest first)
        ids.sort(key=lambda m: (m not in self.watch_mints, (self.tokens.get(m) or {}).get("holders") is not None))
        return ids

    def apply_holder_info(self, mint: str, info: dict):
        t = self.tokens.setdefault(mint, {"mint": mint})
        if info.get("holders") is not None:
            t["holders"] = info["holders"]
        if info.get("top10") is not None:
            t["top10"] = info["top10"]

    async def enrich_holders_once(self):
        now = time.time()
        # Re-check no sooner than the Helius cache (5–10+ min) so we don't waste credits.
        wait = self.helius.cache_s if self.helius.enabled else 180
        for m in self._holder_targets():
            if now - self.holders_checked.get(m, 0) < wait:
                continue
            self.holders_checked[m] = now
            if self.helius.enabled:
                info = await self.helius.holders(m)
                if info:
                    self.apply_holder_info(m, info)
                    return
                # cap / 429 / miss: fall back silently to GeckoTerminal (no Helius credits)
            await self.token_info(m)
            return

    async def token_info(self, mint: str) -> dict | None:
        j = await self.gt(f"/tokens/{mint}/info")
        if not j:
            return None
        a = (j.get("data") or {}).get("attributes", {})
        t = self.tokens.setdefault(mint, {"mint": mint, "seen": time.time()})
        h = a.get("holders") or {}
        if h.get("count") is not None:
            t["holders"] = h["count"]
        dist = h.get("distribution_percentage") or {}
        if dist.get("top_10") is not None:
            t["top10"] = round(float(dist["top_10"]), 1)
        if a.get("developer_holding_percentage") is not None:
            t["dev_pct"] = round(float(a["developer_holding_percentage"]), 2)
        if a.get("twitter_handle") and not t.get("twitter"):
            t["twitter"] = f"https://x.com/{a['twitter_handle']}"
        if a.get("websites") and not t.get("website"):
            t["website"] = a["websites"][0]
        if a.get("telegram_handle") and not t.get("telegram"):
            t["telegram"] = f"https://t.me/{a['telegram_handle']}"
        lp = a.get("launchpad_details") or {}
        if lp.get("graduation_percentage") is not None:
            t["bonding"] = round(float(lp["graduation_percentage"]), 1)
            t["bonding_est"] = False
        if lp.get("completed"):
            t["complete"], t["bonding"] = True, 100.0
        t["description"] = a.get("description") or t.get("description")
        t.setdefault("symbol", a.get("symbol"))
        t.setdefault("name", a.get("name"))
        if a.get("image_url") and a["image_url"] != "missing.png":
            t.setdefault("image", a["image_url"])
        return t

    # ------------------------------------------------ quotes for trades
    async def quote(self, mint: str, max_age: float = 5.0) -> dict | None:
        """Fresh price for a mint. Returns token record with price_usd/price_sol/liq_usd."""
        t = self.tokens.get(mint) or {"mint": mint}
        pts = t.get("price_ts") or 0
        if t.get("price_sol") and time.time() - pts < max(max_age, PORTAL_PRICE_FRESH_S):
            if self.sol_usd and t.get("price_sol"):
                t["price_usd"] = t["price_sol"] * self.sol_usd
            elif t.get("price_usd") and self.sol_usd:
                t["price_sol"] = t["price_usd"] / max(self.sol_usd, 1e-9)
            self.quote_cache[mint] = (time.time(), t)
            return t
        hit = self.quote_cache.get(mint)
        if hit and time.time() - hit[0] < max_age:
            return hit[1]
        pairs = await self.ds_tokens([mint])
        if pairs:
            p = max(pairs, key=lambda p: (p.get("liquidity") or {}).get("usd", 0))
            self._apply_ds(t, p)
            t.setdefault("pool", p.get("pairAddress"))
            t["source"] = "live"
        elif t.get("source") != "sample":
            j = await self.gt(f"/tokens/{mint}")
            a = (j or {}).get("data", {}).get("attributes")
            if a:
                t.update(symbol=a.get("symbol"), name=a.get("name"),
                         price_usd=_f(a.get("price_usd")), mc_usd=_f(a.get("market_cap_usd")) or _f(a.get("fdv_usd")),
                         liq_usd=_f(a.get("total_reserve_in_usd")), source="live")
                t.setdefault("image", a.get("image_url"))
                tp = ((j["data"].get("relationships") or {}).get("top_pools") or {}).get("data") or []
                if tp:
                    t.setdefault("pool", tp[0]["id"].removeprefix("solana_"))
        fetched = bool(pairs and (p.get("priceUsd")))
        if not fetched and "a" in locals() and a and _f(a.get("price_usd")):
            fetched = True
        if not fetched:
            jp = await self._jup_price(mint)
            if jp:
                t["price_usd"] = jp
                fetched = True
        if not t.get("price_usd"):
            return None
        now = time.time()
        t["seen"] = now
        t["price_sol"] = t["price_usd"] / max(self.sol_usd, 1e-9)
        if fetched:
            t["price_ts"] = now
            self.quote_cache[mint] = (now, t)
        self.tokens[mint] = t
        return t

    async def _jup_price(self, mint: str) -> float | None:
        """Jupiter price (lite, keyless) as a last resort for mints DexScreener/GT did not price."""
        try:
            r = await self.client.get("https://lite-api.jup.ag/price/v2", params={"ids": mint})
            if r.status_code != 200:
                return None
            d = ((r.json() or {}).get("data") or {}).get(mint) or {}
            v = float(d.get("price") or 0)
            return v if v > 0 else None
        except Exception:  # noqa: BLE001
            return None

    async def prices(self, mints: list[str]) -> dict[str, float]:
        """Batch USD prices (DexScreener), falls back to cached feed values."""
        mints = [m for m in dict.fromkeys(mints) if m]
        out: dict[str, float] = {}
        stale = []
        for m in mints:
            t = self.tokens.get(m)
            if t and t.get("price_usd") and time.time() - (t.get("price_ts") or 0) < PORTAL_PRICE_FRESH_S:
                out[m] = t["price_usd"]
                continue
            hit = self.quote_cache.get(m)
            if hit and time.time() - hit[0] < 10 and hit[1].get("price_usd"):
                out[m] = hit[1]["price_usd"]
            else:
                stale.append(m)
        if stale and not all(self.tokens.get(m, {}).get("source") == "sample" for m in stale):
            pairs = await self.ds_tokens(stale)
            best: dict[str, dict] = {}
            for p in pairs:
                m = (p.get("baseToken") or {}).get("address")
                if m and (m not in best or (p.get("liquidity") or {}).get("usd", 0) > (best[m].get("liquidity") or {}).get("usd", 0)):
                    best[m] = p
            for m, p in best.items():
                t = self.tokens.setdefault(m, {"mint": m})
                self._apply_ds(t, p)
                t["seen"] = time.time()
                self.quote_cache[m] = (time.time(), t)
        for m in stale:
            t = self.tokens.get(m)
            if t and t.get("price_usd"):
                if t.get("source") == "sample":
                    t["price_usd"] *= 1 + random.uniform(-0.04, 0.05)
                out[m] = t["price_usd"]
        return out

    # ------------------------------------------------------- samples
    def _load_samples(self):
        """Clearly labeled SAMPLE tokens used only when every live feed is down."""
        rnd = random.Random(42)
        words = ["Quant", "Pepe", "Moon", "Frog", "Cat", "Dog", "Ape", "Bonk", "Wif", "Giga", "Turbo", "Neko",
                 "Duck", "Shiba", "Chad", "Banana", "Rocket", "Pixel", "Zen", "Llama"]
        now = time.time() * 1000
        self.lists = {"new": [], "stretch": [], "migrated": [], "trending": []}
        for i in range(60):
            w = rnd.choice(words)
            mint = f"SAMPLE{i:02d}" + "x" * 30 + "pump"
            kind = "new" if i < 22 else "stretch" if i < 37 else "migrated"
            bonding = {"new": rnd.uniform(0, 20), "stretch": rnd.uniform(40, 99), "migrated": 100}[kind]
            mc = 4000 + bonding * 300 if kind != "migrated" else rnd.uniform(30e3, 900e3)
            self.tokens[mint] = {
                "mint": mint, "symbol": f"{w.upper()[:5]}", "name": f"Sample {w} {i}", "image": None,
                "price_usd": mc / 1e9, "mc_usd": mc, "liq_usd": mc * 0.25, "vol_usd": rnd.uniform(100, 50000),
                "buys": rnd.randint(1, 400), "sells": rnd.randint(0, 300), "bonding": round(bonding, 1),
                "complete": kind == "migrated", "created_ms": now - rnd.uniform(1e3, 3e6) * (1 if kind == "new" else 10),
                "holders": rnd.randint(1, 900), "top10": round(rnd.uniform(10, 80), 1), "dev_pct": round(rnd.uniform(0, 10), 1),
                "twitter": "https://x.com" if rnd.random() < .5 else None, "source": "sample", "seen": time.time(),
            }
            self.lists[kind].append(mint)
        self.lists["trending"] = self.lists["migrated"][:15]
        self.status.update(source="sample")

    # --------------------------------------------------------- loops
    async def _feed_loop(self):
        while True:
            try:
                await self.refresh()
            except Exception as e:  # noqa: BLE001
                log.exception("refresh failed")
                self._err(f"refresh: {e}")
                if not any(self.lists.values()) and not self.portal.connected:
                    self._load_samples()
            # When PumpPortal is healthy we still tick (SOL price, light trending) but skip the heavy GT path.
            await asyncio.sleep(20 if self.portal.healthy else FEED_REFRESH_S)

    async def _holder_loop(self):
        await asyncio.sleep(8)
        while True:
            try:
                if self.status.get("source") == "live":
                    await self.enrich_holders_once()
            except Exception as e:  # noqa: BLE001
                self._err(f"holders: {e}")
            await asyncio.sleep(HOLDER_ENRICH_S)

    async def _trade_sub_loop(self):
        await asyncio.sleep(5)
        while True:
            wanted = (self.lists.get("new", [])[:20] + self.lists.get("stretch", [])[:20]
                      + self.lists.get("migrated", [])[:12] + list(self.watch_mints))
            try:
                await self.portal.set_trade_mints(wanted)
            except Exception as e:  # noqa: BLE001
                self._err(f"trade subs: {e}")
            await asyncio.sleep(8)

    async def _light_enrich_loop(self):
        """Refresh DexScreener stats (5m volume, buys/sells, change, socials) for what the agent and Pulse look at.
        Tokens with no stats yet go first, then the stalest prices; chunks of 30 run in parallel."""
        await asyncio.sleep(6)
        while True:
            try:
                now = time.time()
                ids = list(dict.fromkeys(
                    self.lists.get("new", [])[:70] + self.lists.get("stretch", [])[:40]
                    + self.lists.get("migrated", [])[:30] + list(self.watch_mints)))
                need = []
                for m in ids:
                    t = self.tokens.get(m) or {}
                    age = now - (t.get("ds_ts") or 0)
                    if m in self.watch_mints or t.get("vol_m5") is None or not t.get("image") or age > 12:
                        need.append((m not in self.watch_mints, t.get("vol_m5") is not None, t.get("ds_ts") or 0, m))
                need.sort()
                batch = [x[-1] for x in need[:ENRICH_BATCH]]
                if batch:
                    chunks = [batch[i:i + 30] for i in range(0, len(batch), 30)]
                    await asyncio.gather(*(self._dexscreener_enrich(c) for c in chunks))
                    stamp = time.time()
                    for m in batch:
                        if m in self.tokens:
                            self.tokens[m]["ds_ts"] = stamp
            except Exception as e:  # noqa: BLE001
                self._err(f"light enrich: {e}")
            await asyncio.sleep(ENRICH_EVERY_S)

    def start(self):
        self.portal.start()
        self._tasks = [
            asyncio.create_task(self._feed_loop()),
            asyncio.create_task(self._holder_loop()),
            asyncio.create_task(self._trade_sub_loop()),
            asyncio.create_task(self._light_enrich_loop()),
        ]

    async def stop(self):
        for t in self._tasks:
            t.cancel()
        await self.portal.stop()
        await self.helius.close()
        await self.client.aclose()


def public_token(t: dict) -> dict:
    keys = ("mint", "symbol", "name", "image", "price_usd", "mc_usd", "liq_usd", "vol_usd", "buys", "sells",
            "bonding", "bonding_est", "complete", "created_ms", "migrated_ms", "holders", "top10", "dev_pct",
            "twitter", "website", "telegram", "pool", "ds_pair", "dex", "chg_m5", "chg_h1", "chg_h6", "chg_h24", "source", "quote",
            "vol_m5", "vol_h1", "vol_h6", "vol_h24", "tx_m5", "tx_h1", "tx_h6", "tx_h24", "buys_m5", "sells_m5", "snipers", "insiders", "bundlers", "smart", "smart_n", "smart_wallets", "smart_last_ts", "heat", "spark", "whale_sol", "whale_n", "whale_last_ts",
            "description")
    return {k: t.get(k) for k in keys}
