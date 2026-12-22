"""Live public Solana memecoin feeds.

Sources:
  * PumpPortal websocket (wss://pumpportal.fun/api/data, no key) — new tokens, migrations,
    and (if the free connection allows it) trades on tokens currently on screen or held.
  * DexScreener public API — socials, images, fallback prices.
  * DexScreener discovery — latest token profiles, latest/top boosts, latest community takeovers (every DEX).
  * Jupiter tokens v2 (lite-api, keyless) — newest tokens on every launchpad + 1h top-trending tokens.
  * GeckoTerminal — one throttled discovery call per tick even while PumpPortal is live (network-wide new and
    trending pools, plus Meteora DBC / Raydium LaunchLab / LetsBonk / pump.fun / PumpSwap pools), and the
    main source when PumpPortal is down. It only spends spare tokens of the shared rate limiter.
  * CoinGecko / pump.fun — SOL/USD price.
  * Optional Helius (HELIUS_API_KEY) — holder count and top-10 share. Skipped if unset.
If everything is down the feed falls back to clearly labeled SAMPLE data.
"""
from __future__ import annotations

import asyncio
import contextvars
import itertools
import logging
import os
import random
import time
from collections import deque
from typing import Any

import httpx

from .helius import Helius
from . import heaters as _heaters, rugrisk, socials
from .pricing import MIN_LIQ, implied_supply, is_curve, is_jump, pair_liq, pick_pair, resolve
from .pumpportal import PumpPortal

log = logging.getLogger("feeds")

GT = "https://api.geckoterminal.com/api/v2/networks/solana"
DS = "https://api.dexscreener.com"
SOL_MINT = "So11111111111111111111111111111111111111112"
UA = {"User-Agent": "DualDeskPaper/1.0 (paper-trading demo)", "Accept": "application/json"}

FEED_REFRESH_S = int(os.environ.get("GT_REFRESH_S", "180"))  # GeckoTerminal fallback sweep
JUP_AUDIT_S = int(os.environ.get("JUP_AUDIT_S", "90"))      # refresh each coin's Jupiter holders/top10 this often
HOLDER_ENRICH_S = int(os.environ.get("HOLDER_ENRICH_S", "6"))   # one holders lookup every N seconds
ENRICH_EVERY_S = float(os.environ.get("ENRICH_EVERY_S", "6"))    # DexScreener stats sweep (was 25s)
ENRICH_BATCH = int(os.environ.get("ENRICH_BATCH", "150"))   # tokens per sweep, fetched as parallel chunks of 30 (was 90)
PORTAL_PRICE_FRESH_S = 8     # use PumpPortal trade/create prices younger than this for fills
FINAL_STRETCH_MIN = float(os.environ.get("PULSE_STRETCH_MIN", "25"))     # bonding % to count as "final stretch"
WHALE_SOL = float(os.environ.get("WHALE_SOL", "5"))   # a single buy of at least this many SOL counts as a whale buy
WHALE_WINDOW_S = 900         # whale activity stays "fresh" for this long
DS_TIMEOUT_S = float(os.environ.get("DS_TIMEOUT_S", "6"))    # DexScreener request timeout (a dead endpoint must not stall the feed)
DS_DOWN_S = float(os.environ.get("DS_DOWN_S", "90"))       # no DexScreener success for this long = use GeckoTerminal windows
GT_WIN_EVERY_S = float(os.environ.get("GT_WIN_EVERY_S", "60"))
INFO_TTL_S = float(os.environ.get("GT_INFO_TTL_S", "900"))   # GeckoTerminal /info: at most one lookup per coin per 15 min
LIQ_HIST_S = 900             # keep this much liquidity history for the Liquidity inflow scan
XCHECK_S = float(os.environ.get("XCHECK_S", "45"))   # GeckoTerminal + DexScreener cross-check of held/alerted/odd coins (was 15s)
XCHECK_BATCH = 30
JUP_TOKENS = "https://lite-api.jup.ag/tokens/v2"
USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"
QUOTE_MINTS = {SOL_MINT, USDC_MINT, USDT_MINT}     # quote/stable coins are never Pulse tokens
# Pulse list sizes (was new 120 / stretch 80 / migrated 80 / trending 40)
LIST_CAPS = {
    "new": int(os.environ.get("PULSE_NEW_CAP", "400")),
    "stretch": int(os.environ.get("PULSE_STRETCH_CAP", "250")),
    "migrated": int(os.environ.get("PULSE_MIGRATED_CAP", "300")),
    "trending": int(os.environ.get("PULSE_TRENDING_CAP", "200")),
}
NEW_WINDOW_MS = float(os.environ.get("PULSE_NEW_WINDOW_M", "180")) * 60e3               # "new": created (or first pool) under 3 h ago (PULSE_NEW_WINDOW_M)
PAIR_WINDOW_MS = float(os.environ.get("PULSE_PAIR_WINDOW_H", "12")) * 3600e3             # "migrated": graduated, or an active non-curve DEX pair, under 12 h ago (PULSE_PAIR_WINDOW_H)
DISCOVER_EVERY_S = float(os.environ.get("DISCOVER_EVERY_S", "60"))     # DexScreener + Jupiter discovery sweep
GT_ROTATE_EVERY_S = float(os.environ.get("GT_ROTATE_EVERY_S", "60"))   # at most one background GT discovery call this often (was 20s)
GT_SPARE_TOKENS = float(os.environ.get("GT_SPARE_TOKENS", "4"))        # skip GT discovery unless the bucket has this many spare (was 2; capped at bucket size)
GT_FALLBACK_STEPS = int(os.environ.get("GT_FALLBACK_STEPS", "4"))      # GT discovery calls per sweep when PumpPortal is down
GT_429_QUIET_S = float(os.environ.get("GT_429_QUIET_S", "120"))       # after a 429, background GT calls wait this long
GT_QUOTE_RETRY_S = float(os.environ.get("GT_QUOTE_RETRY_S", "60"))     # GT /tokens/{mint} price fallback: at most once per coin this often
GT_INFO_GAP_S = float(os.environ.get("GT_INFO_GAP_S", "20"))           # background GT /tokens/{mint}/info: at most one this often
DISCOVER_FAIL_S = 120                   # a failed discovery endpoint is skipped this long
TREND_MAX_MC = float(os.environ.get("PULSE_TREND_MAX_MC", "100000000"))  # Jupiter trending: skip majors above this MC
GC_KEEP_S = float(os.environ.get("FEED_GC_KEEP_S", "14400"))           # unlisted tokens seen within this stay in memory
_TX = {"sort": "h24_tx_count_desc"}
# GeckoTerminal discovery rotation: network-wide pools cover every Solana DEX; the launchpad dexes add curve coins.
GT_ROTATION: tuple[tuple[str, dict], ...] = (
    ("/new_pools", {"page": 1}),
    ("/trending_pools", {"duration": "5m"}),
    ("/dexes/pump-fun/pools", _TX),
    ("/new_pools", {"page": 2}),
    ("/dexes/meteora-dbc/pools", _TX),
    ("/trending_pools", {"duration": "1h"}),
    ("/dexes/raydium-launchlab/pools", _TX),
    ("/dexes/pumpswap/pools", _TX),
    ("/dexes/letsbonk-fun/pools", _TX),
    ("/new_pools", {"page": 3}),
)
DS_DISCOVERY = ("/token-boosts/top/v1", "/token-boosts/latest/v1", "/token-profiles/latest/v1",
                "/community-takeovers/latest/v1")


