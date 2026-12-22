"""👥 FOMO live: what traders in the FOMO app buy, sell and write, from fomoapi.io (independent and unofficial, not the FOMO app itself).

Read only and optional: without FOMO_API_KEY in .env nothing connects and the rest of the desk is unchanged.
* Live feed (websocket, costs no credits): big buys, sells and theses only, about $1,400 and up. A free key is 15 s late after 7 days.
* Theses of one coin (REST, 1,250 credits a call, 250,000 free credits a month): asked only when the owner taps the button, kept 10 min.
* FOMO holders of one coin (REST, 250 credits a call): asked by the same tap.
The key goes out in the feed's address, so that address must never be logged: errors are kept as plain words or a type name."""
from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import time
from urllib.parse import quote as urlquote

import httpx

log = logging.getLogger("fomolive")
_quiet = logging.getLogger("fomolive.ws")          # websockets would write the full address, with the key
_quiet.addFilter(lambda _: False)                   # a filter, because uvicorn switches a disabled logger on again
WS = "wss://api.fomoapi.io/ws/alerts"
REST = "https://api.fomoapi.io"
SOL_NET, HOLDERS_N = 1399811149, 100
MINT = re.compile(r"[1-9A-HJ-NP-Za-km-z]{32,44}")
KEEP_S, BOARD_S, WATCH_S = 3600, 1800, 1200
MAX_EVENTS, MAX_WATCH = 4000, 12
QUIET_S = 150            # no message at all for this long (not even a heartbeat) = connect again
CACHE_S = 600
THESIS_N, THESIS_CHARS = 25, 280


def key() -> str:
    return (os.environ.get("FOMO_API_KEY") or "").strip()


def _num(v) -> float | None:
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def _clean(v, n: int) -> str:
    return " ".join(str(v or "").split())[:n]


