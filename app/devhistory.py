"""Dev rug history (PAPER desk). When the rug filter sees a coin actually rug (a hard reason: pool drained, liquidity
crashed, dev dumped its bag, alert tracker marked it), the coin's dev wallet is remembered. rugrisk.assess then flags
that dev's other coins: "dev rugged N coin(s) before" (hard), so Pulse hides them and the Agent's rug filter skips them.

Only coins the desk itself saw are counted; the book starts empty and grows. A coin flagged only by this history is
never recorded as a rug itself (no chain reactions)."""
from __future__ import annotations

import logging
import os
import time

import httpx

log = logging.getLogger("devhistory")

HISTORY_REASON = "rugged"          # text in the hard reason this module adds (used to skip chain recording)
_book: dict[str, list[tuple[str, str]]] = {}   # creator -> [(mint, symbol)]
_seen: set[str] = set()                         # mints already recorded
_store = None

# ---- dev past coins from pump.fun (its website API: not official, may change; failures leave the dev unchecked)
_PF_BASES = ("https://frontend-api-v3.pump.fun", "https://frontend-api-v2.pump.fun", "https://frontend-api.pump.fun")
# pump.fun closed these to apps (Dec 2026: v3 404, v2 403, v1 530 from the owner's phone), so no URL by default; the
# dev record comes from the desk's own live feed instead (record_tokens). DEV_COINS_URLS can turn a source back on.
PF_URLS = [u.strip() for u in os.environ.get("DEV_COINS_URLS", "").split(",") if u.strip()]
_coins: dict[str, dict] = {}     # mint -> {creator, symbol, created_ms, mc_sol, complete} (memory copy of dev_coins)
_by_dev: dict[str, set] = {}     # creator -> mints
PF_TTL_S = 6 * 3600          # a dev's record is re-read at most every 6 h
PF_FAIL_TTL_S = 600          # a failed lookup is retried after 10 min
PF_PER_MIN = int(os.environ.get("DEV_LOOKUPS_PER_MIN", "6"))
DEAD_MC_SOL = float(os.environ.get("DEV_DEAD_MC_SOL", "35"))   # pump.fun starts near ~28 SOL MC: still about there = died
DEAD_MIN_AGE_H = 1.0         # younger coins are not judged dead yet
SERIAL_MIN, SERIAL_DEAD = 5, 0.9    # 5+ past coins, none graduated, 90%+ dead = serial launcher (hard)
WEAK_MIN, WEAK_DEAD = 3, 0.7        # 3+ past coins, none graduated, 70%+ dead = weak dev (warning)
_pf: dict[str, tuple[float, dict | None]] = {}   # creator -> (checked_at, summary or None when the lookup failed)
_pf_calls: list[float] = []


def attach(store) -> None:
    """Use the desk database (table dev_rugs) and load what was recorded before."""
    global _store
    _store = store
    with store.lock:
        store.db.execute("CREATE TABLE IF NOT EXISTS dev_rugs (mint TEXT PRIMARY KEY, creator TEXT NOT NULL, symbol TEXT,"
                         " ts REAL, why TEXT)")
        store.db.execute("CREATE INDEX IF NOT EXISTS dev_rugs_creator ON dev_rugs(creator)")
        store.db.execute("CREATE TABLE IF NOT EXISTS dev_coins (mint TEXT PRIMARY KEY, creator TEXT NOT NULL, symbol TEXT,"
                         " created_ms REAL, mc_sol REAL, complete INTEGER DEFAULT 0, updated REAL)")
        store.db.execute("CREATE INDEX IF NOT EXISTS dev_coins_creator ON dev_coins(creator)")
        store.db.commit()
        rows = store.db.execute("SELECT mint, creator, symbol FROM dev_rugs").fetchall()
        launches = store.db.execute("SELECT mint, creator, symbol, created_ms, mc_sol, complete FROM dev_coins").fetchall()
    for r in rows:
        _add(r["creator"], r["mint"], r["symbol"] or "?")
    for r in launches:
        _keep(r["mint"], {"creator": r["creator"], "symbol": r["symbol"], "created_ms": r["created_ms"],
                          "mc_sol": r["mc_sol"], "complete": bool(r["complete"])})


