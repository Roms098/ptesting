"""Social-link checks for the rug badge. Uses only links the desk already has (DexScreener token info, GeckoTerminal info,
pump metadata). No X API (no key on Termux). Network: one cached HEAD/GET per website domain (hours), budgeted by the
rugrisk service; everything else is local (SQLite link -> mints table + in-memory copy).

Findings (each becomes a plain reason in the badge):
  none      no X, Telegram or website (only when the data is known: DexScreener answered and the coin is not brand new)
  recycled  the same X handle / Telegram / website is on other coins the desk has seen (serial-rugger pattern)
  fake_x    the X link is a community, status, search or bare-site link, not a profile handle
  web_dead  the website does not load (cached per domain)
  changed   links changed or were removed after first seen
  good      real, unique, working socials (small bonus)
"""
from __future__ import annotations

import asyncio
import ipaddress
import logging
import os
import re
import socket
import time
from urllib.parse import urlparse

log = logging.getLogger("socials")


def _env(name, default):
    try:
        return float(os.environ.get(name, default))
    except (TypeError, ValueError):
        return float(default)


NONE_PTS = _env("RUG_SOC_NONE_PTS", 15)
RECYCLED_PTS = _env("RUG_SOC_RECYCLED_PTS", 40)           # strong: same link on other coins
RECYCLED_EXTRA_PTS = _env("RUG_SOC_RECYCLED_EXTRA_PTS", 10)  # when 3+ other coins share it
FAKE_X_PTS = _env("RUG_SOC_FAKE_X_PTS", 15)
WEB_DEAD_PTS = _env("RUG_SOC_WEB_DEAD_PTS", 15)
CHANGED_PTS = _env("RUG_SOC_CHANGED_PTS", 20)
GOOD_PTS = _env("RUG_SOC_GOOD_PTS", 5)                    # subtracted
NONE_MIN_AGE_S = _env("RUG_SOC_NONE_MIN_AGE_S", 300)       # a brand-new coin may just not have its links yet
WEB_TTL_S = _env("RUG_SOC_WEB_TTL_S", 6 * 3600)
WEB_TIMEOUT_S = _env("RUG_SOC_WEB_TIMEOUT_S", 3)
WEB_PER_MIN = _env("RUG_SOC_WEB_PER_MIN", 6)

X_HOSTS = {"x.com", "twitter.com", "mobile.twitter.com", "mobile.x.com"}
X_RESERVED = {"i", "home", "search", "explore", "hashtag", "intent", "share", "settings", "messages", "notifications",
              "login", "signup", "compose", "tos", "privacy", "about", "communities", "lists", "topics", "status"}
TG_HOSTS = {"t.me", "telegram.me", "telegram.dog"}
# hosts that say nothing about WHO owns the coin (shared by thousands): never used for "recycled"
GENERIC_HOSTS = {"x.com", "twitter.com", "t.me", "telegram.me", "pump.fun", "dexscreener.com", "google.com", "youtube.com", "youtu.be",
                 "discord.gg", "discord.com", "bit.ly", "tiktok.com", "instagram.com", "facebook.com", "github.com", "linktr.ee",
                 "medium.com", "reddit.com", "solscan.io", "birdeye.so", "raydium.io", "jup.ag", "wikipedia.org"}
HANDLE_RE = re.compile(r"^[A-Za-z0-9_]{1,15}$")
TG_RE = re.compile(r"^[A-Za-z0-9_+\-]{3,64}$")


def _host(url: str) -> tuple[str, list[str]]:
    u = (url or "").strip()
    if not u:
        return "", []
    if "://" not in u:
        u = "https://" + u
    try:
        p = urlparse(u)
    except ValueError:
        return "", []
    host = (p.hostname or "").lower()
    if host.startswith("www."):
        host = host[4:]
    return host, [x for x in p.path.split("/") if x]


def classify_x(url) -> dict | None:
    """-> {kind: profile|community|status|search|other, handle, key} or None when there is no X link."""
    if not url:
        return None
    host, parts = _host(str(url))
    if host not in X_HOSTS:
        return {"kind": "other", "handle": None, "key": None, "url": str(url)[:120]}
    if not parts:
        return {"kind": "other", "handle": None, "key": None, "url": str(url)[:120]}
    first = parts[0].lower()
    if first == "i" and len(parts) > 1 and parts[1].lower() in ("communities", "community"):
        return {"kind": "community", "handle": None, "key": None, "url": str(url)[:120]}
    if first in ("search", "hashtag", "explore"):
        return {"kind": "search", "handle": None, "key": None, "url": str(url)[:120]}
    if first == "communities":
        return {"kind": "community", "handle": None, "key": None, "url": str(url)[:120]}
    if first == "i" or first in X_RESERVED:
        return {"kind": "other", "handle": None, "key": None, "url": str(url)[:120]}
    if len(parts) >= 2 and parts[1].lower() == "status":
        return {"kind": "status", "handle": parts[0], "key": None, "url": str(url)[:120]}
    if HANDLE_RE.match(parts[0]):
        return {"kind": "profile", "handle": parts[0], "key": "x:" + parts[0].lower(), "url": str(url)[:120]}
    return {"kind": "other", "handle": None, "key": None, "url": str(url)[:120]}