def launchpad_dex(lp) -> str:
    """Jupiter 'launchpad' label (pump.fun, met-dbc, letsbonk.fun, launchlab, ...) -> a curve dex id, or ''."""
    x = (lp or "").lower().strip()
    if not x:
        return ""
    x = {"pump.fun": "pumpfun", "met-dbc": "meteora-dbc", "meteora dbc": "meteora-dbc", "letsbonk.fun": "letsbonk",
         "bonk.fun": "letsbonk", "raydium launchlab": "launchlab", "bags.fun": "bags", "boop.fun": "boop"}.get(x, x)
    x = x.replace(".fun", "").replace(" ", "-")
    return x if is_curve(x) else ""


def on_curve(t: dict) -> bool:
    """Still trading on a launchpad bonding curve (pump.fun, Meteora DBC, LaunchLab, LetsBonk, ...)."""
    if t.get("complete") or t.get("amm_seen"):
        return False
    if t.get("curve_dex"):
        return True
    d = t.get("dex") or ""
    if d:
        return is_curve(d)
    return str(t.get("mint") or "").endswith("pump")


# Who is asking GeckoTerminal: 0 = sell checks and prices of held coins, 1 = the chart open on the Trade page, 2 = the rest.
# The value is a one-item list so a request that is already waiting can be moved up (see CoinData._share).
GT_SELL, GT_PAGE, GT_REST = 0, 1, 2
GT_PRIO: contextvars.ContextVar = contextvars.ContextVar("gt_prio", default=(GT_REST,))
GT_AGE_S = 45                           # a background request that waited this long counts as a page request


def set_gt_prio(n: int) -> None:
    GT_PRIO.set([n])


