"""📋 Lab report: which bots are proven, which lose, and what their good and bad trades had in common. Read only, PAPER.

One value per COIN, not per trade (ten buys of one coin are one piece of evidence). "proven" and "losing" need a result far outside luck (Z),
and one moonshot counts for at most CAP %, so it can't prove a bot. Every % is after the Lab's fees and slippage.
text() is made to be copied from the Lab tab into a chat with whoever works on the bots: it holds no names, wallets or keys."""
from __future__ import annotations

import json
import statistics
import time
from statistics import fmean          # statistics.mean gives the same after rounding, but far slower on a phone

from . import labarena, labsim

PROVEN_COINS, LOSING_COINS = 50, 30
Z = 3.3                 # 99.9%: about 40 bots are looked at every day, so 99% would soon call a lucky one proven
CAP = 100.0
KEEP_S = 300            # the Lab page asks often, the numbers change slowly
FIELDS = (("liquidity", "liq"), ("market cap", "mc"), ("age min", "age_m"), ("buyers %", "buy_ratio"), ("5m move %", "chg_m5"), ("5m volume", "vol_m5"))


def _range(vals: list[float]) -> tuple[float, float]:
    m, n = fmean(vals), len(vals)
    half = Z * (sum((x - m) ** 2 for x in vals) / (n - 1) / n) ** 0.5 if n > 1 else 999.0
    return m - half, m + half


def judge(rows: list[tuple]) -> dict:
    """rows = [(mint, % after fees)] -> the verdict. need = the win rate this bot needs with ITS wins and losses."""
    if not rows:
        return {"trades": 0, "coins": 0, "win": None, "need": None, "avg": None, "result": "no trades"}
    by: dict[str, list] = {}
    for m, pct in rows:
        by.setdefault(m, []).append(pct)
    coins = [fmean(v) for v in by.values()]
    wins, losses = [p for _, p in rows if p > 0], [-p for _, p in rows if p <= 0]
    w, l = fmean(wins) if wins else 0.0, fmean(losses) if losses else 0.0
    low, high = _range([min(CAP, x) for x in coins])[0], _range(coins)[1]
    n = len(coins)
    return {"trades": len(rows), "coins": n, "win": round(100 * len(wins) / len(rows)), "need": round(100 * l / (w + l)) if wins and losses else None,
            "avg_win": round(w, 1), "avg_loss": round(-l, 1), "avg": round(fmean(coins), 1), "mid": round(statistics.median(coins), 1), "low": round(low, 1), "high": round(high, 1),
            "result": "proven" if n >= PROVEN_COINS and low > 0 else "losing" if n >= LOSING_COINS and high < 0 else "not proven"}


def thirds(trades: list[dict]) -> list[dict]:
    """Do trades with a low, middle or high number do better? Per coin, over all engine bots."""
    out = []
    metas = []
    for t in trades:
        try:
            metas.append((t["mint"], t["pnl_pct"], json.loads(t["meta"] or "{}")))
        except ValueError:
            continue
    for name, k in FIELDS + (("liquidity / market cap", None),):
        by: dict[str, list] = {}                 # coin -> [sum of the number, sum of the %, trades]: running sums, this is most of the report's work
        for m, pct, x in metas:
            v = x.get(k) if k else (x["liq"] / x["mc"] if x.get("liq") and x.get("mc") else None)
            if v is not None:
                g = by.setdefault(m, [0, 0, 0])
                g[0] += v * 100 if k == "buy_ratio" else v
                g[1] += pct if pct < CAP else CAP
                g[2] += 1
        pts = sorted((a / n, b / n) for a, b, n in by.values())
        n = len(pts) // 3
        if n >= 10:
            out.append({"name": name, "parts": [{"from": g[0][0], "to": g[-1][0], "n": len(g), "avg": round(fmean(b for _, b in g), 1)}
                                                for g in (pts[:n], pts[n:2 * n], pts[2 * n:])]})
    return out