def reset() -> None:
    """Forget everything in memory (tests, restart)."""
    global _store
    _book.clear()
    _seen.clear()
    _pf.clear()
    _pf_calls.clear()
    _coins.clear()
    _by_dev.clear()
    _store = None


def _add(creator: str, mint: str, symbol: str) -> None:
    if mint in _seen:
        return
    _seen.add(mint)
    _book.setdefault(creator, []).append((mint, symbol))


def note_rug(t: dict, hard: list[str]) -> None:
    """Record a coin that rugged, by its dev wallet. Ignores coins flagged only by dev history."""
    creator, mint = t.get("creator"), t.get("mint")
    real = [h for h in hard or [] if not h.startswith(("dev " + HISTORY_REASON, "dev serial"))]
    if not creator or not mint or not real or mint in _seen:
        return
    sym = t.get("symbol") or "?"
    _add(creator, mint, sym)
    if _store is not None:
        try:
            with _store.lock:
                _store.db.execute("INSERT OR IGNORE INTO dev_rugs (mint, creator, symbol, ts, why) VALUES (?, ?, ?, ?, ?)",
                                  (mint, creator, sym, time.time(), real[0][:160]))
                _store.db.commit()
        except Exception:  # noqa: BLE001  never break a badge over a history write
            log.exception("dev history write")


def prior_rugs(creator: str | None, mint: str | None) -> list[tuple[str, str]]:
    """Coins this dev rugged before (other than this one)."""
    if not creator:
        return []
    return [x for x in _book.get(creator, []) if x[0] != mint]


def dev_flag(creator: str | None, mint: str | None, now: float | None = None) -> str | None:
    """Why this coin's dev should not be bought from (rugged before / serial launcher), or None."""
    if not creator:
        return None
    prior = prior_rugs(creator, mint)
    if prior:
        n = len(prior)
        return f"dev rugged {n} coin{'s' if n != 1 else ''} before ({', '.join('$' + s_ for _, s_ in prior[:3])})"
    pf = pf_summary(creator, mint, now)
    if pf and pf.get("verdict") == "serial":
        return f"dev serial launcher: {pf['line']}"
    return None


def parse_coins(payload) -> list[dict] | None:
    """pump.fun returns a list, or {"coins": [...]} / {"data": [...]}; anything else = no answer."""
    if isinstance(payload, list):
        return payload
    if isinstance(payload, dict):
        for k in ("coins", "data"):
            if isinstance(payload.get(k), list):
                return payload[k]
    return None


def summarize(coins: list[dict], mint: str | None, now: float | None = None) -> dict:
    """Count a dev's OTHER coins: made, graduated (complete), dead (still near the start MC after an hour)."""
    now = time.time() if now is None else now
    past = [c for c in coins or [] if isinstance(c, dict) and c.get("mint") and c.get("mint") != mint]
    grads = sum(1 for c in past if c.get("complete"))
    dead = 0
    for c in past:
        ts = c.get("created_timestamp")
        age_h = (now * 1000 - float(ts)) / 3.6e6 if ts else None
        mc = c.get("market_cap")
        if not c.get("complete") and age_h is not None and age_h >= DEAD_MIN_AGE_H and mc is not None and float(mc) < DEAD_MC_SOL:
            dead += 1
    n = len(past)
    if n == 0:
        verdict = "new"
    elif grads:
        verdict = "good"
    elif n >= SERIAL_MIN and dead >= SERIAL_DEAD * n:
        verdict = "serial"
    elif n >= WEAK_MIN and dead >= WEAK_DEAD * n:
        verdict = "weak"
    else:
        verdict = "mixed"
    return {"n": n, "grads": grads, "dead": dead, "verdict": verdict,
            "line": f"dev made {n} other coin{'s' if n != 1 else ''}: {grads} graduated, {dead} dead"}


def _keep(mint: str, row: dict) -> None:
    _coins[mint] = row
    _by_dev.setdefault(row["creator"], set()).add(mint)


