"""Grok Core: xAI Grok as the PAPER desk's core trader, under the owner's control.

What Grok may do (only while its state is "running" and XAI_API_KEY is set):
  * entry gate: BUY/SKIP on candidate paper buys (fails open: no answer = the desk's own rules decide)
  * exit checks: SELL/HOLD on open paper agent positions (SL/TP/trailing/rug exits always run first in the engine)
  * auto-tune: periodic review of paper results; may patch validated paper agent settings and start/stop the paper agent
  * X search: live X posts, replies and engagement about a coin via the xAI Responses API x_search tool
Hard boundary: paper agent config + paper agent start/stop + paper buys/sells only. Never Real mode, wallets, keys or auth.
Paused or stopped = Grok steps aside completely; the paper desk keeps running on its current preset and settings.
The API key is never logged or returned.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import time
from datetime import datetime

import httpx

from . import agent as ag
from .gemini import GATE_RULES, UNTRUSTED

log = logging.getLogger("grok")
API = "https://api.x.ai/v1/responses"
DEFAULT_MODEL = "grok-4-1-fast-non-reasoning"   # grok-4 family supports server-side tools (x_search) on the Responses API
DEFAULT_TUNE_MODEL = "grok-4-1-fast-reasoning"  # auto-tune review only: deeper thinking, not on the scalp path
STATES = ("running", "paused", "stopped")
TOGGLES = ("entry_gate", "exit_gate", "auto_tune", "x_search")
TICK_S = 10
TIMEOUT_S = 25.0
TUNE_TIMEOUT_S = 45.0      # reasoning review needs more time to finish
ENTRY_CACHE_S = 600
EXIT_EVERY_S = 60          # at most one Grok exit check per held coin per minute
RATE_COOLDOWN_S = 60       # after an xAI 429, no calls for this long
TUNE_MIN_S, TUNE_MAX_S = 60, 86400
LOG_CAP = 300              # Grok log keeps the last N rows per user
LOG_KINDS = ("entry", "exit", "review", "tune", "state", "error", "chat", "x")


def _env_num(name: str, default: float) -> float:
    try:
        return float(os.environ.get(name, default))
    except (TypeError, ValueError):
        return default


def x_cache_s() -> float:
    return _env_num("GROK_X_CACHE_S", 600)


def calls_per_min() -> int:
    return int(_env_num("GROK_CALLS_PER_MIN", 6))


def max_per_day() -> int:
    return int(_env_num("GROK_MAX_PER_DAY", 200))


# 🟠 Claude Core: the same AI core on Anthropic's Messages API. Used when ANTHROPIC_API_KEY is set (or CORE_PROVIDER=claude);
# CORE_PROVIDER=grok forces xAI. Claude has no X feed: the "X search" toggle uses Claude's web search tool instead.
CLAUDE_API = "https://api.anthropic.com/v1/messages"
CLAUDE_MODEL = "claude-haiku-5-5"          # fast + cheap: entry/exit checks every few seconds
CLAUDE_TUNE_MODEL = "claude-sonnet-5-5"    # auto-tune review only


def provider() -> str:
    want = (os.environ.get("CORE_PROVIDER") or "").strip().lower()
    if want in ("claude", "grok"):
        return want
    return "claude" if (os.environ.get("ANTHROPIC_API_KEY") or "").strip() else "grok"


def key_name() -> str:
    return "ANTHROPIC_API_KEY" if provider() == "claude" else "XAI_API_KEY"


def core_name() -> str:
    return "Claude Core" if provider() == "claude" else "Grok Core"


def has_key() -> bool:
    return bool((os.environ.get(key_name()) or "").strip())


def model_name() -> str:
    if provider() == "claude":
        return (os.environ.get("CLAUDE_CORE_MODEL") or CLAUDE_MODEL).strip() or CLAUDE_MODEL
    return (os.environ.get("GROK_CORE_MODEL") or DEFAULT_MODEL).strip() or DEFAULT_MODEL


def tune_model_name() -> str:
    if provider() == "claude":
        return (os.environ.get("CLAUDE_TUNE_MODEL") or CLAUDE_TUNE_MODEL).strip() or CLAUDE_TUNE_MODEL
    return (os.environ.get("GROK_TUNE_MODEL") or DEFAULT_TUNE_MODEL).strip() or DEFAULT_TUNE_MODEL


# ---------------------------------------------------------------- paper config safety
BOOL_KEYS = {"ask_before", "require_more_buys", "require_socials", "rug_filter", "ai_gate", "reentry", "smart_only", "ind_gate",
             "alert_mode", "usd_scale", "scale_in", "tp_again", "flat_exit", "verify_entry", "exit_gross", "liq_drop_skip",
             "rug_autosell", "rug_ready", "lab_unknown_fails", "of_gate", "of_exit", "of_absorb", "of_exhaust", "copy_mode", "copy_sell"}
OTHER_KEYS = {"preset", "sources", "alert_sources", "no_socials_mode", "ind_mode", "of_tf"}
ALLOWED_KEYS = set(ag.NUM_KEYS) | BOOL_KEYS | OTHER_KEYS
# Friendly names Grok (or the owner) may use for real config keys.
ALIASES = {"stop_loss": "sl", "stop": "sl", "take_profit": "tp1", "tp": "tp1", "trail_pct": "trail", "trailing": "trail",
           "trailing_stop": "trail", "buy_sol": "size", "buy_size": "size", "liquidity_min": "liq_min", "min_liq": "liq_min",
           "min_mc": "mc_min", "max_mc": "mc_max", "of_enabled": "of_gate"}
# Never, whatever the model says: Real mode, wallets, keys, auth, system. (Allow-list above is the real guard.)
UNSAFE_RE = re.compile(r"real|live|wallet|private|secret|key|seed|sign|auth|token|password|phantom|env|file|path|admin|user", re.I)


def clean_patch(patch) -> tuple[dict, list[str]]:
    """Keep only validated paper agent settings. Returns (clean, rejected_keys)."""
    out, rejected = {}, []
    if not isinstance(patch, dict):
        return out, rejected
    for k, v in patch.items():
        k = ALIASES.get(str(k), str(k))
        if k not in ALLOWED_KEYS or (UNSAFE_RE.search(k) and k not in ag.NUM_KEYS and k not in BOOL_KEYS):
            rejected.append(k)
            continue
        if k == "preset" and v not in ag.PRESETS:
            rejected.append(k)
            continue
        if k in ag.NUM_KEYS:
            try:
                v = float(v)
            except (TypeError, ValueError):
                rejected.append(k)
                continue
        elif k in BOOL_KEYS:
            v = v if isinstance(v, bool) else str(v).lower() in ("1", "true", "yes", "on")
        elif k in ("sources", "alert_sources") and not isinstance(v, list):
            rejected.append(k)
            continue
        out[k] = v
    return out, rejected


def _fmt(v) -> str:
    if isinstance(v, bool):
        return "on" if v else "off"
    if isinstance(v, float):
        return f"{v:g}"
    if isinstance(v, list):
        return ",".join(str(x) for x in v) or "none"
    return str(v)


def _json(text: str | None) -> dict | None:
    if not text:
        return None
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        return None
    try:
        d = json.loads(m.group(0))
    except json.JSONDecodeError:
        return None
    return d if isinstance(d, dict) else None


def _short(s, n: int = 160) -> str:
    return " ".join(str(s or "").split())[:n]


def response_text(data: dict) -> str:
    """Text from an xAI Responses API reply (output_text, or the message items in output), or from an Anthropic
    Messages reply (content blocks of type text; web-search blocks are skipped)."""
    if not isinstance(data, dict):
        return ""
    if data.get("type") == "message" and isinstance(data.get("content"), list):
        return "".join(c.get("text") or "" for c in data["content"] if isinstance(c, dict) and c.get("type") == "text").strip()
    if isinstance(data.get("output_text"), str) and data["output_text"].strip():
        return data["output_text"].strip()
    parts = []
    for item in data.get("output") or []:
        if not isinstance(item, dict) or item.get("type") not in (None, "message"):
            continue
        for c in item.get("content") or []:
            if isinstance(c, dict) and c.get("type") in ("output_text", "text") and c.get("text"):
                parts.append(c["text"])
    return "".join(parts).strip()


MINT_RE = re.compile(r"^[1-9A-HJ-NP-Za-km-z]{32,44}$")
CMD_STOP = re.compile(r"^(stop (?:grok|claude)|(?:grok|claude) stop)$")
CMD_PAUSE = re.compile(r"^(pause (?:grok|claude)|(?:grok|claude) pause)$")
CMD_RESUME = re.compile(r"^(resume grok|start grok|grok start|grok resume)$")
CMD_STATUS = re.compile(r"^(grok status|grok)$")
CMD_LOG = re.compile(r"^(?:grok logs?|logs? grok)$")
CMD_X = re.compile(r"^grok (?:check x|x|x check)\s+\$?(\S+)$", re.I)
CMD_SELL = re.compile(r"^grok (?:sell|exit|close)\s+\$?(\S+)$", re.I)
CMD_BUY = re.compile(r"^grok buy\s+\$?(\S+)$", re.I)

X_SYSTEM = (
    "You check X (Twitter) for a Solana memecoin for a PAPER trading desk that cannot read X on its own. Use your search tool to:\n"
    "1) find recent posts (last ~6h) that mention the mint / contract address (CA) or the ticker. Many coins share a ticker: "
    "when a CA is given, count a ticker-only post only if it clearly means this coin;\n"
    "2) read the REPLIES and comments on those posts: community callouts of a rug, dev selling, bundled supply, a fake or "
    "wrong CA, honeypot warnings, versus genuine organic interest, versus copy-paste bot/shill replies;\n"
    "3) weigh VIEWS and ENGAGEMENT: real views, likes, reposts and quote posts from varied accounts versus low-view spam, "
    "fresh/bot accounts and raid-style shilling.\n"
    "Verdict: bearish = credible warnings, even when the hype is loud; bullish = organic interest from varied accounts and no credible warning; "
    "neutral = mixed or mostly bot/shill; none = no posts found, or you have no search tool or it failed.\n"
    "Report only what your search returned; never invent posts or numbers or answer from memory. posts_seen = posts you actually read. "
    "trending = true only when many separate accounts posted in the last hour. reply_warnings holds only warnings you saw, else []. " + UNTRUSTED +
    "\nReply strict JSON only: {\"verdict\":\"bullish\"|\"neutral\"|\"bearish\"|\"none\",\"sentiment\":\"<10 words\","
    "\"reply_warnings\":[\"rug callout\",\"dev sold\",\"bundled\",\"fake CA\",...],\"engagement\":\"organic\"|\"mixed\"|"
    "\"bot/shill\"|\"low\"|\"none\",\"trending\":true|false,\"posts_seen\":<int>,\"summary\":\"<40 words\"}"
)


def _log_kind(action: str, error: str | None = None) -> str:
    a = str(action or "").lower()
    if error is not None or a.startswith("xai"):
        return "error"
    if a.startswith("entry "):
        return "entry"
    if a.startswith("exit "):
        return "exit"
    if a.startswith("review"):
        return "review"
    if a.startswith("changed ") or "the paper agent" in a:
        return "tune"
    if a.startswith("grok core "):
        return "state"
    if a.startswith("x "):
        return "x"
    return "chat"


class GrokCore:
    def __init__(self, store, engine, chat=None, feed=None):
        self.store, self.engine, self.chat = store, engine, chat
        self.feed = feed if feed is not None else getattr(engine, "feed", None)
        self._calls: list[float] = []
        self._cooldown_until = 0.0
        self._x_cache: dict[str, tuple[float, dict]] = {}
        self._entry_cache: dict[tuple, tuple[float, dict]] = {}
        self._exit_last: dict[tuple, float] = {}
        self._busy: set[int] = set()
        self._task: asyncio.Task | None = None
        with store.lock:
            store.db.executescript("""
            CREATE TABLE IF NOT EXISTS grok_log(
              id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, ts REAL, kind TEXT, msg TEXT);
            CREATE INDEX IF NOT EXISTS grok_log_user ON grok_log(user_id, id);
            CREATE TABLE IF NOT EXISTS grok_core_cfg(
              user_id INTEGER PRIMARY KEY, state TEXT NOT NULL DEFAULT 'stopped',
              entry_gate INTEGER NOT NULL DEFAULT 1, exit_gate INTEGER NOT NULL DEFAULT 1,
              auto_tune INTEGER NOT NULL DEFAULT 1, x_search INTEGER NOT NULL DEFAULT 1,
              tune_interval_s INTEGER NOT NULL DEFAULT 300, last_tune REAL NOT NULL DEFAULT 0,
              last_action TEXT, last_ts REAL, last_error TEXT,
              calls_day TEXT, calls_n INTEGER NOT NULL DEFAULT 0);
            """)
            store.db.commit()

    # ------------------------------------------------------------ state
    def get(self, uid: int) -> dict:
        with self.store.lock:
            r = self.store.db.execute("SELECT * FROM grok_core_cfg WHERE user_id=?", (uid,)).fetchone()
        d = dict(r) if r else {"state": "stopped", "entry_gate": 1, "exit_gate": 1, "auto_tune": 1, "x_search": 1,
                               "tune_interval_s": 300, "last_tune": 0, "last_action": None, "last_ts": None,
                               "last_error": None, "calls_day": None, "calls_n": 0}
        for k in TOGGLES:
            d[k] = bool(d[k])
        if d["state"] not in STATES:
            d["state"] = "stopped"
        return d

    def update(self, uid: int, **fields) -> dict:
        cur = self.get(uid)
        if "state" in fields and fields["state"] not in STATES:
            raise ValueError("state must be running, paused or stopped")
        for k in TOGGLES:
            if k in fields:
                fields[k] = int(bool(fields[k]))
        if "tune_interval_s" in fields:
            fields["tune_interval_s"] = int(max(TUNE_MIN_S, min(TUNE_MAX_S, float(fields["tune_interval_s"]))))
        cols = ("state", "entry_gate", "exit_gate", "auto_tune", "x_search", "tune_interval_s", "last_tune",
                "last_action", "last_ts", "last_error", "calls_day", "calls_n")
        row = {k: (int(cur[k]) if k in TOGGLES else cur[k]) for k in cols}
        row.update({k: v for k, v in fields.items() if k in cols})
        with self.store.lock:
            self.store.db.execute(
                "INSERT INTO grok_core_cfg(user_id, " + ", ".join(cols) + ") VALUES(?" + ", ?" * len(cols) + ") "
                "ON CONFLICT(user_id) DO UPDATE SET " + ", ".join(k + "=excluded." + k for k in cols),
                (uid, *[row[k] for k in cols]))
            self.store.db.commit()
        return self.get(uid)

    def set_state(self, uid: int, state: str) -> dict:
        d = self.update(uid, state=state)
        self._note(uid, f"Grok Core {state} by you")
        if state != "running":
            self._exit_last = {k: v for k, v in self._exit_last.items() if k[0] != uid}
        return d

    def _note(self, uid: int, action: str, error: str | None = None, kind: str | None = None):
        f = {"last_action": _short(action, 200), "last_ts": time.time()}
        if error is not None:
            f["last_error"] = _short(error, 200)
        self.update(uid, **f)
        msg = action if error is None else f"{action}: {error}"
        self.log_add(uid, kind or _log_kind(action, error), msg)

    # ------------------------------------------------------------ Grok log (history; DB only, never calls xAI)
    @staticmethod
    def _scrub(msg: str) -> str:
        s = str(msg or "")
        for kn in ("XAI_API_KEY", "ANTHROPIC_API_KEY"):
            key = (os.environ.get(kn) or "").strip()
            if key:
                s = s.replace(key, "[redacted]")
        return re.sub(r"(?i)bearer\s+[A-Za-z0-9._\-]+", "Bearer [redacted]", s)

    def log_add(self, uid: int, kind: str, msg: str):
        kind = kind if kind in LOG_KINDS else "grok"
        try:
            with self.store.lock:
                self.store.db.execute("INSERT INTO grok_log(user_id, ts, kind, msg) VALUES(?,?,?,?)",
                                      (uid, time.time(), kind, _short(self._scrub(msg), 300)))
                self.store.db.execute("DELETE FROM grok_log WHERE user_id=? AND id NOT IN "
                                      "(SELECT id FROM grok_log WHERE user_id=? ORDER BY id DESC LIMIT ?)", (uid, uid, LOG_CAP))
                self.store.db.commit()
        except Exception:  # noqa: BLE001  (logging must never break trading)
            log.exception("grok log write")

    def log_rows(self, uid: int, limit: int = 100) -> list[dict]:
        limit = max(1, min(LOG_CAP, int(limit or 100)))
        with self.store.lock:
            rows = self.store.db.execute("SELECT id, ts, kind, msg FROM grok_log WHERE user_id=? ORDER BY id DESC LIMIT ?",
                                         (uid, limit)).fetchall()
        return [{"id": r["id"], "ts": r["ts"], "kind": r["kind"], "msg": self._scrub(r["msg"])} for r in rows]

    def log_text(self, uid: int, n: int = 15) -> str:
        rows = self.log_rows(uid, n)
        if not rows:
            return "Grok log is empty so far. Entry decisions, exit checks, reviews, setting changes and errors will show here."
        lines = [f"Grok log (last {len(rows)}, newest first):"]
        for r in rows:
            lines.append(datetime.fromtimestamp(r["ts"]).strftime("%H:%M:%S") + f" [{r['kind']}] {r['msg']}")
        return "\n".join(lines)

    def active(self, uid: int, toggle: str | None = None) -> bool:
        d = self.get(uid)
        return d["state"] == "running" and has_key() and (toggle is None or bool(d.get(toggle)))

    def calls_today(self, uid: int) -> int:
        d = self.get(uid)
        return d["calls_n"] if d.get("calls_day") == datetime.now().strftime("%Y-%m-%d") else 0

    def status(self, uid: int) -> dict:
        d = self.get(uid)
        st = d["state"]
        return {"state": st, "label": (f"No {key_name()}" if not has_key() else st.capitalize()),
                "name": core_name(), "provider": provider(), "key_name": key_name(),
                "has_key": has_key(), "model": model_name(), "tune_model": tune_model_name(), "active": st == "running" and has_key(),
                **{k: d[k] for k in TOGGLES}, "tune_interval_s": d["tune_interval_s"],
                "calls_today": self.calls_today(uid), "max_per_day": max_per_day(), "calls_per_min": calls_per_min(),
                "rate_limited_until": self._cooldown_until if time.time() < self._cooldown_until else None,
                "last_action": d["last_action"], "last_ts": d["last_ts"], "last_error": d["last_error"],
                "last_tune": d["last_tune"] or None,
                "note": f"Stopping or pausing {core_name()} leaves the paper desk running normally."}

    # ------------------------------------------------------------ xAI
    def _budget_ok(self, uid: int) -> bool:
        now = time.time()
        if now < self._cooldown_until:
            return False
        self._calls = [t for t in self._calls if now - t < 60]
        return len(self._calls) < calls_per_min() and self.calls_today(uid) < max_per_day()

    def _count(self, uid: int):
        self._calls.append(time.time())
        self.update(uid, calls_day=datetime.now().strftime("%Y-%m-%d"), calls_n=self.calls_today(uid) + 1)

    async def _post(self, payload: dict, timeout: float | None = None) -> tuple[int, dict | None]:
        key = (os.environ.get(key_name()) or "").strip()
        async with httpx.AsyncClient(timeout=timeout or TIMEOUT_S) as c:
            if provider() == "claude":
                r = await c.post(CLAUDE_API, headers={"x-api-key": key, "anthropic-version": "2023-06-01",
                                                      "content-type": "application/json"}, json=payload)
            else:
                r = await c.post(API, headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"}, json=payload)
        try:
            data = r.json()
        except ValueError:
            data = None
        return r.status_code, data

    async def ask(self, uid: int, system: str, user: str, x: bool = False, max_tokens: int = 300,
                  model: str | None = None, timeout: float | None = None) -> str | None:
        """One Responses API call (x=True adds the x_search tool). None on no key, budget, error or rate limit.
        model defaults to model_name() (fast); timeout defaults to TIMEOUT_S."""
        if not has_key() or not self._budget_ok(uid):
            return None
        if provider() == "claude":
            name = model or model_name()
            payload = {"model": name, "max_tokens": max_tokens, "system": system,
                       "messages": [{"role": "user", "content": user[:6000]}]}
            if "-4-5" not in name:   # newer models think first, and that counts: a tight limit would cut the answer off
                payload.update(max_tokens=max(max_tokens, 4000), output_config={"effort": "low"})
                timeout = max(timeout or TIMEOUT_S, 30)
            if x:   # no X feed on Claude: public web search (X posts, news) for the coin, a few lookups at most
                payload["tools"] = [{"type": "web_search_20250305", "name": "web_search", "max_uses": 3}]
                payload["max_tokens"] = max(payload["max_tokens"], 800)
        else:
            payload = {"model": model or model_name(), "max_output_tokens": max_tokens,
                       "input": [{"role": "system", "content": system}, {"role": "user", "content": user[:6000]}]}
            if x:
                payload["tools"] = [{"type": "x_search"}]
        self._count(uid)
        try:
            code, data = await self._post(payload, timeout=timeout)
        except Exception as e:  # noqa: BLE001
            log.warning("grok call failed: %s", type(e).__name__)
            self._note(uid, core_name() + " call failed", f"network: {type(e).__name__}")
            return None
        if code == 429:
            self._cooldown_until = time.time() + RATE_COOLDOWN_S
            self._note(uid, core_name() + " rate limit", f"{'Anthropic' if provider() == 'claude' else 'xAI'} 429: rate limited, pausing calls for 60s")
            return None
        if code != 200:
            log.warning("grok http %s", code)
            self._note(uid, core_name() + " error", f"{'Anthropic' if provider() == 'claude' else 'xAI'} http {code}"
                       + (" (out of credits: top up your account)" if code == 402 or (code == 400 and "credit" in str(data).lower()) else ""))
            if not (x and code in (400, 404, 422) and self._budget_ok(uid)):
                return None
            payload.pop("tools", None)   # x_search unavailable for this model/account: answer without X
            self._count(uid)
            try:
                code, data = await self._post(payload, timeout=timeout)
            except Exception:  # noqa: BLE001
                return None
            if code != 200:
                return None
        return response_text(data or {}) or None

    # ------------------------------------------------------------ X search
    def _xkey(self, ref: str) -> str:
        return ref if MINT_RE.match(ref or "") else str(ref or "").upper().lstrip("$")

    def cached_x(self, ref: str) -> dict | None:
        hit = self._x_cache.get(self._xkey(ref))
        if hit and time.time() - hit[0] < x_cache_s():
            return hit[1]
        return None

    async def x_check(self, uid: int, symbol: str | None, mint: str | None = None) -> dict | None:
        """Live X check for one coin (posts, replies, engagement), cached per mint/symbol."""
        ref = mint or symbol or ""
        hit = self.cached_x(ref)
        if hit:
            return {**hit, "cached": True}
        q = ("$" + symbol) if symbol else ""
        if mint:
            q = (q + " / CA " if q else "CA ") + mint
        text = await self.ask(uid, X_SYSTEM, f"Coin: {q}. Check posts, replies/comments and views/engagement on X.",
                              x=True, max_tokens=350)
        d = _json(text)
        if not d and text:
            d = {"verdict": "neutral", "summary": text}
        if not d:
            return None
        try:
            seen = int(d.get("posts_seen") or 0)
        except (TypeError, ValueError):
            seen = 0
        out = {"symbol": symbol, "mint": mint, "verdict": str(d.get("verdict") or "neutral").lower(),
               "sentiment": _short(d.get("sentiment"), 60),
               "reply_warnings": [_short(f, 40) for f in (d.get("reply_warnings") or d.get("flags") or [])][:5],
               "engagement": _short(d.get("engagement") or "none", 20), "trending": bool(d.get("trending")),
               "posts_seen": seen, "summary": _short(d.get("summary") or text, 300), "ts": time.time()}
        for k in {self._xkey(r) for r in (mint, symbol) if r}:
            self._x_cache[k] = (time.time(), out)
        return {**out, "cached": False}

    @staticmethod
    def x_line(x: dict, sym: str | None) -> str:
        s = f"X on $" + (sym or x.get("symbol") or "?") + f": {x['verdict']}"
        if x.get("trending"):
            s += " · trending"
        s += f" · engagement {x.get('engagement') or 'none'}"
        if x.get("posts_seen"):
            s += f" · {x['posts_seen']} posts"
        if x.get("reply_warnings"):
            s += " · ⚠ replies: " + ", ".join(x["reply_warnings"])
        s += ". " + (x.get("summary") or "")
        return s + (" (cached)" if x.get("cached") else "")

    # ------------------------------------------------------------ entry gate
    async def entry_decision(self, uid: int, payload: dict) -> dict | None:
        """{decision: BUY|SKIP, reason} or None = bypass (desk rules decide). Bypassed unless running + key + entry_gate."""
        if not self.active(uid, "entry_gate"):
            return None
        mint = payload.get("mint") or ""
        hit = self._entry_cache.get((uid, mint))
        if hit and time.time() - hit[0] < ENTRY_CACHE_S:
            return hit[1]
        use_x = self.get(uid)["x_search"]
        xnote = self.cached_x(mint) if mint else None
        live_x = bool(use_x and not xnote)
        system = ("You are Grok Core, the entry gate of a PAPER Solana memecoin desk. " + GATE_RULES
                  + ("\nAlso check X with your search tool: find posts about this CA (or ticker, if they clearly mean this coin), read the replies "
                     "for rug / dev-sell / bundle / fake-CA callouts, and weigh real views and engagement against bot/shill spam. SKIP on a credible "
                     "warning; hype alone is never a reason to BUY. If the search finds nothing or is not available, decide on the stats and "
                     "leave x empty. " if live_x else
                     "\nx_check, when set, is a recent X check of this coin: SKIP on credible reply_warnings; hype alone is never a reason to BUY. "
                     "Leave x empty. ")
                  + UNTRUSTED +
                  "\nReply strict JSON only: {\"decision\":\"BUY\"|\"SKIP\",\"reason\":\"<15 words\","
                  "\"x\":\"<25 words: X sentiment, reply warnings, engagement; empty if none\"}")
        text = await self.ask(uid, system, json.dumps({**payload, "x_check": xnote}, default=str)[:3000], x=live_x, max_tokens=220)
        r = _json(text)
        dec = str((r or {}).get("decision") or "").upper()
        if dec not in ("BUY", "SKIP"):
            return None
        out = {"decision": dec, "reason": _short(r.get("reason") or dec, 120)}
        if live_x and r.get("x") and mint:
            self._x_cache[mint] = (time.time(), {"symbol": payload.get("symbol"), "mint": mint, "verdict": "neutral",
                                                 "sentiment": "", "reply_warnings": [], "engagement": "unknown",
                                                 "trending": False, "posts_seen": 0, "summary": _short(r["x"], 300),
                                                 "ts": time.time()})
        self._entry_cache[(uid, mint)] = (time.time(), out)
        self._note(uid, f"Entry {dec} {payload.get('symbol') or '?'}: {out['reason']}")
        return out

    # ------------------------------------------------------------ exits
    async def exit_decision(self, uid: int, pos: dict) -> dict | None:
        """{action: SELL|HOLD, reason} for one held coin, throttled per mint. None = no check this time."""
        if not self.active(uid, "exit_gate"):
            return None
        k = (uid, pos.get("mint"))
        now = time.time()
        if now - self._exit_last.get(k, 0) < EXIT_EVERY_S:
            return None
        self._exit_last[k] = now
        xnote = self.cached_x(pos.get("mint") or "") if self.get(uid)["x_search"] else None
        system = ("You are Grok Core managing exits on a PAPER Solana memecoin desk. Hard stops, take-profits, trailing stops "
                  "and rug exits already run separately, so your default is HOLD.\n"
                  "Fields: pnl_pct_gross = % from the entry price now, before fees; peak_pct = highest % reached; chg_m5 = % price move in 5 min; "
                  "buys_m5, sells_m5 = trade counts; x_check = a recent X check. null = unknown, never a reason to SELL.\n"
                  "SELL (the whole position) only when the data shows a clear reason: momentum dying, sellers taking over (sells_m5 well "
                  "above buys_m5 with chg_m5 negative), credible rug/dev-sell warnings in X replies, or a stall after a pump "
                  "(well under peak_pct with volume fading). A small loss or a normal dip alone is HOLD. "
                  "The reason MUST name the figure or warning that decided it; never invent numbers. " + UNTRUSTED +
                  "\nReply strict JSON only: {\"action\":\"SELL\"|\"HOLD\",\"reason\":\"<15 words\"}")
        text = await self.ask(uid, system, json.dumps({**pos, "x_check": xnote}, default=str)[:3000], max_tokens=120)
        r = _json(text)
        act = str((r or {}).get("action") or "").upper()
        if act not in ("SELL", "HOLD"):
            return None
        return {"action": act, "reason": _short(r.get("reason") or act, 120)}

    def _pos_info(self, uid: int, p: dict, a: dict | None) -> dict:
        t = (self.feed.tokens.get(p["mint"]) if self.feed is not None else None) or {}
        px = t.get("price_usd")
        a = a or {}
        entry = a.get("entry_usd")
        return {"mint": p["mint"], "symbol": p.get("symbol"), "cost_sol": p.get("cost_sol"),
                "held_min": round((time.time() - (p.get("opened_at") or time.time())) / 60, 1),
                "pnl_pct_gross": round((px / entry - 1) * 100, 1) if px and entry else None,
                "peak_pct": round((a["peak_usd"] / entry - 1) * 100, 1) if entry and a.get("peak_usd") else None,
                "mc_usd": t.get("mc_usd"), "liq_usd": t.get("liq_usd"), "chg_m5": t.get("chg_m5"),
                "buys_m5": t.get("buys_m5"), "sells_m5": t.get("sells_m5"), "vol_m5": t.get("vol_m5")}

    async def exit_tick(self, uid: int) -> list[dict]:
        """Grok exit checks on open paper agent positions (only while running + exit_gate + key + paper agent running)."""
        done = []
        if not self.active(uid, "exit_gate"):
            return done
        _, agent_on = self.engine.cfg(uid)
        if not agent_on:
            return done
        apos = self.engine._apos(uid)
        for p in [p for p in self.store.positions(uid) if p.get("source") == "agent"]:
            if not self.active(uid, "exit_gate"):   # owner paused mid-loop
                break
            d = await self.exit_decision(uid, self._pos_info(uid, p, apos.get(p["mint"])))
            if not d:
                continue
            sym = p.get("symbol") or "?"
            if d["action"] != "SELL":
                self._note(uid, f"Exit HOLD {sym}: {d['reason']}", kind="exit")
                continue
            ok = await self.engine._sell(uid, p["mint"], sym, 100, "grok", f"Grok exit: {d['reason']} —", reason="grok_exit")
            if ok:
                self._post_chat(uid, f"Grok exit: sold $" + sym + f" (paper). {d['reason']}", p["mint"], sym)
                self._note(uid, f"Exit SELL {sym}: {d['reason']}", kind="exit")
                done.append({"mint": p["mint"], "symbol": sym, "reason": d["reason"]})
            else:
                self._note(uid, f"Exit SELL {sym} failed (sell didn't go through): {d['reason']}", kind="exit")
        return done

    # ------------------------------------------------------------ config control
    def apply_patch(self, uid: int, patch, why: str = "") -> tuple[list[str], list[str]]:
        """Apply a validated paper-config patch (only while running). Returns (changes 'key old → new', rejected keys)."""
        if self.get(uid)["state"] != "running":
            return [], []
        clean, rejected = clean_patch(patch)
        if not clean:
            return [], rejected
        old, _ = self.engine.cfg(uid)
        new = self.engine.save_cfg(uid, clean)
        changes = []
        if clean.get("preset") and new.get("preset") != old.get("preset"):
            changes.append(f"preset {old.get('preset')} → {new.get('preset')}")
        for k in clean:
            if k != "preset" and new.get(k) != old.get(k):
                changes.append(f"{k} {_fmt(old.get(k))} → {_fmt(new.get(k))}")
        if changes:
            msg = "Changed " + ", ".join(changes) + (f" — {_short(why, 140)}" if why else "")
            self._post_chat(uid, msg)
            self._note(uid, msg)
            try:
                self.engine.log(uid, "preset", "Grok Core: " + msg)
            except Exception:  # noqa: BLE001
                pass
        return changes, rejected

    def agent_action(self, uid: int, action, why: str = "") -> str | None:
        if self.get(uid)["state"] != "running" or action not in ("start", "stop"):
            return None
        _, on = self.engine.cfg(uid)
        if (action == "start") == on:
            return None
        self.engine.set_running(uid, action == "start", f"Grok Core: {_short(why, 80)}" if action == "stop" else "")
        msg = ("Started" if action == "start" else "Stopped") + " the paper agent" + (f" — {_short(why, 140)}" if why else "")
        self._post_chat(uid, msg)
        self._note(uid, msg)
        return msg

    def snapshot(self, uid: int) -> dict:
        cfg, on = self.engine.cfg(uid)
        keys = ("preset", "size", "max_open", "sl", "tp1", "tp1_sell", "tp2", "trail", "max_hold_min", "sources", "min_score",
                "mc_min", "mc_max", "liq_min", "min_holders", "min_vol_m5", "rug_filter", "copy_mode", "copy_sell", "smart_only",
                "alert_mode", "of_gate", "of_exit", "budget_sol", "day_loss_pct")
        with self.store.lock:
            rows = self.store.db.execute("SELECT symbol, pnl_sol, reason FROM trades WHERE user_id=? AND source='agent' "
                                         "AND side='sell' ORDER BY id DESC LIMIT 15", (uid,)).fetchall()
        apos = self.engine._apos(uid)
        return {"agent_running": on, "config": {k: cfg.get(k) for k in keys}, "presets": list(ag.PRESETS),
                "stats": self.engine.closed_stats(uid), "day_pnl_sol": round(self.engine.day_pnl(uid), 4),
                "recent_sells": [{"symbol": r["symbol"], "pnl_sol": round(r["pnl_sol"] or 0, 4), "reason": r["reason"]} for r in rows],
                "open": [self._pos_info(uid, p, apos.get(p["mint"])) for p in self.store.positions(uid) if p.get("source") == "agent"]}

    _PLAN = ("\nSettings (use these key names; send only the ones you change, never one that keeps its value):\n"
             "- sl, tp1, tp2, trail: % as positive numbers (sl 12 = sell at -12%); tp1_sell: % of the position sold at tp1; trail 0 = off\n"
             "- size, budget_sol: SOL; max_open: positions; max_hold_min: minutes, 0 = no limit; day_loss_pct: %\n"
             "- mc_min, mc_max, liq_min, min_vol_m5: USD; mc_max 0 = no limit; min_holders: count; min_score: 0-100\n"
             "- sources: the full new list, from " + ", ".join(ag.ACTIVE_SOURCES) + "\n"
             "- true/false: rug_filter, copy_mode, copy_sell, of_gate, of_exit, smart_only, alert_mode\n"
             "- preset: one name from presets. It replaces nearly all other settings, so change it only when that is the point\n"
             "Only PAPER settings; never Real mode, wallets or keys. agent_action starts or stops the paper agent; null = leave it. "
             "The reply MUST describe only what this patch and agent_action do; never claim a trade or any other change. "
             "Never invent numbers. " + UNTRUSTED +
             "\nReply strict JSON only: {\"reply\":\"<40 words\",\"patch\":{<settings to change, or empty>},"
             "\"agent_action\":\"start\"|\"stop\"|null,\"reason\":\"<20 words\"}")

    async def tune(self, uid: int, manual: bool = False) -> dict:
        """One review of paper results; may patch settings / start-stop the paper agent. Only while running + key."""
        d = self.get(uid)
        if d["state"] != "running" or not has_key():
            return {"ok": False, "reply": f"{core_name()} is not running" if has_key() else f"{key_name()} is not set"}
        if not manual and not d["auto_tune"]:
            return {"ok": False, "reply": "Auto-tune is off"}
        self.update(uid, last_tune=time.time())
        system = ("You are Grok Core, the core trader of a PAPER Solana memecoin scalping desk, reviewing results to tune "
                  "settings. stats = all closed trades (closed = coins, win_rate in %), recent_sells = the last 15 with their exit reason, "
                  "day_pnl_sol = today.\n"
                  "Change settings only when the data clearly supports it: a pattern across several recent sells, not one trade. "
                  "At most 3 small changes per review. With fewer than 10 closed coins, or no clear pattern, send an empty patch: no change is a good "
                  "answer. Never loosen rug_filter or raise size to win back losses. Stop the agent only on a clear reason (e.g. heavy "
                  "losing streak in a dead market). The reason MUST name the figures behind the change." + self._PLAN)
        r = _json(await self.ask(uid, system, json.dumps(self.snapshot(uid), default=str), max_tokens=400,
                                 model=tune_model_name(), timeout=TUNE_TIMEOUT_S))
        if not r:
            return {"ok": False, "reply": "Grok didn't answer (rate limit, budget or error)."}
        changes, rejected = self.apply_patch(uid, r.get("patch") or {}, r.get("reason") or r.get("reply") or "auto-tune")
        act = self.agent_action(uid, r.get("agent_action"), r.get("reason") or "")
        if not changes and not act:
            self._note(uid, "Review: no change — " + _short(r.get("reply") or r.get("reason"), 140))
            if manual:
                self._post_chat(uid, "Review: no changes. " + _short(r.get("reply"), 200))
        return {"ok": True, "reply": _short(r.get("reply"), 300), "changes": changes, "rejected": rejected, "agent_action": act}

    # ------------------------------------------------------------ paper trades from chat
    def _resolve(self, uid: int, ref: str) -> tuple[str | None, str | None]:
        ref = ref.strip().lstrip("$")
        if MINT_RE.match(ref):
            t = (self.feed.tokens.get(ref) if self.feed is not None else None) or {}
            p = self.store.position(uid, ref) or {}
            return ref, t.get("symbol") or p.get("symbol")
        up = ref.upper()
        for p in self.store.positions(uid):
            if str(p.get("symbol") or "").upper() == up:
                return p["mint"], p.get("symbol")
        best = None
        for m, t in (self.feed.tokens.items() if self.feed is not None else []):
            if str(t.get("symbol") or "").upper() == up and t.get("source") != "sample":
                if best is None or (t.get("liq_usd") or 0) > (best[1].get("liq_usd") or 0):
                    best = (m, t)
        return (best[0], best[1].get("symbol")) if best else (None, None)

    async def sell_cmd(self, uid: int, ref: str) -> str:
        if ref.lower() in ("all", "everything"):
            pos = self.store.positions(uid)
            if not pos:
                return "No open paper positions."
            sold = []
            for p in pos:
                if await self.engine._sell(uid, p["mint"], p.get("symbol") or "?", 100, "grok", "Grok exit (you asked) —", reason="grok_cmd"):
                    sold.append(p.get("symbol") or "?")
            left = len(pos) - len(sold)
            if not sold:
                return "Couldn't sell any position right now (no fresh quote or slippage); try again."
            msg = f"Sold {len(sold)} paper position(s): " + ", ".join("$" + s for s in sold) + "."
            if left:
                msg += f" {left} left (no fresh quote), try again."
            self._note(uid, msg)
            return msg
        mint, sym = self._resolve(uid, ref)
        if not mint or not self.store.position(uid, mint):
            return f"No open paper position for {ref}."
        ok = await self.engine._sell(uid, mint, sym or "?", 100, "grok", "Grok exit (you asked) —", reason="grok_cmd")
        tag = "$" + (sym or "?")
        msg = f"Sold {tag} (paper)." if ok else f"Couldn't sell {tag} right now (no fresh quote or slippage); try again."
        self._note(uid, msg)
        return msg

    async def buy_cmd(self, uid: int, ref: str) -> str:
        mint, sym = self._resolve(uid, ref)
        if not mint:
            return f"Couldn't find {ref} in the feed. Send the mint address."
        try:
            r = await self.engine.grok_buy(uid, mint, "you asked Grok")
        except Exception as e:  # noqa: BLE001  (TradeError: balance, max open, no price, rugged)
            return "Didn't buy $" + (sym or ref) + f": {_short(str(e), 120)}"
        msg = "Bought $" + (r.get("symbol") or sym or "?") + f" with {r['sol']:.4f} paper SOL. Normal SL/TP/trail now manage it."
        self._note(uid, msg)
        return msg

    # ------------------------------------------------------------ chat commands
    def status_text(self, uid: int) -> str:
        s = self.status(uid)
        on = lambda b: "on" if b else "off"  # noqa: E731
        txt = (f"{core_name()}: {s['state']}" + ("" if s["has_key"] else f" (no {key_name()})") +
               f" · entry gate {on(s['entry_gate'])} · exits {on(s['exit_gate'])} · auto-tune {on(s['auto_tune'])}"
               f" · X search {on(s['x_search'])} · calls today {s['calls_today']}/{s['max_per_day']}"
               f" · model {s['model']} · tune model {s['tune_model']}")
        if s["last_action"]:
            txt += f" · last: {s['last_action']}"
        return txt

    async def handle_chat(self, uid: int, text: str) -> list[tuple[str, str]] | None:
        """Owner commands for Grok (deterministic, before normal chat). None = not a Grok command."""
        raw = " ".join(text.strip().split()).lstrip("/")
        raw = re.sub(r"(?i)\bclaude\b", "grok", raw)     # "claude status", "resume claude": same commands as grok
        t = raw.lower()
        if CMD_STOP.match(t):
            self.set_state(uid, "stopped")
            return [("grok", f"{core_name()} stopped. No setting changes, entry gating, exit checks or X checks from me. "
                             "The paper desk keeps running normally on its current settings. Say “resume grok” to bring me back.")]
        if CMD_PAUSE.match(t):
            self.set_state(uid, "paused")
            return [("grok", "Grok Core paused. The paper desk keeps running normally on its current settings. "
                             "Say “resume grok” to continue.")]
        if CMD_RESUME.match(t):
            self.set_state(uid, "running")
            warn = "" if has_key() else f" ⚠ {key_name()} is not set, so I can't act until you add it to .env."
            return [("grok", "Grok Core running." + warn + " " + self.status_text(uid))]
        if CMD_STATUS.match(t):
            return [("grok", self.status_text(uid))]
        if CMD_LOG.match(t):
            return [("grok", self.log_text(uid, 15))]
        if not t.startswith("grok "):
            return None
        body = raw[5:].strip()
        m = CMD_X.match("grok " + body)
        if m:
            if not has_key():
                return [("grok", f"X checks need {key_name()} in .env.")]
            ref = m.group(1)
            mint, sym = self._resolve(uid, ref)
            if not mint and not MINT_RE.match(ref):
                sym = ref.lstrip("$").upper()
            x = await self.x_check(uid, sym, mint)
            if not x:
                return [("grok", "X check didn't run (rate limit, daily budget or xAI error). Try again in a minute.")]
            self._note(uid, "X " + self.x_line(x, sym), kind="x")
            return [("grok", self.x_line(x, sym))]
        st = self.get(uid)["state"]
        if st != "running":
            return [("grok", f"Grok Core is {st}, so I won't change settings or trade. Say “resume grok” first. "
                             "The paper desk is running normally meanwhile.")]
        if re.match(r"^(exit|sell|close) (all|everything)$", body, re.I):
            return [("grok", await self.sell_cmd(uid, "all"))]
        m = CMD_SELL.match("grok " + body)
        if m:
            return [("grok", await self.sell_cmd(uid, m.group(1)))]
        m = CMD_BUY.match("grok " + body)
        if m:
            return [("grok", await self.buy_cmd(uid, m.group(1)))]
        if not has_key():
            return [("grok", f"I need {key_name()} in .env to follow instructions. Commands that work without it: "
                             "stop grok · pause grok · resume grok · grok status · grok sell <coin> · grok exit all.")]
        system = ("You are Grok Core, the owner's core trader on a PAPER Solana memecoin desk. instruction = what the owner typed; "
                  "desk = the current settings and results.\n"
                  "Do exactly what the instruction asks by changing paper agent settings, and nothing beyond it. Use the owner's numbers as "
                  "given; for a change without a number (\"tighter stop\") make one moderate step from the current value. "
                  "If it is a question, answer it from desk with an empty patch. If it is unclear or no setting can do it, send an empty patch and say "
                  "what you need. Start or stop the agent only when the owner asks for it." + self._PLAN)
        r = _json(await self.ask(uid, system, json.dumps({"instruction": body[:400], "desk": self.snapshot(uid)}, default=str), max_tokens=400))
        if not r:
            return [("grok", "Grok didn't answer (rate limit, daily budget or xAI error). Try again in a minute.")]
        changes, rejected = self.apply_patch(uid, r.get("patch") or {}, "you asked: " + body[:80])
        act = self.agent_action(uid, r.get("agent_action"), r.get("reason") or "you asked")
        reply = _short(r.get("reply") or "Done.", 300)
        if rejected:
            reply += " (ignored: " + ", ".join(rejected[:5]) + ")"
        if not changes and not act:
            reply += " No settings changed."
            self._note(uid, "Chat: “" + _short(body, 80) + "” — no settings changed. " + _short(r.get("reply"), 120), kind="chat")
        return [("grok", reply)]

    def _post_chat(self, uid: int, text: str, mint: str | None = None, symbol: str | None = None):
        if self.chat is not None:
            try:
                self.chat.post(uid, "grok", text, mint, symbol)
            except Exception:  # noqa: BLE001
                log.exception("grok chat post")

    # ------------------------------------------------------------ loop
    def running_users(self) -> list[int]:
        with self.store.lock:
            return [r[0] for r in self.store.db.execute("SELECT user_id FROM grok_core_cfg WHERE state='running'")]

    async def tick(self):
        if not has_key():
            return
        for uid in self.running_users():
            if uid in self._busy:
                continue
            self._busy.add(uid)
            try:
                await self.exit_tick(uid)
                d = self.get(uid)
                if d["state"] == "running" and d["auto_tune"] and time.time() - (d["last_tune"] or 0) >= d["tune_interval_s"]:
                    if self.engine.cfg(uid)[1]:
                        await self.tune(uid)
            except Exception:  # noqa: BLE001
                log.exception("grok tick failed")
            finally:
                self._busy.discard(uid)

    async def run(self):
        while True:
            await self.tick()
            await asyncio.sleep(TICK_S)

    def start(self):
        if not self._task:
            self._task = asyncio.create_task(self.run(), name="grok")

    async def stop(self):
        if self._task:
            self._task.cancel()
            self._task = None