def build(store, arena=None, feature=None, watch=None, now: float | None = None) -> dict:
    now = time.time() if now is None else now
    all_ = store.q("SELECT pid, trader, mint, pnl_pct, reason, meta FROM trades WHERE pnl_pct IS NOT NULL")
    champ = {r["trader"]: r for r in store.q("SELECT pid, trader, params FROM param_sets WHERE role='champion'")}
    bots = []

    def add(name, rows, params, base):
        stops = [r["pnl_pct"] for r in rows if r["reason"] == "sl"]
        bots.append({"name": name, **judge([(r["mint"], r["pnl_pct"]) for r in rows]), "stop_set": params.get("sl_pct"),
                     "stop_got": round(statistics.median(stops), 1) if stops else None, "wiped": sum(r["pnl_pct"] <= labsim.RUG_LOSS_PCT for r in rows),
                     "changed": {k: v for k, v in params.items() if base.get(k) != v}})
    for t in labsim.ORDER:
        if t in labsim.RETIRED:
            continue
        c, every = champ.get(t), judge([(r["mint"], r["pnl_pct"]) for r in all_ if r["trader"] == t])
        add(labsim.LABELS.get(t, t), [r for r in all_ if c and r["pid"] == c["pid"]], json.loads(c["params"]) if c else {}, labsim.default_params(t))
        bots[-1].update(all_avg=every["avg"], all_coins=every["coins"])         # with every setting it ever had
    rug = store.q("SELECT pid, params FROM param_sets WHERE trader='quality' AND changes LIKE '%\"seed\"%' ORDER BY pid DESC LIMIT 1")
    if rug:
        add("Arena #1 + rug", [r for r in all_ if r["pid"] == rug[0]["pid"]], json.loads(rug[0]["params"]), labsim.default_params("quality"))
    if arena is not None:
        for slot, b in sorted(arena.bots.items()):
            add(f"Arena #{slot}", arena._q("SELECT mint, pnl_pct, reason FROM arena_trades WHERE bot=? AND pnl_pct IS NOT NULL", b.id), b.params,
                labsim.default_params(arena.TRADER))
    order = {"proven": 0, "not proven": 1, "losing": 2, "no trades": 3}
    bots.sort(key=lambda b: (order[b["result"]], -(b["avg"] if b["avg"] is not None else -999)))
    out = {"now": now, "break_even": round((labsim.BREAK_EVEN_X - 1) * 100, 1), "bots": bots, "count": {k: sum(b["result"] == k for b in bots) for k in order},
           "thirds": thirds(all_), "signals": watch.view(now) if watch is not None else None, "feature": (feature.view().get("history") or [])[:7] if feature is not None else []}
    out["text"] = text(out)
    return out


def _n(v: float) -> str:
    a = abs(v)
    return f"{v / 1e6:.1f}M" if a >= 1e6 else f"{v / 1e3:.0f}K" if a >= 1e4 else f"{v:.0f}" if a >= 10 else f"{v:.2f}"


def text(r: dict) -> str:
    c = r["count"]
    out = [f"LAB REPORT {time.strftime('%Y-%m-%d %H:%M', time.localtime(r['now']))}",
           f"{c['proven']} proven, {c['not proven']} not proven, {c['losing']} losing, {c['no trades']} without trades. A coin must rise {r['break_even']}% to pay the fees.",
           "bot | trades/coins | win% (needs) | avg per coin (99.9% range), median | avg win/loss | stop set/got | lost 60%+ | verdict | avg with every setting it had (coins) | changed settings"]
    for b in r["bots"]:
        if b["trades"]:
            out.append(f"{b['name']} | {b['trades']}/{b['coins']} | {b['win']} ({'?' if b['need'] is None else b['need']}) | {b['avg']:+} ({b['low']:+}..{b['high']:+}), {b['mid']:+} | "
                       f"{b['avg_win']:+}/{b['avg_loss']:+} | {b['stop_set']}/{b['stop_got']} | {b['wiped']} | {b['result']}"
                       + (f" | {b['all_avg']:+} ({b['all_coins']})" if b.get("all_coins", 0) > b["coins"] else "")
                       + (" | " + " ".join(f"{k}={v}" for k, v in b["changed"].items()) if b["changed"] else ""))
    if r["thirds"]:
        out.append("All Lab bots, average per coin by the number at the buy:")
        out += [f"{t['name']}: " + " | ".join(f"{_n(p['from'])}..{_n(p['to'])} {p['avg']:+}% ({p['n']})" for p in t["parts"]) for t in r["thirds"]]
    s = r["signals"]
    if s and s.get("mode") == "log":
        out.append(f"Signal test, {s['coins']} coins: " + "; ".join(f"{x['label']} with {x['yes']['avg']} ({x['yes']['n']}) without {x['no']['avg']} ({x['no']['n']}) {x['result']}" for x in s["signals"]))
    for d in r["feature"]:
        a, b = d.get("control") or {}, d.get("test") or {}
        out.append(f"Feature {d.get('day')} {d.get('feature')}: control {a.get('trades')}t {a.get('win_rate')}% {a.get('pnl_sol')}, test {b.get('trades')}t {b.get('win_rate')}% {b.get('pnl_sol')}")
    return "\n".join(out)