def record_tokens(tokens, sol_usd: float | None, now: float | None = None) -> int:
    """Save / refresh every feed coin that has a dev wallet: launch time, market cap (SOL), graduated. Returns count."""
    now = time.time() if now is None else now
    rows = []
    for t in tokens or []:
        c, m = t.get("creator"), t.get("mint")
        if not c or not m:
            continue
        mc = t.get("mc_usd")
        mc_sol = float(mc) / float(sol_usd) if mc is not None and sol_usd else None
        old = _coins.get(m) or {}
        row = {"creator": c, "symbol": t.get("symbol") or old.get("symbol") or "?",
               "created_ms": t.get("created_ms") or old.get("created_ms"),
               "mc_sol": mc_sol if mc_sol is not None else old.get("mc_sol"),
               "complete": bool(old.get("complete") or t.get("complete") or t.get("migrated"))}
        _keep(m, row)
        rows.append((m, c, row["symbol"], row["created_ms"], row["mc_sol"], int(row["complete"]), now))
    if rows and _store is not None:
        try:
            with _store.lock:
                _store.db.executemany(
                    "INSERT INTO dev_coins (mint, creator, symbol, created_ms, mc_sol, complete, updated) VALUES (?,?,?,?,?,?,?)"
                    " ON CONFLICT(mint) DO UPDATE SET mc_sol=COALESCE(excluded.mc_sol, mc_sol),"
                    " complete=MAX(complete, excluded.complete), symbol=excluded.symbol, updated=excluded.updated", rows)
                _store.db.commit()
        except Exception:  # noqa: BLE001
            log.exception("dev coins write")
    return len(rows)


def pf_summary(creator: str | None, mint: str | None = None, now: float | None = None) -> dict | None:
    """The dev's record: an outside lookup if one answered, else the launches the desk saw on its own feed.
    None = nothing known (fewer than 1 other coin seen and no outside answer)."""
    hit = _pf.get(creator or "")
    if hit and hit[1] is not None:
        return hit[1]
    mints = _by_dev.get(creator or "") or set()
    coins = [{"mint": m, "market_cap": _coins[m].get("mc_sol"), "complete": _coins[m].get("complete"),
              "created_timestamp": _coins[m].get("created_ms")} for m in mints if m != mint]
    if not coins:
        return None
    return summarize(coins, mint, now)


def pf_needs(creator: str | None, now: float | None = None) -> bool:
    if not creator:
        return False
    now = time.time() if now is None else now
    hit = _pf.get(creator)
    return not hit or now - hit[0] >= (PF_TTL_S if hit[1] is not None else PF_FAIL_TTL_S)


async def lookup(creator: str, mint: str | None, client: httpx.AsyncClient | None = None, now: float | None = None) -> dict | None:
    """Read the dev's coins from pump.fun and cache the summary. None (and 'unchecked') when no URL answers."""
    now = time.time() if now is None else now
    own = client is None
    if own:
        client = httpx.AsyncClient(timeout=8.0, headers={"Accept": "application/json", "User-Agent": "Mozilla/5.0"})
    summary = None
    try:
        for url in PF_URLS:
            try:
                r = await client.get(url.format(wallet=creator))
                if r.status_code != 200:
                    continue
                coins = parse_coins(r.json())
                if coins is not None:
                    summary = summarize(coins, mint, now)
                    break
            except Exception as e:  # noqa: BLE001
                log.info("dev coins %s: %s", url.split("?")[0], type(e).__name__)
    finally:
        if own:
            await client.aclose()
    _pf[creator] = (now, summary)
    return summary


async def lookup_some(tokens: list[dict], now: float | None = None) -> int:
    """Budgeted: look up the devs of these coins (most important first), at most PF_PER_MIN a minute."""
    now = time.time() if now is None else now
    _pf_calls[:] = [x for x in _pf_calls if now - x < 60]
    done = 0
    for t in tokens:
        if not PF_URLS or len(_pf_calls) >= PF_PER_MIN:
            break
        c = t.get("creator")
        if not pf_needs(c, now):
            continue
        _pf_calls.append(now)
        await lookup(c, t.get("mint"), now=now)
        t.pop("_rr", None)          # re-assess with the new dev record
        done += 1
    return done


