"""Agent chat: persona messages from real desk events, plus rule-based Q&A. No invented numbers.

Optional XAI_API_KEY for free-form answers. The key is never logged.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import random
import re
import time

import httpx

from .gemini import UNTRUSTED, gate as gemini_gate, has_key as gemini_has_key
from .banter import pick as pick_banter
from .agent import whale_mints, volume_breakout_mints, liquidity_inflow_mints
from . import deskroom
from .deskroom import signal_kinds, noteworthy, signal_thread, agent_thread
from . import brackets as orders
from .store import TradeError
from . import chartread, copycat, devscore, pools, rugrisk, screen, walletcheck
from .feeds import GT_SPARE_TOKENS
from .orderflow import tf_for_token

log = logging.getLogger("chat")
TICK_S = 8
KEEP = 200
GLOBAL = 0  # user_id for feed-wide messages
AUTO_TAPE_S = 8        # an automatic post waits at most this long for Flow's swaps
SIGNAL_GAP_S = 12      # at most one signal thread per this many seconds
SIGNAL_REPEAT_S = 1800  # same token + same signals is not repeated within this window
RECENT_LOG_S = 600     # agent log lines older than this are not announced (e.g. after a restart)
FALLBACK = "Ask about your balance, positions, the agent, scan sources, whale/volume, risk, the feed, or “what is $TICKER”."

# name, role, tint (css class)
PERSONAS = {
    "flow": {"name": "Flow", "role": "Orderflow", "tint": "cyan", "icon": "chart"},
    "flux": {"name": "Flux", "role": "Volume", "tint": "teal", "icon": "chart"},
    "mira": {"name": "Mira", "role": "Risk", "tint": "purple", "icon": "shield"},
    "bolt": {"name": "Bolt", "role": "Sniper", "tint": "gold", "icon": "bolt"},
    "vega": {"name": "Vega", "role": "Analyst", "tint": "teal", "icon": "chart"},
    "iris": {"name": "Iris", "role": "Charts", "tint": "purple", "icon": "chart"},
    "echo": {"name": "Echo", "role": "Research", "tint": "teal", "icon": "search"},
    "atlas": {"name": "Atlas", "role": "Networks", "tint": "gold", "icon": "globe"},
    "ori": {"name": "Ori", "role": "Strategy", "tint": "purple", "icon": "shield"},
    "gemini": {"name": "Gemini", "role": "Advisor", "tint": "purple", "icon": "search"},
    "grok": {"name": "Grok Core", "role": "Core Trader", "tint": "cyan", "icon": "grok"},
    "you": {"name": "You", "role": "", "tint": "you"},
}


# Questions that go to the Gemini filter advisor even without pressing the Gemini button.
FILTER_RE = re.compile(r"\b(filters?|recommend\w*|suggest\w*|market ?cap|mc range|volume range|liquidity range|settings?)\b", re.I)
# "should we buy $X" / "is $X safe" / "debate $X": the desk debates that coin on the rug filter data (chat only, no trade).
# "flow $X" / "orderflow $X" / "footprint $X": Flow reads that coin's footprint of real swaps.
FLOW_RE = re.compile(r"\b(?:flow|orderflow|footprint)\s+(?P<cash>\$?)(?P<sym>[A-Za-z0-9]{2,44})", re.I)
DEBATE_RES = (re.compile(r"\b(?:(?:should|can) (?:we|i) buy|debate|buy or (?:not|skip)|safe to buy)\s+(?P<cash>\$?)(?P<sym>[A-Za-z0-9]{2,44})", re.I),
              re.compile(r"\bis\s+(?P<cash>\$?)(?P<sym>[A-Za-z0-9]{2,44})\s+safe", re.I))
# "is $X the real one" / "real $X" / "is $X a copy": Echo finds the real coin among same-name copies. "chart $X": Iris names the pattern.
REAL_RES = (re.compile(r"\bis\s+(?P<cash>\$?)(?P<sym>[A-Za-z0-9]{2,44})\s+(?:the |a )?(?:real|legit|fake|copy|copycat)\b", re.I),
            re.compile(r"\b(?:real|which)\s+(?P<cash>\$)(?P<sym>[A-Za-z0-9]{2,44})", re.I))
CHART_RE = re.compile(r"\b(?:chart|pattern)\s+(?:of |for )?(?P<cash>\$?)(?P<sym>[A-Za-z0-9]{2,44})", re.I)
# GMGN's "Just say to your Agent" lines for Dev Score, with a coin name, a coin address or the dev's own wallet
DEV_RES = (re.compile(r"\b(?:score the dev (?:behind|of)|dev (?:score|reputation)(?: of| for)?|score dev)\s+(?P<cash>\$?)(?P<sym>[A-Za-z0-9]{2,44})", re.I),
           re.compile(r"\bhas\s+(?:the dev (?:behind|of)\s+)?(?P<cash>\$?)(?P<sym>[A-Za-z0-9]{2,44})\s+(?:on sol\s+)?dumped\b", re.I))
CLUSTER_RE = re.compile(r"\bcluster[- ]?buy|\bsmart money buy signal", re.I)
MIGRATED_RE = re.compile(r"\b(?:show|list|which|what)\b.*\bmigrated\b|\bjust migrated\b", re.I)
ORDERS_RE = re.compile(r"\b(?:my|open|show|query)\b.*\borders\b", re.I)
CANCEL_RE = re.compile(r"^\s*cancel\s+(?:my\s+)?(?:all\s+)?(?:strategy\s+)?orders?\b(?:\s+(?:for|on|of))?(?:\s+\$?(?P<sym>[A-Za-z0-9]{2,44}))?", re.I)
DD_RES = (re.compile(r"^\s*score\s+(?!the\b|dev\b|a\b|my\b)\$?(?P<sym>[A-Za-z0-9]{2,44})\b", re.I),
          re.compile(r"\bdue[- ]?diligence\s+(?:score\s+)?(?:on|for|of)\s+\$?(?P<sym>[A-Za-z0-9]{2,44})\b", re.I))
SCREEN_RE = re.compile(r"\b(?:screen|filter|scan)\b.*\bmigrated\b", re.I)
EXIT_RE = re.compile(r"\bsmart (?:money|wallets?)\b.*\b(?:sell|sells|selling|sold|exit|exits|exiting|dump|dumping)\b", re.I)
WATCH_RE = re.compile(r"\b(?:scan|show|check|query)\b.*\bwatch ?list\b", re.I)
WATCH_WIN = {"5m": "m5", "1h": "h1", "6h": "h6", "24h": "h24"}      # DexScreener has no 1-minute change
POOL_RE = re.compile(r"\b(?:liquidity pool|liquidity|pool)\s+(?:for|of)\s+(?P<cash>\$?)(?P<sym>[A-Za-z0-9]{2,44})", re.I)
# GMGN's "Just say to your Agent" lines for Wallet Analysis: a wallet address, or the name of a tracked wallet
WALLET_RES = (re.compile(r"\b(?:whether|is|if)\s+(?P<w>[A-Za-z0-9_]{2,44})\s+(?:on sol\s+)?(?:is\s+)?worth\s+(?:copy|follow)", re.I),
              re.compile(r"\bcan i copy\s+(?P<w>[A-Za-z0-9_]{2,44})", re.I),
              re.compile(r"\bis\s+(?P<w>[A-Za-z0-9_]{2,44})\s+(?:on sol\s+)?still working\b", re.I),
              re.compile(r"\b(?:check|analy[sz]e)\s+wallet\s+(?P<w>[A-Za-z0-9_]{2,44})", re.I))
NOT_A_COIN = {"it", "this", "that", "he", "she", "the", "agent", "bot", "health"}
CHART_KEEP_S = 120     # a read chart is used again for this long
# What Gemini may suggest, with hard limits. Anything else it returns is dropped.
PULSE_KEYS = {"min_vol": (0, 1e9), "min_mc": (0, 1e12), "max_mc": (0, 1e12), "min_fees": (0, 1000)}
AGENT_KEYS = {"mc_min": (0, 1e12), "mc_max": (0, 1e12), "liq_min": (0, 1e12), "min_holders": (0, 1e9),
              "min_vol_m5": (0, 1e12), "min_buy_ratio": (0, 100), "chg_m5_min": (-100, 1e6), "chg_m5_max": (-100, 1e6),
              "max_top10": (0, 100), "min_age_s": (0, 1e7), "max_age_min": (0, 10080)}
PULSE_COLS = ("new", "stretch", "migrated")


def _pctl(vals: list, p: float):
    return vals[min(len(vals) - 1, int(p * (len(vals) - 1) + 0.5))]


def _usd(n):
    if n is None:
        return None
    n = float(n)
    return f"${n / 1e6:.2f}M" if n >= 1e6 else f"${n / 1e3:.1f}K" if n >= 1e3 else f"${n:,.0f}"


def _tok(feed, mint):
    t = feed.tokens.get(mint) or {}
    if t.get("source") == "sample":
        return None
    return t


class DeskChat:
    def __init__(self, store, feed, engine):
        self.store, self.feed, self.engine = store, feed, engine
        self._task = None
        self._next_banter: dict[int, float] = {}
        self._last_banter: dict[int, int] = {}
        self._last_sig = 0.0
        self._hold_said: dict[tuple, tuple] = {}     # (uid, mint) -> (result, ts) of the last posted vote on a held coin
        self._last_skip_post: dict[int, float] = {}
        self._last_review: dict[int, tuple] = {}
        self._topic: str | None = None
        self.coin = None       # CoinData, set by main: candles for Iris
        self.finder = copycat.Finder(feed)
        self._charts: dict[str, tuple] = {}
        self.brackets = None  # set by main: paper buys with take profit and stop loss
        self.leaders = None    # set by main: reads a wallet's own transactions (Dev Score)
        self.grok = None   # GrokCore, set by main: owner commands (stop/pause/resume grok, grok status, grok x <coin>, ...)
        with store.lock:
            store.db.executescript("""
            CREATE TABLE IF NOT EXISTS chat_msg(
              id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, ts REAL,
              who TEXT, text TEXT, mint TEXT, symbol TEXT, data TEXT);
            CREATE TABLE IF NOT EXISTS chat_posted(k TEXT PRIMARY KEY);
            CREATE TABLE IF NOT EXISTS chat_cfg(
              user_id INTEGER PRIMARY KEY, banter INTEGER NOT NULL DEFAULT 1);
            """)
            if "data" not in [r[1] for r in store.db.execute("PRAGMA table_info(chat_msg)").fetchall()]:
                store.db.execute("ALTER TABLE chat_msg ADD COLUMN data TEXT")  # older databases
            store.db.commit()

    def _posted(self, k: str) -> bool:
        with self.store.lock:
            if self.store.db.execute("SELECT 1 FROM chat_posted WHERE k=?", (k,)).fetchone():
                return True
            self.store.db.execute("INSERT INTO chat_posted(k) VALUES(?)", (k,))
            self.store.db.commit()
            return False

    def post(self, uid: int, who: str, text: str, mint: str | None = None, symbol: str | None = None, ts: float | None = None, data: dict | None = None) -> dict:
        ts = time.time() if ts is None else ts
        blob = json.dumps(data) if data else None
        with self.store.lock:
            cur = self.store.db.execute(
                "INSERT INTO chat_msg(user_id, ts, who, text, mint, symbol, data) VALUES(?,?,?,?,?,?,?)",
                (uid, ts, who, text[:1200], mint, symbol, blob))
            self.store.db.execute(
                "DELETE FROM chat_msg WHERE user_id=? AND id NOT IN "
                "(SELECT id FROM chat_msg WHERE user_id=? ORDER BY id DESC LIMIT ?)",
                (uid, uid, KEEP))
            self.store.db.commit()
            mid = cur.lastrowid
        return {"id": mid, "user_id": uid, "ts": ts, "who": who, "text": text[:1200], "mint": mint, "symbol": symbol, "data": data}

    def messages(self, uid: int) -> list[dict]:
        with self.store.lock:
            rows = self.store.db.execute(
                "SELECT id, user_id, ts, who, text, mint, symbol, data FROM chat_msg "
                "WHERE user_id IN (?, ?) ORDER BY id DESC LIMIT ?", (GLOBAL, uid, KEEP)
            ).fetchall()
        out = [dict(r) for r in rows]
        for m in out:
            try:
                m["data"] = json.loads(m["data"]) if m.get("data") else None
            except ValueError:
                m["data"] = None
        out.reverse()
        return out

    # ---------------------------------------------------------------- events
    def _pair_lines(self, t: dict, where: str) -> list[tuple[str, str]]:
        """Short back-and-forth using only fields we actually have."""
        sym = t.get("symbol") or "?"
        mc = _usd(t.get("mc_usd")) if t.get("mc_usd") else None
        liq = _usd(t.get("liq_usd")) if t.get("liq_usd") else None
        vol = _usd(t.get("vol_usd")) if (t.get("vol_usd") or 0) > 0 else None
        lines = []
        if where == "migrated":
            head = f"${sym} moved to Migrated in the feed"
            if mc:
                head += f" at {mc}"
            lines.append(("bolt", head + "."))
        else:
            head = f"${sym} is on the {where} list"
            if mc:
                head += f" at {mc}"
            lines.append(("bolt", head + "."))
        if vol:
            lines.append(("flux", f"${sym} volume {vol}."))
        risk = []
        if liq:
            risk.append(f"liq {liq}")
        if t.get("top10") is not None:
            risk.append(f"top 10 {t['top10']:.0f}%")
        if t.get("dev_pct") is not None:
            risk.append(f"dev {t['dev_pct']:.0f}%")
        if risk:
            lines.append(("mira", f"${sym}: " + " · ".join(risk) + "."))
        bits = []
        if t.get("price_usd") is not None:
            p = t["price_usd"]
            bits.append(f"price ${p:.6f}" if p < 0.01 else f"price ${p:,.4f}")
        if t.get("chg_m5") is not None:
            bits.append(f"5m {t['chg_m5']:+.1f}%")
        if bits:
            lines.append(("iris", f"${sym} " + " · ".join(bits) + "."))
        return lines[:2]  # keep the thread short

    def _announce(self, uid: int, mint: str, t: dict, where: str):
        for who, text in self._pair_lines(t, where):
            self.post(uid, who, text, mint, t.get("symbol"))

    async def _tick_feed(self):
        """Only real signals get a thread (whale buy, volume spike, liquidity inflow, smart wallets, or fresh + socials).
        A plain new listing is not announced."""
        now = time.time()
        if now - self._last_sig < SIGNAL_GAP_S:
            return
        toks = {m: t for m, t in self.feed.tokens.items() if t.get("source") != "sample"}
        sets = {"whale": set(whale_mints(toks, now)), "volume": set(volume_breakout_mints(toks)),
                "liquidity": set(liquidity_inflow_mints(toks, now))}
        found = []
        for m, t in toks.items():
            kinds = signal_kinds(m, t, sets, now)
            if noteworthy(kinds):
                found.append((len([k for k in kinds if k not in ("new", "social")]), m, t, kinds))
        found.sort(key=lambda x: -x[0])
        for _, m, t, kinds in found:
            if self._posted(f"sig:{m}:{'+'.join(sorted(kinds))}:{int(now // SIGNAL_REPEAT_S)}"):
                continue
            self._last_sig = now
            flow = await self._auto_tape(t)
            now = time.time()
            lines = signal_thread(t, kinds, now, flow=flow, trending=self._trending(m),
                                  chart=await self._chart(t), copy=await self._copy(t))
            for who, text in lines:
                self.post(GLOBAL, who, text, m, t.get("symbol"))
            for uid in (self.engine.running_uids() if hasattr(self.engine, "running_uids") else []):
                self._vote(uid, m, t, lines)
            return

    def _vote(self, uid: int, mint: str, t: dict, lines: list, asked: bool = False) -> list[dict]:
        """Hands the desk's BUY / SKIP to the Agent (chat_watch) and says so in the chat when it starts watching the coin."""
        if not mint or not hasattr(self.engine, "chat_vote"):
            return []
        buy = deskroom.says_buy(lines)
        half = deskroom.says_half(lines)
        if not self.engine.chat_vote(uid, mint, buy, half):
            cfg, running = self.engine.cfg(uid)
            state, why = self.engine.chat_filters(uid, mint, cfg) if buy and asked and running and cfg.get("chat_watch") and not cfg.get("mirror_only") else ("ok", "")
            return [] if state != "fail" else [self.post(uid, "ori", f"The chat likes ${t.get('symbol') or '?'}, but your preset's filters say no: {why}. "
                                                         "Your Agent leaves it.", mint, t.get("symbol"))]
        return [self.post(uid, "flow", f"Your Agent now watches ${t.get('symbol') or '?'} for up to 2 h{' at half size, because it is risky' if half else ''}. It buys only if order flow says BUY NOW and the "
                          "rug checks pass, and your preset's filters still agree. Switch: Agent, Strategy, Watch coins chat says BUY.", mint, t.get("symbol"))]

    def _trending(self, mint: str | None) -> bool:
        return mint in ((getattr(self.feed, "lists", None) or {}).get("trending") or [])

    async def _tick_positions(self) -> None:
        """💼 The desk votes on one held coin per tick: every few minutes, again after a first EXIT, or at once when the live swaps turn
        to SELL. The engine keeps the result and the Agent acts on it in its own tick. Posted when the result changes."""
        if not hasattr(self.engine, "chat_held"):
            return
        for uid in self.engine._tick_uids():
            for h in self.engine.chat_held(uid):
                t, m, flow = h["t"], h["mint"], None
                if not h["due"]:
                    flow = await self._auto_tape(t, live_only=True) if h["soon"] else None
                    if not flow or ": SELL." not in flow[0]:
                        continue
                flow = flow or await self._auto_tape(t)
                tr = getattr(self.engine, "smart_tracker", None)
                sells = len({x["wallet"] for x in tr.recent_sells(m, h["pos"]["opened_at"])}) if tr else 0
                lines, result = deskroom.hold_thread(t, h["pos"], time.time(), flow=flow, trending=self._trending(m), smart_sells=sells,
                                                     add_block=self.engine.chat_add_block(uid, m), exits=h["exits"], chart=await self._chart(t), group=h.get("group", 0))
                if not self.engine.chat_hold_vote(uid, m, result):
                    return                                   # sold while the swaps were read
                last = self._hold_said.get((uid, m))
                if result != "hold" or not last or last[0] != "hold" or time.time() - last[1] >= SIGNAL_REPEAT_S:
                    self._hold_said[(uid, m)] = (result, time.time())
                    for who, text in lines:
                        self.post(uid, who, text, m, t.get("symbol"))
                return

    def _tick_users(self):
        with self.store.lock:
            uids = [r[0] for r in self.store.db.execute("SELECT id FROM users")]
        for uid in uids:
            now = time.time()
            for l in reversed(self.engine.logs(uid, 20)):
                is_rug_skip = l["kind"] == "skip" and "rug filter" in (l["msg"] or "")
                if l["kind"] not in ("enter", "tp1", "tp2", "sl", "trail", "timeout", "rug", "chat_exit", "chat_add") and not is_rug_skip:
                    continue
                k = f"alog:{uid}:{l['ts']}:{l['kind']}:{l['msg'][:40]}"
                if self._posted(k) or now - l["ts"] > RECENT_LOG_S:
                    continue
                if is_rug_skip:  # one short line from Risk, rate limited
                    if now - self._last_skip_post.get(uid, 0) >= 90:
                        self._last_skip_post[uid] = now
                        self.post(uid, "mira", l["msg"], None, None)
                    continue
                cfg = self.engine.cfg(uid)[0]
                stats = self.engine.view(uid)["stats"] if hasattr(self.engine, "view") else {}
                streak = self.engine.loss_streak(uid) if hasattr(self.engine, "loss_streak") else 0
                for who, text in agent_thread(l["kind"], l["msg"], cfg, stats, streak):
                    self.post(uid, who, text, None, None)
            with self.store.lock:
                trades = self.store.db.execute(
                    "SELECT id, side, mint, symbol, sol, signature FROM real_trades WHERE user_id=? ORDER BY id DESC LIMIT 10",
                    (uid,),
                ).fetchall() if self.store.db.execute(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name='real_trades'"
                ).fetchone() else []
            for r in trades:
                if self._posted(f"real:{r['id']}"):
                    continue
                sol = f" for {r['sol']:g} SOL" if r["sol"] else ""
                self.post(uid, "vega", f"REAL {r['side']} ${r['symbol'] or '?'}{sol} sent.", r["mint"], r["symbol"])

    async def tick(self):
        try:
            await self._tick_feed()
            await self._tick_positions()
            self._tick_users()
            self._tick_banter()
        except Exception:  # noqa: BLE001
            log.exception("chat tick failed")

    async def run(self):
        while True:
            await self.tick()
            await asyncio.sleep(TICK_S)

    def start(self):
        if not self._task:
            self._task = asyncio.create_task(self.run(), name="chat")

    async def stop(self):
        if self._task:
            self._task.cancel()
            self._task = None


    def banter_on(self, uid: int) -> bool:
        with self.store.lock:
            r = self.store.db.execute("SELECT banter FROM chat_cfg WHERE user_id=?", (uid,)).fetchone()
        return True if not r else bool(r["banter"])

    def set_banter(self, uid: int, on: bool) -> bool:
        with self.store.lock:
            self.store.db.execute(
                "INSERT INTO chat_cfg(user_id, banter) VALUES(?,?) "
                "ON CONFLICT(user_id) DO UPDATE SET banter=excluded.banter",
                (uid, int(on)))
            self.store.db.commit()
        return bool(on)

    def desk_facts(self, uid: int) -> dict:
        """Only real desk values. Missing optional facts are omitted (not invented)."""
        u = self.store.user(uid)
        cfg, running = self.engine.cfg(uid)
        pos = self.store.positions(uid)
        names = {"calm": "Calm", "balanced": "Balanced", "aggressive": "Aggressive", "alert": "Alert"}
        facts = {
            "n_open": len(pos),
            "max_open": int(cfg.get("max_open") or 0),
            "balance": f"{u['balance_sol']:.4f} SOL",
            "preset": names.get(cfg.get("preset"), cfg.get("preset")),
            "agent_state": "running" if running else "stopped",
            "rug_filter": "on" if cfg.get("rug_filter", True) else "off",
        }
        ai = self.engine.gemini.status(bool(cfg.get("ai_gate")))
        facts["ai_label"] = {"active": "active", "quota": "quota reached (rules only)",
                             "nokey": "off (no key)", "off": "off"}.get(ai.get("status"), "off")
        stats = self.engine.view(uid)["stats"]
        if stats.get("win_rate") is not None:
            facts["win_rate"] = f"{stats['win_rate']}%"
        facts["day_pnl"] = f"{self.engine.day_pnl(uid):+.4f} SOL"
        with self.store.lock:
            last = self.store.db.execute(
                "SELECT symbol, reason, pnl_sol FROM trades WHERE user_id=? AND side='sell' "
                "ORDER BY ts DESC LIMIT 1", (uid,)
            ).fetchone()
        if last and last["symbol"]:
            facts["last_exit_sym"] = last["symbol"]
            if last["pnl_sol"] is not None:
                facts["last_pnl"] = f"{last['pnl_sol']:+.4f} SOL"
            if last["reason"]:
                facts["last_exit_reason"] = last["reason"]
        for l in self.engine.logs(uid, 30):
            if l["kind"] == "skip" and "rug filter" in (l["msg"] or ""):
                facts["rug_skip"] = l["msg"]
                break
        return facts

    def post_banter(self, uid: int, now: float | None = None, rng=None) -> list[dict]:
        if not self.banter_on(uid):
            return []
        facts = self.desk_facts(uid)
        idx, lines = pick_banter(facts, rng=rng, avoid=self._last_banter.get(uid))
        if not lines:
            return []
        self._last_banter[uid] = idx
        now = time.time() if now is None else now
        posted = []
        for i, (who, text) in enumerate(lines):
            posted.append(self.post(uid, who, text, ts=now - (len(lines) - 1 - i) * 2.5))
        return posted

    def post_review(self, uid: int, now: float | None = None) -> list[dict]:
        """Periodic desk review from real scan counts and per-source results. Silent when there is nothing notable."""
        if not self.banter_on(uid):
            return []
        eng = self.engine
        cfg, running = eng.cfg(uid)
        if not running:
            return []
        counts = getattr(eng, "_src_counts", {}).get(uid, {})
        sources = cfg.get("sources", [])
        if (cfg.get("mirror_arena") or cfg.get("mirror_lab")) and not cfg.get("guide_on"):
            counts, sources = {}, []             # only copying: its own sources are not scanned, so they are not "silent"
        last_skip = next((l["msg"] for l in eng.logs(uid, 30) if l["kind"] == "skip"), None)
        facts = {"running": running, "sources": sources, "counts": counts,
                 "stats": eng.src_stats(uid, sources) if hasattr(eng, "src_stats") else [],
                 "day_pnl": eng.day_pnl(uid) if hasattr(eng, "day_pnl") else 0,
                 "day_limit": (cfg.get("budget_sol") or 0) * (cfg.get("day_loss_pct") or 0) / 100,
                 "n_pass": sum(c.get("pass", 0) for c in counts.values()),
                 "open": len([p for p in self.store.positions(uid) if p["source"] == "agent"]),
                 "last_skip": last_skip}
        lines = deskroom.review(facts)
        if not lines:
            return []
        now = time.time() if now is None else now
        key = "|".join(t for _, t in lines)
        prev = self._last_review.get(uid)
        if prev and prev[0] == key and now - prev[1] < SIGNAL_REPEAT_S:
            return []
        self._last_review[uid] = (key, now)
        return [self.post(uid, who, text, ts=now - (len(lines) - 1 - i) * 2.5) for i, (who, text) in enumerate(lines)]

    def _tick_banter(self):
        now = time.time()
        with self.store.lock:
            uids = [r[0] for r in self.store.db.execute("SELECT id FROM users")]
        for uid in uids:
            if not self.banter_on(uid):
                continue
            nxt = self._next_banter.get(uid)
            if nxt is None:
                self._next_banter[uid] = now + random.uniform(120, 240)
                continue
            if now < nxt:
                continue
            self._next_banter[uid] = now + random.uniform(240, 420)
            self.post_review(uid, now=now)

    # ---------------------------------------------------------------- Q&A
    async def _tape(self, t: dict, now: float, uid: int = 0) -> tuple[str, bool]:
        """Flow's read of a coin from the engine's footprint source (live swap tape + pool trades)."""
        fp = None
        try:
            cfg = {k: v for k, v in self.engine.cfg(uid)[0].items() if k.startswith("of_")}
            fp = await self.engine._of_footprint(t.get("mint"), {**cfg, "of_tf": "auto"})
        except Exception:  # noqa: BLE001
            log.warning("flow footprint failed")
        return deskroom.flow_read(fp, t.get("symbol") or "?", now)

    async def _auto_tape(self, t: dict, live_only: bool = False) -> tuple[str, bool] | None:
        """Flow's vote for an automatic post, or None (no vote) when the swaps could not be read. Takes a GeckoTerminal call only
        when the shared budget has some to spare: the Agent's sell checks and the charts come first."""
        src, m = getattr(self.engine, "orderflow_fp", None), t.get("mint")
        if not src or not m:
            return None
        lim = getattr(self.feed, "gt_limit", None)
        kw = {"net": False} if live_only else {} if lim is None or lim.background_ok(GT_SPARE_TOKENS) else {"net": False}
        try:
            fp = await asyncio.wait_for(src(m, tf_for_token(t), 3, **kw), AUTO_TAPE_S)
        except Exception as e:  # noqa: BLE001  (includes the timeout)
            log.warning("auto flow: %s", type(e).__name__)
            return None
        return deskroom.flow_read(fp, t.get("symbol") or "?") if fp else None

    async def _chart(self, t: dict, asked: bool = False) -> dict | None:
        """The coin's candle pattern, or None (not enough candles, or no free request to spare when nobody asked)."""
        m, now = t.get("mint"), time.time()
        if self.coin is None or not m:
            return None
        hit = self._charts.get(m)
        if hit and now - hit[0] < CHART_KEEP_S:
            return hit[1]
        lim = getattr(self.feed, "gt_limit", None)
        if not asked and lim is not None and not lim.background_ok(GT_SPARE_TOKENS):
            return None
        try:
            out = chartread.read((await asyncio.wait_for(self.coin.candles(m, tf_for_token(t)), AUTO_TAPE_S)).get("candles"))
        except Exception as e:  # noqa: BLE001  (includes the timeout)
            log.warning("chart read: %s", type(e).__name__)
            return None
        if len(self._charts) > 300:
            self._charts.clear()
        self._charts[m] = (now, out)
        return out

    async def _copy(self, t: dict) -> dict | None:
        """Is this coin a copy of a bigger one with the same name? None when the search did not answer."""
        rows = await self.finder.rows(t.get("symbol") or "")
        return None if rows is None else copycat.check(t, rows)

    async def _find_any(self, sym: str) -> dict | None:
        """The coin on the desk feed, else the real one from the search (only when it is clear which one that is)."""
        t = self._find(sym)
        if t is not None or not hasattr(self.feed, "quote"):
            return t
        rows = await self.finder.rows(sym)
        pick = copycat.resolve(sym, rows)["pick"] if rows else None
        q = await self.feed.quote(pick["mint"]) if pick else None
        return {**q, "mint": pick["mint"], "symbol": q.get("symbol") or pick["symbol"], "name": q.get("name") or pick["name"]} if q else None

    async def _real(self, uid: int, text: str) -> list[dict] | None:
        """Echo: which coin with this name is the real one? Shows its card; never buys."""
        m = next((r.search(text) for r in REAL_RES if r.search(text)), None)
        if not m or m.group("sym").lower() in NOT_A_COIN:
            return None
        sym = m.group("sym")
        rows = await self.finder.rows(sym)
        if rows is None:
            return [self.post(uid, "echo", f"The coin search did not answer, so I can't tell if ${sym.upper()} is real. Try again in 2 minutes.")]
        known = {r["mint"] for r in rows}
        rows = rows + [copycat.from_token(t) for t in self.feed.tokens.values() if t.get("source") != "sample" and t.get("mint") and t["mint"] not in known
                       and copycat.norm(sym) in (copycat.norm(t.get("symbol")), copycat.norm(t.get("name")))]
        res = copycat.resolve(sym, rows)

        def card(r):
            age = (time.time() - r["created_ms"] / 1000) / 86400 if r["created_ms"] else None
            return (f"{r['mint'][:4]}…{r['mint'][-4:]}: MC {_usd(r['mc']) or '?'}, liquidity {_usd(r['liq']) or '?'}, 24h volume {_usd(r['vol']) or '?'}, "
                    f"age {'?' if age is None else f'{age:.0f}d' if age >= 2 else f'{age * 24:.0f}h'}")
        if not res["rows"]:
            return [self.post(uid, "echo", f"I found no Solana coin named ${sym.upper()}.")]
        p = res["pick"]
        if p is None:
            top = " | ".join(card(r) for r in res["rows"][:3])
            return [self.post(uid, "echo", f"{len(res['rows'])} coins are named ${sym.upper()} and none is clearly the real one, so I won't guess. Biggest: {top}")]
        n = len(res["rows"]) - 1
        return [self.post(uid, "echo", f"The real ${p['symbol']} is most likely {card(p)}. It is {res['why']}" + (f"; {n} other coin(s) use this name." if n else ".")
                          + f" Not a safety check: ask \"should I buy ${p['symbol']}\".", p["mint"], p["symbol"])]

    @staticmethod
    def _safe_word(t: dict) -> str:
        """The desk's cached safety in a few words. Unchecked is never "looks safe"."""
        rr = rugrisk.assess_tok(t, time.time()) if t else {}
        miss = [u for u in rr.get("not_checked") or [] if u in ("RugCheck / authorities", "holders", "all")]
        return "safety not checked" if not t or (miss and rr.get("level") == "ok") else {"ok": "looks safe", "risky": "RISKY", "rug": "RUG"}.get(rr.get("level"), "safety not checked")

    async def _ask_order(self, uid: int, text: str) -> list[dict] | None:
        """Ori: 🦺 paper buy with levels, the open orders, and cancel."""
        br = self.brackets
        if br is None:
            return None
        def name(b):
            return f"${(b['symbol'] or b['mint'][:4]).lstrip('$')}"
        c = CANCEL_RE.match(text)
        if c or ORDERS_RE.search(text):
            open_ = [b for b in br.list(uid) if self.store.position(uid, b["mint"])]
            if not c:
                return [self.post(uid, "ori", "Paper orders: " + ". ".join(f"{name(b)}: {orders.level_text(b['levels'])}" for b in open_) + "." if open_
                                  else "No paper order is waiting. Your Agent's trades have their own take profit and stop loss.")]
            q = (c["sym"] or "").lower()
            hit = [b for b in open_ if not q or q in (b["mint"].lower(), (b["symbol"] or "").lower().lstrip("$"))]
            for b in hit:
                br.drop(uid, b["mint"])
            return [self.post(uid, "ori", f"Cancelled the paper order on {', '.join(map(name, hit))}. You still hold the coin{'s' if len(hit) > 1 else ''}, with no stop loss." if hit
                              else "I found no paper order to cancel.")]
        tr = orders.parse_trail(text)
        if tr:
            q = tr["sym"].lower()
            pos = next((p for p in self.store.positions(uid) if q in (p["mint"].lower(), (p["symbol"] or "").lower().lstrip("$"))), None)
            if pos is None:
                return [self.post(uid, "ori", "You do not hold that coin on paper, so there is nothing to protect.")]
            if tr["level"] is None:
                return [self.post(uid, "ori", "Tell me the drop, like: sell all when it drops 30% from the peak.")]
            try:
                tok = await self.feed.quote(pos["mint"], max_age=3)
                if not tok or not tok.get("price_sol"):
                    raise TradeError("I have no live price for it right now, try again")
                br.trail(uid, {**tok, "mint": pos["mint"]}, tr["level"])
            except TradeError as e:
                return [self.post(uid, "ori", f"No trailing stop was set. {e}.".replace("..", "."), pos["mint"], pos["symbol"])]
            return [self.post(uid, "ori", f"Set on ${(pos['symbol'] or '?').lstrip('$')}, on paper: {orders.level_text([tr['level']])}. The peak starts at the price now. Your desk must be running to sell.",
                              pos["mint"], pos["symbol"])]
        o = orders.parse(text)
        if o is None:
            return None
        if re.search(r"\bon (?:bsc|bnb|base|eth)\b", text, re.I):
            return [self.post(uid, "ori", "This desk trades Solana coins only, on paper.")]
        why = orders.bad(o["levels"])
        if why:
            return [self.post(uid, "ori", "Nothing was bought. " + why)]
        q = o["sym"]
        t = {"mint": q} if len(q) >= 32 else await self._find_any(q)
        try:
            tok = await self.feed.quote(t["mint"], max_age=3) if t else None
        except Exception:  # noqa: BLE001
            tok = None
        if not tok or not tok.get("price_sol"):
            return [self.post(uid, "ori", f"Nothing was bought. I have no live price for {q if len(q) < 32 else q[:4] + '…' + q[-4:]}. Paste the coin's address.")]
        tok.setdefault("mint", t["mint"])
        sym, safe = (tok.get("symbol") or tok["mint"][:4]).lstrip("$"), self._safe_word(tok)
        if safe == "RUG":
            return [self.post(uid, "ori", f"Nothing was bought. ${sym} looks like a rug.", tok["mint"], sym)]
        u = self.store.user(uid)
        try:
            r = br.buy(uid, tok, o["sol"], o["levels"], float(u["settings"]["presets"][u["settings"]["preset"]]["slippage"]))
        except TradeError as e:
            return [self.post(uid, "ori", f"Nothing was bought. {e}.".replace("..", "."), tok["mint"], sym)]
        return [self.post(uid, "ori", f"PAPER buy: ${sym} ({tok['mint'][:4]}…{tok['mint'][-4:]}) for {r['sol']:.3f} SOL of play money, {safe}. Waiting: {orders.level_text(o['levels'])}. "
                          f"Your desk must be running to sell. To stop it: cancel order ${sym}.", tok["mint"], sym)]

    async def _ask_dd(self, uid: int, text: str) -> list[dict] | None:
        """Mira: 🔬 the 0-100 due-diligence score of one coin (the same checks as the Skills tab)."""
        m = next((r.search(text) for r in DD_RES if r.search(text)), None)
        if not m or m["sym"].lower() in NOT_A_COIN:
            return None
        from . import skills                              # skills reads the chat's own helpers
        q = m["sym"]
        if q.lower().startswith("0x") or re.search(r"\bon (?:bsc|bnb|base|eth)\b", text, re.I):
            return [self.post(uid, "mira", "This desk reads Solana only.")]
        r = await skills.run(self, uid, q)
        if r["state"] == "wallet":
            rep = r.get("report")
            if not rep:
                return [self.post(uid, "vega", "I could not read that address as a coin or a wallet. A wallet needs the Helius key, with daily credits left. Not a clean result.")]
            call = f"Final call: {rep['verdict']}. {rep['why']}"
            return [self.post(uid, "vega", f"Wallet {q[:4]}…{q[-4:]}: " + (f"{rep['score_text']} {call}" if rep.get("score_text") else call))]
        if r["state"] != "ok":
            return [self.post(uid, "mira", f"{r['n']} coins are called ${q.upper()} and none is clearly the real one. Paste the address." if r["state"] == "choose"
                              else f"I can't find ${q.upper()} right now. Paste its address.")]
        c = r["coin"]
        return [self.post(uid, "mira", f"${(c.get('symbol') or '?').lstrip('$')} due diligence: {r['dd']['text']} It says if you can buy and sell back, not if the price goes up.", c["mint"], c.get("symbol"))]

    async def _ask_migrated(self, uid: int, text: str) -> list[dict] | None:
        """Flow: 🎓 the newest coins that left their launch curve."""
        if not MIGRATED_RE.search(text):
            return None
        if re.search(r"\bon (?:bsc|bnb|base|eth)\b|\b(?:fourmeme|clanker)\b", text, re.I):
            return [self.post(uid, "flow", "This desk reads Solana only.")]
        now = time.time()
        got = [t for t in (self.feed.tokens.get(m) for m in self.feed.lists.get("migrated") or []) if t and t.get("complete") and t.get("source") != "sample"]
        got.sort(key=lambda t: -(t.get("migrated_ms") or t.get("created_ms") or 0))
        if not got:
            return [self.post(uid, "flow", "No migrated coin on Pulse yet. Wait for it to load.")]
        lines = []
        for t in got[:5]:
            s = f"${(t.get('symbol') or t['mint'][:4]).lstrip('$')}"
            s += f" {walletcheck.span(max(0, now - t['migrated_ms'] / 1000))} ago" if t.get("migrated_ms") else ""
            for k, word in (("mc_usd", "cap"), ("liq_usd", "liquidity"), ("vol_h1", "volume 1h")):
                s += f", ${pools._k(t[k])} {word}" if t.get(k) else ""
            s += f", {t['tx_h1']:.0f} trades 1h" if t.get("tx_h1") else ""
            s += f", {t['holders']:.0f} holders" if t.get("holders") else ""
            s += f", dev {t['dev_pct']:.0f}%" if isinstance(t.get("dev_pct"), (int, float)) else ""
            lines.append(f"{s}, {t['smart_n']} smart wallets" if t.get("smart_n") else s)
        return [self.post(uid, "flow", f"Newest of {len(got)} migrated coins: " + ". ".join(lines) + ". To filter them, say: screen migrated tokens.", got[0]["mint"], got[0].get("symbol"))]

    async def _ask_screen(self, uid: int, text: str) -> list[dict] | None:
        """Flow: 🎓 migrated coins inside five limits."""
        if not SCREEN_RE.search(text):
            return None
        if re.search(r"\bon (?:bsc|bnb|base|eth)\b", text, re.I):
            return [self.post(uid, "flow", "This desk reads Solana only.")]
        lim = screen.limits(text)
        r = await screen.run(self.feed, self.coin, lim)
        head = (f"Migrated coins, cap ${pools._k(lim['mc_min'])} to ${pools._k(lim['mc_max'])}, liquidity ${pools._k(lim['liq'])} or more, top 10 under {lim['top10']:g}%, "
                f"bundles under {lim['bundlers']:g}%, new wallets under {lim['fresh']:g}%: ")
        if not r["rows"]:
            return [self.post(uid, "flow", head + (f"none of {r['seen']} fit." if r["seen"] else "no migrated coin on Pulse yet, wait for it to load."))]
        full = sum(not x["missing"] for x in r["rows"])
        lines = []
        for x in r["rows"][:5]:
            t, sh = x["t"], x["shares"]
            s = f"${(t.get('symbol') or t['mint'][:4]).lstrip('$')} ${pools._k(t['mc_usd'])} cap, ${pools._k(t['liq_usd'])} liquidity, "
            s += "".join(f"{n} {sh[k]:.0f}%, " for k, n in screen.SHARES if sh[k] is not None)
            lines.append(s + (f"{' and '.join(x['missing'])} NOT KNOWN, " if x["missing"] else "") + self._safe_word(t))
        n = len(r["rows"])
        return [self.post(uid, "flow", head + f"{full} of {r['seen']} pass all five" + (f", {n - full} more pass what is known" if n > full else "") + ". " + ". ".join(lines) + "."
                          + (f" And {n - 5} more." if n > 5 else "") + " A list to check, not a buy call.", r["rows"][0]["t"]["mint"], r["rows"][0]["t"].get("symbol"))]

    async def _ask_exit(self, uid: int, text: str) -> list[dict] | None:
        """Vega: 🚨 what the tracked wallets sold, group exits first."""
        if not EXIT_RE.search(text):
            return None
        if re.search(r"\b(?:bsc|bnb|base|eth)\b", text, re.I):
            return [self.post(uid, "vega", "This desk reads Solana only.")]
        tr = getattr(self.engine, "smart_tracker", None)
        if tr is None or not tr.wallets():
            return [self.post(uid, "vega", "You track no wallets yet, so I see no sells. Add some on the Agent page.")]
        got, c = tr.exits(), tr.cfg()
        if not got:
            return [self.post(uid, "vega", f"I saw no sell from your {len(tr.wallets())} tracked wallets in the last 24 h.")]
        mine = {p["mint"] for p in self.store.positions(uid)}
        got.sort(key=lambda g: g["mint"] not in mine)                                # a coin you hold comes first
        groups, now = [g for g in got if g["group"]], time.time()
        cap = await pools.caps(self.feed, [g["mint"] for g in got[:5]])
        lines = []
        for g in got[:5]:
            t, x = self.feed.tokens.get(g["mint"]) or {}, cap.get(g["mint"]) or {}
            mc = x.get("mc") or t.get("mc_usd")
            s = f"${(t.get('symbol') or x.get('symbol') or g['mint'][:4]).lstrip('$')}" + (" (YOU HOLD IT)" if g["mint"] in mine else "") + ": "
            s += f"GROUP EXIT, {g['group']} wallets within {c['window_min']}m" if g["group"] else f"{g['wallets']} wallet{'s' if g['wallets'] != 1 else ''} sold"
            s += f", {g['sol']:.1f} SOL out" if g["sol"] else ", amount not known"
            s += f", last {walletcheck.span(max(0, now - g['ts']))} ago" + (f", ${pools._k(mc)} cap now" if mc else "")
            lines.append(s + (f", {g['stay']} still in" if g["stay"] else ""))
        head = f"{len(groups)} group exit{'s' if len(groups) != 1 else ''}" if groups else "No group exit, only single sells"
        return [self.post(uid, "vega", f"Last 24 h: {head}. " + ". ".join(lines) + "." + (f" And {len(got) - 5} more coins sold." if len(got) > 5 else ""),
                          got[0]["mint"], (self.feed.tokens.get(got[0]["mint"]) or {}).get("symbol"))]

    async def _ask_watch(self, uid: int, text: str) -> list[dict] | None:
        """Flow: 🔔 the agent's watchlist and your open coins. "scan" keeps only the big moves and adds the safety check."""
        if not WATCH_RE.search(text):
            return None
        win = (re.search(r"\b(1m|5m|1h|6h|24h)\b", text, re.I) or [None, "1h"])[1].lower()
        if win not in WATCH_WIN:
            return [self.post(uid, "flow", "The free price data has no 1m change. Use 5m, 1h, 6h or 24h.")]
        pct = re.search(r"(\d+(?:\.\d+)?)\s*%", text)
        need = float(pct[1]) if pct else 20.0 if re.search(r"\bscan\b", text, re.I) else 0.0
        names = {w["mint"]: w.get("symbol") for w in self.engine.watchlist(uid)}
        names.update({p["mint"]: p.get("symbol") for p in map(dict, self.store.positions(uid))})
        mints = list(names)[:90]
        if not mints:
            return [self.post(uid, "flow", "Your agent's watchlist is empty and you hold no coin. Start your agent to fill it.")]
        cap: dict[str, dict] = {}
        for i in range(0, len(mints), 30):
            cap.update(await pools.caps(self.feed, mints[i:i + 30]))
        rows = sorted(((c, m) for m, c in ((m, (cap.get(m) or {}).get("chg", {}).get(WATCH_WIN[win])) for m in mints) if c is not None), key=lambda r: -abs(r[0]))
        big = [r for r in rows if abs(r[0]) >= need]
        head = f"Watchlist and open coins, {win} change" + (f" of {need:g}% or more" if need else "") + f": {len(big)} of {len(mints)}"
        head += f" ({len(mints) - len(rows)} without a price)" if len(rows) < len(mints) else ""
        if re.search(r"\bgroup\b", text, re.I):
            head += ". This desk has one list, no groups"
        lines = []
        for c, m in big[:5]:
            t, x = self.feed.tokens.get(m) or {}, cap[m]
            s = f"${(names.get(m) or x['symbol'] or m[:4]).lstrip('$')} {c:+.0f}%, ${pools._k(x['mc'])} cap" + (f", ${pools._k(x['liq'])} liquidity" if x["liq"] else ", liquidity not known")
            s += f", {t['smart_n']} smart wallets" if t.get("smart_n") else ""
            if need:
                s += ", " + self._safe_word(t)
            lines.append(s)
        return [self.post(uid, "flow", head + ("" if not lines else ". " + ". ".join(lines)) + "." + (f" And {len(big) - 5} more." if len(big) > 5 else ""))]

    async def _ask_cluster(self, uid: int, text: str) -> list[dict] | None:
        """Vega: 💰 coins that several tracked wallets bought close together, with the market cap then and now."""
        if not CLUSTER_RE.search(text):
            return None
        if re.search(r"\b(?:bsc|bnb|base|eth)\b", text, re.I):
            return [self.post(uid, "vega", "This desk reads Solana only.")]
        tr = getattr(self.engine, "smart_tracker", None)
        if tr is None or not tr.wallets():
            return [self.post(uid, "vega", "You track no wallets yet, so there is no signal. Add some on the Agent page.")]
        got, c = tr.clusters()[:5], tr.cfg()
        rule = f"{max(2, c['min_wallets'])} or more of your {len(tr.wallets())} tracked wallets within {c['window_min']} minutes"
        if not got:
            return [self.post(uid, "vega", f"No group buy in the last 24 h: no coin was bought by {rule}.")]
        now, sol, cap = time.time(), float(getattr(self.feed, "sol_usd", 0) or 0), await pools.caps(self.feed, [g["mint"] for g in got])
        lines = []
        for g in got:
            t, x = self.feed.tokens.get(g["mint"]) or {}, cap.get(g["mint"]) or {}
            supply = x.get("supply") or (1e9 if g["mint"].endswith("pump") else None)
            then, cur = g["price_sol"] * sol * supply if g["price_sol"] and sol and supply else None, x.get("mc") or t.get("mc_usd")
            s = f"${t.get('symbol') or x.get('symbol') or g['mint'][:4]}: {g['wallets']} wallets, {walletcheck.span(now - g['ts'])} ago"
            s += f", ${pools._k(then)} then" if then else ", market cap then not known"
            s += f", ${pools._k(cur)} now" + (f" ({(cur / then - 1) * 100:+.0f}%)" if then else "") if cur else ", now not known"
            lines.append(s + (f", {g['sold']} of them sold since" if g["sold"] else ""))
        return [self.post(uid, "vega", f"Bought by {rule}: " + ". ".join(lines) + ".", got[0]["mint"], (self.feed.tokens.get(got[0]["mint"]) or {}).get("symbol"))]

    async def _ask_pool(self, uid: int, text: str) -> list[dict] | None:
        """Flux: 💧 every pool of a coin."""
        m = POOL_RE.search(text)
        if not m or m.group("sym").lower() in NOT_A_COIN:
            return None
        q = m.group("sym")
        if q.lower().startswith("0x"):
            return [self.post(uid, "flux", "That is not a Solana coin. This desk reads Solana only.")]
        t = (self.feed.tokens.get(q) or {"mint": q}) if len(q) >= 32 else await self._find_any(q) if m.group("cash") else self._find(q)
        if t is None:
            return [self.post(uid, "flux", f"I can't find ${q.upper()} right now. Paste its address.")] if m.group("cash") else None
        sym = t.get("symbol")
        _, line = pools.judge(await pools.look(self.feed, t["mint"]), pools._n(t.get("lp_locked_pct")))
        return [self.post(uid, "flux", f"{'$' + sym if sym else q[:4] + '…' + q[-4:]}: {line}", t["mint"], sym)]

    async def _ask_wallet(self, uid: int, text: str) -> list[dict] | None:
        """Vega: 🧭 Wallet Analysis of one public wallet."""
        m = next((r.search(text) for r in WALLET_RES if r.search(text)), None)
        if not m or m.group("w").lower() in NOT_A_COIN:
            return None
        w = m.group("w")
        if len(w) < 32:
            smart = getattr(self.leaders, "smart", None)
            hit = next((x["address"] for x in (smart.wallets() if smart else []) if (x.get("label") or "").lower() == w.lower()), None)
            if hit is None:
                return [self.post(uid, "vega", f"I don't track a wallet named {w}. Paste its full address.")]
            w = hit
        elif walletcheck.check_address(w):
            return [self.post(uid, "vega", "That is not a public Solana wallet address. Never paste a private key.")]
        r = await walletcheck.run(self.leaders, self.feed, w)
        return [self.post(uid, "vega", f"Wallet {w[:4]}…{w[-4:]}: " + (walletcheck.words(r) if r else
                          "I could not read its trades. It needs the Helius key, with daily credits left. Not a clean result."))]

    async def _ask_dev(self, uid: int, text: str) -> list[dict] | None:
        """Echo: the 🔨 Dev Score of a coin's creator, or of a wallet address."""
        m = next((r.search(text) for r in DEV_RES if r.search(text)), None)
        if not m or m.group("sym").lower() in NOT_A_COIN:
            return None
        q, t, wallet = m.group("sym"), None, None
        report = getattr(self.coin, "report", None)
        if len(q) >= 32:
            t = self.feed.tokens.get(q)
            wallet = await devscore.creator_of(t or {"mint": q}, report)
            if wallet is None and t is None:
                wallet = q                       # not a known coin: the dev's own wallet
        else:
            t = await self._find_any(q)
            if t is None:
                return [self.post(uid, "echo", f"I can't find ${q.upper()} right now. Paste its address.")]
            wallet = await devscore.creator_of(t, report)
        mint, sym = (t or {}).get("mint"), (t or {}).get("symbol")
        who = f"${sym}" if sym else f"{q[:4]}…{q[-4:]}"
        if not wallet:
            return [self.post(uid, "echo", f"I don't know who made {who} yet, so I can't score the dev.", mint, sym)]
        r = await devscore.run(self.leaders, self.feed, wallet)
        line = (f"I could not read the dev's trades for {who}. It needs the Helius key, with daily credits left. Not a clean result." if r is None
                else f"No Pump.fun launch found in the newest {r['read']} transactions of the dev of {who}. That is not known, not clean." if r["tier"] == "none"
                else f"Dev of {who}: {devscore.words(r)}")
        return [self.post(uid, "echo", line, mint, sym)]

    async def _ask_chart(self, uid: int, text: str) -> list[dict] | None:
        m = CHART_RE.search(text)
        if not m or m.group("sym").lower() in NOT_A_COIN:
            return None
        t = await self._find_any(m.group("sym")) if m.group("cash") else self._find(m.group("sym"))
        if t is None:
            return [self.post(uid, "iris", f"I can't find ${m.group('sym').upper()} right now.")] if m.group("cash") else None
        c, sym = await self._chart(t, asked=True), t.get("symbol") or "?"
        line = (f"${sym}: {c['pattern']}, {c['score']}/100. {'; '.join(c['why']) or 'nothing stands out'}. "
                f"{ {'1': '1m', '15': '15m', '60': '1h'}.get(tf_for_token(t), '') } candles, {c['n']} of them. It shows the past, not the next move." if c
                else f"Not enough candles on ${sym} yet to name a pattern.")
        return [self.post(uid, "iris", line, t.get("mint"), t.get("symbol"))]

    async def _flow(self, uid: int, text: str) -> list[dict] | None:
        m = FLOW_RE.search(text)
        if not m:
            return None
        t = self._find(m.group("sym"))
        if t is None:
            if not m.group("cash"):
                return None
            return [self.post(uid, "flow", f"I can't find ${m.group('sym').upper()} on the desk feed right now.")]
        line, _ = await self._tape(t, time.time(), uid)
        return [self.post(uid, "flow", line, t.get("mint"), t.get("symbol"))]

    async def _debate(self, uid: int, text: str) -> list[dict] | None:
        """Desk debate on the coin the owner named, or None when the text is not a debate question."""
        m = next((r.search(text) for r in DEBATE_RES if r.search(text)), None)
        if not m:
            return None
        t = await self._find_any(m.group("sym")) if m.group("cash") else self._find(m.group("sym"))
        if t is None:
            if not m.group("cash"):
                return None          # "should we buy more?": not a coin, answer normally
            return [self.post(uid, "vega", f"I can't find ${m.group('sym').upper()} on the desk feed right now.")]
        now = time.time()
        lines = deskroom.signal_thread(t, deskroom.debate_kinds(t, now), now, flow=await self._tape(t, now, uid), trending=self._trending(t.get("mint")),
                                       chart=await self._chart(t, asked=True), copy=await self._copy(t))
        return [self.post(uid, who, x, t.get("mint"), t.get("symbol")) for who, x in lines] + self._vote(uid, t.get("mint"), t, lines, asked=True)

    def _find(self, q: str) -> dict | None:
        """A coin on the desk feed. Several with this name: the one with the most behind it (copycat.score), not the first."""
        q = q.lower().lstrip("$")
        named = []
        for t in self.feed.tokens.values():
            if t.get("source") == "sample":
                continue
            if (t.get("symbol") or "").lower() == q or (t.get("name") or "").lower() == q:
                named.append(t)
            elif (t.get("mint") or "").lower().startswith(q):
                return t
        return max(named, key=lambda t: copycat.score(copycat.from_token(t)), default=None)

    def rule_answer(self, uid: int, text: str) -> tuple[str, str, str | None, str | None]:
        t = text.lower().strip()
        u = self.store.user(uid)
        cfg, running = self.engine.cfg(uid)
        pos = self.store.positions(uid)
        if any(w in t for w in ("balance", "how much sol", "available", "paper sol")):
            return "vega", f"Your paper balance is {u['balance_sol']:.4f} SOL.", None, None
        if "win rate" in t or "pnl" in t:
            v = self.engine.view(uid)
            s = v["stats"]
            wr = "—" if s["win_rate"] is None else f"{s['win_rate']}%"
            return "vega", f"Paper agent PnL {s['pnl_sol']:+.4f} SOL · win rate {wr} · {s['open']} open.", None, None
        if (re.search(r"\bwhy\b", t) and any(w in t for w in ("trade", "buy", "bought", "enter", "entry", "skip", "nothing"))) \
                or "not buying" in t or "no trade" in t:
            self._topic = "why"
            if not running:
                return "vega", "The agent is stopped. Press Start on the Agent tab.", None, None
            logs = self.engine.logs(uid, 40)
            scan = next((l["msg"] for l in logs if l["kind"] == "scan"), None)
            skip = next((l["msg"] for l in logs if l["kind"] == "skip"), None)
            bits = [scan or "No scan logged yet, give it a minute."] + ([f"Last skip: {skip}"] if skip else [])
            return "vega", deskroom.short(" ".join(bits), 300), None, None
        if any(w in t for w in ("source", "node", "scan")) and not any(w in t for w in ("whale", "volume", "liquidity")):
            self._topic = "source"
            msg = f"Scanning {', '.join(cfg.get('sources') or [])} on {cfg['preset']}."
            stats = self.engine.src_stats(uid, cfg.get("sources") or []) if hasattr(self.engine, "src_stats") else []
            parts = [(f"{x['src']} {x['trades']} closed, {x['win_rate']}% win, {x['pnl_sol']:+.3f} SOL" if x["trades"]
                      else f"{x['src']} no closed trades yet") for x in stats if x["active"]]
            return "ori", deskroom.short(msg + (" " + "; ".join(parts) + "." if parts else ""), 300), None, None
        if "smart" in t or "wallet" in t:
            now = time.time()
            hot = sorted((x for x in self.feed.tokens.values() if x.get("source") != "sample" and now - (x.get("smart_last_ts") or 0) <= deskroom.SMART_FRESH_S),
                         key=lambda x: -x["smart_last_ts"])[:4]
            return "vega", ("Smart wallets bought in the last 2 h: " + ", ".join(f"${x.get('symbol') or '?'} ({(now - x['smart_last_ts']) / 60:.0f}m ago)" for x in hot) + "."
                            if hot else "No tracked smart wallet bought anything in the last 2 h."), None, None
        if any(w in t for w in ("whale", "volume", "liquidity", "inflow", "breakout")):
            toks = {m: tk for m, tk in self.feed.tokens.items() if tk.get("source") != "sample"}

            def names(ms):
                return ", ".join("$" + (toks[m].get("symbol") or "?") for m in ms[:3]) or "none"
            return "flux", (f"Whale buys: {names(whale_mints(toks))}. Volume breakouts: {names(volume_breakout_mints(toks))}. "
                            f"Liquidity inflow: {names(liquidity_inflow_mints(toks))}."), None, None
        if any(w in t for w in ("social", "twitter", "telegram", "website")):
            seen = [tok for tok in (_tok(self.feed, m) for m in self.feed.lists.get("new", [])[:40]) if tok]
            have = sum(1 for tok in seen if tok.get("twitter") or tok.get("website") or tok.get("telegram"))
            return "echo", (f"{have} of {len(seen)} tokens on the New list have socials." if seen
                            else "No tokens on the New list yet."), None, None
        if any(w in t for w in ("feed", "health", "sample", "connected", "pumpportal")):
            st = self.feed.status or {}
            parts = [f"Feed source: {st.get('source', 'unknown')}"]
            pp = st.get("pumpportal") or {}
            if pp:
                parts.append("PumpPortal " + ("healthy" if pp.get("healthy") else "not healthy"))
            if getattr(self.feed, "sol_usd", 0):
                parts.append(f"SOL ${self.feed.sol_usd:,.0f}")
            return "atlas", ", ".join(parts) + ".", None, None
        if "agent" in t or "running" in t or "started" in t:
            st = "running" if running else "stopped"
            return "vega", f"The paper agent is {st} ({cfg['preset']}), {len([p for p in pos if p['source']=='agent'])}/{cfg['max_open']} open, size {cfg['size']:g} SOL, TP1 {cfg['tp1']:g}% / TP2 {cfg['tp2']:g}% / SL {cfg['sl']:g}%.", None, None
        if "position" in t or re.search(r"\bopen\b", t):
            if not pos:
                return "vega", "No open paper positions. Use quick buy on Pulse or start the agent.", None, None
            bits = [f"${p['symbol']} {p['cost_sol']:.3f} SOL" for p in pos[:8]]
            return "vega", f"{len(pos)} open: " + ", ".join(bits) + ".", None, None
        if any(w in t for w in ("mover", "trending", "new pair", "what's moving", "whats moving", "top")):
            rows = []
            for src in (("trending",) if "trend" in t else ("trending", "new", "stretch", "migrated")):
                for m in self.feed.lists.get(src, [])[:4]:
                    tok = _tok(self.feed, m)
                    if not tok:
                        continue
                    mc = _usd(tok.get("mc_usd")) or "—"
                    rows.append(f"${tok.get('symbol') or '?'} {mc} ({src})")
                    if len(rows) >= 6:
                        break
                if len(rows) >= 6:
                    break
            if not rows:
                return "flux", "No live tokens in the feed yet.", None, None
            return "flux", "On the board: " + "; ".join(rows) + ".", None, None
        if any(w in t for w in ("tp1", "tp2", "take profit", "stop loss", "trailing")):
            if cfg.get("tp_ladder") and not cfg.get("guide_on"):
                tp = "Take profit in steps: " + ", ".join(f"+{g:g}% sell {p:g}%" for g, p in cfg["tp_ladder"]) + "."
            elif cfg["tp1_sell"] >= 100:
                tp = f"Take profit sells everything at +{cfg['tp1']:g}%."
            else:
                tp = f"TP1 +{cfg['tp1']:g}% sells {cfg['tp1_sell']:g}%, TP2 +{cfg['tp2']:g}% the rest."
            return "mira", f"{tp} Stop loss -{cfg['sl']:g}%." + (f" After a take profit it trails {cfg['trail']:g}% under the high." if cfg.get("trail") else ""), None, None
        if any(w in t for w in ("risk", "rug", "safe", "filter")):
            bits = [f"Rug filter {'on' if cfg.get('rug_filter', True) else 'off'}"]
            for k, label in (("max_top10", "max top 10"), ("max_dev", "max dev"), ("min_score", "min score")):
                if cfg.get(k) is not None:
                    bits.append(f"{label} {cfg[k]:g}" + ("" if k == "min_score" else "%"))
            return "mira", ", ".join(bits) + ". Unknown metrics show as unchecked, never as safe.", None, None
        m = re.search(r"(?:what is|what's|whats|who is|price of|tell me about)\s+\$?([A-Za-z0-9]{2,20})", t)
        sym = m.group(1) if m else (text.strip().lstrip("$") if re.fullmatch(r"\$?[A-Za-z0-9]{2,20}", text.strip()) else None)
        tok = self._find(sym) if sym else None
        if tok:
            parts = [f"${tok.get('symbol') or '?'}"]
            if tok.get("name"):
                parts[0] += f" ({tok['name']})"
            if tok.get("mc_usd") is not None:
                parts.append(f"MC {_usd(tok['mc_usd'])}")
            if tok.get("liq_usd") is not None:
                parts.append(f"liq {_usd(tok['liq_usd'])}")
            if tok.get("price_usd") is not None:
                p = tok["price_usd"]
                parts.append(f"${p:.6f}" if p < 0.01 else f"${p:,.4f}")
            if tok.get("chg_m5") is not None:
                parts.append(f"5m {tok['chg_m5']:+.1f}%")
            return "iris", ", ".join(parts) + ".", tok.get("mint"), tok.get("symbol")
        return "vega", FALLBACK, None, None

    def _ctx(self, uid: int) -> str:
        u = self.store.user(uid)
        cfg, running = self.engine.cfg(uid)
        bits = [f"Paper balance {u['balance_sol']:.4f} SOL.",
                f"Agent {'running' if running else 'stopped'}, preset {cfg['preset']}, scanning {', '.join(cfg.get('sources') or []) or 'nothing'}{', trading on alerts' if cfg.get('alert_mode') else ''}."]
        try:
            st = self.engine.view(uid)["stats"]
            bits.append(f"Agent PnL {st['pnl_sol']:+.4f} SOL, win rate {st['win_rate'] if st['win_rate'] is not None else 'n/a'}%, {st['open']} open.")
            if hasattr(self.engine, "src_stats"):
                bits.append("Per source: " + "; ".join(f"{x['src']} found {x['found']}, {x['trades']} closed, pnl {x['pnl_sol']:+.3f}"
                                                         for x in self.engine.src_stats(uid, cfg.get("sources") or []) if x["active"]))
            scan = next((l["msg"] for l in self.engine.logs(uid, 40) if l["kind"] == "scan"), None)
            if scan:
                bits.append("Last scan: " + scan)
        except Exception:  # noqa: BLE001
            pass
        bits.append("Open positions: " + (", ".join(f"{p['symbol']} {p['cost_sol']:.3f} SOL" for p in self.store.positions(uid)[:8]) or "none"))
        return " ".join(bits)

    @staticmethod
    def _role_prompt(persona: str) -> str:
        p = PERSONAS.get(persona) or PERSONAS["vega"]
        return (f"You are {p['name']} ({p['role']}) on PYDEX Paper, a PAPER trading desk with role-based agents: Bolt sniper, "
                "Flux volume/whales, Mira risk, Vega analyst, Echo socials research, Atlas feed/networks, Ori strategy, Iris charts. "
                f"Answer as {p['name']} in at most 2 short, plain sentences (under 200 characters), the answer first. "
                "Use only the desk state given; never invent prices, market caps or results. If a figure is missing, say you don't have it. "
                "You can only talk: never say you bought, sold or changed a setting. " + UNTRUSTED +
                "If the question belongs to another role, answer briefly and name that role.")

    async def _xai(self, uid: int, text: str, fallback: str, persona: str = "vega") -> str | None:
        key = (os.environ.get("XAI_API_KEY") or "").strip()
        if not key:
            return None
        try:
            async with httpx.AsyncClient(timeout=12) as c:
                r = await c.post(
                    "https://api.x.ai/v1/chat/completions",
                    headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"},
                    json={
                        "model": os.environ.get("XAI_MODEL", "grok-3"),
                        "max_tokens": 120,
                        "messages": [
                            {"role": "system", "content": self._role_prompt(persona)},
                            {"role": "user", "content": self._ctx(uid) + "\nQuestion: " + text[:400]},
                        ],
                    },
                )
            if r.status_code != 200:
                log.warning("xai http %s", r.status_code)
                return None
            return (r.json().get("choices") or [{}])[0].get("message", {}).get("content") or None
        except Exception:  # noqa: BLE001
            log.warning("xai failed")
            return None

    def follow_up(self, uid: int, topic: str | None) -> tuple[str, str] | None:
        """A second role adds one real, relevant line (they talk to each other). None when there is nothing to add."""
        counts = getattr(self.engine, "_src_counts", {}).get(uid, {})
        if topic == "why":
            silent = [s for s, c in counts.items() if c.get("found", 0) == 0]
            if silent:
                return "atlas", f"Silent nodes: {', '.join(silent)}."
        if topic == "source" and counts:
            return "flux", "Right now: " + ", ".join(f"{s} {c.get('found', 0)}" for s, c in counts.items()) + " found."
        return None

    # ------------------------------------------------------------ Gemini filter advisor
    def market_stats(self) -> dict:
        """Real distribution of what each Pulse column holds right now (nothing invented, samples excluded)."""
        out = {}
        for lst in PULSE_COLS:
            toks = [self.feed.tokens[m] for m in self.feed.lists.get(lst, [])
                    if m in self.feed.tokens and self.feed.tokens[m].get("source") != "sample"]
            row = {"tokens": len(toks)}
            for label, key in (("mc_usd", "mc_usd"), ("volume_usd", "vol_usd"), ("liquidity_usd", "liq_usd"), ("holders", "holders")):
                vals = sorted(float(t[key]) for t in toks if t.get(key) is not None)
                if vals:
                    row[label] = {"p10": round(_pctl(vals, .1)), "median": round(_pctl(vals, .5)),
                                  "p90": round(_pctl(vals, .9)), "with_data": len(vals)}
            out[lst] = row
        return out

    def _advice_ctx(self, uid: int) -> str:
        u = self.store.user(uid)
        cfg, running = self.engine.cfg(uid)
        keep = ("preset", "sources", "mc_min", "mc_max", "liq_min", "min_holders", "min_vol_m5", "min_buy_ratio",
                "chg_m5_min", "chg_m5_max", "chg_h1_min", "max_top10", "min_age_s", "max_age_min", "sl", "tp1", "tp2")
        ctx = {"pulse_market_now": self.market_stats(),
               "pulse_filters_now": (u.get("settings") or {}).get("col_filters"),
               "agent_filters_now": {k: cfg.get(k) for k in keep if k in cfg}, "agent_running": running}
        try:
            scan = next((l["msg"] for l in self.engine.logs(uid, 40) if l["kind"] == "scan"), None)
            if scan:
                ctx["last_agent_scan"] = scan[:300]
            st = self.engine.view(uid)["stats"]
            ctx["agent_stats"] = {"pnl_sol": st["pnl_sol"], "win_rate_pct": st["win_rate"], "open": st["open"]}
        except Exception:  # noqa: BLE001
            pass
        return json.dumps(ctx, default=str)[:3500]

    @staticmethod
    def clean_suggestions(raw) -> list[dict]:
        """Keep only known filters with numbers inside hard limits, at most 3 suggestions. Gemini cannot set anything else."""
        out = []
        for s in (raw if isinstance(raw, list) else [])[:3]:
            if not isinstance(s, dict) or not isinstance(s.get("filters"), dict):
                continue
            target = s.get("target")
            allowed = PULSE_KEYS if target == "pulse" else AGENT_KEYS if target == "agent" else None
            if not allowed:
                continue
            col = s.get("column")
            if target == "pulse" and col not in PULSE_COLS:
                continue
            f = {}
            for k, v in s["filters"].items():
                if k not in allowed or isinstance(v, bool):
                    continue
                try:
                    v = float(v)
                except (TypeError, ValueError):
                    continue
                lo, hi = allowed[k]
                f[k] = round(max(lo, min(hi, v)), 4)
            lo_k, hi_k = ("min_mc", "max_mc") if target == "pulse" else ("mc_min", "mc_max")
            if f.get(lo_k) and f.get(hi_k) and f[lo_k] > f[hi_k]:
                continue  # impossible range
            if f:
                item = {"target": target, "filters": f, "why": " ".join(str(s.get("why") or "").split())[:140]}
                if target == "pulse":
                    item["column"] = col
                out.append(item)
        return out

    async def advise(self, uid: int, text: str) -> list[dict]:
        """Gemini answers about the desk and may propose market filters (shown as Apply cards, never applied by itself)."""
        if not gemini_has_key():
            return [self.post(uid, "gemini", "Gemini isn't set up. Add GEMINI_API_KEY to your .env file and restart the server.")]
        system = (
            "You are Gemini, the filter advisor on PYDEX Paper, a PAPER Solana memecoin trading desk. "
            "Use ONLY the desk data below; never invent prices, market caps or results. If the data is thin or missing, say so. " + UNTRUSTED +
            "\nRules for filters:\n"
            "- Suggest filters only when the user asks for filters, settings or how to find better coins; otherwise answer the question and use an empty list.\n"
            "- At most 3 suggestions. Put in only the keys you want to change from pulse_filters_now / agent_filters_now.\n"
            "- Base every market number on the pulse_market_now percentiles (p10, median, p90; with_data = how many tokens had the figure). "
            "With fewer than 10 tokens with data, do not suggest that number and say the sample is too small.\n"
            "- A minimum must be below its maximum. 0 in a max means no limit. Each why names the figure it comes from.\n"
            "- You only suggest: the user taps Apply. Never say a filter was changed.\n"
            "Pulse filter keys (per column new|stretch|migrated): min_vol, min_mc, max_mc (USD), min_fees (SOL, estimated). "
            "Agent filter keys: mc_min, mc_max, liq_min, min_vol_m5 (USD), min_holders (count), min_buy_ratio (0-100, % of 5 min trades that are buys), "
            "chg_m5_min, chg_m5_max (% move in 5 min), max_top10 (% of supply), min_age_s (seconds), max_age_min (minutes). Use no other key.\n"
            "Reply as JSON only: {\"text\":\"<under 350 characters, the answer first>\",\"suggestions\":[{\"target\":\"pulse\"|\"agent\","
            "\"column\":\"new|stretch|migrated (pulse only)\",\"filters\":{\"<key>\":<number>},\"why\":\"<under 100 characters>\"}]}. "
            "This is paper trading, not financial advice.\n"
            "Desk data: " + self._advice_ctx(uid))
        data = None
        try:
            data = await gemini_gate().advise(system, "Question: " + text[:400])
        except Exception:  # noqa: BLE001
            log.warning("gemini advise failed")
        if not data or not str(data.get("text") or "").strip():
            why = getattr(gemini_gate(), "last_error", "") or "no answer"
            return [self.post(uid, "gemini", f"Gemini didn't answer: {why}. Try again in a minute; if it keeps failing, check GEMINI_API_KEY / GEMINI_MODEL in .env.")]
        sugg = self.clean_suggestions(data.get("suggestions"))
        reply = " ".join(str(data["text"]).split())[:480]
        return [self.post(uid, "gemini", reply, data={"suggestions": sugg} if sugg else None)]

    async def ask(self, uid: int, text: str, gemini: bool = False) -> list[dict]:
        text = text.strip()[:2000]
        if not text:
            return []
        self.post(uid, "you", text)
        if self.grok is not None:   # Grok commands first: deterministic, instant, no LLM needed for stop/pause/resume
            try:
                g = await self.grok.handle_chat(uid, text)
            except Exception:  # noqa: BLE001
                log.exception("grok command failed")
                g = [("grok", "Grok command failed; the paper desk is unaffected. Try again.")]
            if g is not None:
                return [self.post(uid, who, msg) for who, msg in g]
        if not gemini:
            fl = await self._flow(uid, text)
            if fl is not None:
                return fl
            for answer in (self._ask_order, self._ask_dd, self._ask_screen, self._ask_migrated, self._ask_exit, self._ask_watch, self._ask_cluster, self._ask_pool, self._ask_wallet, self._ask_dev, self._real, self._ask_chart, self._debate):
                out = await answer(uid, text)
                if out is not None:
                    return out
        if gemini or FILTER_RE.search(text):
            return await self.advise(uid, text)
        self._topic = None
        who, reply, mint, sym = self.rule_answer(uid, text)
        topic = self._topic
        if reply == FALLBACK:
            persona = deskroom.route(text)
            llm = await self._xai(uid, text, reply, persona)
            if not llm:
                llm = await self._gemini_chat(uid, text, persona)
            if llm:
                who, reply = persona, deskroom.short(llm)
        out = [self.post(uid, who, deskroom.short(reply, 300), mint, sym)]
        fu = self.follow_up(uid, topic)
        if fu:
            out.append(self.post(uid, fu[0], fu[1]))
        return out

    async def _gemini_chat(self, uid: int, text: str, persona: str = "vega") -> str | None:
        if not gemini_has_key():
            return None
        system = (self._role_prompt(persona) + " Reply as JSON {\"text\":\"...\"}. Desk state: " + self._ctx(uid))
        try:
            return await gemini_gate().chat(system, "Question: " + text[:400])
        except Exception:  # noqa: BLE001
            log.warning("gemini chat failed")
            return None