def classify_tg(url) -> dict | None:
    if not url:
        return None
    host, parts = _host(str(url))
    if host in TG_HOSTS and parts and TG_RE.match(parts[0]):
        return {"handle": parts[0], "key": "tg:" + parts[0].lower(), "url": str(url)[:120]}
    return {"handle": None, "key": None, "url": str(url)[:120]}


def classify_web(url) -> dict | None:
    if not url:
        return None
    host, parts = _host(str(url))
    if not host or "." not in host:
        return {"domain": None, "key": None, "url": str(url)[:120]}
    key = None if host in GENERIC_HOSTS else "web:" + host
    return {"domain": host, "key": key, "url": str(url)[:120]}


def parse(t: dict) -> dict:
    return {"x": classify_x(t.get("twitter")), "tg": classify_tg(t.get("telegram")), "web": classify_web(t.get("website"))}


def _public_host(host: str) -> bool:
    """SSRF guard for the website check: no IP literals, localhost / internal names, or private DNS answers."""
    if not host or host in ("localhost",) or host.endswith((".local", ".internal", ".localdomain")):
        return False
    try:
        ipaddress.ip_address(host)
        return False
    except ValueError:
        pass
    try:
        for fam, _, _, _, sa in socket.getaddrinfo(host, 443, proto=socket.IPPROTO_TCP):
            ip = ipaddress.ip_address(sa[0])
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved:
                return False
    except OSError:
        return True      # does not resolve: let the check report it as not loading
    return True


