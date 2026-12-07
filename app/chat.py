"""Agent chat: persona messages from real desk events, plus rule-based Q&A. No invented numbers.

Optional XAI_API_KEY for free-form answers. The key is never logged.
"""
from __future__ import annotations

import asyncio
import logging
import os
import random
import re
import time

import httpx

from .gemini import gate as gemini_gate, has_key as gemini_has_key
from .banter import pick as pick_banter

log = logging.getLogger("chat")
TICK_S = 8
KEEP = 200
GLOBAL = 0  # user_id for feed-wide messages

# name, role, tint (css class)
PERSONAS = {
    "flux": {"name": "Flux", "role": "Volume", "tint": "teal", "icon": "chart"},
    "mira": {"name": "Mira", "role": "Risk", "tint": "purple", "icon": "shield"},
    "bolt": {"name": "Bolt", "role": "Sniper", "tint": "gold", "icon": "bolt"},
    "vega": {"name": "Vega", "role": "Analyst", "tint": "teal", "icon": "chart"},
    "iris": {"name": "Iris", "role": "Charts", "tint": "purple", "icon": "chart"},
    "echo": {"name": "Echo", "role": "Research", "tint": "teal", "icon": "search"},
    "atlas": {"name": "Atlas", "role": "Networks", "tint": "gold", "icon": "globe"},
    "ori": {"name": "Ori", "role": "Strategy", "tint": "purple", "icon": "shield"},
    "you": {"name": "You", "role": "", "tint": "you"},
}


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
        with store.lock:
            store.db.executescript("""
            CREATE TABLE IF NOT EXISTS chat_msg(
              id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, ts REAL,
              who TEXT, text TEXT, mint TEXT, symbol TEXT);
            CREATE TABLE IF NOT EXISTS chat_posted(k TEXT PRIMARY KEY);
            CREATE TABLE IF NOT EXISTS chat_cfg(
              user_id INTEGER PRIMARY KEY, banter INTEGER NOT NULL DEFAULT 1);
            """)
            store.db.commit()

    def _posted(self, k: str) -> bool:
        with self.store.lock:
            if self.store.db.execute("SELECT 1 FROM chat_posted WHERE k=?", (k,)).fetchone():
                return True
            self.store.db.execute("INSERT INTO chat_posted(k) VALUES(?)", (k,))
            self.store.db.commit()
            return False

    def post(self, uid: int, who: str, text: str, mint: str | None = None, symbol: str | None = None, ts: float | None = None) -> dict:
        ts = time.time() if ts is None else ts
        with self.store.lock:
            cur = self.store.db.execute(
                "INSERT INTO chat_msg(user_id, ts, who, text, mint, symbol) VALUES(?,?,?,?,?,?)",
                (uid, ts, who, text[:500], mint, symbol))
            self.store.db.execute(
                "DELETE FROM chat_msg WHERE user_id=? AND id NOT IN "
                "(SELECT id FROM chat_msg WHERE user_id=? ORDER BY id DESC LIMIT ?)",
                (uid, uid, KEEP))
            self.store.db.commit()
            mid = cur.lastrowid
        return {"id": mid, "user_id": uid, "ts": ts, "who": who, "text": text[:500], "mint": mint, "symbol": symbol}

    def messages(self, uid: int) -> list[dict]:
        with self.store.lock:
            rows = self.store.db.execute(
                "SELECT id, user_id, ts, who, text, mint, symbol FROM chat_msg "
                "WHERE user_id IN (?, ?) ORDER BY id DESC LIMIT ?", (GLOBAL, uid, KEEP)
            ).fetchall()
        out = [dict(r) for r in rows]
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

    def _tick_feed(self):
        for src, label in (("new", "New"), ("stretch", "Final stretch"), ("migrated", "migrated")):
            for m in self.feed.lists.get(src, [])[:4]:
                t = _tok(self.feed, m)
                if not t or self._posted(f"{src}:{m}"):
                    continue
                self._announce(GLOBAL, m, t, label)

    def _tick_users(self):
        with self.store.lock:
            uids = [r[0] for r in self.store.db.execute("SELECT id FROM users")]
        for uid in uids:
            for l in reversed(self.engine.logs(uid, 20)):
                if l["kind"] not in ("enter", "tp1", "tp2", "sl", "trail", "timeout"):
                    continue
                k = f"alog:{uid}:{l['ts']}:{l['kind']}:{l['msg'][:40]}"
                if self._posted(k):
                    continue
                who = "mira" if l["kind"] in ("sl", "trail", "timeout", "tp1", "tp2") else "vega"
                self.post(uid, who, l["msg"], None, None)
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
            self._tick_feed()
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
        names = {"early": "Early", "final": "Final stretch", "migration": "Migration", "balanced": "Balanced", "scalper": "Scalper"}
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

    def _tick_banter(self):
        now = time.time()
        with self.store.lock:
            uids = [r[0] for r in self.store.db.execute("SELECT id FROM users")]
        for uid in uids:
            if not self.banter_on(uid):
                continue
            nxt = self._next_banter.get(uid)
            if nxt is None:
                self._next_banter[uid] = now + random.uniform(60, 120)
                continue
            if now < nxt:
                continue
            self._next_banter[uid] = now + random.uniform(60, 120)
            self.post_banter(uid, now=now)

    # ---------------------------------------------------------------- Q&A
    def _find(self, q: str) -> dict | None:
        q = q.lower().lstrip("$")
        for t in self.feed.tokens.values():
            if t.get("source") == "sample":
                continue
            if (t.get("symbol") or "").lower() == q or (t.get("name") or "").lower() == q:
                return t
            if t.get("mint") == q or (t.get("mint") or "").lower().startswith(q):
                return t
        return None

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
        if "agent" in t or "running" in t or "started" in t:
            st = "running" if running else "stopped"
            return "mira", f"The paper agent is {st} ({cfg['preset']}), {len([p for p in pos if p['source']=='agent'])}/{cfg['max_open']} open, size {cfg['size']:g} SOL, TP1 {cfg['tp1']:g}% / TP2 {cfg['tp2']:g}% / SL {cfg['sl']:g}%.", None, None
        if "position" in t or re.search(r"\bopen\b", t):
            if not pos:
                return "vega", "No open paper positions. Use quick buy on Pulse or start the agent.", None, None
            bits = [f"${p['symbol']} {p['cost_sol']:.3f} SOL" for p in pos[:8]]
            return "vega", f"{len(pos)} open: " + ", ".join(bits) + ".", None, None
        if any(w in t for w in ("mover", "trending", "new pair", "what's moving", "whats moving", "top")):
            rows = []
            for src in ("new", "stretch", "migrated"):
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
            return "mira", f"TP1 is the first exit ({cfg['tp1']:g}%, sell {cfg['tp1_sell']:g}% of the bag). TP2 ({cfg['tp2']:g}%) sells the rest. Stop is {cfg['sl']:g}% below entry. After TP1 a {cfg['trail']:g}% trail off the peak is used.", None, None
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
        return "vega", "Ask me about your paper balance, open positions, the agent, top movers, or “what is $TICKER”.", None, None

    async def _xai(self, uid: int, text: str, fallback: str) -> str | None:
        key = (os.environ.get("XAI_API_KEY") or "").strip()
        if not key:
            return None
        u = self.store.user(uid)
        cfg, running = self.engine.cfg(uid)
        ctx = f"Paper balance {u['balance_sol']:.4f} SOL. Agent {'running' if running else 'stopped'} preset {cfg['preset']}. Open positions: " + (
            ", ".join(f"{p['symbol']} {p['cost_sol']:.3f} SOL" for p in self.store.positions(uid)[:8]) or "none"
        )
        try:
            async with httpx.AsyncClient(timeout=12) as c:
                r = await c.post(
                    "https://api.x.ai/v1/chat/completions",
                    headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"},
                    json={
                        "model": os.environ.get("XAI_MODEL", "grok-3"),
                        "max_tokens": 160,
                        "messages": [
                            {"role": "system", "content": "You are Vega, an analyst on DualDesk Paper, a PAPER trading desk (play money unless the user said they switched to Real). Be brief. Use only the desk state given. Never invent prices or market caps. If a figure is missing, say you don't have it."},
                            {"role": "user", "content": ctx + "\nQuestion: " + text[:400]},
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

    async def ask(self, uid: int, text: str) -> list[dict]:
        text = text.strip()[:2000]
        if not text:
            return []
        self.post(uid, "you", text)
        who, reply, mint, sym = self.rule_answer(uid, text)
        known = reply != "Ask me about your paper balance, open positions, the agent, top movers, or “what is $TICKER”."
        if not known:
            llm = await self._xai(uid, text, reply)
            if not llm:
                llm = await self._gemini_chat(uid, text)
            if llm:
                who, reply, mint, sym = "vega", llm[:500], mint, sym
        return [self.post(uid, who, reply, mint, sym)]

    async def _gemini_chat(self, uid: int, text: str) -> str | None:
        if not gemini_has_key():
            return None
        u = self.store.user(uid)
        cfg, running = self.engine.cfg(uid)
        ctx = f"Paper balance {u['balance_sol']:.4f} SOL. Agent {'running' if running else 'stopped'} preset {cfg['preset']}. Open positions: " + (
            ", ".join(f"{p['symbol']} {p['cost_sol']:.3f} SOL" for p in self.store.positions(uid)[:8]) or "none"
        )
        system = ("You are Vega, an analyst on DualDesk Paper, a PAPER trading desk. Be brief. "
                  "Use only the desk state given. Never invent prices or market caps. "
                  "Reply as JSON {\"text\":\"...\"}. Desk state: " + ctx)
        try:
            return await gemini_gate().chat(system, "Question: " + text[:400])
        except Exception:  # noqa: BLE001
            log.warning("gemini chat failed")
            return None