LATEST_URLS = [b + p for b in _PF_BASES for p in ("/coins/latest", "/coins?offset=0&limit=1&sort=created_timestamp&order=DESC&includeNsfw=true")]


async def _selftest(wallet: str | None) -> None:
    import asyncio
    """Phone check with plain output: each URL's HTTP status, then the dev summary."""
    async with httpx.AsyncClient(timeout=10.0, headers={"Accept": "application/json", "User-Agent": "Mozilla/5.0"}) as c:
        if wallet and len(wallet) < 32:
            print(f"'{wallet}' is not a wallet address (32-44 letters). Getting a real dev from the live feed instead.")
            wallet = None
        if not wallet:                       # the desk's own live feed: the dev wallet of the next new pump.fun coin
            try:
                import json as _json
                import websockets
                from .pumpportal import WS_URL
                print("waiting up to 30s for a new coin on PumpPortal ...")
                async with websockets.connect(WS_URL, open_timeout=10) as ws:
                    await ws.send(_json.dumps({"method": "subscribeNewToken"}))
                    end = time.time() + 30
                    while time.time() < end and not wallet:
                        ev = _json.loads(await asyncio.wait_for(ws.recv(), timeout=max(1, end - time.time())))
                        if ev.get("traderPublicKey") and ev.get("mint"):
                            wallet = ev["traderPublicKey"]
                            print(f"new coin {ev.get('symbol')} by dev {wallet}")
            except Exception as e:  # noqa: BLE001
                print(f"live feed: failed ({type(e).__name__})")
        if not wallet:
            for u in LATEST_URLS:
                try:
                    r = await c.get(u)
                    d = r.json() if r.status_code == 200 else None
                    d = (parse_coins(d) or [None])[0] if isinstance(d, (list, dict)) and parse_coins(d) is not None else d
                    who = (d or {}).get("creator") if isinstance(d, dict) else None
                    print(f"latest {u.split('pump.fun')[0][8:]}..{u.split('pump.fun')[1].split('?')[0]}: HTTP {r.status_code}" + (f" -> {d.get('symbol')} by {who}" if who else ""))
                    if who:
                        wallet = who
                        break
                except Exception as e:  # noqa: BLE001
                    print(f"latest {u}: failed ({type(e).__name__})")
        if not wallet:
            print("RESULT: pump.fun did not answer. Devs stay 'unchecked'. Send this screen to Claude.")
            return
        for url in PF_URLS:
            try:
                r = await c.get(url.format(wallet=wallet))
                coins = parse_coins(r.json()) if r.status_code == 200 else None
                print(f"dev coins {url.split('pump.fun')[0][8:]}..{url.split('pump.fun')[1].split('?')[0].replace(wallet, '<dev>')}: HTTP {r.status_code}" + (f", {len(coins)} coins" if coins is not None else ""))
                if coins is not None:
                    print("RESULT: works ->", summarize(coins, None))
                    return
            except Exception as e:  # noqa: BLE001
                print(f"{url.split('?')[0]}: failed ({type(e).__name__})")
        print("RESULT: no dev-coins answer. Devs stay 'unchecked'. Send this screen to Claude.")


def report(now: float | None = None) -> dict:
    """How much the desk has learned: coins recorded, devs, and how many devs are serial / weak right now."""
    now = time.time() if now is None else now
    verdicts = [summarize([{"mint": m, "market_cap": _coins[m].get("mc_sol"), "complete": _coins[m].get("complete"),
                            "created_timestamp": _coins[m].get("created_ms")} for m in ms], None, now)["verdict"]
                for ms in _by_dev.values()]
    return {"coins": len(_coins), "devs": len(_by_dev), "serial": verdicts.count("serial"), "weak": verdicts.count("weak"),
            "rugs_seen": len(_seen)}


if __name__ == "__main__":        # phone check: .venv/bin/python -m app.devhistory
    import asyncio
    import sys
    from .store import Store
    attach(Store())
    print("Dev record from your desk's own live feed:", report())
    if PF_URLS:
        asyncio.run(_selftest(sys.argv[1] if len(sys.argv) > 1 else None))