class FomoLive:
    def __init__(self, feed=None):
        self.feed = feed
        self.events: list[dict] = []           # replaced on every change, never edited: the Lab thread reads it
        self._ids: dict[str, float] = {}
        self._theses: dict[str, tuple[float, dict]] = {}
        self.connected, self.delay, self.error = False, None, ""
        self.credits: int | None = None
        self._tasks: list[asyncio.Task] = []

    # ------------------------------------------------------------ events
    def add(self, d: dict, now: float | None = None) -> bool:
        """Keep one Solana buy, sell or thesis. False = not one of those, or seen before."""
        now = time.time() if now is None else now
        kind, mint = d.get("alertType"), str(d.get("tokenAddress") or "")
        who = str(d.get("userId") or d.get("trader") or "")
        if kind not in ("buy", "sell", "thesis") or d.get("chain") != "solana" or not MINT.fullmatch(mint) or not who:
            return False
        ts = _num(d.get("ts"))
        ts = now if ts is None else ts / 1000 if ts > 1e11 else ts
        ts = min(ts, now)
        if now - ts > KEEP_S:
            return False
        eid = str(d.get("eventId") or d.get("id") or f"{who}|{kind}|{mint}|{ts}")
        if eid in self._ids:
            return False
        self._ids[eid] = ts
        ev = {"ts": ts, "kind": kind, "mint": mint, "who": who, "name": _clean(d.get("trader"), 40) or "?", "symbol": _clean(d.get("token"), 20),
              "text": _clean(d.get("text"), 200) if kind == "thesis" else ""}
        self.events = [e for e in self.events if now - e["ts"] <= KEEP_S][-MAX_EVENTS + 1:] + [ev]
        if len(self._ids) > 2 * MAX_EVENTS:
            self._ids = {k: t for k, t in self._ids.items() if now - t <= KEEP_S}
        return True

    def buys(self, now: float) -> dict[str, list[dict]]:
        """{mint: [{"who", "age_s"}]}: each trader's newest buy, left out when they sold the coin at the same time or later."""
        last: dict[tuple, dict] = {}
        for e in self.events:
            if e["kind"] == "thesis" or now - e["ts"] > KEEP_S:
                continue
            old = last.get((e["mint"], e["who"]))
            if old is None or e["ts"] > old["ts"] or e["ts"] == old["ts"] and e["kind"] == "sell":
                last[(e["mint"], e["who"])] = e
        out: dict[str, list[dict]] = {}
        for (m, who), e in last.items():
            if e["kind"] == "buy":
                out.setdefault(m, []).append({"who": who, "age_s": max(0.0, now - e["ts"])})
        return out

    def watch(self, now: float | None = None) -> set[str]:
        """Coins bought by 2 or more traders lately: the desk keeps their price fresh so the crowd bot can judge them."""
        now = time.time() if now is None else now
        n = {m: sum(b["age_s"] <= WATCH_S for b in bs) for m, bs in self.buys(now).items()}
        return set(sorted((m for m in n if n[m] >= 2), key=lambda m: -n[m])[:MAX_WATCH])

    def view(self, now: float | None = None) -> dict:
        now = time.time() if now is None else now
        ev = [e for e in self.events if now - e["ts"] <= BOARD_S]
        by: dict[str, dict] = {}
        for e in ev:
            r = by.setdefault(e["mint"], {"mint": e["mint"], "symbol": "", "buy": {}, "sell": {}, "theses": 0, "text": "", "ts": 0.0})
            r["symbol"], r["ts"] = e["symbol"] or r["symbol"], max(r["ts"], e["ts"])
            if e["kind"] == "thesis":
                r["theses"] += 1
                r["text"] = e["text"]
            else:
                r[e["kind"]][e["who"]] = e["name"]
        rows = [{**r, "buyers": len(r["buy"]), "sellers": len(r["sell"]), "names": list(dict.fromkeys(r["buy"].values()))[:4], "ago_s": round(now - r["ts"])}
                for r in by.values() if len(r["buy"]) >= 2 or len(r["sell"]) >= 2]
        rows.sort(key=lambda r: (-max(r["buyers"], r["sellers"]), r["ago_s"]))
        for r in rows:
            del r["buy"], r["sell"], r["ts"]
        return {"key": bool(key()), "connected": self.connected, "delay_s": self.delay, "error": self.error, "minutes": BOARD_S // 60,
                "events": len(ev), "coins": len(by), "rows": rows[:20], "credits": self.credits}

    # ------------------------------------------------------------ theses of one coin
    async def _get(self, url: str, params: dict, client: httpx.AsyncClient | None) -> tuple[dict | None, str]:
        """(answer, "") or (None, what went wrong in plain words). Never raises, never shows the key."""
        if not key():
            return None, "No FOMO key yet. Put FOMO_API_KEY in the .env file and restart the desk."
        own = client is None
        client = client or httpx.AsyncClient(timeout=20)
        try:
            r = await client.get(url, params=params, headers={"authorization": "Bearer " + key()})
            left = _num(r.headers.get("x-credits-remaining"))
            self.credits = self.credits if left is None else int(left)
            if r.status_code != 200:
                return None, {401: "FOMO did not accept the key.", 403: "FOMO did not accept the key.", 402: "The free FOMO credits for this month are used up.",
                              429: "Too many FOMO requests. Wait a minute."}.get(r.status_code, f"FOMO did not answer (error {r.status_code}). Try again later.")
            d = r.json()
        except Exception as e:  # noqa: BLE001
            return None, f"FOMO could not be reached ({type(e).__name__}). Try again later."
        finally:
            if own:
                await client.aclose()
        if not isinstance(d, dict) or d.get("available") is False:
            return None, "FOMO has no answer for this coin right now. Try again later."
        return d, ""

    def _keep(self, k: str, out: dict) -> dict:
        if len(self._theses) > 200:
            self._theses.clear()
        self._theses[k] = (time.time(), out)
        return out

    def _kept(self, k: str) -> dict | None:
        hit = self._theses.get(k)
        return hit[1] if key() and hit and time.time() - hit[0] < CACHE_S else None

    async def theses(self, mint: str, client: httpx.AsyncClient | None = None) -> dict:
        """{"rows": [...], "error": ""}"""
        if (hit := self._kept(mint)) is not None:
            return hit
        d, err = await self._get(REST + "/v2/thesis/token/" + mint, {"network": "sol", "sort": "recent", "limit": THESIS_N}, client)
        raw = d.get("theses") if d else None
        if not isinstance(raw, list):
            return {"rows": [], "error": err or "FOMO has no answer for this coin right now. Try again later."}
        rows = [{"name": _clean(x.get("handle") or x.get("name"), 40) or "?", "text": _clean(x.get("text"), THESIS_CHARS), "usd": _num(x.get("equity")),
                 "dev": x.get("isDev") is True} for x in raw if isinstance(x, dict)]
        return self._keep(mint, {"rows": [x for x in rows if x["text"]][:THESIS_N], "error": "", "old": d.get("stale") is True})

    async def crowd(self, mint: str, client: httpx.AsyncClient | None = None, now: float | None = None) -> dict:
        """How many FOMO traders hold the coin (250 credits, kept 10 min) and how many made a big buy or sell lately (the live feed, free).
        listed = FOMO traders in the answer. total = FOMO's own count; its docs do not say if that is only FOMO users, so it is shown apart."""
        now = time.time() if now is None else now
        h = self._kept("h:" + mint)
        if h is None:
            d, err = await self._get(REST + "/token/" + mint + "/holders", {"network": SOL_NET, "limit": HOLDERS_N}, client)
            raw = d.get("holders") if d else None
            if not isinstance(raw, list):
                h = {"listed": None, "error": err or "FOMO sent no holder list for this coin."}
            else:
                rows = [x for x in raw if isinstance(x, dict)]
                usd = [_num(x.get("valueUsd")) for x in rows]
                total = _num(d.get("totalHolders"))
                by = {_clean(x.get("handle"), 40).lower(): u or 0.0 for x, u in zip(rows, usd) if x.get("handle")}
                h = self._keep("h:" + mint, {"by": by, "listed": len(rows), "more": len(rows) >= HOLDERS_N, "usd": sum(u for u in usd if u is not None) if any(u is not None for u in usd) else None,
                                             "total": None if total is None else int(total), "old": d.get("stale") is True, "error": ""})
        ev = [e for e in self.events if e["mint"] == mint and now - e["ts"] <= BOARD_S]
        live = {k: len({e["who"] for e in ev if e["kind"] == k}) for k in ("buy", "sell")} if self.connected else None
        return {**h, "live": live, "minutes": BOARD_S // 60}

    # ------------------------------------------------------------ connection
    def on_message(self, raw, now: float | None = None) -> str:
        try:
            d = json.loads(raw)
        except (TypeError, ValueError):
            return ""
        if not isinstance(d, dict):
            return ""
        if d.get("type") == "welcome":
            self.delay = _num(d.get("delaySeconds")) or 0
            self.connected = True
            self.error = "FOMO did not accept the key, so the feed is a slow demo." if self.delay >= 60 else ""
        elif d.get("type") == "alert":
            self.add(d, now)
        return str(d.get("type") or "")

    async def _run(self):
        import websockets
        wait = 2.0
        while True:
            try:
                async with websockets.connect(f"{WS}?chain=solana&key={urlquote(key(), safe='')}", open_timeout=20, close_timeout=5, max_size=2**22,
                                              ping_interval=20, ping_timeout=20, logger=_quiet) as ws:
                    while True:
                        if self.on_message(await asyncio.wait_for(ws.recv(), QUIET_S)) == "welcome":
                            wait = 2.0
            except asyncio.CancelledError:
                raise
            except Exception as e:  # noqa: BLE001
                code = getattr(getattr(e, "response", None), "status_code", None)
                self.error = "FOMO did not accept the key." if code in (401, 403) else f"The FOMO feed is not connected ({type(e).__name__}). Trying again."
                wait = 600.0 if code in (401, 403) else wait
                log.warning("fomo feed: %s", type(e).__name__)
            self.connected = False
            await asyncio.sleep(wait)
            wait = min(300.0, wait * 2)

    async def _prices(self):
        """Load coins the desk does not know yet. Known ones are kept fresh by the feed (watch_mints)."""
        while True:
            for m in self.watch():
                try:
                    if m not in self.feed.tokens:
                        await self.feed.quote(m)
                except Exception as e:  # noqa: BLE001
                    log.warning("fomo price: %s", type(e).__name__)
            await asyncio.sleep(10)

    def start(self):
        if key() and not self._tasks:
            self._tasks = [asyncio.create_task(self._run(), name="fomolive"), asyncio.create_task(self._prices(), name="fomoprices")]

    async def stop(self):
        for t in self._tasks:
            t.cancel()
        await asyncio.gather(*self._tasks, return_exceptions=True)
        self._tasks = []
