"""🧭 Wallet Analysis: four gates on one public Solana wallet, "what happens to me if I copy it?". Reads only, public address only.

Rules adapted from GMGN's public "Wallet Analysis" skill (MIT, github.com/GMGNAI/gmgn-skills). A gate that could not be measured is
"unknown", never a pass. Read from the wallet's newest 200 transactions plus the trades the desk already saved for it (45 days).
Not measurable for free, so said and not guessed: GMGN's wash-trader tag, followers, and coins it bought before that window."""
from __future__ import annotations

import logging
import time

from . import devscore, walletscore
from .leaders import LUCKY_SHARE, fifo_closes, is_bot
from .smart import check_address, parse_trades

log = logging.getLogger("ddp.walletcheck")
DAY = 86400
DELAY_S = 20            # the desk sees a tracked wallet's trade about this late (smart.CYCLE_S)
MIN_WINDOW_S = 3 * DELAY_S
MIN_COINS, MIN_BUY_USD, MAX_TRADES_DAY, MIN_ENTRY_MC = 5, 50, 100, 30_000
MIN_SPAN_S = 2 * DAY    # less history than this can't show if it still works
GATES = (("real", "Is the record real?"), ("now", "Does it still work?"), ("reach", "Can you get the same price?"), ("cuts", "Does it cut losses?"))
_cache: dict[str, tuple[float, dict]] = {}


def reset() -> None:
    _cache.clear()


