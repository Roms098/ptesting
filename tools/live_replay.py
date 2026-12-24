"""Test Lab bots away from the phone: record live DexScreener prices, then run the Lab's own bot code on them. PAPER only.

  python tools/live_replay.py record FILE [minutes]     write prices of busy Solana coins about every 6 s (default 45 min)
  python tools/live_replay.py run FILE [FILE...]        all bots on those prices, the Lab's fees included

The recording has no holders, wallets, alerts, footprints or rug badge, so bots that need one never buy here. A few hours of one market is
a hint, not proof: the Lab on the phone decides."""
import json
import os
import random
import sqlite3
import sys
import time
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

API = "https://api.dexscreener.com/"
WORDS = ("pumpswap", "pump", "solana%20meme", "cat%20SOL", "dog%20SOL", "AI%20SOL", "trump%20SOL", "pepe%20SOL", "moon%20SOL", "baby%20SOL",
         "santa", "meteora%20SOL", "raydium%20SOL", "elon%20SOL", "coin%20SOL")
LISTS = ("token-profiles/latest/v1", "token-boosts/latest/v1", "token-boosts/top/v1")
KEYS = ("ts", "mint", "symbol", "dex", "created_ms", "price_usd", "mc_usd", "liq_usd", "buys_m5", "sells_m5", "vol_m5", "chg_m5", "tx_h1", "vol_h1", "chg_h1")
MAX_COINS, STEP_S, GAP_S = 240, 6, 90


def get(path: str):
    try:
        with urllib.request.urlopen(urllib.request.Request(API + path, headers={"User-Agent": "Mozilla/5.0"}), timeout=8) as r:
            return json.load(r)
    except Exception as e:  # noqa: BLE001  one missed read is no problem
        print("missed", path[:40], type(e).__name__, flush=True)
        return None


def row(p: dict, now: float) -> list | None:
    """One DexScreener pair as a line of KEYS."""
    def part(k, w):
        return (p.get(k) or {}).get(w)
    liq, m5, h1 = part("liquidity", "usd"), part("txns", "m5") or {}, part("txns", "h1") or {}
    if not liq or not p.get("priceUsd"):
        return None
    return [round(now, 1), p["baseToken"]["address"], p["baseToken"].get("symbol"), p.get("dexId"), p.get("pairCreatedAt"), float(p["priceUsd"]),
            p.get("marketCap"), liq, m5.get("buys", 0), m5.get("sells", 0), part("volume", "m5"), part("priceChange", "m5"),
            h1.get("buys", 0) + h1.get("sells", 0), part("volume", "h1"), part("priceChange", "h1")]


def record(path: str, minutes: float) -> None:
    coins, end, found = {}, time.time() + minutes * 60, 0.0
    with open(path, "a") as out:
        while time.time() < end:
            t0 = time.time()
            if t0 - found > 90:
                found = t0
                for w in WORDS:
                    for p in (get("latest/dex/search?q=" + w) or {}).get("pairs") or []:
                        if p.get("chainId") == "solana" and ((p.get("txns") or {}).get("m5") or {}).get("buys", 0) >= 5 and (p.get("marketCap") or 0) < 2e7:
                            coins.setdefault(p["baseToken"]["address"], t0)
                for q in LISTS:
                    for x in get(q) or []:
                        if x.get("chainId") == "solana":
                            coins.setdefault(x["tokenAddress"], t0)
            ms = list(coins)[-MAX_COINS:]
            for i in range(0, len(ms), 30):
                now, best = time.time(), {}
                for p in get("tokens/v1/solana/" + ",".join(ms[i:i + 30])) or []:
                    r = row(p, now)
                    if r and r[7] > best.get(r[1], [0] * 8)[7]:
                        best[r[1]] = r
                out.writelines(json.dumps(r) + "\n" for r in best.values())
            out.flush()
            time.sleep(max(0.5, STEP_S - (time.time() - t0)))
    print("coins", len(coins))



def load(path: str):
    """The recording as looks at the market: (time, {mint: token dict}) about every STEP_S."""
    look, t0 = {}, None
    with open(path) as f:
        for ln in f:
            try:
                r = dict(zip(KEYS, json.loads(ln)))
            except ValueError:
                continue                        # the last line of a recording that was cut off
            if t0 is not None and r["ts"] - t0 > STEP_S - 1:
                yield t0, look
                look = {}
            if not look:
                t0 = r["ts"]
            look[r["mint"]] = {**r, "price_age": 0.0}
    if look:
        yield t0, look


def replay(paths: list[str]):
    """The Lab engine on the recordings, with fixed settings (no tuning) and always enough play SOL. Returns its store."""
    from app import labsim
    was, labsim.MAX_OPEN, labsim.LAB_OPEN = (labsim.MAX_OPEN, labsim.LAB_OPEN), 40, 40  # every coin a rule picks counts, not just the first ones
    try:
        return _replay(paths, labsim)
    finally:
        labsim.MAX_OPEN, labsim.LAB_OPEN = was


def _replay(paths: list[str], labsim):
    store = labsim.Store(sqlite3.connect(":memory:"))
    e = labsim.Engine(store, random.Random(1))
    e._evolve = lambda *a: None

    def finish(now):
        for v in list(e.v.values()):
            for pos in list(v.positions.values()):
                e._sell(v, pos, 1.0, pos["last_price"], pos["last_mc"], now, "end")
    last = None
    for path in paths:
        for now, toks in load(path):
            if last is not None and not 0 <= now - last <= GAP_S:
                finish(last)                    # a hole in the recording: sell at the last price seen
                e.hist.clear()
            last = now
            for v in e.v.values():
                v.balance = 5.0
            cands = {m: c for m, t in toks.items() if (c := labsim.make_candidate(t, now))}
            e.tick(now, cands)
    if last is not None:
        finish(last)
    return store


def run(paths: list[str]) -> str:
    from app import labreport
    return labreport.build(replay(paths))["text"]


if __name__ == "__main__":
    if len(sys.argv) < 3 or sys.argv[1] not in ("record", "run"):
        sys.exit(__doc__)
    if sys.argv[1] == "record":
        record(sys.argv[2], float(sys.argv[3]) if len(sys.argv) > 3 else 45)
    else:
        print(run(sys.argv[2:]))