class RateLimiter:
    """Token bucket for GeckoTerminal (free tier ~30 calls/min). Capacity allows a small burst, refills at
    `per_minute` per minute, and a 429 sets a global cooldown (Retry-After if sent, else exponential backoff) that
    every caller respects, so a rate-limited IP is not hammered. Waiting callers are served by GT_PRIO, then oldest first;
    background ones (GT_REST) leave `reserve` tokens so an opened chart can start at once."""

    def __init__(self, per_minute: int, burst: int | None = None, reserve: float = 0):
        self.per_minute = max(1, per_minute)
        self.capacity = float(burst if burst is not None else max(2, per_minute // 5))
        self.tokens = self.capacity
        self.updated = time.monotonic()
        self.reserve = min(float(reserve), self.capacity - 1)
        self.line: list[tuple] = []        # waiting callers: (number, joined at, priority cell)
        self._seq = itertools.count()
        self.cooldown_until = 0.0          # monotonic
        self.strikes = 0
        self.stats = {"calls": 0, "n429": 0, "skipped_cooldown": 0, "backoff_s": 0.0}
        self._log_ts = 0.0
        self._log_n = 0
        self._log_eps: dict[str, int] = {}
        self.last_429 = 0.0                # monotonic time of the last 429 (0 = none)

    def background_ok(self, spare: float) -> bool:
        """True when background GT work (Pulse discovery, holder /info) may spend a token: the cooldown is over,
        no 429 in the last GT_429_QUIET_S, and at least `spare` tokens are free (never more than the bucket holds),
        so charts, orderflow and held-coin lookups keep priority."""
        now = time.monotonic()
        if now < self.cooldown_until:
            return False
        if self.last_429 and now - self.last_429 < GT_429_QUIET_S:
            return False
        return self.headroom() >= min(spare, self.capacity)

    def _refill(self):
        now = time.monotonic()
        self.tokens = min(self.capacity, self.tokens + (now - self.updated) * self.per_minute / 60.0)
        self.updated = now

    @staticmethod
    def _rank(w: tuple, now: float) -> tuple:
        p = w[2][0]
        return (GT_PAGE if p >= GT_REST and now - w[1] >= GT_AGE_S else p, w[0])

    async def wait(self) -> bool:
        """Wait for a token. Returns False when a 429 cooldown is active (caller should skip the request)."""
        me = (next(self._seq), time.monotonic(), GT_PRIO.get())
        self.line.append(me)
        try:
            while True:
                now = time.monotonic()
                if now < self.cooldown_until:
                    self.stats["skipped_cooldown"] += 1
                    return False
                self._refill()
                nap = 0.25
                if min(self.line, key=lambda w: self._rank(w, now)) is me:
                    need = 1 + (self.reserve if self._rank(me, now)[0] >= GT_REST else 0)
                    if self.tokens >= need:
                        self.tokens -= 1
                        self.stats["calls"] += 1
                        return True
                    nap = min(nap, (need - self.tokens) * 60.0 / self.per_minute)
                await asyncio.sleep(max(0.02, nap))
        finally:
            self.line.remove(me)               # served, refused, timed out or cancelled: never block the others

    def paused_s(self) -> int:
        """Whole seconds left of the 429 cooldown (0 = not paused)."""
        left = self.cooldown_until - time.monotonic()
        return int(left) + 1 if left > 0 else 0

    def headroom(self) -> float:
        """Spare tokens right now (0 during a 429 cooldown). Background discovery only spends spare tokens."""
        if time.monotonic() < self.cooldown_until:
            return 0.0
        self._refill()
        return self.tokens

    def note_429(self, retry_after: str | None, endpoint: str = "") -> float:
        """Record a 429: start / extend the global cooldown. Returns the cooldown length in seconds."""
        self.stats["n429"] += 1
        self.last_429 = time.monotonic()
        self.strikes += 1
        back = min(300.0, 20.0 * (2 ** (self.strikes - 1)))
        try:
            ra = float(retry_after) if retry_after else 0.0
        except (TypeError, ValueError):
            ra = 0.0
        cool = max(back, min(ra, 600.0))
        self.cooldown_until = max(self.cooldown_until, time.monotonic() + cool)
        self.stats["backoff_s"] = round(cool, 1)
        self._log_n += 1
        ep = endpoint.split("?")[0]
        ep = "/".join(ep.split("/")[:3]) if ep.startswith("/tokens/") else ep
        self._log_eps[ep] = self._log_eps.get(ep, 0) + 1
        now = time.monotonic()
        if now - self._log_ts >= 60:
            log.warning("GeckoTerminal 429 x%d in the last minute (%s); pausing GT calls for %.0fs",
                        self._log_n, ", ".join(f"{k} {v}" for k, v in sorted(self._log_eps.items())), cool)
            self._log_ts, self._log_n, self._log_eps = now, 0, {}
        return cool

    def note_ok(self):
        self.strikes = 0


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
    _stamp_windows(t)
    _heaters.observe(t)      # per-mint snapshot for the ⚡ fast-heat 60s deltas (no network; no-op unless HEAT_FAST)


WIN_KEYS = tuple(f"{p}_{k}" for p in ("vol", "chg", "buys", "sells", "tx") for k in ("m5", "h1", "h6", "h24"))
WIN_KEEP_S = float(os.environ.get("WIN_KEEP_S", "600"))   # keep the last good 5m/1h window values this long when a refresh fails


def _stamp_windows(t: dict) -> None:
    """Remember the window values a source just delivered, with a timestamp, so a failed refresh can fall back to them.
    When a source reports 5m volume 0 while it remembered a positive 5m volume (GeckoTerminal does this for coins that
    are trading), that whole 5m reading is treated as "no data": vol/chg/buys/sells/tx m5 go back to the remembered ones."""
    now = time.time()
    fresh = bool(t.get("_win")) and now - (t.get("_win_ts") or 0) <= WIN_KEEP_S
    prev = dict(t["_win"]) if fresh else {}
    bad_m5 = t.get("vol_m5") == 0 and bool(prev.get("vol_m5"))
    if bad_m5:
        for k in ("vol_m5", "chg_m5", "buys_m5", "sells_m5", "tx_m5"):
            if k in prev:
                t[k] = prev[k]
    cur = {k: t[k] for k in WIN_KEYS if t.get(k) is not None}
    if cur or prev:
        for k, v in prev.items():
            cur.setdefault(k, v)
        t["_win"] = cur
        t["_win_ts"] = now if not fresh or any(cur.get(k) for k in WIN_KEYS) else t["_win_ts"]


def restore_windows(t: dict, now: float | None = None) -> bool:
    """Fill window fields that are missing now from the last good snapshot (younger than WIN_KEEP_S)."""
    w = t.get("_win")
    if not w:
        return False
    now = time.time() if now is None else now
    if now - (t.get("_win_ts") or 0) > WIN_KEEP_S:
        return False
    filled = False
    for k, v in w.items():
        if t.get(k) is None:
            t[k] = v
            filled = True
    return filled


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
        # 6/min by default (was 12): the free tier hit 429 at 12/min on the phone's IP. Override with GT_CALLS_PER_MIN.
        self.gt_limit = RateLimiter(int(os.environ.get("GT_CALLS_PER_MIN") or os.environ.get("GT_PER_MIN") or "6"), reserve=1)   # was 20/min, then 12
        self.tokens: dict[str, dict] = {}       # mint -> token record
        self.lists: dict[str, list[str]] = {"new": [], "stretch": [], "migrated": [], "trending": []}
        self.sol_usd: float = 0.0
        self.sol_src = "none"
        self.status: dict[str, Any] = {"source": "starting", "updated": 0, "errors": []}
        self.holders_checked: dict[str, float] = {}
        self._jup_ts: dict[str, float] = {}   # mint -> last Jupiter audit ask
        self._jup_last = 0.0
        self.ds_stats = {"fail": 0, "fallback_ok": 0}
        self.ds_ok_ts = 0.0                  # last successful DexScreener tokens response (0 = none yet)
        self.ds_fail_ts = 0.0                # last DexScreener failure
        self.ds_latest_fail_ts = 0.0
        self._gt_win_ts: dict[str, float] = {}
        self._ds_log_ts, self._ds_log_n = 0.0, 0
        self.info_ts: dict[str, float] = {}
        self._gt_quote_ts: dict[str, float] = {}   # mint -> last GT /tokens/{mint} price fallback attempt
        self._gt_info_bg_ts = 0.0                   # last background GT /info call
        self.quote_cache: dict[str, tuple[float, dict]] = {}
        self.listeners: list = []               # async callbacks after each refresh
        self.on_trade = None                    # optional callback(mint, swap_dict) for real-time PumpPortal swaps
        self._tasks: list[asyncio.Task] = []
        self.watch_mints: set[str] = set()      # held positions, updated by the app
        self.viewing: dict[str, float] = {}     # mint -> last time a coin page polled its live trades (gets a trade stream)
        self._last_ds_trend = 0.0
        self._last_gt_sweep = 0.0
        self._gt_rot = 0                        # position in GT_ROTATION
        self._gt_trend: list[str] = []          # last GeckoTerminal trending_pools mints
        self._disc_fail: dict[str, float] = {}  # discovery endpoint -> last failure
        self.src_stats: dict[str, dict] = {}    # discovery source -> {"n": tokens last call, "ok": ts, "calls": n}
        self.scanned = 0                        # unique tokens seen since start
        self.portal = PumpPortal(self.apply_portal_event)
        self.helius = Helius()
        # one trusted price per coin (see pricing.py)
        self.gt_px: dict[str, dict] = {}        # mint -> GeckoTerminal cross-check {price, reserve, fdv, ts, stale}
        self.supply: dict[str, float] = {}      # mint -> real token supply (GeckoTerminal), for price x supply MC
        self.xflag: dict[str, float] = {}       # mint -> when it looked odd (jump, dead pool, odd supply, stale curve)
        self.xtrack: set[str] = set()           # mints the alert tracker wants cross-checked
        self.xchecked: dict[str, float] = {}

    # ------------------------------------------------------------------ http
    async def gt(self, path: str, params: dict | None = None, limiter: "RateLimiter | None" = None) -> dict | None:
        """One GeckoTerminal GET through the shared token bucket. During a 429 cooldown it returns None without
        calling (no hammering); 429s are logged as a once-a-minute summary."""
        lim = limiter or self.gt_limit
        if not await lim.wait():
            return None
        try:
            r = await self.client.get(f"{GT}{path}", params=params)
            if r.status_code == 429:
                lim.note_429(r.headers.get("Retry-After"), path)
                return None
            r.raise_for_status()
            lim.note_ok()
            return r.json()
        except Exception as e:  # noqa: BLE001
            self._err(f"GT {path}: {e}")
            return None

    async def ds_tokens(self, mints: list[str]) -> list[dict]:
        """DexScreener pairs for these mints, 30 per request. /tokens/v1 first; when it fails (500/525/timeout) the
        /latest/dex/tokens endpoint is tried for the same chunk, so one flaky endpoint doesn't blank the 5m/1h windows."""
        out: list[dict] = []
        for i in range(0, len(mints), 30):
            chunk = mints[i:i + 30]
            data = None
            try:
                r = await self.client.get(f"{DS}/tokens/v1/solana/{','.join(chunk)}", timeout=DS_TIMEOUT_S)
                r.raise_for_status()
                j = r.json()
                if isinstance(j, list):
                    data = j
                    self.ds_ok_ts = time.time()
            except Exception as e:  # noqa: BLE001
                self._ds_fail("DexScreener tokens", e)
            if data is None and not (self.ds_latest_fail_ts and time.time() - self.ds_latest_fail_ts < 60):
                try:                          # v1 flaked once but DexScreener answered recently: try the other endpoint
                    r = await self.client.get(f"{DS}/latest/dex/tokens/{','.join(chunk)}", timeout=DS_TIMEOUT_S)
                    r.raise_for_status()
                    data = (r.json() or {}).get("pairs") or []
                    self.ds_stats["fallback_ok"] += 1
                    self.ds_ok_ts = time.time()
                except Exception as e:  # noqa: BLE001
                    self.ds_latest_fail_ts = time.time()
                    self._ds_fail("DexScreener latest", e)
                    data = []
            out.extend(data or [])
        return out

    def _ds_fail(self, what: str, e: Exception) -> None:
        """Count DexScreener failures and log a summary at most once a minute."""
        self.ds_stats["fail"] += 1
        self.ds_fail_ts = time.time()
        now = time.monotonic()
        self._ds_log_n += 1
        if now - self._ds_log_ts >= 60:
            log.warning("%s failed x%d in the last minute: %s", what, self._ds_log_n, (str(e) or type(e).__name__)[:160])
            self._ds_log_ts, self._ds_log_n = now, 0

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
        if not mint or mint in QUOTE_MINTS:
            return None
        inc = included.get(base_id, {}).get("attributes", {})
        name = a.get("name", "")
        sym_guess = name.split(" / ")[0] if " / " in name else name
        quote_sym = name.split(" / ")[1] if " / " in name else ""
        t = self.tokens.get(mint) or {"mint": mint}
        tx = (a.get("transactions") or {}).get("h24") or {}
        created = _iso_ms(a.get("pool_created_at"))
        keep_px = (t.get("price_src") == "ds" and time.time() - (t.get("price_ts") or 0) < 60) or (
            t.get("complete") and dex in ("pump-fun", "meteora-dbc"))
        kept = {k: t.get(k) for k in ("price_usd", "mc_usd", "liq_usd")} if keep_px else None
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
            "chg_m5": _f((a.get("price_change_percentage") or {}).get("m5"), t.get("chg_m5")),
            "chg_h24": _f((a.get("price_change_percentage") or {}).get("h24"), t.get("chg_h24")),
            "quote": quote_sym or ("SOL" if quote_id.endswith(SOL_MINT) else ""),
            "source": "live",
            "seen": time.time(),
        })
        _apply_windows(t, a.get("price_change_percentage"), a.get("volume_usd"), a.get("transactions"))
        if kept:
            t.update({k: v for k, v in kept.items() if v is not None})
        else:
            t["price_ts"], t["price_src"] = time.time(), "gt"
            if self.supply.get(mint) and t.get("price_usd"):
                t["mc_usd"] = t["price_usd"] * self.supply[mint]
            _push_spark(t, t.get("price_usd"))
        _push_liq(t)
        if is_curve(dex) and not t.get("complete"):
            t["curve_dex"] = dex
        elif dex and not is_curve(dex) and t.get("curve_dex") and dex in ("pumpswap", "raydium", "raydium-cpmm",
                                                                          "meteora-damm-v2", "meteora", "raydium-clmm"):
            t["complete"], t["bonding"] = True, 100.0          # a launchpad coin now has its AMM pool: graduated
            t.pop("curve_dex", None)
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
        if ((t.get("bonding") is None or t.get("bonding_est")) and not t.get("complete") and t.get("mc_usd") and self.sol_usd
                and t.get("dex") == "pumpfun"):                # the estimate is pump.fun's curve maths only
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
            if not t.get("complete") and not t.get("curve_dex") and not t.get("amm_seen"):
                # PumpPortal only reports curve progress for launchpad coins (pump.fun, or the pool it names)
                t["curve_dex"] = ev.get("pool") if is_curve(ev.get("pool")) else "pump-fun"
        price_sol = ev.get("_price_sol")
        if price_sol:
            t["price_sol"] = price_sol
            if self.sol_usd:
                t["price_usd"] = price_sol * self.sol_usd
            t["price_ts"] = time.time()
            t["price_src"] = "portal"
            self.quote_cache[mint] = (time.time(), t)
        if ev.get("marketCapSol") is not None and self.sol_usd:
            t["mc_usd"] = float(ev["marketCapSol"]) * self.sol_usd
        elif t.get("price_usd") and not t.get("mc_usd"):
            t["mc_usd"] = t["price_usd"] * 1e9
        trader = ev.get("traderPublicKey")
        if kind == "create" and trader:
            t["creator"] = trader                  # the dev wallet: its later sells are a rug signal
        elif kind == "sell" and trader and t.get("creator") == trader:
            t["dev_sold"] = True
        if kind == "create":
            t.setdefault("created_ms", int(time.time() * 1000))
            t["dex"] = t.get("dex") or "pumpfun"
            if not t.get("complete"):
                t["complete"] = False
        if kind in ("buy", "sell"):
            t["buys"] = (t.get("buys") or 0) + (1 if kind == "buy" else 0)
            t["sells"] = (t.get("sells") or 0) + (1 if kind == "sell" else 0)
            if ev.get("solAmount") and self.sol_usd:
                try:
                    swap_usd = round(float(ev["solAmount"]) * self.sol_usd, 2)
                except (TypeError, ValueError):
                    swap_usd = 0.0
                if swap_usd > 0:
                    t["vol_usd"] = (t.get("vol_usd") or 0) + swap_usd
                    if self.on_trade is not None:
                        try:
                            mc_val = round(float(t["mc_usd"])) if t.get("mc_usd") else None
                            self.on_trade(mint, {"ts": time.time(), "side": kind, "usd": swap_usd,
                                                 "mc": mc_val, "tx": ev.get("signature"), "wallet": trader})
                        except Exception:  # noqa: BLE001
                            pass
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
        """Sort every live token into Pulse columns, any Solana DEX:
        new      - curve coins and fresh DEX pairs (Raydium, Meteora, Orca, ...) created under 3 h ago
        stretch  - bonding-curve coins at >= FINAL_STRETCH_MIN % (25) that have not graduated
        migrated - graduated coins, plus active non-curve DEX pairs 3-12 h old"""
        now = time.time() * 1000
        new, stretch, migrated = [], [], []
        for m, t in self.tokens.items():
            if t.get("source") == "sample" or m in QUOTE_MINTS:
                continue
            created = t.get("created_ms")
            if t.get("complete"):
                if now - (t.get("migrated_ms") or created or now) < PAIR_WINDOW_MS:
                    migrated.append(m)
            elif on_curve(t):
                if (t.get("bonding") or 0) >= FINAL_STRETCH_MIN:
                    stretch.append(m)
                elif created and now - created < NEW_WINDOW_MS:
                    new.append(m)
            elif created and now - created < NEW_WINDOW_MS:
                new.append(m)
            elif created and t.get("dex") and now - created < PAIR_WINDOW_MS:
                migrated.append(m)
        new.sort(key=lambda m: -(self.tokens[m].get("created_ms") or 0))
        stretch.sort(key=lambda m: -(self.tokens[m].get("bonding") or 0))
        migrated.sort(key=lambda m: -(self.tokens[m].get("migrated_ms") or self.tokens[m].get("created_ms") or 0))
        self.lists["new"] = new[:LIST_CAPS["new"]]
        self.lists["stretch"] = stretch[:LIST_CAPS["stretch"]]
        self.lists["migrated"] = migrated[:LIST_CAPS["migrated"]]

    # ------------------------------------------------------------ refresh
    async def refresh(self, force_gt: bool = False):
        """One feed tick. Every source runs whether or not PumpPortal is live:
        * GeckoTerminal: one rotation call per GT_ROTATE_EVERY_S, only from spare rate-limit tokens (never starving
          charts, orderflow or the cross-check); GT_FALLBACK_STEPS calls per sweep when PumpPortal is down.
        * DexScreener + Jupiter discovery every DISCOVER_EVERY_S (both keyless, far below their limits)."""
        await self.refresh_sol()
        portal_live = self.portal.healthy and any(self.lists[k] for k in ("new", "stretch", "migrated"))
        fallback = force_gt or not portal_live
        now = time.time()
        pools: list[tuple[str, str]] = []
        if fallback:
            pools = await self._gt_rotate(GT_FALLBACK_STEPS, spare_only=False)
            self._last_gt_sweep = now
        elif now - self._last_gt_sweep >= GT_ROTATE_EVERY_S:
            pools = await self._gt_rotate(1, spare_only=True)
            self._last_gt_sweep = now
        if pools:
            await self._after_gt(pools, spare_only=not fallback)
        if fallback or now - self._last_ds_trend >= DISCOVER_EVERY_S:
            try:
                tr = await self._discover()
                if tr or not self.lists.get("trending"):
                    self.lists["trending"] = tr[:LIST_CAPS["trending"]]     # a failed sweep keeps the last list
            except Exception as e:  # noqa: BLE001
                self._err(f"discover: {e}")
            self._last_ds_trend = time.time()

        live = portal_live or bool(pools) or any(self.lists.get(k) for k in ("new", "stretch", "migrated", "trending"))
        if not live:
            if not any(self.lists.values()):
                self._load_samples()
            self.status.update(source=self.status.get("source", "sample"), updated=time.time(),
                               pumpportal=self.portal.status(), helius=self.helius.status(), sources=self.src_stats)
            return
        self._rebuild_lists()
        self.status.update(source="live", updated=time.time(), pumpportal=self.portal.status(),
                           helius=self.helius.status(), sources=self.src_stats)
        self._gc()
        if fallback:
            for cb in self.listeners:
                try:
                    await cb()
                except Exception as e:  # noqa: BLE001
                    log.exception("listener failed: %s", e)

    def _note_src(self, name: str, n: int) -> None:
        st = self.src_stats.setdefault(name, {"n": 0, "ok": 0, "calls": 0})
        st["calls"] += 1
        st["n"] = n
        if n:
            st["ok"] = int(time.time())

    async def _gt_rotate(self, steps: int, spare_only: bool) -> list[tuple[str, str]]:
        """Walk the GeckoTerminal discovery rotation. spare_only: stop as soon as the shared bucket has fewer than
        GT_SPARE_TOKENS tokens (or a 429 cooldown is on), so discovery never takes a token a chart needs."""
        out: list[tuple[str, str]] = []
        for _ in range(max(0, steps)):
            if spare_only and not self.gt_limit.background_ok(GT_SPARE_TOKENS):
                self.src_stats.setdefault("gt_skipped", {"n": 0})["n"] += 1
                break
            if self.gt_limit.headroom() <= 0 and time.monotonic() < self.gt_limit.cooldown_until:
                break
            path, params = GT_ROTATION[self._gt_rot % len(GT_ROTATION)]
            self._gt_rot += 1
            got = await self._pools(path, params)
            name = "gt" + path + ("?" + "&".join(f"{k}={v}" for k, v in params.items() if k != "sort") if params else "")
            self._note_src(name, len(got))
            if path == "/trending_pools" and got:
                self._gt_trend = list(dict.fromkeys(m for m, _ in got))
            out += got
        return out

    async def _after_gt(self, pools: list[tuple[str, str]], spare_only: bool) -> None:
        """Real curve progress for launchpad coins (GT /tokens/multi) and DexScreener stats for the new ones."""
        curve = [m for m in dict.fromkeys(m for m, d in pools if is_curve(d))
                 if not (self.tokens.get(m) or {}).get("complete")]
        if curve and (not spare_only or self.gt_limit.background_ok(GT_SPARE_TOKENS)):
            await self._launchpad(curve[:30])
        fresh = [m for m in dict.fromkeys(m for m, _ in pools) if (self.tokens.get(m) or {}).get("vol_m5") is None]
        await self._enrich_many(fresh[:ENRICH_BATCH])

    async def _enrich_many(self, mints: list[str]) -> None:
        """DexScreener stats for many coins: chunks of 30, up to 5 requests in flight."""
        chunks = [mints[i:i + 30] for i in range(0, len(mints), 30)]
        for i in range(0, len(chunks), 5):
            await asyncio.gather(*(self._dexscreener_enrich(c) for c in chunks[i:i + 5]))

    async def _get_json(self, name: str, url: str, params: dict | None = None):
        """Keyless discovery GET with a per-endpoint failure pause (DISCOVER_FAIL_S)."""
        if time.time() - self._disc_fail.get(name, 0) < DISCOVER_FAIL_S:
            return None
        try:
            r = await self.client.get(url, params=params, timeout=DS_TIMEOUT_S)
            r.raise_for_status()
            return r.json()
        except Exception as e:  # noqa: BLE001
            self._disc_fail[name] = time.time()
            self._err(f"{name}: {e}")
            return None

    def _seed(self, mint: str) -> dict:
        t = self.tokens.get(mint)
        if t is None:
            t = self.tokens[mint] = {"mint": mint, "source": "live"}
            self.scanned += 1
        t["seen"] = time.time()
        return t

    def apply_jup_tokens(self, rows: list[dict], trending: bool = False) -> list[str]:
        """Jupiter tokens v2 rows -> token records (identity, creation time, launchpad). Prices come only from the
        usual DexScreener/GeckoTerminal resolver, never from here. Returns the mints kept."""
        out = []
        for x in rows or []:
            m = x.get("id")
            if not m or m in QUOTE_MINTS:
                continue
            if trending and (_f(x.get("mcap")) or 0) > TREND_MAX_MC:
                continue                          # majors (SOL, ZEC, JUP, ...) are not memecoin trending
            t = self._seed(m)
            if x.get("symbol"):
                t.setdefault("symbol", x["symbol"])
            if x.get("name"):
                t.setdefault("name", x["name"])
            if x.get("icon") and not t.get("image"):
                t["image"] = x["icon"]
            created = _iso_ms((x.get("firstPool") or {}).get("createdAt")) or _iso_ms(x.get("createdAt"))
            if created and not t.get("created_ms"):
                t["created_ms"] = created
            cd = launchpad_dex(x.get("launchpad"))
            if cd and not t.get("complete") and not t.get("dex"):
                t["curve_dex"] = cd
                t["dex"] = norm_dex(cd)
            if x.get("holderCount") is not None and t.get("holders") is None:
                t["holders"] = x.get("holderCount")
            out.append(m)
        return out

    async def _discover(self) -> list[str]:
        """Discovery sweep over keyless sources that span every Solana DEX. New coins land in the token pool (and so
        in new/stretch/migrated by their state); boosted/profiled/takeover/trending coins form the trending list.
        Only coins that got a real price are listed as trending."""
        trend: list[str] = []
        for path in DS_DISCOVERY:
            j = await self._get_json("DexScreener " + path, f"{DS}{path}")
            got = [x["tokenAddress"] for x in (j if isinstance(j, list) else [])
                   if x.get("chainId") == "solana" and x.get("tokenAddress") and x["tokenAddress"] not in QUOTE_MINTS]
            self._note_src("ds" + path, len(got))
            for m in got:
                self._seed(m)
            trend += got
        j = await self._get_json("Jupiter recent", f"{JUP_TOKENS}/recent")
        recent = self.apply_jup_tokens(j if isinstance(j, list) else [])
        self._note_src("jup/recent", len(recent))
        j = await self._get_json("Jupiter toptrending", f"{JUP_TOKENS}/toptrending/1h", {"limit": 100})
        jtrend = self.apply_jup_tokens(j if isinstance(j, list) else [], trending=True)
        self._note_src("jup/toptrending/1h", len(jtrend))
        trend = list(dict.fromkeys(self._gt_trend + trend + jtrend))
        need = [m for m in dict.fromkeys(trend + recent) if (self.tokens.get(m) or {}).get("vol_m5") is None
                or not (self.tokens.get(m) or {}).get("price_usd")]
        await self._enrich_many(need[:ENRICH_BATCH + 60])
        ok = [m for m in trend if m in self.tokens and self.tokens[m].get("price_usd")]
        for m in ok:
            self.tokens[m]["seen"] = time.time()
        return ok

    async def _ds_trending(self) -> list[str]:
        """Back-compat alias: the full discovery sweep."""
        return await self._discover()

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
        self.ingest_pairs(await self.ds_tokens(mints))

    # ------------------------------------------------- one trusted price
    def ingest_pairs(self, pairs: list[dict], now: float | None = None) -> set[str]:
        """Group DexScreener pairs by coin, pick the pair to trust (pricing.pick_pair), then resolve the price
        against the GeckoTerminal cross-check. Returns the mints that got a usable DexScreener quote."""
        now = time.time() if now is None else now
        by: dict[str, list] = {}
        for p in pairs or []:
            m = (p.get("baseToken") or {}).get("address")
            if m:
                by.setdefault(m, []).append(p)
        got = set()
        for m, ps in by.items():
            t = self.tokens.get(m)
            if t is not None and self._ingest(t, ps, now, m):
                got.add(m)
        return got

    def _ingest(self, t: dict, pairs: list[dict], now: float, mint: str | None = None) -> bool:
        m = t.setdefault("mint", mint or t.get("mint"))
        if any(not is_curve(p.get("dexId")) and (pair_liq(p) or 0) >= MIN_LIQ
               for p in pairs if (p.get("baseToken") or {}).get("address") == m):
            t["amm_seen"] = True
        p, state = pick_pair(pairs, m, graduated=bool(t.get("complete") or t.get("amm_seen")))
        if p is None or state == "none":
            return False
        new_pair = p.get("pairAddress")
        if new_pair and t.get("ds_pair") and t["ds_pair"] != new_pair:
            t["dsliq_hist"] = []                   # a different pool: its liquidity is not comparable with the old one
        self._apply_ds(t, p, with_price=False)     # socials, volume, txns, change windows
        if state == "stale_curve":                 # graduated coin, DexScreener only shows the dead curve: don't price it
            t["stale_curve"] = True
            self.xflag[m] = now
            return False
        t.pop("stale_curve", None)
        price = float(p["priceUsd"])
        liq = pair_liq(p)
        mc = _f(p.get("marketCap")) or _f(p.get("fdv"))
        prev = t.get("ds_q") or {}
        # TOPBLAST: curve -> drained post-migration pool is a pool switch, not a price jump. The drained pool is the
        # truth (GT's top pool is the stale curve), so don't hold it "suspect" waiting for a second source.
        pool_switch = state == "dead" and bool(prev.get("curve"))
        if pool_switch:
            t.pop("jump_ts", None)
        elif is_jump(prev.get("price"), price, prev.get("ts"), now) and not t.get("jump_ts"):
            t["jump_ts"] = now
            self.xflag[m] = now
        if liq is not None and state != "curve":    # DexScreener-only liquidity samples of the picked pool (rug watch)
            h = t.setdefault("dsliq_hist", [])
            if h and now - h[-1][0] < 5:
                h[-1] = [now, liq]
            else:
                h.append([now, liq])
            while h and now - h[0][0] > 900:
                h.pop(0)
        t["ds_q"] = {"price": price, "liq": liq, "mc": mc, "ts": now, "dead": state == "dead", "curve": state == "curve",
                     "dex": norm_dex(p.get("dexId"))}
        if state == "dead" or (state != "curve" and liq is not None and liq < MIN_LIQ):
            self.xflag[m] = now
        sup = implied_supply(price, mc)
        if sup and m not in self.supply and not (0.9e9 <= sup <= 1.1e9):
            self.xflag[m] = now                    # odd supply: ask GeckoTerminal for the real one
        self._resolve(t, now)
        return True

    def _resolve(self, t: dict, now: float | None = None) -> None:
        now = time.time() if now is None else now
        m = t["mint"]
        if t.get("jump_ts") and now - t["jump_ts"] > 900:
            t.pop("jump_ts", None)
        r = resolve(t.get("ds_q"), self.gt_px.get(m), now, t.get("jump_ts"), self.supply.get(m))
        if r is None:
            return
        if t.get("jump_ts") and not r["suspect"]:
            t.pop("jump_ts", None)
        t["price_usd"] = r["price"]
        if r["mc"]:
            t["mc_usd"] = r["mc"]
        if r["liq"] is not None:
            t["liq_usd"] = r["liq"]
        t["price_src"], t["price_ts"] = r["src"], r["ts"]
        t["suspect"], t["suspect_why"], t["dead_pool"] = r["suspect"], r["why"], r["dead"]
        if self.sol_usd:
            t["price_sol"] = r["price"] / self.sol_usd
        self.quote_cache[m] = (r["ts"], t)
        if not r["suspect"]:
            _push_spark(t, r["price"])
        _push_liq(t)

    def _xcheck_targets(self, now: float) -> list[str]:
        held = [m for m in self.watch_mints if m in self.tokens]
        flagged = sorted((m for m, ts in self.xflag.items() if now - ts < 600 and m in self.tokens and m not in held),
                         key=lambda m: self.xchecked.get(m, 0))
        tracked = sorted((m for m in self.xtrack if m in self.tokens and m not in held and m not in flagged),
                         key=lambda m: self.xchecked.get(m, 0))
        out = [m for m in dict.fromkeys(held + flagged + tracked)
               if self.tokens[m].get("source") != "sample" and now - self.xchecked.get(m, 0) >= XCHECK_S - 1]
        return out[:XCHECK_BATCH]

    def apply_gt_multi(self, j: dict, now: float | None = None) -> set[str]:
        """GeckoTerminal /tokens/multi?include=top_pools -> cross-check record + real supply per coin."""
        now = time.time() if now is None else now
        pools = {x.get("id"): x for x in (j or {}).get("included", []) if x.get("type") == "pool"}
        seen = set()
        for d in (j or {}).get("data", []):
            a = d.get("attributes") or {}
            m = a.get("address")
            if not m:
                continue
            seen.add(m)
            sup = _f(a.get("normalized_total_supply"))
            if sup and sup > 0:
                self.supply[m] = sup
            lp = a.get("launchpad_details") or {}
            t = self.tokens.get(m)
            if t is not None and lp.get("completed"):
                t["complete"], t["bonding"] = True, 100.0
            top = ((d.get("relationships") or {}).get("top_pools") or {}).get("data") or []
            pool = pools.get(top[0]["id"]) if top else None
            pdex = (((pool or {}).get("relationships") or {}).get("dex") or {}).get("data", {}).get("id") if pool else None
            reserve = _f(((pool or {}).get("attributes") or {}).get("reserve_in_usd"))
            if reserve is None:
                reserve = _f(a.get("total_reserve_in_usd"))
            self.gt_px[m] = {"price": _f(a.get("price_usd")), "reserve": reserve, "fdv": _f(a.get("fdv_usd")), "ts": now,
                             "dex": pdex, "stale": bool(lp.get("completed")) and is_curve(pdex)}
            pa = (pool or {}).get("attributes") or {}
            gv = _f((pa.get("volume_usd") or {}).get("m5"))
            gh = _f((pa.get("volume_usd") or {}).get("h1"))
            if t is not None and pa and now - self.ds_ok_ts > DS_DOWN_S and (gv or gh):
                # DexScreener is down: use GeckoTerminal's top-pool windows only when they show real volume
                # (GT often reports m5 = 0 for coins DexScreener shows as active, so a zero is "no data", not "no trades")
                _apply_windows(t, pa.get("price_change_percentage"), pa.get("volume_usd"), pa.get("transactions"))
                if reserve and reserve > 0 and not t.get("liq_usd"):
                    t["liq_usd"] = reserve
                _push_liq(t)
        return seen

    async def xcheck_once(self) -> list[str]:
        now = time.time()
        mints = self._xcheck_targets(now)
        if not mints:
            return []
        j = await self.gt(f"/tokens/multi/{','.join(mints)}", {"include": "top_pools"})
        if j:
            self.apply_gt_multi(j, time.time())
        got = self.ingest_pairs(await self.ds_latest(mints))
        now = time.time()
        for m in mints:
            self.xchecked[m] = now
            if m not in got and m in self.tokens:
                self._resolve(self.tokens[m], now)
        return mints

    async def ds_latest(self, mints: list[str]) -> list[dict]:
        """DexScreener /latest/dex/tokens: every pool of each coin, including the post-migration pool /tokens/v1 can miss."""
        pairs: list[dict] = []
        for i in range(0, len(mints), 30):        # 30 addresses per request (was 10): fewer calls
            try:
                r = await self.client.get(f"{DS}/latest/dex/tokens/{','.join(mints[i:i + 30])}")
                r.raise_for_status()
                pairs += (r.json() or {}).get("pairs") or []
            except Exception as e:  # noqa: BLE001
                self._ds_fail("DexScreener latest", e)
        return pairs

    async def _xcheck_loop(self):
        await asyncio.sleep(10)
        while True:
            try:
                if self.status.get("source") == "live":
                    await self.xcheck_once()
            except Exception as e:  # noqa: BLE001
                self._err(f"cross-check: {e}")
            await asyncio.sleep(XCHECK_S)

    def _apply_ds(self, t: dict, p: dict, with_price: bool = True):
        info = p.get("info") or {}
        t["soc_known"] = True                       # DexScreener answered for this coin: absent links now mean "none"
        if p.get("info") is not None:
            t["soc_info"] = True
        for s in info.get("socials") or []:
            if s.get("type") in ("twitter", "telegram"):
                t[s["type"]] = s.get("url")
        if info.get("websites"):
            t["website"] = info["websites"][0].get("url")
        if socials.BOOK is not None:
            socials.BOOK.observe(t)
        if info.get("imageUrl"):
            t["image"] = info["imageUrl"]
        h24 = (p.get("txns") or {}).get("h24") or {}
        if h24:
            t["buys"], t["sells"] = h24.get("buys", 0), h24.get("sells", 0)
        if (p.get("volume") or {}).get("h24") is not None:
            t["vol_usd"] = p["volume"]["h24"]
        if with_price:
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
        if with_price:
            _push_spark(t, t.get("price_usd"))
        t.setdefault("symbol", (p.get("baseToken") or {}).get("symbol"))
        t.setdefault("name", (p.get("baseToken") or {}).get("name"))
        if p.get("dexId") == "pumpswap":
            t["complete"] = True
        elif is_curve(p.get("dexId")) and not t.get("complete"):
            t.setdefault("curve_dex", p.get("dexId"))
        if not t.get("created_ms") and p.get("pairCreatedAt"):
            t["created_ms"] = p["pairCreatedAt"]

    def _gc(self):
        keep = {m for lst in self.lists.values() for m in lst}
        cutoff = time.time() - GC_KEEP_S
        for m in list(self.tokens):
            if m not in keep and self.tokens[m].get("seen", 0) < cutoff and not self.tokens[m].get("pinned"):
                del self.tokens[m]
        # per-mint side tables grew forever (one entry per coin ever seen): drop coins that left memory and aren't held
        alive = set(self.tokens) | set(self.watch_mints)
        for d in (self.holders_checked, self._jup_ts, self._gt_win_ts, self.info_ts, self._gt_quote_ts, self.quote_cache,
                  self.gt_px, self.supply, self.xflag, self.xchecked):
            for m in [m for m in d if m not in alive]:
                del d[m]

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

    def apply_jup_audit(self, rows: list[dict]) -> int:
        """Jupiter tokens v2 search rows -> holders, top-10 %, dev %, mint/freeze authority, picture. Returns coins filled."""
        n = 0
        for x in rows or []:
            t = self.tokens.get(x.get("id") or "")
            if t is None:
                continue
            a = x.get("audit") or {}
            if x.get("holderCount") is not None:
                t["holders"] = x["holderCount"]
            if a.get("topHoldersPercentage") is not None:
                t["top10"] = round(float(a["topHoldersPercentage"]), 1)
            if a.get("devBalancePercentage") is not None and t.get("dev_pct") is None:
                t["dev_pct"] = round(float(a["devBalancePercentage"]), 2)
            if a.get("mintAuthorityDisabled") is not None and t.get("mint_auth") is None:
                t["mint_auth"] = not a["mintAuthorityDisabled"]
            if a.get("freezeAuthorityDisabled") is not None and t.get("freeze_auth") is None:
                t["freeze_auth"] = not a["freezeAuthorityDisabled"]
            if x.get("icon") and not t.get("image"):
                t["image"] = x["icon"]
            n += 1
        return n

    async def enrich_jup_once(self) -> int:
        """One keyless Jupiter call fills up to 100 Pulse coins (vs one coin per GeckoTerminal/Helius call)."""
        ids = list(dict.fromkeys(self.lists.get("new", []) + self.lists.get("stretch", [])
                                 + self.lists.get("migrated", []) + list(self.watch_mints)))
        now = time.time()
        due = [m for m in ids if now - self._jup_ts.get(m, 0) >= JUP_AUDIT_S][:100]
        if not due:
            return 0
        for m in due:
            self._jup_ts[m] = now
        j = await self._get_json("Jupiter audit", f"{JUP_TOKENS}/search", {"query": ",".join(due)})
        return self.apply_jup_audit(j if isinstance(j, list) else [])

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
            # background holder lookups only use spare GT budget and never burst right after a 429
            if (self.gt_limit.background_ok(GT_SPARE_TOKENS)
                    and time.time() - self._gt_info_bg_ts >= GT_INFO_GAP_S):
                self._gt_info_bg_ts = time.time()
                await self.token_info(m)
            return

    async def token_info(self, mint: str) -> dict | None:
        # /info is one GeckoTerminal call per coin: skip it when we already have holder data, or when we asked
        # recently (INFO_TTL_S) and got nothing, and skip while a 429 cooldown is running.
        t0 = self.tokens.get(mint) or {}
        if t0.get("holders") is not None and t0.get("top10") is not None:
            return t0
        if time.time() - self.info_ts.get(mint, 0) < INFO_TTL_S:
            return None
        self.info_ts[mint] = time.time()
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
        if socials.BOOK is not None:
            socials.BOOK.observe(t)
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
        if pairs or t.get("complete"):
            self.tokens.setdefault(mint, t)
            if pairs and self._ingest(t, pairs, time.time(), mint):
                t.setdefault("pool", t.get("ds_pair"))
                t["source"] = "live"
                t["seen"] = time.time()
                return t
            if t.get("stale_curve") or t.get("complete"):   # /tokens/v1 can miss the post-migration pool
                if self._ingest(t, await self.ds_latest([mint]), time.time(), mint):
                    t["seen"] = time.time()
                    return t
            pairs = []
        if (not pairs and t.get("source") != "sample" and not (self.gt_px.get(mint) or {}).get("stale")
                and time.time() - self._gt_quote_ts.get(mint, 0) >= GT_QUOTE_RETRY_S):
            # per-coin throttle: a coin DexScreener can't price is not re-asked on every quote (agent ticks ~every few s)
            self._gt_quote_ts[mint] = time.time()
            if len(self._gt_quote_ts) > 2000:
                for k in sorted(self._gt_quote_ts, key=self._gt_quote_ts.get)[:500]:
                    self._gt_quote_ts.pop(k, None)
            j = await self.gt(f"/tokens/{mint}")
            a = (j or {}).get("data", {}).get("attributes")
            if a:
                gpx = _f(a.get("price_usd"))
                t.update(symbol=a.get("symbol"), name=a.get("name"),
                         price_usd=gpx, mc_usd=(gpx * self.supply[mint] if gpx and self.supply.get(mint) else None)
                         or _f(a.get("market_cap_usd")) or _f(a.get("fdv_usd")),
                         liq_usd=_f(a.get("total_reserve_in_usd")), source="live")
                t["dead_pool"] = (t.get("liq_usd") is not None and t["liq_usd"] < MIN_LIQ)
                t.setdefault("image", a.get("image_url"))
                tp = ((j["data"].get("relationships") or {}).get("top_pools") or {}).get("data") or []
                if tp:
                    t.setdefault("pool", tp[0]["id"].removeprefix("solana_"))
        fetched = False
        if "a" in locals() and a and _f(a.get("price_usd")):
            fetched, t["price_src"] = True, "gt"
        if not fetched:
            jp = await self._jup_price(mint)
            if jp:
                t["price_usd"] = jp
                fetched, t["price_src"] = True, "jup"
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
            for m in stale:
                self.tokens.setdefault(m, {"mint": m})
            got = self.ingest_pairs(await self.ds_tokens(stale))
            for m in got:
                self.tokens[m]["seen"] = time.time()
            for m in stale:   # DexScreener had nothing usable: GeckoTerminal / Jupiter fallback (quote() does both)
                if m not in got and self.tokens[m].get("source") != "sample":
                    await self.quote(m, max_age=10)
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
                    if time.time() - self._jup_last >= 4:
                        self._jup_last = time.time()
                        await self.enrich_jup_once()
                    await self.enrich_holders_once()
            except Exception as e:  # noqa: BLE001
                self._err(f"holders: {e}")
            # GeckoTerminal's free tier is shared with the cross-check: without Helius look up holders every 10s+
            await asyncio.sleep(HOLDER_ENRICH_S if self.helius.enabled else max(HOLDER_ENRICH_S, 10))

    async def _trade_sub_loop(self):
        await asyncio.sleep(5)
        while True:
            wanted = (self.lists.get("new", [])[:20] + self.lists.get("stretch", [])[:20]
                      + self.lists.get("migrated", [])[:16] + self.lists.get("trending", [])[:12]
                      + list(self.watch_mints))
            now = time.time()
            for m in [m for m, t in self.viewing.items() if now - t > 60]:
                del self.viewing[m]
            wanted = list(self.viewing) + wanted            # the coin page you have open streams first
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
                    self.lists.get("new", [])[:150] + self.lists.get("stretch", [])[:60]
                    + self.lists.get("migrated", [])[:80] + self.lists.get("trending", [])[:80] + list(self.watch_mints)))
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

    async def gt_windows_once(self) -> int:
        """When DexScreener has been failing, refresh 5m/1h windows from GeckoTerminal /tokens/multi?include=top_pools
        (30 coins per call, through the shared limiter) for the coins Pulse and Heaters look at."""
        if time.time() - self.ds_ok_ts <= DS_DOWN_S:
            return 0
        now = time.time()
        ids = list(dict.fromkeys(
            self.lists.get("new", [])[:150] + self.lists.get("stretch", [])[:60] + self.lists.get("migrated", [])[:80]
            + self.lists.get("trending", [])[:80] + list(self.watch_mints)))
        ids = [m for m in ids if m in self.tokens and self.tokens[m].get("source") != "sample"
               and now - self._gt_win_ts.get(m, 0) >= GT_WIN_EVERY_S]
        ids.sort(key=lambda m: self._gt_win_ts.get(m, 0))
        batch = ids[:30]
        if not batch:
            return 0
        j = await self.gt(f"/tokens/multi/{','.join(batch)}", {"include": "top_pools"})
        for m in batch:
            self._gt_win_ts[m] = now
        if j:
            self.apply_gt_multi(j, time.time())
        return len(batch)

    async def _gt_windows_loop(self):
        await asyncio.sleep(15)
        while True:
            try:
                await self.gt_windows_once()
            except Exception as e:  # noqa: BLE001
                self._err(f"gt windows: {e}")
            await asyncio.sleep(20)

    def start(self):
        self.portal.start()
        self._tasks = [
            asyncio.create_task(self._feed_loop()),
            asyncio.create_task(self._holder_loop()),
            asyncio.create_task(self._trade_sub_loop()),
            asyncio.create_task(self._light_enrich_loop()),
            asyncio.create_task(self._xcheck_loop()),
            asyncio.create_task(self._gt_windows_loop()),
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
            "description", "price_src", "suspect", "suspect_why", "dead_pool", "curve_dex")
    out = {k: t.get(k) for k in keys}
    out["price_age"] = round(time.time() - t["price_ts"], 1) if t.get("price_ts") else None
    out["suspect"] = bool(t.get("suspect"))
    out["rug"] = rugrisk.badge(t)
    if any(out.get(k) is None for k in ("vol_m5", "vol_h1", "buys_m5", "sells_m5")) and restore_windows(t):
        for k in WIN_KEYS:                      # last good 5m/1h windows (kept up to WIN_KEEP_S) fill the gaps
            if out.get(k) is None and t.get(k) is not None:
                out[k] = t[k]
    return out


