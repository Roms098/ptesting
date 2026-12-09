"""Alert hit-rate tracker (paper desk).

Records the first time a mint shows up as a signal from a source (heaters, smart, agent_entry),
one row per mint + source per 24h. A cheap background loop follows each alert's market cap for
24h and records the peak, so the Hit rate view can show how often alerts ran 1.5x / 2x / 5x / 10x.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import statistics
import time

from .heaters import rank_heaters
from .early import early_mints
from . import runner as rn
from . import rugrisk

log = logging.getLogger("alerts")

HEAT_ALERT_MIN = float(os.environ.get("HEAT_ALERT_MIN", "60"))
TRACK_S = 24 * 3600
FAST_AGE_S = 3600      # younger alerts are checked every ~60s
FAST_EVERY_S = 60
SLOW_EVERY_S = 300     # older ones every ~5 min
LOOP_S = 30
MAX_MINTS = 90         # at most 3 DexScreener calls (30 mints each) per pass
RUG_RATIO = 0.10       # market cap down >90% from the alert
RUG_LIQ = 1000.0        # or liquidity under $1K once we saw real liquidity
ALERT_MIN_MC = float(os.environ.get("ALERT_MIN_MC", "8000"))   # sanity floor: no alert below this market cap
SOURCES = ("early", "heaters", "smart", "agent_entry")
REGULAR = ("heaters", "smart")
SRC_LABEL = {"early": "💎 Early", "heaters": "🔥 Heaters", "smart": "🧠 Smart", "agent_entry": "🤖 Agent entry"}
SRC_ICON = {"early": "💎", "heaters": "🔥", "smart": "🧠", "agent_entry": "🤖"}
MULTS = (1.5, 2, 5, 10)


def _envf(name: str, default: float) -> float:
    try:
        return float(os.environ.get(name, default))
    except ValueError:
        return default


def drop_defaults() -> dict:
    """Auto-drop of dying alerts (all overridable by env): a coin is only dropped after it fell well under its alert market cap
    AND shows no recovery signs on two checks in a row. Dropped alerts still count as misses in the hit-rate stats."""
    return {"ratio": _envf("ALERT_DROP_RATIO", 0.50),              # dead zone: market cap <= 50% of the alert market cap
            "stale_ratio": _envf("ALERT_DROP_STALE_RATIO", 0.60),  # ...or <= 60% with no new high for stale_min minutes
            "stale_min": _envf("ALERT_DROP_STALE_MIN", 30),
            "min_age_s": _envf("ALERT_DROP_MIN_AGE_S", 180),       # never drop in the first minutes (noise)
            "strikes": int(_envf("ALERT_DROP_STRIKES", 2)),         # consecutive no-recovery checks before dropping
            "recover_min": int(_envf("ALERT_RECOVER_MIN", 2)),      # recovery signs needed to keep it ("Recovering")
            "recover_buy_pct": _envf("ALERT_RECOVER_BUY_PCT", 55),  # 5m buy share counted as buys returning
            "bounce_pct": _envf("ALERT_RECOVER_BOUNCE_PCT", 15)}    # up this much off the low since the alert


def _f(v):
    try:
        v = float(v)
        return v if v > 0 else None
    except (TypeError, ValueError):
        return None


def fmt_usd(v) -> str:
    v = _f(v)
    if not v:
        return "$?"
    if v >= 1e9:
        return f"${v / 1e9:.2f}B"
    if v >= 1e6:
        return f"${v / 1e6:.2f}M"
    if v >= 1e3:
        return f"${v / 1e3:.0f}K"
    return f"${v:.0f}"


def peak_mult(alert_mc, peak_mc) -> float | None:
    a, p = _f(alert_mc), _f(peak_mc)
    return round(p / a, 3) if a and p else None


def _add_pt(raw, off, mc) -> str:
    """Append [seconds since alert, market cap]; thin to <=120 points by dropping every other old point."""
    try:
        pts = json.loads(raw) if raw else []
    except ValueError:
        pts = []
    if mc:
        pts.append([round(off), round(mc)])
    if len(pts) > 120:
        pts = pts[:-1][::2] + [pts[-1]]
    return json.dumps(pts)


def merge_by_mint(rows: list[dict]) -> dict[str, dict]:
    """mint -> {first: earliest alert row, sources: [..] in alert order, peak: best peak MC, mult: peak / FIRST alert MC, rug}."""
    out: dict[str, dict] = {}
    for r in sorted(rows, key=lambda r: r["alert_ts"]):
        g = out.get(r["mint"])
        if g is None:
            g = out[r["mint"]] = {"first": r, "sources": [], "peak": None, "rug": False}
        if r["source"] not in g["sources"]:
            g["sources"].append(r["source"])
        pk = _f(r.get("peak_mc"))
        if pk is not None and (g["peak"] is None or pk > g["peak"]):
            g["peak"] = pk
        g["rug"] = g["rug"] or r.get("status") == "rug"
    for g in out.values():
        g["mult"] = peak_mult(g["first"]["alert_mc"], g["peak"])
    return out


def mint_labels(sym_by_mint: dict[str, str]) -> dict[str, str]:
    """Symbol, plus a short mint suffix when several coins share it (QC x4 -> 'QC ·9bjz', 'QC ·pump'... )."""
    count: dict[str, int] = {}
    for m, sy in sym_by_mint.items():
        count[(sy or "?").upper()] = count.get((sy or "?").upper(), 0) + 1
    return {m: (sy or "?") + (f" ·{m[:4]}" if count[(sy or "?").upper()] > 1 else "") for m, sy in sym_by_mint.items()}


class AlertTracker:
    def __init__(self, store, feed, engine=None, smart=None):
        self.store, self.feed, self.engine, self.smart = store, feed, engine, smart
        self._task = None
        self._heat_seen: dict = {}
        self.status = {"last_pass": 0, "checked": 0, "errors": 0}
        self.drop_cfg = drop_defaults()
        self._dropped_now: list[dict] = []
        self._xt: dict[str, float] = {}   # mint -> last time tracked (for the feed cross-check)
        self.model: dict | None = None
        with store.lock:
            store.db.execute(
                "CREATE TABLE IF NOT EXISTS alerts(id INTEGER PRIMARY KEY AUTOINCREMENT, mint TEXT NOT NULL, symbol TEXT, "
                "source TEXT NOT NULL, alert_ts REAL NOT NULL, alert_mc REAL, alert_price REAL, alert_liq REAL, "
                "peak_mc REAL, peak_ts REAL, last_mc REAL, last_check REAL, status TEXT DEFAULT 'tracking', "
                "hit2x INTEGER DEFAULT 0)")
            have = {r[1] for r in store.db.execute("PRAGMA table_info(alerts)")}
            for col, typ in (("alert_buys", "INTEGER"), ("alert_sells", "INTEGER"), ("heat_score", "REAL"), ("t2x_ts", "REAL"), ("pts", "TEXT"),
                             ("dropped", "INTEGER"), ("drop_reason", "TEXT"), ("recovering", "INTEGER"), ("drop_strikes", "INTEGER"),
                             ("dropped_mc", "REAL"), ("dropped_ts", "REAL"),
                             ("runner_score", "REAL"), ("runner_why", "TEXT"), ("feat", "TEXT"), ("tier", "TEXT")):
                if col not in have:
                    store.db.execute(f"ALTER TABLE alerts ADD COLUMN {col} {typ}")
            store.db.execute("CREATE INDEX IF NOT EXISTS alerts_mint_src ON alerts(mint, source, alert_ts)")
            store.db.execute("CREATE TABLE IF NOT EXISTS runner_model(k TEXT PRIMARY KEY, v TEXT)")
            store.db.commit()
        self.load_model()
        self.backfill()

    # ------------------------------------------------------------- record
    # ------------------------------------------------------------- runner model
    def load_model(self):
        with self.store.lock:
            row = self.store.db.execute("SELECT v FROM runner_model WHERE k='model'").fetchone()
        try:
            self.model = json.loads(row[0]) if row else None
        except (ValueError, TypeError):
            self.model = None

    def weights(self) -> dict | None:
        return (self.model or {}).get("weights")

    def refit(self, now: float | None = None, force: bool = False) -> dict | None:
        """Re-learn the runner fingerprint from the alert history (daily), then score any alert rows that have no runner score yet."""
        now = time.time() if now is None else now
        if not force and self.model and now - (self.model.get("fit_ts") or 0) < rn.REFIT_S:
            return self.model
        with self.store.lock:
            rows = [dict(r) for r in self.store.db.execute("SELECT * FROM alerts WHERE source IN ('early','heaters','smart')")]
        self.model = rn.fit(rows, now)
        with self.store.lock:
            self.store.db.execute("INSERT OR REPLACE INTO runner_model(k, v) VALUES('model', ?)", (json.dumps(self.model),))
            self.store.db.commit()
        self.backfill(rows)
        return self.model

    def backfill(self, rows: list[dict] | None = None):
        """Score old alert rows from the columns they already have (marked partial)."""
        if rows is None:
            with self.store.lock:
                rows = [dict(r) for r in self.store.db.execute("SELECT * FROM alerts WHERE runner_score IS NULL")]
        w = self.weights()
        with self.store.lock:
            for r in rows:
                if r.get("runner_score") is not None or not _f(r.get("alert_mc")):
                    continue
                f = rn.legacy_features(r)
                sc = rn.score(f, w)
                self.store.db.execute("UPDATE alerts SET runner_score=?, runner_why=?, feat=? WHERE id=?",
                                      (sc["score"], sc["why"], json.dumps(f), r["id"]))
            self.store.db.commit()

    def record(self, mint: str, source: str, symbol: str | None = None, mc=None, price=None, liq=None,
               now: float | None = None, tier: str | None = None) -> bool:
        """Add an alert unless this mint+source already alerted in the last 24h."""
        if not mint or source not in SOURCES:
            return False
        now = time.time() if now is None else now
        t = self.feed.tokens.get(mint) or {}
        if t.get("source") == "sample":
            return False
        mc = _f(mc) or _f(t.get("mc_usd"))
        price = _f(price) or _f(t.get("price_usd"))
        liq = _f(liq) or _f(t.get("liq_usd"))
        symbol = (symbol or t.get("symbol") or mint[:6])
        pts = []
        if mc and price:  # up to ~10 min of real price ticks before the alert, as [seconds from alert, market cap]
            for p in (t.get("spark") or [])[-30:]:
                try:
                    if 0 <= now - p[0] <= 600 and p[1]:
                        pts.append([round(p[0] - now), round(mc * p[1] / price)])
                except (TypeError, IndexError):
                    pass
        if mc:
            pts.append([0, round(mc)])
        src_score = {"smart": min(100.0, 50 + 15 * (t.get("smart_n") or 1)),  # more wallets = stronger
                     "early": (t.get("early") or {}).get("score"), "heaters": (t.get("heat") or {}).get("score")}.get(source) \
            or (t.get("heat") or {}).get("score") or (t.get("early") or {}).get("score")
        feat = rn.snapshot(t, now, mc=mc, liq=liq)   # full alert-time feature snapshot: the fingerprint learns from it
        feat["tier"] = tier
        rs = rn.score(feat, self.weights())
        if tier == "ultra":
            src_score = rs["score"]
        with self.store.lock:
            dup = self.store.db.execute("SELECT 1 FROM alerts WHERE mint=? AND source=? AND alert_ts>=? LIMIT 1",
                                        (mint, source, now - TRACK_S)).fetchone()
            if dup:
                return False
            self.store.db.execute(
                "INSERT INTO alerts(mint, symbol, source, alert_ts, alert_mc, alert_price, alert_liq, peak_mc, peak_ts, last_mc, status, "
                "alert_buys, alert_sells, heat_score, pts, runner_score, runner_why, feat, tier) VALUES(?,?,?,?,?,?,?,?,?,?,'tracking',?,?,?,?,?,?,?,?)",
                (mint, symbol, source, now, mc, price, liq, mc, now, mc, t.get("buys_m5"), t.get("sells_m5"),
                 src_score, json.dumps(pts), rs["score"], rs["why"], json.dumps(feat), tier))
            self.store.db.commit()
        return True

    def fresh(self, sources, min_score: float, window_s: float, now: float | None = None) -> list[dict]:
        """Alerts of these sources recorded within the last window_s seconds with score >= min_score (rugged ones skipped), newest first."""
        now = time.time() if now is None else now
        srcs = [x for x in sources if x in ("early", "heaters", "smart")]
        if not srcs:
            return []
        with self.store.lock:
            rows = [dict(r) for r in self.store.db.execute(
                f"SELECT mint, symbol, source, alert_ts, alert_mc, heat_score, runner_score, tier FROM alerts WHERE source IN ({','.join('?' * len(srcs))}) "
                "AND alert_ts>=? AND alert_ts<=? AND status!='rug' ORDER BY alert_ts DESC", (*srcs, now - window_s, now + 1))]
        out = []
        for r in rows:
            r["score"] = r["heat_score"] if r["heat_score"] is not None else 100.0  # old rows without a stored score: no filtering
            if r["score"] >= (min_score or 0):
                out.append(r)
        return out

    def scan_signals(self, now: float | None = None) -> int:
        """Heaters (score >= HEAT_ALERT_MIN) and Smart buys from the desk's own lists."""
        now = time.time() if now is None else now
        live = {m: t for m, t in self.feed.tokens.items() if t.get("source") != "sample"}
        n = 0
        for m in early_mints(live, now):
            n += self.record(m, "early", now=now)
        for m in rn.ultra_mints(live, now, self.weights()):   # 🔭 Ultra early: $2.5K-$8K, only on a strong runner score + safety
            n += self.record(m, "early", now=now, tier="ultra")
        for m in rank_heaters(dict(live), self._heat_seen, now):
            h = live[m].get("heat") or {}
            if (h.get("score") or 0) >= HEAT_ALERT_MIN and (_f(live[m].get("mc_usd")) or 0) >= ALERT_MIN_MC:
                n += self.record(m, "heaters", now=now)
        if self.smart:
            try:
                for x in self.smart.recent_buys(hours=1, now=now):
                    if x["mint"] in live and (_f(live[x["mint"]].get("mc_usd")) or 0) >= ALERT_MIN_MC:
                        n += self.record(x["mint"], "smart", now=now)
            except Exception:  # noqa: BLE001
                log.exception("smart scan")
        return n

    # ------------------------------------------------------------- tracking
    def due(self, now: float) -> list[dict]:
        with self.store.lock:
            rows = [dict(r) for r in self.store.db.execute(
                "SELECT * FROM alerts WHERE status='tracking' AND alert_ts>=? AND alert_ts<=? ORDER BY alert_ts DESC", (now - TRACK_S, now))]
            self.store.db.execute("UPDATE alerts SET status='done' WHERE status='tracking' AND alert_ts<?", (now - TRACK_S,))
            self.store.db.commit()
        out = []
        for r in rows:
            every = FAST_EVERY_S if now - r["alert_ts"] < FAST_AGE_S else SLOW_EVERY_S
            if not r["last_check"] or now - r["last_check"] >= every:
                out.append(r)
        return out

    async def fetch(self, mints: list[str]) -> dict[str, dict]:
        """Trusted quote per mint -> {mc, price, liq, suspect, dead, ...}. Uses the feed's single price resolver
        (pricing.py: right pool, real supply, DexScreener vs GeckoTerminal cross-check) instead of its own pair pick."""
        mints = list(dict.fromkeys(mints))[:MAX_MINTS]
        now = time.time()
        for m in mints:
            self.feed.tokens.setdefault(m, {"mint": m, "source": "live"})
            self._xt[m] = now
        self._xt = {m: ts for m, ts in self._xt.items() if now - ts < 1800}
        self.feed.xtrack = set(self._xt)          # cross-checked against GeckoTerminal in the background
        got = self.feed.ingest_pairs(await self.feed.ds_tokens(mints))
        out: dict[str, dict] = {}
        for m in mints:
            t = self.feed.tokens.get(m) or {}
            fresh = m in got or (t.get("price_ts") and now - t["price_ts"] < 600)
            if not fresh or not t.get("price_usd"):
                continue
            out[m] = {"mc": _f(t.get("mc_usd")), "price": _f(t.get("price_usd")), "liq": _f(t.get("liq_usd")),
                      "buys": t.get("buys_m5"), "sells": t.get("sells_m5"), "vol_m5": _f(t.get("vol_m5")),
                      "vol_h1": _f(t.get("vol_h1")), "suspect": bool(t.get("suspect")), "dead": bool(t.get("dead_pool")),
                      "src": t.get("price_src")}
        return out

    def below_alert(self, mc, alert_mc, alert_ts, peak_ts, now) -> bool:
        c = self.drop_cfg
        if not mc or not alert_mc or now - alert_ts < c["min_age_s"]:
            return False
        if mc <= alert_mc * c["ratio"]:
            return True
        stale = c["stale_min"] * 60
        return mc <= alert_mc * c["stale_ratio"] and now - alert_ts >= stale and now - (peak_ts or alert_ts) >= stale

    def recovery_signs(self, mc, pts_json, q: dict | None, t: dict, now: float) -> list[str]:
        """Chart-aware: what does the last 5-15 minutes look like? Uses DexScreener's 5m/1h windows, the stored mc path and smart-wallet flags."""
        c, q, out = self.drop_cfg, q or {}, []
        b = q.get("buys") if q.get("buys") is not None else t.get("buys_m5")
        sl = q.get("sells") if q.get("sells") is not None else t.get("sells_m5")
        if b is not None and sl is not None and (b + sl) >= 5 and 100.0 * b / (b + sl) >= c["recover_buy_pct"]:
            out.append("buys returning")
        v5 = q.get("vol_m5") if q.get("vol_m5") is not None else _f(t.get("vol_m5"))
        v1 = q.get("vol_h1") if q.get("vol_h1") is not None else _f(t.get("vol_h1"))
        if v5 and v1 and v5 >= 100 and v5 >= 1.2 * max(0.0, v1 - v5) / 11.0:
            out.append("volume rising")
        try:
            mcs = [p[1] for p in json.loads(pts_json or "[]") if p and p[1]]
        except (ValueError, TypeError, IndexError):
            mcs = []
        if len(mcs) >= 3 and mc:
            low = min(mcs[:-1])
            if low > 0 and mc >= low * (1 + c["bounce_pct"] / 100.0) and mcs.index(low) < len(mcs) - 1:
                out.append("up off the low")
        if (_f(t.get("buyers_m5")) or 0) >= 5:
            out.append("new buyers")
        if t.get("smart_n") or (t.get("smart_last_ts") and now - t["smart_last_ts"] <= 900):
            out.append("smart wallets buying")
        return out if len(out) >= c["recover_min"] else []

    def apply(self, rows: list[dict], quotes: dict[str, dict], now: float) -> list[str]:
        """Update peak/last/status; returns log lines for alerts that hit 2x for the first time."""
        lines = []
        with self.store.lock:
            for r in rows:
                q = quotes.get(r["mint"])
                t = self.feed.tokens.get(r["mint"]) or {}
                if q and q.get("suspect"):
                    # the price can't be trusted right now (sources disagree / unconfirmed jump): no peak, drop or rug on it
                    self.store.db.execute("UPDATE alerts SET last_check=? WHERE id=?", (now, r["id"]))
                    continue
                mc = (q or {}).get("mc") or (_f(t.get("mc_usd")) if not q else None)
                px = (q or {}).get("price")
                liq = (q or {}).get("liq")
                # unknown token on DexScreener: scale the alert MC by the price change
                if mc is None and px and r["alert_price"] and r["alert_mc"]:
                    mc = r["alert_mc"] * px / r["alert_price"]
                alert_mc = r["alert_mc"]
                if not alert_mc and mc:  # alert had no MC: use the first one we see
                    alert_mc = mc
                peak = max(x for x in (r["peak_mc"], mc, alert_mc) if x is not None) if any(
                    x is not None for x in (r["peak_mc"], mc, alert_mc)) else None
                peak_ts = now if (peak and peak != r["peak_mc"]) else r["peak_ts"]
                status = r["status"]
                rugged = False
                if mc and alert_mc and mc <= alert_mc * RUG_RATIO:
                    rugged = True
                # liquidity alone is not enough (pump.fun bonding-curve coins can list ~$0 pool liquidity on DexScreener)
                if q is not None and q.get("dead") and mc and alert_mc and mc <= alert_mc * 0.5:
                    rugged = True   # both sources show the pool drained
                if (q is not None and liq is not None and liq < RUG_LIQ and (r["alert_liq"] or 0) >= 5000
                        and mc and alert_mc and mc <= alert_mc * 0.5):
                    rugged = True
                if t:   # tell the rug-risk badge (rugrisk.py) what this tracker saw
                    if rugged:
                        t["alert_rug"] = True
                    elif mc and alert_mc and mc > alert_mc * 0.5:
                        t.pop("alert_rug", None)
                pts = _add_pt(r.get("pts"), now - r["alert_ts"], mc)
                dropped, reason = int(r.get("dropped") or 0), r.get("drop_reason")
                rec, strikes = int(r.get("recovering") or 0), int(r.get("drop_strikes") or 0)
                dropped_mc, dropped_ts = r.get("dropped_mc"), r.get("dropped_ts")
                if rugged:
                    status = "rug"
                    if not dropped:
                        dropped, reason, dropped_mc, dropped_ts = 1, "rug", mc, now
                        self._dropped_now.append({"mint": r["mint"], "symbol": r["symbol"], "reason": "rug", "alert_mc": alert_mc, "mc": mc})
                elif not dropped and mc and self.below_alert(mc, alert_mc, r["alert_ts"], peak_ts, now):
                    signs = self.recovery_signs(mc, pts, q, t, now)
                    if signs:
                        rec, strikes = 1, 0
                    else:
                        rec, strikes = 0, strikes + 1
                        if strikes >= self.drop_cfg["strikes"]:
                            dropped, reason, dropped_mc, dropped_ts, status = 1, "dead: no recovery signs", mc, now, "dropped"
                            self._dropped_now.append({"mint": r["mint"], "symbol": r["symbol"], "reason": "dead", "alert_mc": alert_mc, "mc": mc})
                elif not dropped:
                    rec, strikes = 0, 0   # back above the dead zone
                hit2x = r["hit2x"]
                mult = peak_mult(alert_mc, peak)
                if mult and mult >= 2 and not hit2x:
                    hit2x = 1
                    lines.append(f"🎯 {r['symbol']} hit 2x since {SRC_LABEL.get(r['source'], r['source']).split(' ', 1)[-1]} alert "
                                 f"({fmt_usd(alert_mc)} → {fmt_usd(peak)})")
                t2x = r.get("t2x_ts")
                if hit2x and not t2x:
                    t2x = now  # first check that saw 2x (resolution = check interval)
                self.store.db.execute(
                    "UPDATE alerts SET alert_mc=?, last_mc=COALESCE(?, last_mc), peak_mc=?, peak_ts=?, last_check=?, status=?, hit2x=?, t2x_ts=?, pts=?, "
                    "dropped=?, drop_reason=?, recovering=?, drop_strikes=?, dropped_mc=?, dropped_ts=? WHERE id=?",
                    (alert_mc, mc, peak, peak_ts, now, status, hit2x, t2x, pts, dropped, reason, rec, strikes, dropped_mc, dropped_ts, r["id"]))
            self.store.db.commit()
        return lines

    def log_lines(self, lines: list[str], kind: str = "hit"):
        if not lines or not self.engine:
            return
        uids = set(self.engine.running_users())
        if not uids:
            with self.store.lock:
                uids = {r[0] for r in self.store.db.execute("SELECT user_id FROM agent_cfg")}
        for uid in uids:
            for msg in lines:
                self.engine.log(uid, kind, msg)

    def log_drops(self):
        """One log line per alert that was just dropped; if the agent still holds that coin, say so (its own exits handle it)."""
        drops, self._dropped_now = self._dropped_now, []
        drops = list({(d["mint"], d["reason"]): d for d in drops}.values())   # one line per coin even if two alert sources dropped
        if not drops or not self.engine:
            return
        uids = set(self.engine.running_users())
        for d in drops:
            why = "confirmed rug" if d["reason"] == "rug" else "no recovery signs"
            self.log_lines([f"💀 {d['symbol']} alert dropped ({why}): {fmt_usd(d['alert_mc'])} → {fmt_usd(d['mc'])}"], "drop")
            for uid in uids:
                try:
                    held = self.store.position(uid, d["mint"])
                except Exception:  # noqa: BLE001
                    held = None
                if held:
                    self.engine.log(uid, "skip", f"⚠ Still holding {d['symbol']} after its alert was dropped ({why}); strategy exits (stop/timeout) apply")

    async def step(self, now: float | None = None):
        now = time.time() if now is None else now
        with self.store.lock:  # repair liquidity-only rug flags where the market cap never dropped >50%
            self.store.db.execute("UPDATE alerts SET status='tracking', dropped=0, drop_reason=NULL WHERE status='rug' AND alert_mc>0 AND last_mc > alert_mc*0.5")
            self.store.db.commit()
        try:
            self.refit(now)
        except Exception:  # noqa: BLE001
            log.exception("runner refit")
        self.scan_signals(now)
        rows = self.due(now)
        mints = list(dict.fromkeys(r["mint"] for r in rows))[:MAX_MINTS]
        rows = [r for r in rows if r["mint"] in mints]
        quotes = await self.fetch(mints) if mints else {}
        self.log_lines(self.apply(rows, quotes, now))
        self.log_drops()
        self.status.update(last_pass=int(now), checked=len(rows))

    async def run(self):
        await asyncio.sleep(20)
        while True:
            try:
                await self.step()
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001
                self.status["errors"] += 1
                log.exception("alert tracker")
            await asyncio.sleep(LOOP_S)

    def start(self):
        if not self._task:
            self._task = asyncio.create_task(self.run(), name="alerts")

    # ------------------------------------------------------------- stats
    def stats(self, now: float | None = None) -> dict:
        now = time.time() if now is None else now
        with self.store.lock:
            rows = [dict(r) for r in self.store.db.execute(
                "SELECT * FROM alerts WHERE alert_ts>=? ORDER BY alert_ts DESC", (now - 7 * TRACK_S,))]
        out = {"sources": {}, "heat_alert_min": HEAT_ALERT_MIN, "now": int(now)}
        for src in SOURCES:
            out["sources"][src] = {"label": SRC_LABEL[src]}
            for win, secs in (("24h", TRACK_S), ("7d", 7 * TRACK_S)):
                rs = [r for r in rows if r["source"] == src and r["alert_ts"] >= now - secs and _f(r["alert_mc"])]
                mults = [peak_mult(r["alert_mc"], r["peak_mc"]) or 1.0 for r in rs]
                n = len(rs)
                d = {"n": n, "rugged_pct": round(100 * sum(r["status"] == "rug" for r in rs) / n, 1) if n else None,
                     "median_peak": round(statistics.median(mults), 2) if mults else None}
                for k in MULTS:
                    d[f"x{k}"] = round(100 * sum(m >= k for m in mults) / n, 1) if n else None
                out["sources"][src][win] = d
        # Across sources, one coin = one result (fix 8): a coin alerted by 🔥 and 🧠 and 🤖 counts once, at its FIRST alert MC.
        allsrc = {"label": "All coins (unique)"}
        for win, secs in (("24h", TRACK_S), ("7d", 7 * TRACK_S)):
            per = merge_by_mint([r for r in rows if r["alert_ts"] >= now - secs and _f(r["alert_mc"])])
            mults = [p["mult"] or 1.0 for p in per.values()]
            n = len(mults)
            d = {"n": n, "rugged_pct": round(100 * sum(p["rug"] for p in per.values()) / n, 1) if n else None,
                 "median_peak": round(statistics.median(mults), 2) if mults else None}
            for k in MULTS:
                d[f"x{k}"] = round(100 * sum(m >= k for m in mults) / n, 1) if n else None
            allsrc[win] = d
        out["sources"] = {"all": allsrc, **out["sources"]}
        merged = merge_by_mint(rows)
        labels = mint_labels({r["mint"]: r["symbol"] for r in rows})
        seen_m: set = set()
        recent = []
        for r in rows:      # newest first; one row per coin, carrying every source that alerted it
            if r["mint"] in seen_m:
                continue
            seen_m.add(r["mint"])
            g = merged[r["mint"]]
            recent.append({**g["first"], "sources": g["sources"], "icons": "".join(SRC_ICON.get(x, "•") for x in g["sources"]),
                           "peak_mc": g["peak"], "_mult": g["mult"], "label": labels.get(r["mint"], r["symbol"])})
        rows = recent
        out["recent"] = [{
            "mint": r["mint"], "symbol": r["symbol"], "source": r["source"], "icon": SRC_ICON.get(r["source"], "•"),
            "alert_ts": int(r["alert_ts"]), "alert_mc": r["alert_mc"], "peak_mc": r["peak_mc"], "last_mc": r["last_mc"],
            "mult": peak_mult(r["alert_mc"], r["peak_mc"]), "status": r["status"],
            "cur_mult": peak_mult(r["alert_mc"], r["last_mc"]), "t2x_s": int(r["t2x_ts"] - r["alert_ts"]) if r.get("t2x_ts") else None,
            "buys": r.get("alert_buys"), "sells": r.get("alert_sells"), "heat_score": r.get("heat_score"),
            "state": "dropped" if r.get("dropped") else ("recovering" if r.get("recovering") else None), "drop_reason": r.get("drop_reason"),
            "runner_score": r.get("runner_score"), "runner_why": r.get("runner_why"), "tier": r.get("tier"),
            "sources": r.get("sources"), "icons": r.get("icons"), "label": r.get("label"),
        } for r in rows[:150]]
        return out

    def runner_report(self, now: float | None = None) -> dict:
        now = time.time() if now is None else now
        m = dict(self.model or {})
        top = self.feed_view(sort="runner", now=now, show_dropped=False)["rows"][:10]
        with self.store.lock:
            ur = [dict(r) for r in self.store.db.execute("SELECT alert_mc, peak_mc FROM alerts WHERE tier='ultra' AND alert_mc>0")]
        mults = [peak_mult(r["alert_mc"], r["peak_mc"]) or 1.0 for r in ur]
        m["top"] = [{k: r[k] for k in ("mint", "symbol", "runner_score", "runner_why", "mc", "best", "tier")} for r in top]
        m["ultra"] = {"n": len(ur), "x2": sum(x >= 2 for x in mults), "x5": sum(x >= 5 for x in mults),
                      "min_score": rn.ultra_cfg()["min_score"], "min_mc": rn.ultra_cfg()["min_mc"], "max_mc": rn.ultra_cfg()["max_mc"]}
        m["tag_min"] = rn.TAG_MIN
        return m

    def coin_runner(self, mint: str, now: float | None = None) -> dict | None:
        """Runner score for the coin page: the stored at-alert score when it alerted, else a live score from the feed token."""
        now = time.time() if now is None else now
        with self.store.lock:
            r = self.store.db.execute(
                "SELECT runner_score, runner_why, tier, alert_ts FROM alerts WHERE mint=? AND runner_score IS NOT NULL "
                "AND source IN ('early','heaters','smart') ORDER BY runner_score DESC LIMIT 1", (mint,)).fetchone()
        if r:
            return {"score": r["runner_score"], "why": r["runner_why"], "tag": r["runner_score"] >= rn.TAG_MIN,
                    "tier": r["tier"], "at_alert": True, "ts": int(r["alert_ts"])}
        t = self.feed.tokens.get(mint)
        if not t or t.get("source") == "sample":
            return None
        sc = rn.score(rn.snapshot(t, now), self.weights())
        return {"score": sc["score"], "why": sc["why"], "tag": sc["tag"], "tier": None, "at_alert": False, "ts": int(now)}

    # ------------------------------------------------------------- feed (Alerts table)
    def feed_view(self, src: str = "all", sort: str = "new", now: float | None = None, show_dropped: bool = False,
                  min_runner: float = 0) -> dict:
        """One row per token: 💎 Early multiple + ⚡ regular (Heaters/Smart) multiple, sparkline, top strip."""
        now = time.time() if now is None else now
        with self.store.lock:
            rows = [dict(r) for r in self.store.db.execute(
                "SELECT * FROM alerts WHERE source IN ('early','heaters','smart') AND alert_ts>=? ORDER BY alert_ts ASC",
                (now - 7 * TRACK_S,))]
        by: dict[str, dict] = {}
        for r in rows:
            d = by.setdefault(r["mint"], {"early": None, "reg": None, "rows": []})
            d["rows"].append(r)
            if r["source"] == "early" and not d["early"]:
                d["early"] = r
            if r["source"] in REGULAR and not d["reg"]:
                d["reg"] = r
        out = []
        n_hidden = 0
        labels = mint_labels({r["mint"]: r["symbol"] for r in rows})
        for m, d in by.items():
            if src == "early" and not d["early"]:
                continue
            if src in REGULAR and not any(x["source"] == src for x in d["rows"]):
                continue
            base = d["early"] or d["reg"]
            is_dropped = all(x.get("dropped") for x in d["rows"])
            if is_dropped and not show_dropped:
                n_hidden += 1
                continue
            first = min(x["alert_ts"] for x in d["rows"])
            rr = max((x for x in d["rows"] if x.get("runner_score") is not None), key=lambda x: x["runner_score"], default=None)
            rscore = rr["runner_score"] if rr else None
            if min_runner and (rscore or 0) < min_runner:
                continue
            tok = self.feed.tokens.get(m) or {}
            try:
                pts = json.loads(base.get("pts") or "[]")
            except ValueError:
                pts = []
            if len(pts) > 60:
                step = len(pts) / 60.0
                pts = [pts[int(i * step)] for i in range(60)] + [pts[-1]]
            em = peak_mult(d["early"]["alert_mc"], d["early"]["peak_mc"]) if d["early"] else None
            rm = peak_mult(d["reg"]["alert_mc"], d["reg"]["peak_mc"]) if d["reg"] else None
            vol = tok.get("vol_m5")
            out.append({"mint": m, "symbol": base["symbol"], "label": labels.get(m, base["symbol"]), "img": tok.get("image"),
                        "mc": _f(base["last_mc"]) or _f(base["alert_mc"]), "alert_mc": base["alert_mc"],
                        "early_ts": int(d["early"]["alert_ts"]) if d["early"] else None,
                        "reg_ts": int(d["reg"]["alert_ts"]) if d["reg"] else None, "first_ts": int(first),
                        "early_mult": em, "reg_mult": rm, "best": max(x for x in (em, rm, 0) if x is not None),
                        "reg_src": d["reg"]["source"] if d["reg"] else None,
                        "vol": vol, "vol_label": "5m" if vol is not None else None,
                        "pts": pts, "rug": any(x["status"] == "rug" for x in d["rows"]), "last_mc": base["last_mc"],
                        "rug_risk": rugrisk.badge(tok) if tok else None,
                        "runner_score": rscore, "runner_why": rr.get("runner_why") if rr else None,
                        "runner_tag": bool(rscore is not None and rscore >= rn.TAG_MIN),
                        "tier": "ultra" if any(x.get("tier") == "ultra" for x in d["rows"]) else None,
                        "state": "dropped" if is_dropped else ("recovering" if any(x.get("recovering") for x in d["rows"]) else None),
                        "drop_reason": next((x.get("drop_reason") for x in d["rows"] if x.get("dropped")), None) if is_dropped else None})
        if sort == "runner":
            out.sort(key=lambda x: (-(x["runner_score"] if x["runner_score"] is not None else -1), -x["first_ts"]))
        else:
            out.sort(key=(lambda x: -x["best"]) if sort == "best" else (lambda x: -x["first_ts"]))
        # top strip: today = since local midnight
        lt = time.localtime(now)
        midnight = now - (lt.tm_hour * 3600 + lt.tm_min * 60 + lt.tm_sec)
        today = [r for r in rows if r["alert_ts"] >= midnight and _f(r["alert_mc"])]

        def pct(rs):
            return round(100 * sum((peak_mult(r["alert_mc"], r["peak_mc"]) or 1) >= 2 for r in rs) / len(rs), 1) if rs else None
        top = max(today, key=lambda r: peak_mult(r["alert_mc"], r["peak_mc"]) or 0, default=None)
        strip = {"early_pct": pct([r for r in today if r["source"] == "early"]),
                 "early_n": sum(r["source"] == "early" for r in today),
                 "reg_pct": pct([r for r in today if r["source"] in REGULAR]),
                 "reg_n": sum(r["source"] in REGULAR for r in today),
                 "top_symbol": top["symbol"] if top else None,
                 "top_mult": peak_mult(top["alert_mc"], top["peak_mc"]) if top else None,
                 "top_mint": top["mint"] if top else None}
        return {"rows": out[:100], "strip": strip, "now": int(now), "hidden_dropped": n_hidden}
