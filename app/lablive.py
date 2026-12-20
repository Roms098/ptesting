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

from . import labarena, labsim
from .feeds import public_token

log = logging.getLogger("lablive")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SEED = os.path.join(os.path.dirname(os.path.abspath(__file__)), "lab_seed.db")
POLL_S = float(os.environ.get("LAB_POLL_S", "6"))
ALERT_EVERY_S = 15
LABELS = labsim.LABELS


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


class LabLive:
    def __init__(self, feed, smart=None, alerts=None, path: str | None = None, heat_since: dict | None = None,
                 on_step=None, on_pinned_buy=None, on_arena_buy=None):
        self.on_pinned_buy = on_pinned_buy
        self.on_arena_buy = on_arena_buy
        self.feed, self.smart, self.alerts = feed, smart, alerts
        self.heat_since = heat_since
        self.on_step = on_step
        self.path = path or db_path()
        self.seeded = False
        self.conn = self.store = self.engine = None
        self.arena = None
        self._alerts: dict[str, dict] = {}
        self._alerts_ts = 0.0
        self._task = None
        self.status = {"ticks": 0, "last_tick": 0, "candidates": 0, "error": None, "seeded_from_snapshot": self.seeded}

    def open(self):
        """Seed (first run only) and open the lab DB. Called from start(), not at import."""
        if self.conn is not None:
            return
        self.seeded = seed_if_missing(self.path)
        self.conn = sqlite3.connect(self.path, timeout=10, check_same_thread=False)
        self.conn.execute("PRAGMA journal_mode=WAL")
        self.store = labsim.Store(self.conn)
        self.engine = labsim.Engine(self.store, lookup=self.lookup, seed_arena_challenger=True)
        self.engine.buy_hook = self.on_pinned_buy
        self.engine.rug_assess = self._rug_assess
        self.arena = labarena.Arena(self.store, lookup=self.lookup)
        self.arena.buy_hook = self.on_arena_buy           # Lab "Copy buys" for the pinned arena seats
        self.status["seeded_from_snapshot"] = self.seeded

    def _rug_assess(self, mint):
        """The desk's rug-risk badge for a coin ({"level","score","reasons"}), or None when the coin is not in the feed."""
        tok = self.feed.tokens.get(mint)
        if not tok:
            return None
        from . import rugrisk
        return rugrisk.assess_tok(tok)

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
        f, seen = self.feed, []
        for lst in ("new", "stretch", "migrated", "trending"):
            for m in f.lists.get(lst, []):
                if m in seen or m not in f.tokens or f.tokens[m].get("source") == "sample":
                    continue
                seen.append(m)
        return seen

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
                toks[m] = public_token(t)
                tags.setdefault(m, []).append(lst)
        for m in self._discover():
            toks.setdefault(m, public_token(self.feed.tokens[m]))
            tags.setdefault(m, []).append("disc")
        alerts = self._alert_rows(now)
        copy_since = self._copy_open_since()
        out = {}
        for m, t in toks.items():
            t.setdefault("mint", m)
            sells = self._smart_sells_for(m, copy_since.get(m))
            c = labsim.make_candidate(t, now, alerts.get(m), tags.get(m), smart_sells=sells)
            if c:
                out[m] = c
        return out

    def lookup(self, mint):
        t = self.feed.tokens.get(mint)
        if not t:
            return None
        sells = self._smart_sells_for(mint, self._copy_open_since().get(mint))
        return labsim.make_candidate(public_token(t), time.time(), self._alerts.get(mint), smart_sells=sells)

    # ------------------------------------------------------------ loop
    def step(self, now: float | None = None) -> int:
        now = time.time() if now is None else now
        c = self.candidates(now)
        self.engine.tick(now, c)
        if self.arena is not None:
            try:
                self.arena.tick(now, c)      # 16-bot scalper arena, same candidates, no extra network calls
            except Exception as e:  # noqa: BLE001
                self.status["arena_error"] = f"{type(e).__name__}: {e}"[:200]
                log.exception("arena step")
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

    # ------------------------------------------------------------ view for the 🧪 Lab tab
    def view(self, recent: int = 12) -> dict:
        now = time.time()
        q = self.store.q
        psets = q("SELECT * FROM param_sets")
        out = []
        for t in labsim.ORDER:
            champ = next((p for p in psets if p["trader"] == t and p["role"] == "champion"), None)
            chal = next((p for p in psets if p["trader"] == t and p["role"] == "challenger"), None)
            tt = q("SELECT pid, pnl, hold_s, exit_ts, reason FROM trades WHERE trader=? AND role!='pinned'", t)
            ct = [x for x in tt if champ and x["pid"] == champ["pid"]]
            reasons: dict[str, int] = {}
            for x in ct:
                reasons[x["reason"]] = reasons.get(x["reason"], 0) + 1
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
                                  "age_s": int(now - r["entry_ts"]), "suspect": bool(tok.get("suspect"))})
            closed = q("SELECT pid, role, mint, symbol, entry_ts, exit_ts, entry_mc, exit_mc, pnl, pnl_pct, hold_s, reason "
                       "FROM trades WHERE trader=? AND role!='pinned' ORDER BY exit_ts DESC, id DESC LIMIT ?", t, recent)
            out.append({
                "trader": t, "label": LABELS.get(t, t),
                "champion_pid": champ and champ["pid"], "challenger_pid": chal and chal["pid"],
                "champion_params": json.loads(champ["params"]) if champ else None,
                "challenger_params": json.loads(chal["params"]) if chal else None,
                "champion_balance": champ and round(champ["balance"], 4),
                "stats": labsim.stats(ct), "stats_all_variants": labsim.stats(tt), "exit_reasons": reasons,
                "open": sorted(opens, key=lambda o: o["entry_ts"]), "recent": closed,
            })
        return {"paper_only": True, "enabled": True, "now": now, "status": self.status, "traders": out,
                "arena_rug": self._arena_rug_view(psets), "arena_rugs": self._arena_rug_views(psets), "db": os.path.basename(self.path)}

    def sync_source(self, trader: str):
        """Auto-sync sources beyond the 6 lab traders -> (key, lab_trader_kind, params) or None.
        'arena11' = the bot currently in the pinned arena slot (scalper settings); 'arenarug' = the Quality variant seeded from
        arena bot #11 + rug checks while it is a live champion/challenger."""
        if trader == "arena11":
            b = self.arena.bots.get(labarena.PINNED_SLOT) if self.arena else None
            return (b.id, "scalper", dict(b.params)) if b else None
        if trader == "arenarug" and self.store:
            rows = self.store.q("SELECT pid, params FROM param_sets WHERE trader='quality' AND changes LIKE '%\"seed\"%' "
                                "AND role IN ('champion','challenger','pinned') AND status IN ('active','retiring') ORDER BY pid ASC LIMIT 1")
            return (rows[0]["pid"], "quality", json.loads(rows[0]["params"])) if rows else None
        return None

    def _arena_rug_views(self, psets) -> list[dict]:
        """Every pinned Arena + rug variant (rank 1 = bot #11, then ranks 2-4), best rank first."""
        pins = [p for p in psets if p["trader"] == "quality" and p["role"] == "pinned"]
        eng = getattr(self, "engine", None)
        key = lambda p: (eng.pinned_info(p["pid"])["rank"] if eng else 1, p["pid"])  # noqa: E731
        out = [self._arena_rug_view(psets, p) for p in sorted(pins, key=key)]
        if not out:                                  # older database: the seeded variant is still a challenger/champion
            one = self._arena_rug_view(psets)
            out = [one] if one else []
        return out

    def _arena_rug_view(self, psets, p=None) -> dict | None:
        """One pinned Quality-trader variant seeded from an arena bot + rug checks (see labsim.Engine._seed_arena_challenger)."""
        if p is None:
            seeded = [x for x in psets if x["trader"] == "quality" and ('"seed"' in (x.get("changes") or "") or x["role"] == "pinned")]
            if not seeded:
                return None
            p = max(seeded, key=lambda x: x["pid"])
        champ = next((x for x in psets if x["trader"] == "quality" and x["role"] == "champion"), None)
        tr = self.store.q("SELECT pnl, hold_s, exit_ts, reason FROM trades WHERE pid=?", p["pid"])
        reasons: dict[str, int] = {}
        for x in tr:
            reasons[x["reason"]] = reasons.get(x["reason"], 0) + 1
        recent = self.store.q("SELECT pid, role, mint, symbol, entry_ts, exit_ts, entry_mc, exit_mc, pnl, pnl_pct, hold_s, reason "
                              "FROM trades WHERE pid=? ORDER BY exit_ts DESC, id DESC LIMIT 12", p["pid"])
        now = time.time()
        feed_tokens = getattr(getattr(self, "feed", None), "tokens", None) or {}
        opens = []
        for r in self.store.q("SELECT * FROM positions WHERE pid=? ORDER BY entry_ts", p["pid"]):
            tok = feed_tokens.get(r["mint"]) or {}
            px = tok.get("price_usd") if not tok.get("suspect") else None
            move = (px / r["entry_mark"] - 1) * 100 if px and r["entry_mark"] else None
            opens.append({"pid": p["pid"], "role": p["role"], "mint": r["mint"], "symbol": r["symbol"], "entry_ts": r["entry_ts"],
                          "entry_mc": r["entry_mc"], "move_pct": round(move, 1) if move is not None else None,
                          "age_s": int(now - r["entry_ts"]), "suspect": bool(tok.get("suspect"))})
        eng = getattr(self, "engine", None)
        d = (getattr(eng, "diag", None) or {}).get(p["pid"]) or {}
        diag = None
        if d:
            diag = dict(d.get("now") or {})
            diag["rug_blocked_total"] = len(d.get("rug_blocked") or ())
            diag["rug_reasons"] = dict(d.get("rug_reasons") or {})
        eng2 = getattr(self, "engine", None)
        info = eng2.pinned_info(p["pid"]) if eng2 else {"rank": 1, "slot": 11}
        return {"pid": p["pid"], "role": p["role"], "status": p["status"], "note": p.get("note"),
                "rank": info["rank"], "slot": info["slot"],
                "champion_pid": champ and champ["pid"], "balance": round(p["balance"], 4),
                "params": json.loads(p["params"]), "stats": labsim.stats(tr), "created_ts": p["created_ts"],
                "exit_reasons": reasons, "recent": recent, "open": opens, "diag": diag}
