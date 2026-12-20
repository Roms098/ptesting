#!/usr/bin/env python3
"""Where do the rug losses come from?  python3 tools/rug_report.py [data/lab.db]   (read-only, prints a report)"""
import sqlite3, sys, time
path = sys.argv[1] if len(sys.argv) > 1 else "data/lab.db"
c = sqlite3.connect(f"file:{path}?mode=ro", uri=True); c.row_factory = sqlite3.Row
RUG = -60.0


def money(x): return f"{x:+.3f} SOL"


def section(title, table, bot_col):
    rows = c.execute(f"SELECT * FROM {table}").fetchall()
    if not rows:
        print(f"\n== {title}: no trades"); return
    tot = sum(r["pnl"] for r in rows); n = len(rows)
    rugs = [r for r in rows if r["pnl_pct"] <= RUG]
    rl = sum(r["pnl"] for r in rugs)
    loss = sum(r["pnl"] for r in rows if r["pnl"] < 0) or 1e-9
    print(f"\n== {title}: {n} trades, total {money(tot)}")
    print(f"   rug-size losses (<= {RUG:g}%): {len(rugs)} trades = {money(rl)}  ({rl / loss * 100:.0f}% of ALL losses)")
    print(f"   without them the total would be {money(tot - rl)}")
    if "rebuy" in rows[0].keys():
        rb = [r for r in rows if r["rebuy"]]; rbr = [r for r in rugs if r["rebuy"]]
        print(f"   re-buys: {len(rb)} trades, of which {len(rbr)} were rug-size  ({(len(rbr) / max(1, len(rugs))) * 100:.0f}% of the rugs)")
    by = {}
    for r in rugs:
        by.setdefault(r["symbol"], []).append(r)
    print("   worst coins (how many bots lost on the same coin):")
    for sym, rs in sorted(by.items(), key=lambda kv: sum(x["pnl"] for x in kv[1]))[:8]:
        bots = len({r[bot_col] for r in rs}); hold = sorted(x["hold_s"] for x in rs)[len(rs) // 2]
        print(f"     {sym:<12} {len(rs):>3} trades · {bots:>2} bots · {money(sum(x['pnl'] for x in rs))} · median hold {hold:.0f}s · reasons {sorted({x['reason'] for x in rs})}")
    if rugs:
        h = sorted(r["hold_s"] for r in rugs)
        print(f"   hold before the rug: median {h[len(h) // 2]:.0f}s, fastest {h[0]:.0f}s, slowest {h[-1]:.0f}s")
        gone = sum(1 for r in rugs if r["reason"] in ("sl", "stale"))
        print(f"   {gone}/{len(rugs)} rug-size losses were still labelled sl/stale: the stop-loss only fired AFTER the crash")
    guard = [r for r in rows if str(r["reason"]).startswith("rug-")]
    if guard:
        print(f"   rug-guard exits: {len(guard)} trades, avg {sum(r['pnl_pct'] for r in guard) / len(guard):+.1f}% each")


section("Arena", "arena_trades", "bot")
try:
    section("Lab traders", "trades", "pid")
except sqlite3.OperationalError:
    pass
for r in c.execute("SELECT ts,msg FROM arena_log WHERE kind='rugloss' ORDER BY id DESC LIMIT 5"):
    print(time.strftime("%H:%M", time.localtime(r["ts"])), r["msg"])