# ------------------------------------------------------------------ Pulse de-duplication (display layer only)
_PULSE_PLACEHOLDERS = {"", "unknown", "unnamed", "none", "null", "na", "token", "newtoken"}


def pulse_norm(s) -> str:
    """Lower-case a symbol/name and drop whitespace + punctuation noise ('ITS CALLED FUNGU...' -> 'itscalledfungu')."""
    import unicodedata
    s = unicodedata.normalize("NFKC", str(s or "")).casefold()
    return "".join(ch for ch in s if ch.isalnum())


def pulse_identity(t: dict) -> tuple[str, str] | None:
    """(symbol, name) key used to spot copycat launches; None when either side is empty or a placeholder."""
    sym, name = pulse_norm(t.get("symbol")), pulse_norm(t.get("name"))
    if sym in _PULSE_PLACEHOLDERS or name in _PULSE_PLACEHOLDERS:
        return None
    return sym, name


def _num(v) -> float:
    try:
        x = float(v)
    except (TypeError, ValueError):
        return 0.0
    return x if x == x else 0.0


def _pulse_traction(t: dict) -> tuple:
    tx = t.get("tx_m5")
    if tx is None and (t.get("buys_m5") is not None or t.get("sells_m5") is not None):
        tx = _num(t.get("buys_m5")) + _num(t.get("sells_m5"))
    if tx is None and (t.get("buys") is not None or t.get("sells") is not None):
        tx = _num(t.get("buys")) + _num(t.get("sells"))
    vol = t.get("vol_m5") if t.get("vol_m5") is not None else t.get("vol_usd")
    created = _num(t.get("created_ms"))
    # higher is better: traction first, then score; on a full tie the earliest launch wins (-created)
    return (_num(tx), _num(vol), _num(t.get("liq_usd")), _num(t.get("mc_usd")), _num(t.get("score")),
            -created if created else float("-inf"))