def _median(x: list[float]) -> float | None:
    x = sorted(x)
    return None if not x else x[len(x) // 2] if len(x) % 2 else (x[len(x) // 2 - 1] + x[len(x) // 2]) / 2


def span(s: float) -> str:
    return f"{s:.0f}s" if s < 120 else f"{s / 60:.0f}m" if s < 7200 else f"{s / 3600:.0f}h" if s < 2 * DAY else f"{s / DAY:.0f}d"


def _usd(v: float) -> str:
    return f"${v / 1e6:.1f}M" if v >= 1e6 else f"${v / 1e3:.0f}K" if v >= 1e4 else f"${v:,.0f}"


def _roi(cs: list[dict]) -> float | None:
    cost = sum(c["cost_sol"] for c in cs)
    return sum(c["pnl_sol"] for c in cs) / cost * 100 if cost > 0 else None


def analyze(swaps: list[dict], made: set, prices: dict[str, dict] | None, sol_usd: float, now: float | None = None) -> dict:
    """swaps: {ts, side, mint, sol, tokens}. made: coins this wallet launched. prices: mint -> {"sol", "symbol"}, None = no answer."""
    now = time.time() if now is None else now
    swaps = sorted((s for s in swaps if s.get("sol") and s.get("tokens")), key=lambda s: s["ts"])
    if not swaps or now - swaps[-1]["ts"] > 7 * DAY:
        return {"state": "none", "verdict": "NO READ", "why": "No coin trades found in the last 7 days.", "gates": [], "buying": [], "holding": []}
    per: dict[str, dict] = {}
    for s in swaps:
        c = per.setdefault(s["mint"], {"in": 0.0, "out": 0.0, "bt": 0.0, "st": 0.0, "buy": None, "sell": None, "last_buy": None, "entry": None})
        if s["side"] == "buy":
            c["in"], c["bt"], c["last_buy"] = c["in"] + s["sol"], c["bt"] + s["tokens"], s["ts"]
            if c["buy"] is None:
                c["buy"], c["entry"] = s["ts"], s["sol"] / s["tokens"]
        elif c["buy"] is not None:                      # sold before any buy we saw: bought outside the window, not judged
            c["out"], c["st"] = c["out"] + s["sol"], c["st"] + s["tokens"]
            c["sell"] = c["sell"] or s["ts"]
    per = {m: c for m, c in per.items() if c["buy"] is not None}
    closes, buys = fifo_closes(swaps), [s for s in swaps if s["side"] == "buy"]
    read_s = now - swaps[0]["ts"]
    gates: dict[str, tuple[str, str]] = {}

    # 1 real?
    gains: dict[str, float] = {}
    for c in closes:
        gains[c["mint"]] = gains.get(c["mint"], 0.0) + c["pnl_sol"]
    won = {m: g for m, g in gains.items() if g > 0}
    total = sum(won.values())
    own = sum(g for m, g in won.items() if m in made) / total if total else 0.0
    if len(per) < MIN_COINS:
        gates["real"] = ("unknown", f"Only {len(per)} coin{'s' if len(per) != 1 else ''} traded, too few to judge.")
        cause = "too few coins"
    elif own >= .5:
        gates["real"], cause = ("bad", f"{own * 100:.0f}% of its profit came from coins it launched itself."), "most of its profit came from its own coins"
    elif len(made & set(per)) > len(per) / 2:
        gates["real"], cause = ("bad", "Most coins it trades are its own launches."), "it launches coins and trades them itself"
    elif len(won) >= 3 and len(gains) >= 8 and max(won.values()) >= LUCKY_SHARE * total:
        gates["real"], cause = ("bad", f"One coin made {max(won.values()) / total * 100:.0f}% of its profit."), "one coin made almost all the money"
    else:
        gates["real"], cause = ("ok", f"{len(per)} coins traded, profit is not from one coin or its own launches."), ""

    # 2 still working?
    week = [c for c in closes if c["ts"] >= now - 7 * DAY]
    r7, rall = _roi(week), _roi(closes)
    if r7 is None:
        gates["now"] = ("unknown", "No finished trade in the last 7 days.")
    elif (r7 <= -10 and rall is not None and rall > 10) or (r7 < 0 and rall is not None and rall < 0):
        gates["now"] = ("bad", f"Last {span(min(read_s, 7 * DAY))}: {r7:+.0f}% on {len(week)} sales. Everything read: {rall:+.0f}%.")
    elif read_s < MIN_SPAN_S:
        gates["now"] = ("unknown", f"{r7:+.0f}%, but only {span(read_s)} of trades could be read.")
    else:
        gates["now"] = ("ok", f"Last {span(min(read_s, 7 * DAY))}: {r7:+.0f}% on {len(week)} sales.")

    # 3 can you get filled?
    window = _median([max(0.0, c["sell"] - c["buy"]) for c in per.values() if c["sell"]])
    avg_sol = sum(b["sol"] for b in buys) / len(buys) if buys else 0.0
    perday = len(swaps) / max(1.0, read_s / DAY)
    entry = _median([c["entry"] * 1e9 * sol_usd for m, c in per.items() if m.endswith("pump")]) if sol_usd else None   # Pump.fun coins: 1B supply
    why = [w for w, bad in ((f"it sells {span(window or 0)} after buying, you need {MIN_WINDOW_S}s or more", window is not None and window < MIN_WINDOW_S),
                            (f"it buys at about {_usd(entry or 0)} market cap, you would pay much more", entry is not None and entry < MIN_ENTRY_MC),
                            (f"its average buy is only {_usd(avg_sol * sol_usd)}", bool(sol_usd) and avg_sol * sol_usd < MIN_BUY_USD),
                            (f"{perday:.0f} trades a day", perday > MAX_TRADES_DAY), ("it trades like a bot", is_bot(swaps, closes))) if bad]
    if why:
        gates["reach"] = ("bad", (why[0][0].upper() + why[0][1:]) + ("; " + "; ".join(why[1:]) if why[1:] else "") + ".")
    elif window is None:
        gates["reach"] = ("unknown", "It has not sold anything it bought, so there is no copy window yet.")
    else:
        gates["reach"] = ("ok", f"Copy window about {span(window)}" + (f", buys near {_usd(entry)} market cap" if entry else "") + ".")

    # 4 cuts losses?
    px = prices or {}
    held, down, zero, judged = [], 0, 0, 0
    rois: dict[str, float] = {}
    for m, c in per.items():
        left = max(0.0, c["bt"] - c["st"])
        open_ = left > .05 * c["bt"]
        p = (px.get(m) or {}).get("sol")
        if open_:
            held.append({"mint": m, "symbol": (px.get(m) or {}).get("symbol"), "sol": round(left * p, 3) if p else None,
                         "pct": round((c["out"] + left * p) / c["in"] * 100 - 100) if p and c["in"] else None})
            if not p:
                continue
        judged += 1
        r = (c["out"] + (left * p if open_ else 0)) / c["in"] - 1
        rois[m] = r
        down += r < -.5
        zero += open_ and c["sell"] is None and r <= -.9
    if zero >= 3:
        gates["cuts"] = ("bad", f"{zero} coins are down 90% or more and it never sold any of them.")
    elif judged >= MIN_COINS and down / judged >= .35:
        gates["cuts"] = ("bad", f"{down} of {judged} coins lost more than half.")
    elif judged < MIN_COINS or judged < .7 * len(per):
        gates["cuts"] = ("unknown", f"Only {judged} of {len(per)} coins could be priced.")
    else:
        gates["cuts"] = ("ok", f"{down} of {judged} coins lost more than half.")

    ws = walletscore.score(swaps, closes, rois, made, sol_usd, now, DELAY_S)
    g = {k: v[0] for k, v in gates.items()}
    if g["real"] == "bad":
        v = ("bad", "DO NOT COPY", cause)
    elif g["real"] == "unknown":
        v = ("none", "NO READ", cause)
    elif g["now"] == "bad":
        v = ("bad", "DO NOT COPY", "it has stopped making money")
    elif g["reach"] == "bad":
        v = ("meh", "WATCH ONLY", "you can't get its price" + (", and it does not cut losses" if g["cuts"] == "bad" else ""))
    elif ws and ws["keep_pct"] is not None and ws["keep_pct"] <= 0:
        v = ("meh", "WATCH ONLY", f"it makes money, but after your delay and fees you would get about {ws['keep_pct']:+d}%")
    elif g["cuts"] == "bad":
        v = ("meh", "COPY BUYS, NOT EXITS", "it does not cut losses")
    elif "unknown" in g.values():
        v = ("meh", "HOLD OFF", "not everything could be measured")
    else:
        v = ("ok", "COPY SMALL", "all four checks pass")
    recent = sorted(((c["last_buy"], m, c) for m, c in per.items() if c["last_buy"] >= now - DAY), key=lambda x: -x[0])
    held.sort(key=lambda h: -(h["sol"] or 0))
    return {"state": v[0], "verdict": v[1], "why": v[2][0].upper() + v[2][1:] + ".",
            "gates": [{"id": k, "name": n, "state": gates[k][0], "text": gates[k][1]} for k, n in GATES],
            "buying": [{"mint": m, "symbol": (px.get(m) or {}).get("symbol"), "sol": round(c["in"], 3), "ago_s": round(now - ts)} for ts, m, c in recent[:5]],
            "holding": held[:5], "record": record(closes, held, perday, avg_sol),
            "score": ws, "window_s": window, "size_sol": round(avg_sol / 2, 3) if v[0] == "ok" or v[1] == "COPY BUYS, NOT EXITS" else None,
            "read_s": round(read_s), "coins": len(per)}


def style_of(hold_s: float | None, perday: float) -> str:
    """GMGN's three styles: high-frequency, short-term, long-term."""
    if perday > MAX_TRADES_DAY or (hold_s is not None and hold_s < 60):
        return "high-frequency"
    return "not known" if hold_s is None else "short-term" if hold_s < DAY else "long-term"


def record(closes: list[dict], held: list[dict], perday: float, avg_sol: float) -> dict:
    """⚖️ Copy-trade assessment numbers, only from what was read. A win = a coin that made money on what was sold."""
    by: dict[str, list[float]] = {}
    for c in closes:
        g = by.setdefault(c["mint"], [0.0, 0.0])
        g[0], g[1] = g[0] + c["pnl_sol"], g[1] + c["cost_sol"]
    cost, hold = sum(g[1] for g in by.values()), _median([c["hold_s"] for c in closes])
    worth = [h["sol"] for h in held if h["sol"]]
    return {"sold": len(by), "win_pct": round(sum(g[0] > 0 for g in by.values()) / len(by) * 100) if by else None,
            "mult": round((cost + sum(g[0] for g in by.values())) / cost, 2) if cost > 0 else None,
            "hold_s": hold, "perday": round(perday, 1), "style": style_of(hold, perday), "avg_buy_sol": round(avg_sol, 3),
            "held": len(held), "held_priced": len(worth), "held_sol": round(sum(worth), 3), "top_pct": round(max(worth) / sum(worth) * 100) if worth else None}


def record_words(s: dict) -> str:
    out = (f"Win rate {s['win_pct']}% on {s['sold']} coins sold, got back {s['mult']}x of its money. " if s["win_pct"] is not None and s["mult"] is not None
           else "No finished trade was seen, so its win rate is not known. ")
    out += f"Style: {s['style']}" + (f", holds about {span(s['hold_s'])}" if s["hold_s"] is not None else "") + f", {s['perday']:g} trades a day, {s['avg_buy_sol']:g} SOL a buy. "
    if not s["held"]:
        return out + "Holds none of these coins now."
    return out + f"Still holds {s['held']} of these coins" + (f", worth {s['held_sol']:g} SOL" + (f" ({s['held_priced']} priced)" if s["held_priced"] < s["held"] else "")
                 + f", the biggest is {s['top_pct']}%." if s["held_priced"] else ", value not known.")


async def _prices(feed, mints: list[str]) -> dict[str, dict] | None:
    sol = float(getattr(feed, "sol_usd", 0) or 0)
    out: dict[str, dict] = {}
    for i in range(0, min(len(mints), 90), 30):
        j = await feed._get_json("DexScreener wallet coins", f"https://api.dexscreener.com/tokens/v1/solana/{','.join(mints[i:min(i + 30, 90)])}")
        if not isinstance(j, list):
            return out or None
        best: dict[str, float] = {}
        for p in j:
            b, liq = p.get("baseToken") or {}, float((p.get("liquidity") or {}).get("usd") or 0)
            try:
                usd = float(p.get("priceUsd"))
            except (TypeError, ValueError):
                continue
            if b.get("address") and sol and liq >= best.get(b["address"], -1):
                best[b["address"]] = liq
                out[b["address"]] = {"sol": usd / sol, "symbol": (b.get("symbol") or "").lstrip("$") or None}
    return out


async def run(leaders, feed, wallet: str) -> dict | None:
    """The report, or None when the wallet's trades could not be read."""
    now = time.time()
    hit = _cache.get(wallet)
    if hit and now - hit[0] < 300:
        return hit[1]
    if check_address(wallet) or leaders is None:
        return None
    got = await devscore.txs(leaders, wallet)
    if got is None:
        return None
    sol_usd = float(getattr(feed, "sol_usd", 0) or 0)
    rows = {}
    if getattr(leaders, "store", None) is not None:
        with leaders.store.lock:
            for r in leaders.store.db.execute("SELECT sig, ts, side, mint, sol, tokens FROM leaders_swaps WHERE address=?", (wallet,)):
                rows[(r["sig"], r["mint"], r["side"])] = {k: r[k] for k in ("ts", "side", "mint", "sol", "tokens")}
    for tx in got[0]:
        sig = ((tx.get("transaction") or {}).get("signatures") or [""])[0]
        for t in parse_trades(tx, wallet, sol_usd):
            rows[(sig, t["mint"], t["side"])] = {"ts": float(tx.get("blockTime") or 0), "side": t["side"], "mint": t["mint"], "sol": t["sol_amount"], "tokens": t["token_amount"]}
    swaps = list(rows.values())
    newest = {}
    for s in swaps:
        newest[s["mint"]] = max(newest.get(s["mint"], 0), s["ts"])
    prices = await _prices(feed, sorted(newest, key=lambda m: -newest[m])) if newest else {}
    r = analyze(swaps, set(devscore.launches(got[0], wallet, sol_usd)), prices, sol_usd, now)
    r["wallet"] = wallet
    s = r.get("score")
    if s and s["dealer"]:
        d = await devscore.run(leaders, feed, wallet)
        s["dev"] = d.get("total") if d else None
    if r.get("record"):
        r["score_text"] = walletscore.words(s)
        r["record"]["text"] = record_words(r["record"])
    if len(_cache) > 300:
        _cache.clear()
    if prices is not None:
        _cache[wallet] = (now, r)
    return r


def words(r: dict) -> str:
    """One chat message: the call, the four gates, what it is buying."""
    mark = {"ok": "yes", "bad": "NO", "unknown": "not known"}
    s = f"{r['verdict']}. {r['why']}" + (" " + record_words(r["record"]) if r.get("record") else "")
    if r.get("score"):
        s += f" Trader {r['score']['track']}/100, copy {r['score']['copy']}/100."
    s += "".join(f" {g['name']} {mark[g['state']]}: {g['text']}" for g in r["gates"])
    if r["gates"]:
        s += " Last 24h buys: " + (", ".join("$" + (b["symbol"] or b["mint"][:4]) + f" ({b['sol']:.2f} SOL, {span(b['ago_s'])} ago)" for b in r["buying"]) or "none") + "."
    if r.get("size_sol"):
        s += f" Size limit: {r['size_sol']:g} SOL a trade, half of its own average buy."
    return s
