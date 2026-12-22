"""Coin detail data (chart, metrics, clusters, trades, holders) from our own sources only.

Sources: RugCheck full report (holders with owners, insider flags, creator, authorities, risks),
GeckoTerminal (candles, pool trades), Helius RPC (wallet-age checks, holder fallback; cached, budgeted),
the desk's own alerts table and smart-wallet list. Everything fails soft: missing data -> None -> "—" in the UI.
"""
from __future__ import annotations

import json
import logging
import os
import time

from . import walletage

log = logging.getLogger("coin")

HOLDERS_TTL = 60          # holders/metrics cache (s)
REPORT_TTL = 90
TRADES_TTL = 6
FP_SRC: dict = {}      # mint -> 'live' (PumpPortal tape) | 'gt' (GeckoTerminal), set by orderflow_fp
CHART_TTL = 30
FRESH_TTL = 3600          # per-wallet "new wallet" lookups
FRESH_BATCH = 6           # at most this many new Helius wallet lookups per refresh
FRESH_TX = 10             # fewer than this many lifetime txs = fresh wallet
MAX_HOLDERS = 25
RUGCHECK_FULL = "https://api.rugcheck.xyz/v1/tokens/{mint}/report"
TAPE_MAX_S = 6 * 3600     # orderflow tape: keep 6h of swaps per mint
TAPE_MAX = 3000
TAPE_MINTS = 40
TF = {"1": ("minute", 1), "5": ("minute", 5), "15": ("minute", 15), "60": ("hour", 1), "240": ("hour", 4), "1440": ("day", 1)}
SNIPER_WINDOW_S = 30      # a holder that bought within this many seconds of launch is tagged Sniper


def _f(v):
    try:
        return None if v is None else float(v)
    except (TypeError, ValueError):
        return None


def short(a: str | None) -> str:
    a = a or ""
    return a if len(a) <= 9 else f"{a[:4]}…{a[-4:]}"


# ------------------------------------------------------------------ pure calculations
def top_n_pct(holders: list[dict], ns=(1, 3, 5, 10)) -> dict:
    """% of supply held by the top N non-pool holders. holders: dicts with pct, any order."""
    ps = sorted((_f(h.get("pct")) or 0.0 for h in holders if not h.get("pool")), reverse=True)
    if not ps:
        return {f"top{n}": None for n in ns}
    return {f"top{n}": round(min(100.0, sum(ps[:n])), 2) for n in ns}


def stack_bar(holders: list[dict]) -> dict | None:
    t = top_n_pct(holders, (3, 10))
    if t["top3"] is None:
        return None
    top3, top10 = t["top3"], t["top10"]
    return {"top3": top3, "mid": round(max(0.0, top10 - top3), 2), "rest": round(max(0.0, 100.0 - top10), 2)}


def buy_pressure(trades: list[dict], now: float, window_s: float = 300) -> dict | None:
    """Share of USD volume that was buying over the window. trades: {ts, side, usd}."""
    rs = [t for t in trades if now - t["ts"] <= window_s and t.get("usd")]
    if not rs:
        return None
    buy = sum(t["usd"] for t in rs if t["side"] == "buy")
    sell = sum(t["usd"] for t in rs if t["side"] == "sell")
    tot = buy + sell
    return {"buy_pct": round(100 * buy / tot) if tot else None, "buy_usd": round(buy), "sell_usd": round(sell),
            "n": len(rs), "window_s": window_s}


def early_buyers(trades: list[dict], created_s: float | None, window_s: float = SNIPER_WINDOW_S) -> set:
    """Wallets that bought within window_s of launch (needs trades that reach back to launch; else empty)."""
    if not created_s:
        return set()
    return {t["wallet"] for t in trades or []
            if t.get("side") == "buy" and t.get("wallet") and created_s <= float(t.get("ts") or 0) <= created_s + window_s}


def safety(report: dict | None, tok: dict) -> dict:
    """LP locked/burned % (best market) and mint / freeze authority. None = unknown."""
    if report:
        locks = [_f(((m or {}).get("lp") or {}).get("lpLockedPct")) for m in report.get("markets") or []]
        locks = [x for x in locks if x is not None]
        return {"lp_locked_pct": round(max(locks), 1) if locks else None,
                "mint_auth": bool(report.get("mintAuthority")), "freeze_auth": bool(report.get("freezeAuthority"))}
    return {"lp_locked_pct": _f(tok.get("lp_locked_pct")), "mint_auth": tok.get("mint_auth"), "freeze_auth": tok.get("freeze_auth")}