def dedupe_pulse(mints: list[str], tokens: dict, held=(), smart_mints=()) -> list[str]:
    """Collapse one Pulse column: drop repeated mints, then collapse copycat launches that share the same
    normalized (symbol, name). Held coins and smart-wallet-flagged coins are never dropped; otherwise the
    strongest candidate (most 5m trades/volume, liquidity, MC, then earliest) is kept. Order is preserved.
    Only the returned list changes; the token dict itself is untouched."""
    held, smart_mints = set(held or ()), set(smart_mints or ())

    def protected(m):
        t = tokens.get(m) or {}
        return m in held or m in smart_mints or bool(t.get("smart")) or bool(t.get("smart_n"))

    uniq, seen = [], set()
    for m in mints:
        if m in seen or m not in tokens:
            continue
        seen.add(m)
        uniq.append(m)
    groups: dict[tuple[str, str], list[str]] = {}
    for m in uniq:
        key = pulse_identity(tokens[m])
        if key is not None:
            groups.setdefault(key, []).append(m)
    drop = set()
    for members in groups.values():
        if len(members) < 2:
            continue
        prot = [m for m in members if protected(m)]
        if prot:
            drop.update(m for m in members if m not in prot)
            continue
        best = max(members, key=lambda m: _pulse_traction(tokens[m]))
        drop.update(m for m in members if m != best)
    return [m for m in uniq if m not in drop]
