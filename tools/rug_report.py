#!/usr/bin/env python3
"""Where do the rug losses come from?  python3 tools/rug_report.py [data/lab.db]   (read-only, prints a report)"""
import json, sqlite3, sys
path = sys.argv[1] if len(sys.argv) > 1 else "data/lab.db"
c = sqlite3.connect(f"file:{path}?mode=ro", uri=True); c.row_factory = sqlite3.Row
RUG, BAN_S = -60.0, 24 * 3600
money = lambda x: f"{x:+.3f} SOL"  # noqa: E731
med = lambda xs: sorted(xs)[len(xs) // 2] if xs else 0  # noqa: E731


def section(title, table, bot_col, mc_col="entry_mc"):
    rows = [dict(r) for r in c.execute(f"SELECT * FROM {table}")]
    if not rows:
        print(f"\n== {title}: no trades"); return
    tot, n = sum(r["pnl"] for r in rows), len(rows)
    rugs = [r for r in rows if r["pnl_pct"] <= RUG]
    rl = sum(r["pnl"] for r in rugs)
    loss = sum(r["pnl"] for r in rows if r["pnl"] < 0) or 1e-9
    print(f"\n== {title}: {n} trades, total {money(tot)}")
    print(f"   rug-size losses (<= {RUG:g}%): {len(rugs)} = {money(rl)} ({rl / loss * 100:.0f}% of ALL losses), median loss {med([r['pnl_pct'] for r in rugs]):.0f}%")
    # 1) would a 24h coin ban have helped?  (every trade on a coin entered after its first rug-size exit)
    first = {}
    for r in rugs:
        first[r["mint"]] = min(first.get(r["mint"], 9e18), r["exit_ts"])
    avoid = [r for r in rows if r["mint"] in first and first[r["mint"]] < r["entry_ts"] < first[r["mint"]] + BAN_S]
    ar = [r for r in avoid if r["pnl_pct"] <= RUG]
    print(f"   BAN WHAT-IF: {len(avoid)} trades entered after the coin had already rugged ({len(ar)} rug-size). "
          f"Skipping them = {money(-sum(r['pnl'] for r in avoid))}")
    # 2) where do rugs concentrate?
    print("   rug rate by entry market cap:")
    for lo, hi in ((0, 10e3), (10e3, 20e3), (20e3, 40e3), (40e3, 80e3), (80e3, 1e12)):
        g = [r for r in rows if lo <= (r[mc_col] or 0) < hi]
        if len(g) >= 30:
            gr = [r for r in g if r["pnl_pct"] <= RUG]
            print(f"     ${lo / 1e3:>3.0f}k-{('inf' if hi > 1e11 else f'{hi / 1e3:.0f}k'):<4} {len(g):>6} trades · {len(gr) / len(g) * 100:4.1f}% rugs · pnl {money(sum(r['pnl'] for r in g))}")
    h = [r["hold_s"] for r in rugs]
    if h:
        b = [sum(1 for x in h if lo <= x < hi) for lo, hi in ((0, 30), (30, 120), (120, 300), (300, 1e9))]
        print(f"   hold before a rug-size loss: <30s {b[0]} · 30-120s {b[1]} · 2-5min {b[2]} · 5min+ {b[3]}")
    return rows


rows = section("Arena", "arena_trades", "bot")
try:
    section("Lab traders", "trades", "pid")
except sqlite3.OperationalError:
    pass

# per-bot: which arena settings lose the least to rugs?
try:
    if rows:
        bots = {r["id"]: r for r in c.execute("SELECT id, slot, params FROM arena_bots")}
        agg = {}
        for r in rows:
            a = agg.setdefault(r["bot"], [0, 0, 0.0]); a[0] += 1; a[1] += r["pnl_pct"] <= RUG; a[2] += r["pnl"]
        lst = sorted(((v[1] / v[0], k, v) for k, v in agg.items() if v[0] >= 150 and k in bots))
        if lst:
            print("\n== Arena bots by rug rate (>=150 trades): safest 4 / worst 4")
            for rate, k, v in lst[:4] + lst[-4:]:
                p = json.loads(bots[k]["params"])
                print(f"   bot#{bots[k]['slot']:<2} {rate * 100:4.1f}% rugs · {money(v[2])} · sl{p.get('sl_pct')} tp{p.get('tp_pct')} age>={p.get('age_min_m')}m "
                      f"mc>={p.get('mc_min')} liq>={p.get('liq_min')} br>={p.get('buy_ratio_min')} tx>={p.get('min_tx_m5')}")
except sqlite3.OperationalError:
    pass

# precursors: what did the coin look like just before each rug-size loss? (needs the desk to have run with the rug guard)
try:
    rr = [dict(r) for r in c.execute("SELECT * FROM arena_rugs")]
except sqlite3.OperationalError:
    rr = []
print("\n== Rug precursors (logged by the rug guard)")
if not rr:
    print("   nothing logged yet: restart the desk with the new files and let it run a few hours.")
else:
    guard = [r for r in rr if str(r["reason"]).startswith("rug-")]
    warned = gap = 0
    for r in rr:
        tr = json.loads(r["trace"] or "[]")
        if str(r["reason"]).startswith("rug-"):
            warned += 1
            continue
        mc0 = next((x["mc"] for x in tr if x.get("mc")), None)
        liq0 = next((x["liq"] for x in tr if x.get("liq")), None)
        hit = False
        for i in range(1, len(tr) - 1):          # a sign BEFORE the final crash sample, while most of the value was still there
            x = tr[i]
            if not (mc0 and x.get("mc") and x["mc"] >= 0.6 * mc0):
                continue
            if liq0 and x.get("liq") is not None and x["liq"] <= liq0 * 0.75:
                hit = True
            if any(y.get("mc") and 0 <= x["t"] - y["t"] <= 30 and x["mc"] <= y["mc"] * 0.75 for y in tr[:i]):
                hit = True
        if hit:
            warned += 1
        elif len(tr) >= 2:
            gap += 1
    print(f"   {len(rr)} rug-size exits logged · {len(guard)} sold by the guard · {warned} had a warning before the crash · {gap} gapped with no warning")
    print(f"   median loss {med([r['pnl_pct'] for r in rr]):.0f}% · guard exits median {med([r['pnl_pct'] for r in guard]):.0f}%" if guard else "")