def report_pools(rep: dict, tok: dict) -> set:
    pools = {m[k] for m in rep.get("markets") or [] if m for k in ("pubkey", "liquidityA", "liquidityB", "mintLP") if m.get(k)}
    if tok.get("pool"):
        pools.add(str(tok["pool"]).replace("solana_", ""))
    return pools


def report_facts(rep: dict | None, tok: dict) -> dict:
    """Biggest wallet and top 10 without the pools, and LP lock %, from RugCheck's full report. None = unknown."""
    rep = rep or {}
    pools = report_pools(rep, tok)
    hs = [{"pct": h.get("pct"), "pool": h.get("owner") in pools or h.get("address") in pools}
          for h in rep.get("topHolders") or [] if isinstance(h, dict)]
    top = top_n_pct(hs)
    return {"top1": top["top1"], "top10": top["top10"], "lp_locked_pct": safety(rep, {})["lp_locked_pct"]}


def holder_tags(h: dict, smart: set, creator: str | None, fresh: set, snipers: set = frozenset(), top: set = frozenset()) -> list[str]:
    tags = []
    o = h.get("owner") or h.get("address")
    if h.get("pool"):
        return ["Pool"]
    if creator and o == creator:
        tags.append("Dev")
    if h.get("insider"):
        tags.append("Insider")
    if o in fresh:
        tags.append("New")
    if o in smart or h.get("address") in smart:
        tags.append("Smart")
    if o in snipers:
        tags.append("Sniper")
    if o in top:
        tags.append("Top")
    return tags


def supply_held(holders: list[dict], creator_pct, tok: dict, fresh_checked: int) -> dict:
    """Dev / Bundles / Snipers / Insiders / Fresh as % of supply; None where we have no data."""
    real = [h for h in holders if not h.get("pool")]
    ins = round(sum(_f(h.get("pct")) or 0 for h in real if h.get("insider")), 2) if real else None
    fresh = None
    if real and fresh_checked:
        fresh = round(sum(_f(h.get("pct")) or 0 for h in real if "New" in (h.get("tags") or [])), 2)
    dev = creator_pct if creator_pct is not None else _f(tok.get("dev_pct"))
    return {"dev": dev, "bundles": _f(tok.get("bundlers")), "snipers": _f(tok.get("snipers")),
            "insiders": ins if ins is not None else (_f(tok.get("insiders")) if isinstance(tok.get("insiders"), (int, float)) else None),
            "fresh": fresh}


def cluster_view(holders: list[dict]) -> dict:
    """Bubbles for the top holders. Insider-flagged holders (RugCheck's linked-wallet networks) share one group."""
    real = [h for h in holders if not h.get("pool")][:MAX_HOLDERS]
    bubbles = [{"w": short(h.get("owner") or h.get("address")), "pct": _f(h.get("pct")) or 0.0,
                "group": "insider" if h.get("insider") else None, "tags": h.get("tags") or []} for h in real]
    clustered = round(sum(b["pct"] for b in bubbles if b["group"]), 2)
    return {"bubbles": bubbles, "clustered_pct": clustered if real else None,
            "grouped": any(b["group"] for b in bubbles)}


def rug_status(report: dict | None, tok: dict) -> dict:
    reasons = []
    if report:
        if report.get("rugged"):
            reasons.append("rugged")
        if report.get("mintAuthority"):
            reasons.append("mint authority on")
        if report.get("freezeAuthority"):
            reasons.append("freeze authority on")
        for r in report.get("risks") or []:
            if r.get("level") == "danger":
                reasons.append(str(r.get("name"))[:40])
        return {"status": "Flagged" if reasons else "Clean", "reasons": reasons[:4]}
    if tok.get("mint_auth") is True:
        reasons.append("mint authority on")
    if tok.get("freeze_auth") is True:
        reasons.append("freeze authority on")
    if tok.get("rug_ok") is False:
        reasons.append("RugCheck danger")
    if reasons:
        return {"status": "Flagged", "reasons": reasons}
    if tok.get("rug_ok") is True:
        return {"status": "Clean", "reasons": []}
    return {"status": None, "reasons": []}