class SocialBook:
    """link -> mints (SQLite + memory), first-seen links per coin, website reachability cache per domain."""

    def __init__(self, store):
        self.store = store
        self.by_link: dict[str, set[str]] = {}
        self.first: dict[str, dict] = {}
        self.web: dict[str, tuple[bool | None, int | None, float]] = {}
        self._dirty_links: list[tuple] = []
        self._dirty_first: dict[str, dict] = {}
        self._web_checks: list[float] = []
        with store.lock:
            store.db.executescript("""
            CREATE TABLE IF NOT EXISTS social_links(link TEXT, mint TEXT, first_ts REAL, PRIMARY KEY(link, mint));
            CREATE INDEX IF NOT EXISTS social_links_mint ON social_links(mint);
            CREATE TABLE IF NOT EXISTS social_seen(mint TEXT PRIMARY KEY, x TEXT, tg TEXT, web TEXT, first_ts REAL, last_ts REAL);
            CREATE TABLE IF NOT EXISTS social_web(domain TEXT PRIMARY KEY, ok INTEGER, status INTEGER, ts REAL);
            """)
            for r in store.db.execute("SELECT link, mint FROM social_links ORDER BY first_ts DESC LIMIT 60000"):
                self.by_link.setdefault(r["link"], set()).add(r["mint"])
            for r in store.db.execute("SELECT mint, x, tg, web, first_ts FROM social_seen ORDER BY last_ts DESC LIMIT 30000"):
                self.first[r["mint"]] = {"x": r["x"], "tg": r["tg"], "web": r["web"], "ts": r["first_ts"]}
            for r in store.db.execute("SELECT domain, ok, status, ts FROM social_web"):
                self.web[r["domain"]] = (None if r["ok"] is None else bool(r["ok"]), r["status"], r["ts"])

    # --- observe a coin's links (in memory now, SQLite on flush)
    def observe(self, t: dict, now: float | None = None) -> None:
        now = time.time() if now is None else now
        m = t.get("mint")
        if not m or t.get("source") == "sample":
            return
        p = parse(t)
        for k in ("x", "tg", "web"):
            key = (p[k] or {}).get("key")
            if key and m not in self.by_link.setdefault(key, set()):
                self.by_link[key].add(m)
                self._dirty_links.append((key, m, now))
        cur = {"x": (p["x"] or {}).get("key"), "tg": (p["tg"] or {}).get("key"), "web": (p["web"] or {}).get("key")}
        if not any(cur.values()):
            # nothing to record yet; keep an empty first-seen only once we KNOW the coin has no links
            if t.get("soc_known") and m not in self.first:
                self.first[m] = {**cur, "ts": now}
                self._dirty_first[m] = {**cur, "ts": now, "last": now}
            return
        f = self.first.get(m)
        if f is None:
            self.first[m] = {**cur, "ts": now}
            self._dirty_first[m] = {**cur, "ts": now, "last": now}
        elif cur != {k: f.get(k) for k in ("x", "tg", "web")}:
            pass        # the change is reported by summary(); the first-seen row stays as the reference

    def flush(self) -> None:
        if not (self._dirty_links or self._dirty_first):
            return
        links, firsts, self._dirty_links, self._dirty_first = self._dirty_links, self._dirty_first, [], {}
        with self.store.lock:
            self.store.db.executemany("INSERT OR IGNORE INTO social_links(link, mint, first_ts) VALUES(?,?,?)", links)
            for m, f in firsts.items():
                self.store.db.execute("INSERT OR IGNORE INTO social_seen(mint, x, tg, web, first_ts, last_ts) VALUES(?,?,?,?,?,?)",
                                      (m, f["x"], f["tg"], f["web"], f["ts"], f["last"]))
            self.store.db.commit()

    # --- website reachability
    def web_status(self, domain: str, now: float | None = None):
        now = time.time() if now is None else now
        hit = self.web.get(domain)
        if hit and now - hit[2] < WEB_TTL_S:
            return hit[0]
        return None

    def web_due(self, now: float | None = None) -> int:
        now = time.time() if now is None else now
        self._web_checks = [x for x in self._web_checks if now - x < 60]
        return max(0, int(WEB_PER_MIN) - len(self._web_checks))

    async def check_web(self, domain: str, client, now: float | None = None) -> bool | None:
        """HEAD (then GET) with a short timeout. 2xx/3xx and bot-walls (401/403/429) = loads; DNS failure, timeout, 404/5xx = does not load."""
        now = time.time() if now is None else now
        if not domain or not await asyncio.get_running_loop().run_in_executor(None, _public_host, domain):
            self._set_web(domain, None, None, now)
            return None
        self._web_checks.append(now)
        ok, status = False, None
        try:
            r = await client.head(f"https://{domain}/", timeout=WEB_TIMEOUT_S, follow_redirects=False)
            status = r.status_code
            if status in (405, 501):
                async with client.stream("GET", f"https://{domain}/", timeout=WEB_TIMEOUT_S, follow_redirects=False) as g:
                    status = g.status_code
            ok = status < 400 or status in (401, 403, 429)
        except Exception:  # noqa: BLE001
            ok = False
        self._set_web(domain, ok, status, now)
        return ok

    def _set_web(self, domain, ok, status, now):
        if not domain:
            return
        self.web[domain] = (ok, status, now)
        with self.store.lock:
            self.store.db.execute("INSERT OR REPLACE INTO social_web(domain, ok, status, ts) VALUES(?,?,?,?)",
                                  (domain, None if ok is None else int(ok), status, now))
            self.store.db.commit()

    # --- the verdict for one coin (pure given the book's memory)
    def summary(self, t: dict, now: float | None = None) -> dict:
        now = time.time() if now is None else now
        m = t.get("mint")
        p = parse(t)
        has_any = any(p[k] for k in ("x", "tg", "web"))
        age_ok = bool(t.get("created_ms")) and now - t["created_ms"] / 1000.0 >= NONE_MIN_AGE_S
        known = bool(t.get("soc_known")) and (has_any or age_ok or t.get("soc_info"))
        recycled = []
        for k in ("x", "tg", "web"):
            key = (p[k] or {}).get("key")
            if key:
                others = [x for x in self.by_link.get(key, ()) if x != m]
                if others:
                    recycled.append({"link": key, "label": (p[k] or {}).get("handle") or (p[k] or {}).get("domain") or key, "others": len(others)})
        changed = []
        f = self.first.get(m) if m else None
        if f:
            cur = {"x": (p["x"] or {}).get("key"), "tg": (p["tg"] or {}).get("key"), "web": (p["web"] or {}).get("key")}
            names = {"x": "X", "tg": "Telegram", "web": "website"}
            for k in ("x", "tg", "web"):
                if f.get(k) and not cur[k] and (t.get("soc_known") or has_any):
                    changed.append(f"{names[k]} link was removed after first seen")
                elif f.get(k) and cur[k] and cur[k] != f[k]:
                    changed.append(f"{names[k]} link changed after first seen")
        web_ok = None
        dom = (p["web"] or {}).get("domain")
        if dom:
            web_ok = self.web_status(dom, now)
        return {"parsed": p, "has_any": has_any, "known": known, "recycled": recycled, "changed": changed, "web_ok": web_ok}


BOOK: SocialBook | None = None


def summary(t: dict, now: float | None = None) -> dict:
    """Module-level entry used by rugrisk.assess (works without a book: structural checks only)."""
    if BOOK is not None:
        return BOOK.summary(t, now)
    now = time.time() if now is None else now
    p = parse(t)
    has_any = any(p[k] for k in ("x", "tg", "web"))
    age_ok = bool(t.get("created_ms")) and now - t["created_ms"] / 1000.0 >= NONE_MIN_AGE_S
    return {"parsed": p, "has_any": has_any, "known": bool(t.get("soc_known")) and (has_any or age_ok or bool(t.get("soc_info"))),
            "recycled": [], "changed": [], "web_ok": None}


def has_no_socials(t: dict, now: float | None = None) -> bool:
    """True only when we KNOW the coin has no X, no website and no Telegram."""
    s = summary(t, now)
    return bool(s["known"] and not s["has_any"])
