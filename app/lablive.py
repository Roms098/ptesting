"""🧪 Lab inside the desk: the box lab (/workspace/desk-lab) ported as a background PAPER-only module.

- Runs the lab's quality / momentum / scalper traders (app/labsim.py, copied from the lab) with their champion and
  challenger param sets, same sim: 1 SOL per variant, 0.1 SOL per entry, 1% fee + 3% slippage per side.
- Reads the desk's own in-memory data (the same lists /api/pulse, /api/discover and /api/alerts/feed serve). No HTTP,
  no wallets, no real trades, and it never reads or writes the agent's settings.
- Own sqlite DB: data/lab.db (LAB_DB to move it), seeded once from app/lab_seed.db (snapshot of the box lab's history).
- On by default; LAB_IN_DESK=0 turns it off.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import shutil
import sqlite3
import time

from . import copyview, labarena, labfeature, labreport, labsim, labwatch
from . import orderflow as _of
from .feeds import public_token
from .pricing import pool_empty

log = logging.getLogger("lablive")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SEED = os.path.join(os.path.dirname(os.path.abspath(__file__)), "lab_seed.db")
POLL_S = float(os.environ.get("LAB_POLL_S", "6"))
ALERT_EVERY_S = 15
# 📊 Orderflow lab trader: footprints for a few coins per lab tick. Live swap tape (PumpPortal) is free; a coin without
# fresh live swaps costs one GeckoTerminal call, made only when the shared GT bucket has spare tokens (Agent first).
OF_PER_STEP = int(os.environ.get("LAB_OF_PER_STEP", "12"))     # coins with live swaps (free, no API call)
OF_GT_PER_STEP = int(os.environ.get("LAB_OF_GT_PER_STEP", "1"))  # coins that need a GeckoTerminal call
OF_TTL_S = 20              # do not rebuild one coin's footprint more often than this
OF_KEEP_S = 180            # calls older than this are dropped
OF_LIVE_MIN_SWAPS = 12     # same "fresh live tape" rule as CoinData.orderflow_fp
OF_LIVE_MAX_AGE_S = 6
OF_GT_SPARE = 4
LABELS = labsim.LABELS


def featuretest_on() -> bool:
    """🧬 Feature of the day pair: on by default (2 bots, light); LAB_FEATURE_TEST=0 turns it off."""
    return os.environ.get("LAB_FEATURE_TEST", "1").strip().lower() not in ("0", "false", "off", "no")


def ofarena_on() -> bool:
    """📊 20-bot Orderflow arena: off unless LAB_OFARENA=1. Its saved bots stay in the lab DB for when it is turned back on."""
    return os.environ.get("LAB_OFARENA", "0").strip().lower() in ("1", "true", "on", "yes")


def enabled() -> bool:
    return os.environ.get("LAB_IN_DESK", "1").strip().lower() not in ("0", "false", "off", "no")


def db_path() -> str:
    if os.environ.get("LAB_DB"):
        return os.environ["LAB_DB"]
    base = os.environ.get("DB_PATH") or os.path.join(ROOT, "data", "paper.db")
    return os.path.join(os.path.dirname(os.path.abspath(base)), "lab.db")


def seed_if_missing(path: str, seed: str = SEED) -> bool:
    """Copy the snapshot export into place only when there is no lab DB yet (never overwrites a running history)."""
    if os.path.exists(path) or not os.path.exists(seed):
        return False
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".seed"
    shutil.copyfile(seed, tmp)
    os.replace(tmp, path)
    return True


def _meta(row) -> dict:
    try:
        return (json.loads(row["state"] or "{}") or {}).get("meta") or {}
    except (ValueError, TypeError, KeyError, IndexError):
        return {}


class LabLive:
    def __init__(self, feed, smart=None, alerts=None, path: str | None = None, heat_since: dict | None = None,
                 on_step=None):
        self.feed, self.smart, self.alerts = feed, smart, alerts
        self.heat_since = heat_since
        self.on_step = on_step
        self.path = path or db_path()
        self.seeded = False
        self.conn = self.store = self.engine = None
        self.arena = None
        self.ofarena = None          # 📊 20-bot Orderflow arena (labarena.OfArena)
        self._report = None          # 📋 the last Lab report
        self.watch = None            # ⏱ signal test, or watch before buying (labwatch); not for #11 and the feature pair
        self.featarena = None        # 🧬 Feature of the day: control + test pair (labfeature.FeatureArena)
        self._alerts: dict[str, dict] = {}
        self._alerts_ts = 0.0
        self._task = None
        self.of_src = None                       # CoinData (orderflow_fp + tape), set by main; None = no orderflow trader data
        self._flow: dict[str, dict] = {}         # 🧭 mint -> orderflow.combined_call + "ts", for ofall only
        self.rug_look = None                     # rugfilter.RugFilter, set by main: ofall buys nothing without it
        self._of: dict[str, dict] = {}           # mint -> {"now": buy|sell|wait, "why", "ts"}
        self.fomo = None                         # app/fomolive.FomoLive, set by main
        self._last_c: dict[str, dict] = {}       # candidates of the last step (picks which coins get a footprint)
        self._score_memo: dict[str, tuple] = {}
        self.status = {"ticks": 0, "last_tick": 0, "candidates": 0, "error": None, "seeded_from_snapshot": self.seeded}

    def open(self):
        """Seed (first run only) and open the lab DB. Called from start(), not at import."""
        if self.conn is not None:
            return
        self.seeded = seed_if_missing(self.path)
        self.conn = sqlite3.connect(self.path, timeout=10, check_same_thread=False)
        self.conn.execute("PRAGMA journal_mode=WAL")
        self.conn.execute("PRAGMA synchronous=NORMAL")   # ~75 saves per step: don't wait for the phone's storage on each one
        self.store = labsim.Store(self.conn)
        self.engine = labsim.Engine(self.store, lookup=self.lookup, seed_arena_challenger=True)
        self.arena = labarena.Arena(self.store, lookup=self.lookup)
        track = copyview.Track()
        self.engine.near = lambda cands, now: self.status.update(near_checked=copyview.near_map(self.engine, self.arena, cands, track, now))
        shared = self.engine.rugs                 # one rug book: a coin that rugged one bot is banned for all of them
        shared.creator_of = self.feed.tokens.get   # dev check: a coin whose dev rugged before is banned before any buy
        shared.attach_db(self.conn)                # the rug card (counters, rows, dev bans) survives restarts
        shared.load([{"mint": m, "exit_ts": t} for m, t in self.arena.rugs.ban.items()])
        self.arena.rugs = shared
        if ofarena_on():        # closed by default: 20 more bots per tick slowed the desk on the phone
            self.ofarena = labarena.OfArena(self.store, lookup=self.lookup)
            shared.load([{"mint": m, "exit_ts": t} for m, t in self.ofarena.rugs.ban.items()])
            self.ofarena.rugs = shared
        if featuretest_on():    # 🧬 2 bots on a frozen copy of bot #11; the test bot adds one Agent feature per day
            try:
                b = self.arena.bots.get(labarena.PINNED_SLOT)
                self.featarena = labfeature.FeatureArena(self.store, dict(b.params) if b else None, lookup=self.lookup)
                self.featarena.attach_rugs(shared)      # reads the shared bans, never adds to them
            except Exception:
                log.exception("feature test start")
                self.featarena = None
        if labwatch.mode():
            self.watch = labwatch.Watch(self.store, gate=labwatch.mode() == "buy")
            for e in (self.engine, self.arena, self.ofarena):
                if e is not None:
                    e.watch = self.watch
        for e in (self.engine, self.arena, self.ofarena, self.featarena):
            if e is not None:
                e.dead_of = lambda m: pool_empty(self.feed.tokens.get(m) or {})
        self.status["seeded_from_snapshot"] = self.seeded
        try:          # 📊 Orderflow x3 = Bot #11's rules + BUY NOW: copy Bot #11's current settings in (once per band)
            b = self.arena.bots.get(labarena.PINNED_SLOT)
            self.engine.seed_of_from_bot11(dict(b.params) if b else None, b.id if b else None)
        except Exception:
            log.exception("orderflow seed from bot #11")

    def set_rug_guard(self, on: bool) -> bool:
        """The Lab card's switch. Turning it on starts watching held coins from now: old samples would sell at once a coin that
        dropped long ago."""
        was = labsim.RUG_GUARD
        self.engine.rugs.set_guard(on)
        if on and not was:
            owners = list(self.engine.v.values()) + list(self.arena.bots.values()) + (list(self.ofarena.bots.values()) if self.ofarena else []) \
                + (list(self.featarena.bots.values()) if self.featarena else [])
            for o in owners:
                for pos in list(o.positions.values()):
                    if "rg" in pos["state"]:
                        pos["state"]["rg"] = []        # replaced, never removed: the Lab thread may be saving this state now
        return labsim.RUG_GUARD

    # ------------------------------------------------------------ candidate feed (same sources as lab/feed.py)
    def _pulse_lists(self) -> dict[str, list[str]]:
        f = self.feed
        lists = {k: [m for m in f.lists.get(k, []) if m in f.tokens] for k in ("new", "stretch", "migrated")}
        if self.smart is not None:
            try:
                lists["smart"] = [x["mint"] for x in self.smart.recent_buys(hours=24) if x["mint"] in f.tokens]
            except Exception:  # noqa: BLE001
                lists["smart"] = []
        from .agent import liquidity_inflow_mints, social_mints, volume_breakout_mints, whale_mints
        from .heaters import rank_heaters
        live = {m: t for m, t in f.tokens.items() if t.get("source") != "sample"}
        lists["whale"] = whale_mints(live)[:60]
        lists["volume"] = volume_breakout_mints(live)[:60]
        lists["liquidity"] = liquidity_inflow_mints(live)[:60]
        lists["social"] = social_mints(live)[:60]
        lists["heaters"] = rank_heaters(live, self.heat_since)[:60]
        return lists

    def _discover(self) -> list[str]:
        f, seen = self.feed, {}                   # a dict keeps the order and is quick to look in
        for lst in ("new", "stretch", "migrated", "trending"):
            for m in f.lists.get(lst, []):
                if m in seen or m not in f.tokens or f.tokens[m].get("source") == "sample":
                    continue
                seen[m] = None
        return list(seen)

    def _alert_rows(self, now: float) -> dict[str, dict]:
        if self.alerts is not None and now - self._alerts_ts >= ALERT_EVERY_S:
            try:
                rows = self.alerts.feed_view("all", "new").get("rows", [])
                self._alerts = {r["mint"]: r for r in rows}
            except Exception:  # noqa: BLE001
                log.exception("lab alerts feed")
            self._alerts_ts = now
        return self._alerts

    def _copy_open_since(self) -> dict[str, float]:
        """Earliest entry_ts per mint held by any active copy variant (for mirror-sell lookups, zero network calls)."""
        if self.engine is None:
            return {}
        since: dict[str, float] = {}
        for v in self.engine.variants("copy"):
            for m, pos in v.positions.items():
                et = float(pos.get("entry_ts") or 0)
                if m not in since or et < since[m]:
                    since[m] = et
        return since

    def _smart_sells_for(self, mint: str, since_ts: float | None) -> list[dict] | None:
        if since_ts is None or self.smart is None or not hasattr(self.smart, "recent_sells"):
            return None
        try:
            return self.smart.recent_sells(mint, since_ts)
        except Exception:  # noqa: BLE001
            return None

    def candidates(self, now: float) -> dict[str, dict]:
        toks: dict[str, dict] = {}
        tags: dict[str, list] = {}
        for lst, items in self._pulse_lists().items():
            for m in items:
                t = self.feed.tokens.get(m)
                if t is None:
                    continue
                if m not in toks:
                    toks[m] = public_token(t)
                tags.setdefault(m, []).append(lst)
        trending = set(self.feed.lists.get("trending") or [])
        for m in self._discover():
            if m not in toks:
                toks[m] = public_token(self.feed.tokens[m])
            tags.setdefault(m, []).append("disc")
            if m in trending and "trending" not in tags[m]:
                tags[m].append("trending")       # 🔥 Discover trending (boosted / profiled / takeover / trending pools)
        crowd = self.fomo.buys(now) if self.fomo is not None else {}
        extra = {m for m in self.fomo.watch(now) if m in self.feed.tokens and m not in toks} if crowd else set()
        for m in extra:                          # 👥 on no desk list: only the FOMO Crowd bot may buy these
            toks[m], tags[m] = public_token(self.feed.tokens[m]), ["fomo"]
        alerts = self._alert_rows(now)
        copy_since = self._copy_open_since()
        out = {}
        for m, t in toks.items():
            t.setdefault("mint", m)
            self._attach_of(t, m, now)
            t["fomo_buys"] = crowd.get(m)
            sells = self._smart_sells_for(m, copy_since.get(m))
            c = labsim.make_candidate(t, now, alerts.get(m), tags.get(m), smart_sells=sells)
            if c:
                if m in extra:
                    c["only"] = "fomocrowd"
                out[m] = c
        return out

    def watching(self) -> set[str]:
        """Coins in the signal test or watched before a buy: the feed refreshes these first."""
        return self.watch.mints(time.time()) if self.watch is not None else set()

    def _watch_step(self, now: float) -> None:
        if self.watch is None:
            return
        try:
            self.watch.step(now, self._last_c)
            self.watch.check(now, self._price_of)
            if hasattr(self.feed, "watch_mints"):
                self.feed.watch_mints = set(self.feed.watch_mints) | self.watch.mints(now)       # now, not at the next 10 s refill
        except Exception as e:  # noqa: BLE001
            self.status["watch_error"] = f"{type(e).__name__}: {e}"[:200]
            log.exception("lab watch step")

    def _price_of(self, mint: str) -> float | None:
        t = self.feed.tokens.get(mint) or {}
        if pool_empty(t):
            return 0.0
        fresh = t.get("price_ts") and time.time() - t["price_ts"] <= 60
        return t.get("price_usd") if fresh and not t.get("suspect") else None

    def crowd_held(self) -> set[str]:
        """Coins the FOMO Crowd bot holds. They may be on no desk list, so their price is kept fresh until it sells."""
        return {m for v in list(self.engine.v.values()) if v.trader == "fomocrowd" for m in list(v.positions)} if self.engine is not None else set()

    def lookup(self, mint):
        t = self.feed.tokens.get(mint)
        if not t:
            return None
        sells = self._smart_sells_for(mint, self._copy_open_since().get(mint))
        pt = public_token(t)
        self._attach_of(pt, mint, time.time())
        return labsim.make_candidate(pt, time.time(), self._alerts.get(mint), smart_sells=sells)

    # ------------------------------------------------------------ 📊 orderflow calls for the Orderflow trader
    def _attach_of(self, t: dict, mint: str, now: float) -> None:
        o = self._of.get(mint)
        if o and now - o["ts"] <= OF_KEEP_S:
            t["of_now"], t["of_why"], t["of_ts"] = o["now"], o["why"], o["ts"]
        o = self._flow.get(mint)
        if o:
            t["of_all"], t["of_all_ts"] = o["action"], o["ts"]

    def _of_wanted(self, now: float) -> list[str]:
        """Coins that need a fresh call, most important first: held by an Orderflow variant (for SELL NOW), then
        coins that pass an Orderflow variant's cheap filters (for BUY NOW), busiest first."""
        if self.engine is None:
            return []
        vs = [v for v in self.engine.v.values() if v.trader in labsim.OF_BANDS]
        held = [m for v in vs for m in v.positions]
        oa = list(self.ofarena.bots.values()) if self.ofarena is not None else []
        held += [m for b in oa for m in b.positions]
        entry = [v for v in vs if v.entries and v.trader not in self.engine.off and v.role in ("champion", "challenger")]
        pre = []
        for m, c in self._last_c.items():
            if m in held or c.get("only") or self.engine.rugs.banned(m, now):
                continue
            if any(labsim.of_prefilter(v.params, c, v.trader)[0] for v in entry) or \
                    any(labsim.ofa_prefilter(b.params, c)[0] for b in oa):
                pre.append(c)
        pre.sort(key=lambda c: (-(c.get("chg_m5") or 0), -(c.get("vol_m5") or 0)))   # like the scalper: strongest 5m move first
        out = []
        for m in list(dict.fromkeys(held)) + [c["mint"] for c in pre]:
            o = self._of.get(m)
            if o is None or now - o["ts"] >= OF_TTL_S:
                out.append(m)
        return out

    async def flow_refresh(self, now: float) -> None:
        """🧭 The 1m+15m+1h call for ofall's coins, held ones first, then the ones not looked at for longest. It has its own GeckoTerminal
        call per step, so the other Orderflow bots lose nothing. A buy call counts only after the desk's rug check ran and passed."""
        b = self.engine.champion("ofall")
        want = [m for m, c in self._last_c.items() if m not in b.positions and "ofall" not in self.engine.off and not c.get("only")
                and labsim.flow_safe(b.params, c)[0] and not self.engine.rugs.banned(m, now)]
        want.sort(key=lambda m: ((self._flow.get(m) or {}).get("ts", 0), -(self._last_c[m].get("vol_m5") or 0)))
        from .agent import default_cfg
        cfg, lim, asked, done = default_cfg("orderflow"), getattr(self.feed, "gt_limit", None), 0, 0
        for m in [*b.positions, *want]:
            if done >= OF_PER_STEP or now - (self._flow.get(m) or {}).get("ts", 0) < OF_TTL_S:
                continue
            tx_h1 = (self._last_c.get(m) or {}).get("tx_h1")
            live = self._live_tape(m, now)
            call = _of.combined_call(self.of_src.tape(m), tx_h1, cfg, now) if live else None
            if not call or not call["full"]:           # nothing new on the tape, or not an hour of it: ask for the last 300 trades
                if asked < OF_GT_PER_STEP and (lim is None or lim.background_ok(OF_GT_SPARE)):
                    asked += 1
                    await self.of_src.trades(m)
                    call = _of.combined_call(self.of_src.tape(m), tx_h1, cfg, now)
                elif not (live and m in b.positions):
                    continue
            if call["action"] == "buy":
                info = await self.rug_look.inspect(m, self.feed.tokens.get(m), max_age=120) if self.rug_look else {}
                bad = self.rug_look.verdict(info, {}) if info.get("rugcheck") else "it could not run"
                if bad:
                    call = {**call, "action": "wait", "why": f"rug check: {bad}"}
            done += 1
            self._flow[m] = {**call, "ts": now}
        self._flow = {m: o for m, o in self._flow.items() if now - o["ts"] <= OF_KEEP_S}
        calls = self._flow.values()
        self.status["of_all"] = {"checked": len(calls), "full_hour": sum(o["full"] for o in calls), "buy": sum(o["action"] == "buy" for o in calls)}

    def _live_tape(self, mint: str, now: float) -> bool:
        try:
            tape = self.of_src.tape(mint)
        except Exception:  # noqa: BLE001
            return False
        recent = [x for x in tape if now - x["ts"] <= 240]
        return len(recent) >= OF_LIVE_MIN_SWAPS and now - recent[-1]["ts"] <= OF_LIVE_MAX_AGE_S

    async def of_refresh(self, now: float | None = None) -> int:
        """Build up to OF_PER_STEP footprints and store the BUY NOW / SELL NOW / WAIT call. Returns how many were built."""
        if self.of_src is None:
            return 0
        now = time.time() if now is None else now
        from .agent import default_cfg
        ocfg = {k: v for k, v in default_cfg("orderflow").items() if k.startswith("of_")}
        lim = getattr(self.feed, "gt_limit", None)
        done = gt_done = 0
        for m in self._of_wanted(now):
            if done >= OF_PER_STEP + OF_GT_PER_STEP:
                break
            if self._live_tape(m, now):
                if done - gt_done >= OF_PER_STEP:
                    continue
            else:                                # needs GeckoTerminal: only with spare tokens, the Agent goes first
                if gt_done >= OF_GT_PER_STEP or (lim is not None and not lim.background_ok(OF_GT_SPARE)):
                    continue
                gt_done += 1
            try:
                tf = _of.tf_for_token(self.feed.tokens.get(m), now)       # 1m / 15m / 1h by coin age
                fp = await self.of_src.orderflow_fp(m, tf, int(ocfg.get("of_bars") or 3))
                call = _of.now_call(fp, ocfg)
            except Exception as e:  # noqa: BLE001
                log.warning("lab orderflow %s: %s", m, e)
                call = None
            done += 1
            self._of[m] = {"now": call["action"] if call else "wait", "ts": time.time(),
                           "why": (_of.TF_LABEL.get(tf, tf) + ": " + call["why"]) if call else "no swap data yet"}
        for m in [m for m, o in self._of.items() if now - o["ts"] > OF_KEEP_S]:
            self._of.pop(m, None)
        self.status["of_calls"] = sum(1 for o in self._of.values() if o["now"] == "buy")
        self.status["of_checked"] = len(self._of)            # coins with a footprint call in the last OF_KEEP_S
        return done

    # ------------------------------------------------------------ loop
    def step(self, now: float | None = None) -> int:
        now = time.time() if now is None else now
        c = self.candidates(now)
        self._last_c = c
        labsim.SOL_USD = getattr(self.feed, "sol_usd", None) or labsim.SOL_USD
        self.engine.tick(now, c)
        c = {m: x for m, x in c.items() if not x.get("only")}
        if self.arena is not None:
            try:
                self.arena.tick(now, c)      # 16-bot scalper arena, same candidates, no extra network calls
            except Exception as e:  # noqa: BLE001
                self.status["arena_error"] = f"{type(e).__name__}: {e}"[:200]
                log.exception("arena step")
        if self.ofarena is not None:
            try:
                self.ofarena.tick(now, c)    # 📊 20-bot Orderflow arena: buys only on the BUY NOW calls of_refresh attached
            except Exception as e:  # noqa: BLE001
                self.status["ofarena_error"] = f"{type(e).__name__}: {e}"[:200]
                log.exception("orderflow arena step")
        if self.featarena is not None:
            try:
                self.featarena.tick(now, c)  # 🧬 Feature of the day pair (2 bots), same candidates
            except Exception as e:  # noqa: BLE001
                self.status["featarena_error"] = f"{type(e).__name__}: {e}"[:200]
                log.exception("feature test step")
        self._watch_step(now)
        self.status.update(ticks=self.status["ticks"] + 1, last_tick=int(now), candidates=len(c), error=None)
        if self.on_step is not None:
            try:
                self.on_step(self)
            except Exception:  # noqa: BLE001
                log.exception("lab on_step hook")
        return len(c)

    async def run(self):
        await asyncio.sleep(10)
        while True:
            try:
                try:
                    await self.of_refresh()          # 📊 footprints for the Orderflow trader (async, before the sync step)
                except Exception:  # noqa: BLE001
                    log.exception("lab orderflow refresh")
                try:
                    if self.of_src is not None:
                        await self.flow_refresh(time.time())
                except Exception:  # noqa: BLE001
                    log.exception("lab orderflow 1m+15m+1h refresh")
                await asyncio.to_thread(self.step)
            except asyncio.CancelledError:
                raise
            except Exception as e:  # noqa: BLE001
                self.status["error"] = f"{type(e).__name__}: {e}"[:200]
                log.exception("lab step")
            await asyncio.sleep(POLL_S)

    def start(self):
        self.open()
        if not self._task:
            self._task = asyncio.create_task(self.run(), name="lablive")

    async def stop(self):
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):  # noqa: BLE001
                pass
            self._task = None

    def _scores(self, trader: str, champ_pid) -> tuple[dict, dict, dict]:
        """A bot's stats for the Lab tab, worked out again only when it has a new trade or another champion."""
        n = self.store.q("SELECT COUNT(*) n, MAX(id) m FROM trades WHERE trader=?", trader)[0]
        key = (n["n"], n["m"], champ_pid)
        hit = self._score_memo.get(trader)
        if hit is None or hit[0] != key:
            tt = self.store.q("SELECT pid, pnl, hold_s, exit_ts, reason FROM trades WHERE trader=?", trader)
            ct = [x for x in tt if x["pid"] == champ_pid]
            reasons: dict[str, int] = {}
            for x in ct:
                reasons[x["reason"]] = reasons.get(x["reason"], 0) + 1
            hit = self._score_memo[trader] = (key, (labsim.stats(ct), labsim.stats(tt), reasons))
        return tuple(dict(x) for x in hit[1])

    # ------------------------------------------------------------ view for the 🧪 Lab tab
    def view(self, recent: int = 12) -> dict:
        now = time.time()
        q = self.store.q
        psets = q("SELECT * FROM param_sets")
        out = []
        for t in labsim.ORDER:
            champ = next((p for p in psets if p["trader"] == t and p["role"] == "champion"), None)
            chal = next((p for p in psets if p["trader"] == t and p["role"] == "challenger"), None)
            st, st_all, reasons = self._scores(t, champ["pid"] if champ else None)
            live_pids = [p["pid"] for p in psets if p["trader"] == t and p["status"] in ("active", "retiring")
                         and p["role"] in ("champion", "challenger")]
            opens = []
            for pid in live_pids:
                role = next(p["role"] for p in psets if p["pid"] == pid)
                for r in q("SELECT * FROM positions WHERE pid=?", pid):
                    tok = self.feed.tokens.get(r["mint"]) or {}
                    px = tok.get("price_usd") if not tok.get("suspect") else None
                    move = (px / r["entry_mark"] - 1) * 100 if px and r["entry_mark"] else None
                    opens.append({"pid": pid, "role": role, "mint": r["mint"], "symbol": r["symbol"], "entry_ts": r["entry_ts"],
                                  "entry_mc": r["entry_mc"], "move_pct": round(move, 1) if move is not None else None,
                                  "age_s": int(now - r["entry_ts"]), "suspect": bool(tok.get("suspect")),
                                  "trigger": _meta(r).get("trigger")})
            closed = q("SELECT pid, role, mint, symbol, entry_ts, exit_ts, entry_mc, exit_mc, pnl, pnl_pct, hold_s, reason "
                       "FROM trades WHERE trader=? ORDER BY exit_ts DESC, id DESC LIMIT ?", t, recent)
            out.append({
                "trader": t, "label": LABELS.get(t, t),
                "champion_pid": champ and champ["pid"], "challenger_pid": chal and chal["pid"],
                "champion_params": json.loads(champ["params"]) if champ else None,
                "challenger_params": json.loads(chal["params"]) if chal else None,
                "champion_balance": champ and round(champ["balance"], 4),
                "stats": st, "stats_all_variants": st_all, "exit_reasons": reasons,
                "open": sorted(opens, key=lambda o: o["entry_ts"]), "recent": closed,
            })
            out[-1].update(removed=t in self.engine.off, low_wr=out[-1]["stats"]["trades"] >= labsim.BAD_STREAK_N
                           and (out[-1]["stats"]["win_rate"] or 0) <= labsim.BAD_STREAK_WR)
        return {"paper_only": True, "enabled": True, "now": now, "status": self.status, "traders": out, "left_out": self.engine.left_out, "watch": self.watch.view(now) if self.watch is not None else None,
                "arena_rug": self._arena_rug_view(psets), "rug_guard": self.engine.rugs.view(now), "db": os.path.basename(self.path)}

    def report(self) -> dict:
        """📋 The Lab report, made at most every labreport.KEEP_S."""
        now = time.time()
        if self._report is None or now - self._report["now"] > labreport.KEEP_S:
            self._report = labreport.build(self.store, self.arena, self.featarena, self.watch, now)
        return self._report

    def sync_source(self, trader: str):
        """Auto-sync sources beyond the 6 lab traders -> (key, lab_trader_kind, params) or None.
        'arena11' = the bot currently in the pinned arena slot (scalper settings); 'arenarug' = the Quality variant seeded from
        arena bot #11 + rug checks while it is a live champion/challenger."""
        if trader == "arena11":
            b = self.arena.bots.get(labarena.PINNED_SLOT) if self.arena else None
            return (b.id, "scalper", dict(b.params)) if b else None
        if trader == "arenarug" and self.store:
            rows = self.store.q("SELECT pid, params FROM param_sets WHERE trader='quality' AND changes LIKE '%\"seed\"%' "
                                "AND role IN ('champion','challenger') AND status IN ('active','retiring') ORDER BY pid DESC LIMIT 1")
            return (rows[0]["pid"], "quality", json.loads(rows[0]["params"])) if rows else None
        return None

    def _arena_rug_view(self, psets) -> dict | None:
        """The Quality-trader variant seeded from arena bot #11 + rug checks (see labsim.Engine._seed_arena_challenger)."""
        seeded = [p for p in psets if p["trader"] == "quality" and '"seed"' in (p.get("changes") or "")]
        if not seeded:
            return None
        p = max(seeded, key=lambda x: x["pid"])
        champ = next((x for x in psets if x["trader"] == "quality" and x["role"] == "champion"), None)
        tr = self.store.q("SELECT pnl, hold_s, exit_ts, reason FROM trades WHERE pid=?", p["pid"])
        now = time.time()
        opens = []
        for r in self.store.q("SELECT * FROM positions WHERE pid=?", p["pid"]):
            tok = self.feed.tokens.get(r["mint"]) or {}
            px = tok.get("price_usd") if not tok.get("suspect") else None
            mv = (px / r["entry_mark"] - 1) * 100 if px and r["entry_mark"] else None
            opens.append({"mint": r["mint"], "symbol": r["symbol"], "entry_mc": r["entry_mc"],
                          "move_pct": round(mv, 1) if mv is not None else None, "age_s": int(now - r["entry_ts"])})
        recent = self.store.q("SELECT mint, symbol, exit_ts, pnl, pnl_pct, hold_s, reason FROM trades WHERE pid=? "
                              "ORDER BY exit_ts DESC, id DESC LIMIT 8", p["pid"])
        return {"pid": p["pid"], "role": p["role"], "status": p["status"], "note": p.get("note"),
                "open": sorted(opens, key=lambda o: -o["age_s"]), "recent": recent,
                "champion_pid": champ and champ["pid"], "balance": round(p["balance"], 4),
                "params": json.loads(p["params"]), "stats": labsim.stats(tr), "created_ts": p["created_ts"]}