def parse_trades(rows: list[dict], factor: float | None) -> list[dict]:
    """GeckoTerminal pool trades -> [{ts, side, usd, mc, wallet, tx}] newest first."""
    out = []
    for r in rows or []:
        a = r.get("attributes") or {}
        side = a.get("kind")
        usd = _f(a.get("volume_in_usd"))
        if side not in ("buy", "sell") or not usd:
            continue
        px = _f(a.get("price_to_in_usd")) if side == "buy" else _f(a.get("price_from_in_usd"))
        try:
            from datetime import datetime
            ts = datetime.fromisoformat(str(a.get("block_timestamp")).replace("Z", "+00:00")).timestamp()
        except ValueError:
            continue
        out.append({"ts": ts, "side": side, "usd": round(usd, 2), "mc": round(px * factor) if px and factor else None,
                    "wallet": a.get("tx_from_address"), "tx": a.get("tx_hash")})
    out.sort(key=lambda x: -x["ts"])
    return out


def merge_points(candles: list, pts: list, step: int) -> list:
    """Append candles newer than the last GT candle, built from (ts, mc, usd) points. Never rewrites GT candles."""
    out = [list(c) for c in candles]
    start = (out[-1][0] + step) if out else 0
    buckets: dict[int, list] = {}
    for ts, mc, usd in sorted(pts, key=lambda p: p[0]):
        if not mc or ts < start:
            continue
        b = int(ts // step * step)
        c = buckets.get(b)
        if not c:
            prev = list(buckets.values())[-1] if buckets else (out[-1] if out else None)
            o = prev[4] if prev else mc
            buckets[b] = [b, o, max(o, mc), min(o, mc), mc, usd or 0]
        else:
            c[2] = max(c[2], mc); c[3] = min(c[3], mc); c[4] = mc; c[5] += usd or 0
    out.extend(buckets[b] for b in sorted(buckets))
    return out


def apply_live(candles: list, mc: float, now: float, step: int) -> list:
    """Make the newest candle end at the current MC (same source as the header); open a new candle on the interval."""
    out = [list(c) for c in candles]
    cur_b = int(now // step * step)
    if not out:
        return [[cur_b, mc, mc, mc, mc, 0]]
    last = out[-1]
    if cur_b > last[0]:
        out.append([cur_b, last[4], max(last[4], mc), min(last[4], mc), mc, 0])
    else:
        last[2] = max(last[2], mc); last[3] = min(last[3], mc); last[4] = mc
    return out


# ------------------------------------------------------------------ service
class CoinData:
    def __init__(self, feed, smart=None, store=None):
        self.feed, self.smart, self.store = feed, smart, store
        self.leaders = None   # set in main.py; gives holders a "Top" tag
        self._c: dict = {}
        self._supply_cache: dict = {}
        from .feeds import RateLimiter, GT
        self._gt_base = GT
        self._gt_limit = getattr(feed, "gt_limit", None) or RateLimiter(int(os.environ.get("COIN_GT_CALLS_PER_MIN", "12")))   # shared with the feed: one GT budget for the whole desk
        self._fresh: dict[str, tuple[float, bool]] = {}
        self._tape: dict[str, dict] = {}      # mint -> {key: trade}: real swaps accumulated across GT fetches (orderflow)

    def _cached(self, key, ttl):
        hit = self._c.get(key)
        if hit and time.time() - hit[0] < ttl:
            return hit[1]
        return None

    def _put(self, key, val):
        self._c[key] = (time.time(), val)
        if len(self._c) > 400:
            for k in sorted(self._c, key=lambda k: self._c[k][0])[:100]:
                self._c.pop(k, None)
        return val

    async def gt(self, path: str, params: dict | None = None) -> dict | None:
        # shares the feed's global GeckoTerminal budget + 429 cooldown (one mobile IP)
        gt = getattr(self.feed, "gt", None)
        if gt is not None and hasattr(self.feed, "gt_limit"):
            return await gt(path, params, limiter=self._gt_limit)
        await self._gt_limit.wait()
        try:
            r = await self.feed.client.get(f"{self._gt_base}{path}", params=params, timeout=10)
            return r.json() if r.status_code == 200 else None
        except Exception:  # noqa: BLE001
            return None

    # -- helpers
    def pool(self, mint: str) -> str | None:
        t = self.feed.tokens.get(mint) or {}
        p = str(t.get("pool") or "").replace("solana_", "") or t.get("ds_pair")
        return p or None

    def factor(self, mint: str) -> float | None:
        """Supply used to turn price into market cap (the header uses the same mc_usd)."""
        return self.supply(mint)

    def supply(self, mint: str) -> float | None:
        t = self.feed.tokens.get(mint) or {}
        mc, px = _f(t.get("mc_usd")), _f(t.get("price_usd"))
        return mc / px if mc and px else self._supply_cache.get(mint)

    def current_mc(self, mint: str) -> tuple[float | None, float | None]:
        t = self.feed.tokens.get(mint) or {}
        px, sup = _f(t.get("price_usd")), self.supply(mint)
        mc = px * sup if px and sup else _f(t.get("mc_usd"))
        return mc, px

    def live_ticks(self, mint: str) -> list[list[float]]:
        """Our own price ticks [ts, mc] from the desk's sparkline (real ticks only)."""
        t = self.feed.tokens.get(mint) or {}
        sup = self.supply(mint)
        if not sup:
            return []
        return [[float(p[0]), float(p[1]) * sup] for p in (t.get("spark") or []) if p and len(p) >= 2 and p[1]]

    def alert(self, mint: str) -> dict | None:
        """Earliest Early alert, else earliest Heaters/Smart alert, from the alerts table."""
        if not self.store:
            return None
        with self.store.lock:
            try:
                rows = [dict(r) for r in self.store.db.execute(
                    "SELECT source, alert_mc, alert_ts FROM alerts WHERE mint=? AND source IN ('early','heaters','smart') "
                    "AND alert_mc>0 ORDER BY alert_ts DESC LIMIT 20", (mint,))]
            except Exception:  # noqa: BLE001
                return None
        if not rows:
            return None
        pick = ([r for r in rows if r["source"] == "early"] or rows)[-1]   # rows are newest-first: [-1] = earliest
        label = {"early": "💎 Early", "heaters": "🔥 Heaters", "smart": "🧠 Smart"}[pick["source"]]
        return {"source": pick["source"], "label": label, "mc": pick["alert_mc"], "ts": int(pick["alert_ts"])}

    # -- RugCheck full report
    async def report(self, mint: str) -> dict | None:
        key = ("rc", mint)
        hit = self._cached(key, REPORT_TTL)
        if hit is not None:
            return hit or None
        try:
            r = await self.feed.client.get(RUGCHECK_FULL.format(mint=mint), timeout=6)
            data = r.json() if r.status_code == 200 else None
        except Exception:  # noqa: BLE001
            data = None
        self._put(key, data or {})
        return data

    # -- Helius: wallet age (cached per wallet, budgeted per refresh)
    async def check_fresh(self, owners: list[str]) -> set:
        """Brand-new wallets among these owners (walletage: one cached Helius call per wallet, FRESH_BATCH per refresh)."""
        await walletage.look(owners, self.feed.helius, FRESH_BATCH)
        return {o for o in owners if (walletage.info(o) or {}).get("fresh")}

    async def helius_holders(self, mint: str) -> list[dict]:
        """Fallback when RugCheck has no report: largest token accounts + their owners."""
        h = self.feed.helius
        if not h.enabled:
            return []
        sup = await h._rpc("getTokenSupply", [mint])
        big = await h._rpc("getTokenLargestAccounts", [mint])
        accs = ((big or {}).get("value") if isinstance(big, dict) else big) or []
        total = _f(((sup or {}).get("value") or {}).get("uiAmount"))
        if not accs or not total:
            return []
        keys = [a["address"] for a in accs[:MAX_HOLDERS]]
        multi = await h._rpc("getMultipleAccounts", [keys, {"encoding": "jsonParsed"}])
        vals = (multi or {}).get("value") or []
        out = []
        for i, a in enumerate(accs[:MAX_HOLDERS]):
            owner = None
            try:
                owner = vals[i]["data"]["parsed"]["info"]["owner"]
            except (IndexError, KeyError, TypeError):
                pass
            out.append({"address": a["address"], "owner": owner, "pct": round(100 * (_f(a.get("uiAmount")) or 0) / total, 3)})
        return out

    # -- metrics + holders
    async def overview(self, mint: str) -> dict:
        hit = self._cached(("ov", mint), HOLDERS_TTL)
        if hit is not None:
            return hit
        tok = self.feed.tokens.get(mint) or {}
        rep = await self.report(mint)
        pools = set()
        creator = None
        creator_pct = None
        raw = []
        if rep:
            creator = rep.get("creator")
            pools = report_pools(rep, tok)
            raw = [{"address": h.get("address"), "owner": h.get("owner"), "pct": _f(h.get("pct")), "insider": bool(h.get("insider"))}
                   for h in (rep.get("topHolders") or [])[:MAX_HOLDERS]]
            sup = _f((rep.get("token") or {}).get("supply"))
            if creator and rep.get("creatorBalance") is not None and sup:
                creator_pct = round(100 * float(rep["creatorBalance"]) / sup, 2)
        else:
            raw = await self.helius_holders(mint)
            if tok.get("pool"):
                pools.add(str(tok["pool"]).replace("solana_", ""))
        for h in raw:
            h["pool"] = bool(h.get("owner") in pools or h.get("address") in pools)
        owners = [h["owner"] for h in raw if h.get("owner") and not h["pool"]][:10]
        fresh = await self.check_fresh(owners)
        checked = sum(1 for o in owners if o in self._fresh)
        smart = set()
        if self.smart:
            try:
                smart = {w["address"] for w in self.smart.wallets()}
            except Exception:  # noqa: BLE001
                pass
        snipers, top = await self._sniper_top(mint, tok, [h.get("owner") for h in raw if h.get("owner")])
        for h in raw:
            h["tags"] = holder_tags(h, smart, creator, fresh, snipers, top)
        raw.sort(key=lambda h: -(h.get("pct") or 0))
        real = [h for h in raw if not h["pool"]]
        out = {
            "mint": mint, "source": "rugcheck" if rep else ("helius" if raw else None),
            "rug": rug_status(rep, tok), "safety": safety(rep, tok), "top": top_n_pct(raw), "stack": stack_bar(raw),
            "supply_held": supply_held(raw, creator_pct, tok, checked), "clusters": cluster_view(raw),
            "holders": [{"w": short(h.get("owner") or h.get("address")), "owner": h.get("owner") or h.get("address"),
                         "pct": round(h.get("pct") or 0, 2), "tags": h["tags"],
                         "age": walletage.age_label(walletage.info(h.get("owner")))} for h in real[:MAX_HOLDERS]],
            "holder_count": (rep or {}).get("totalHolders") or tok.get("holders"),
            "liq_usd": _f(tok.get("liq_usd")) or _f((rep or {}).get("totalMarketLiquidity")),
            "fees_sol": None, "track_record": None, "fresh_checked": checked,
            "alert": self.alert(mint), "ts": int(time.time()),
        }
        return self._put(("ov", mint), out)

    async def _sniper_top(self, mint: str, tok: dict, owners: list[str]) -> tuple[set, set]:
        """Holders that bought in the first seconds (from stored tape + recent pool trades) and 7D top-10 traders."""
        snipers, top = set(), set()
        try:
            created = _f(tok.get("created_ms"))
            rows = list(self.tape(mint)) + list((await self.trades(mint)).get("trades") or [])
            snipers = early_buyers(rows, created / 1000 if created else None)
        except Exception as e:  # noqa: BLE001
            log.warning("sniper tags %s: %s", mint, e)
        lead = getattr(self, "leaders", None)
        if lead is not None:
            try:
                top = {o for o in owners if lead.is_top(o)}
            except Exception as e:  # noqa: BLE001
                log.warning("top tags %s: %s", mint, e)
        return snipers, top

    # -- chart
    async def candles(self, mint: str, tf: str = "15") -> dict:
        tf = tf if tf in TF else "15"
        unit, agg = TF[tf]
        step = int(tf) * 60
        now = time.time()
        hit = self._cached(("ch", mint, tf), CHART_TTL)
        if hit is None:
            pool = self.pool(mint)
            factor = self.factor(mint)
            out = {"tf": tf, "step": step, "candles": [], "vol1m": None, "vol1m_prev": None, "unit": "1m", "alert": self.alert(mint)}
            if pool:
                d = await self.gt(f"/pools/{pool}/ohlcv/{unit}", {"aggregate": agg, "limit": 300, "currency": "usd"})
                rows = (((d or {}).get("data") or {}).get("attributes") or {}).get("ohlcv_list") or []
                if factor:
                    out["candles"] = [[int(r[0]), round(r[1] * factor), round(r[2] * factor), round(r[3] * factor), round(r[4] * factor), round(r[5])]
                                      for r in sorted(rows, key=lambda r: r[0]) if len(r) >= 6]
                if tf == "1":
                    vols = [c[5] for c in out["candles"]]
                else:
                    d1 = await self.gt(f"/pools/{pool}/ohlcv/minute", {"aggregate": 1, "limit": 3, "currency": "usd"})
                    r1 = sorted((((d1 or {}).get("data") or {}).get("attributes") or {}).get("ohlcv_list") or [], key=lambda r: r[0])
                    vols = [round(r[5]) for r in r1 if len(r) >= 6]
                if vols:
                    out["vol1m"] = vols[-1]
                    out["vol1m_prev"] = vols[-2] if len(vols) > 1 else None
            if not out["candles"]:
                t = self.feed.tokens.get(mint) or {}
                if t.get("vol_m5") is not None:
                    out["vol1m"], out["unit"] = t["vol_m5"], "5m"
            if out["candles"]:
                self._put(("ch", mint, tf), out)
            hit = out
        res = dict(hit)
        # pad young tokens: add newer candles built from recent trades + our own price ticks
        tr = await self.trades(mint)
        pts = [(t["ts"], t["mc"], t.get("usd") or 0) for t in tr.get("trades") or [] if t.get("mc")]
        pts += [(ts, mc, 0) for ts, mc in self.live_ticks(mint)]
        res["candles"] = merge_points(hit["candles"], pts, step)
        mc, px = self.current_mc(mint)
        if mc:
            res["mc"] = round(mc)
            res["candles"] = apply_live(res["candles"], mc, now, step)
        res["price"] = px
        res["ts"] = int(now)
        return res

    # -- trades
    async def trades(self, mint: str) -> dict:
        hit = self._cached(("tr", mint), TRADES_TTL)
        if hit is not None:
            return hit
        pool = self.pool(mint)
        rows = []
        if pool:
            d = await self.gt(f"/pools/{pool}/trades")
            rows = parse_trades((d or {}).get("data") or [], self.factor(mint))
        now = time.time()
        if rows:
            self.remember_trades(mint, rows, now)
        out = {"trades": [{**t, "w": short(t["wallet"]), "age": max(0, int(now - t["ts"]))} for t in rows[:40]],
               "pressure": buy_pressure(rows, now), "mc": _f((self.feed.tokens.get(mint) or {}).get("mc_usd")), "ts": int(now)}
        return self._put(("tr", mint), out) if rows else out

    # -- orderflow tape: GT returns only the latest swaps, so keep what we have seen while a coin is watched
    def remember_trades(self, mint: str, rows: list[dict], now: float | None = None) -> int:
        """Merge real parsed swaps into the per-mint tape (deduped by tx/ts/side/usd). Keeps TAPE_MAX_S and TAPE_MAX
        trades per mint and TAPE_MINTS mints. Returns the tape size."""
        now = now or time.time()
        tape = self._tape.pop(mint, None) or {}
        for t in rows or []:
            if t.get("side") not in ("buy", "sell") or not t.get("ts"):
                continue
            k = (t.get("tx"), round(float(t["ts"]), 3), t["side"], t.get("usd"))
            tape[k] = {"ts": t["ts"], "side": t["side"], "usd": t.get("usd"), "mc": t.get("mc"), "tx": t.get("tx"), "wallet": t.get("wallet")}
        keep = sorted((v for v in tape.values() if now - v["ts"] <= TAPE_MAX_S), key=lambda v: v["ts"])[-TAPE_MAX:]
        self._tape[mint] = {(v.get("tx"), round(float(v["ts"]), 3), v["side"], v.get("usd")): v for v in keep}
        while len(self._tape) > TAPE_MINTS:
            self._tape.pop(next(iter(self._tape)))
        return len(keep)

    def tape(self, mint: str) -> list[dict]:
        return sorted((self._tape.get(mint) or {}).values(), key=lambda v: v["ts"])

    def live(self, mint: str, since: float = 0) -> dict:
        """Swaps on the tape newer than `since` (live PumpPortal + GT seen so far), newest first. No network call,
        so the coin page can poll this every 2s while the GT snapshot (trades()) stays on its slower cadence."""
        now = time.time()
        rows = [v for v in self.tape(mint) if v["ts"] > since][-40:]
        return {"trades": [{**v, "w": short(v.get("wallet")), "age": max(0, int(now - v["ts"]))} for v in reversed(rows)],
                "ts": now}

    async def orderflow(self, mint: str, tf: str = "1", bars: int = 30) -> dict:
        """Footprint bars, volume profile, large trades and imbalance zones built only from real swaps on the tape.
        Bars with candles but no swaps on the tape come back with no_ticks=True (shown as such, never filled in)."""
        from . import orderflow as of
        tf = tf if tf in ("1", "5", "15", "60") else "1"
        step = int(tf) * 60
        bars = max(4, min(of.MAX_BARS, int(bars or 30)))
        await self.trades(mint)
        tape = self.tape(mint)
        ch = await self.candles(mint, tf)
        cs = ch.get("candles") or []
        if tape:
            first = int(tape[0]["ts"] // step * step)
            cs = [c for c in cs if c[0] >= first]
        fp = of.footprint(tape, step, candles=cs[-bars:], max_bars=bars)
        shown = fp["bars"][0]["t"] if fp["bars"] else None
        win = [t for t in tape if shown is not None and t["ts"] >= shown]
        prof = of.volume_profile(win, fp["tick"])
        priced = [t for t in tape if t.get("mc")]
        return {"tf": tf, "step": step, "tick": fp["tick"], "bars": fp["bars"], "profile": prof,
                "big": of.big_trades(win), "zones": of.zones(fp, prof), "stats": of.stats(fp),
                "imb_ratio": of.IMB_RATIO, "unit": "usd", "axis": "mc",
                "coverage": {"source": "geckoterminal_pool_trades", "trades": len(win), "tape": len(tape),
                             "unpriced": len(tape) - len(priced),
                             "first_ts": int(tape[0]["ts"]) if tape else None, "last_ts": int(tape[-1]["ts"]) if tape else None,
                             "note": None if tape else "No swaps on the tape yet: footprint fills in as real trades arrive"},
                "mc": ch.get("mc"), "ts": int(time.time())}

    async def signals(self, mint: str, tf: str, chart: dict) -> list[dict]:
        """BUY/SELL chart signals from the chart's own candles plus the real swap tape already in memory.
        No extra external calls (candles() has just refreshed the tape via trades())."""
        from . import signals as sg
        tf = tf if tf in TF else "15"
        return sg.chart_signals(chart.get("candles") or [], self.tape(mint), int(tf) * 60, time.time())

    async def orderflow_fp(self, mint: str, tf: str = "1", bars: int = 3, net: bool = True) -> dict | None:
        """Light footprint for the agent (no candle call): the last few bars of the real swap tape plus the last
        swap's MC. Uses fresh live swaps already on the tape (e.g. PumpPortal) before calling GeckoTerminal. None when
        the tape is empty. net=False never calls out: only fresh live swaps count, otherwise None."""
        from . import orderflow as of
        step = int(tf if tf in ("1", "5", "15", "60") else "1") * 60
        now = time.time()
        start = (int(now) // step - max(1, int(bars)) - 1) * step
        tape = self.tape(mint)
        recent = [t for t in tape if t["ts"] >= start]
        fresh_live = len(recent) >= 12 and (now - recent[-1]["ts"]) <= TRADES_TTL
        if not fresh_live and not net:
            return None
        if len(FP_SRC) > 2000:
            FP_SRC.clear()
        FP_SRC[mint] = "live" if fresh_live else "gt"
        if not fresh_live:
            await self.trades(mint)
            tape = self.tape(mint)
            recent = [t for t in tape if t["ts"] >= start]
        if not tape:
            return None
        fp = of.footprint(recent, step, max_bars=max(1, int(bars)) + 1)
        priced = [t for t in recent if t.get("mc")]
        fp["price"] = priced[-1]["mc"] if priced else None
        return fp
