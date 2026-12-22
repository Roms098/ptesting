"""Is a Lab bot's profit real? Read only.  python tools/lab_check.py runner   (or: arena, for the top 3 Scalpers)

Splits normal exits from rug / stale ones (the pool was draining, or the price was gone) and lists the biggest wins with the liquidity
that was left. Sales from before the Lab priced empty pools honestly are out of the scores and shown on their own line."""
import json
import os
import sqlite3
import sys

DOUBT = ("rug", "stale", "drop", "retired")


def usd(v):
    return "?" if v is None else f"${v / 1e6:.1f}M" if v >= 1e6 else f"${v / 1e3:.0f}K" if v >= 1e3 else f"${v:.0f}"


def has(db, table):
    return bool(db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone())


def line(rows):
    """rows: (pnl, ...)"""
    n = len(rows)
    return f"{n} trades, {100 * sum(r[0] > 0 for r in rows) / n:.0f}% win, {sum(r[0] for r in rows):+.3f} SOL" if n else "no trades yet"


def arena(db, top: int = 3) -> str:
    """The best arena bots: what the score is made of, its worst case, and the trades made since sales are priced honestly."""
    if not has(db, "arena_trades"):
        return "No arena trades"
    fix = db.execute("SELECT ts FROM lab_fixes WHERE name='doubtful:arena_trades'").fetchone() if has(db, "lab_fixes") else None
    if not fix:
        return "Update and restart the desk first: old rug / stale sales are still in the arena scores"
    bots = []
    for bid, slot in db.execute("SELECT id, slot FROM arena_bots WHERE status='active'").fetchall():
        rows = db.execute("SELECT pnl, pnl_pct, reason, mint, exit_ts, cost FROM arena_trades WHERE bot=?", (bid,)).fetchall()
        bots.append((sum(x[0] for x in rows), slot, bid, rows))
    out = []
    for total, slot, bid, rows in sorted(bots, key=lambda b: -b[0])[:top]:
        old = db.execute("SELECT pnl, cost FROM arena_trades_voided WHERE bot=?", (bid,)).fetchall()
        out += [f"Scalper #{slot}: {line(rows)}, {len({x[3] for x in rows})} coins"]
        for why in sorted({x[2] for x in rows}):
            part = [x for x in rows if x[2] == why]
            out.append(f"  {why}: {len(part)}, avg {sum(x[1] for x in part) / len(part):+.0f}%, best {max(x[1] for x in part):+.0f}%")
        out += [f"  Left out: {line(old)}",
                f"  Worst case, if those had all paid 0: {total - sum(x[1] for x in old):+.3f} SOL",
                f"  NEW, honest sales only: {line([x for x in rows if x[4] >= fix[0]])}"]
    return "\n".join(out)


def report(db, trader: str) -> str:
    rows = db.execute("SELECT symbol, mint, entry_mc, exit_mc, pnl, pnl_pct, hold_s, reason, meta FROM trades WHERE trader=? ORDER BY pnl DESC", (trader,)).fetchall()
    old = (0, 0)
    if db.execute("SELECT 1 FROM sqlite_master WHERE name='trades_voided'").fetchone():
        old = db.execute("SELECT COUNT(*), COALESCE(SUM(pnl),0) FROM trades_voided WHERE trader=? AND void_reason LIKE 'sold before%'", (trader,)).fetchone()
    left = [f"Left out of the scores: {old[0]} old rug / stale trades, {old[1]:+.3f} SOL"] if old[0] else []
    if not rows:
        return "\n".join([f"No closed trades for {trader}"] + left)
    out = [f"{trader}: {len(rows)} trades on {len({r[1] for r in rows})} coins"]
    for name, part in (("Normal exits", [r for r in rows if not str(r[7]).startswith(DOUBT)]), ("Rug / stale exits", [r for r in rows if str(r[7]).startswith(DOUBT)])):
        out.append(f"{name}: {len(part)} trades, {sum(r[4] > 0 for r in part)} wins, {sum(r[4] for r in part):+.3f} SOL")
    out += left
    out.append("Biggest wins (market cap in > out, liquidity in > out):")
    for sym, mint, emc, xmc, _, pct, hold, why, meta in rows[:12]:
        try:
            m = json.loads(meta or "{}")
        except ValueError:
            m = {}
        out.append(f"{sym} {pct:+.0f}% {why} {hold / 60:.0f}m | {usd(emc)} > {usd(xmc)} | {usd(m.get('liq'))} > {usd(m.get('exit_liq'))}\n  {mint}")
    return "\n".join(out)


if __name__ == "__main__":
    path = os.environ.get("LAB_DB") or os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "lab.db")
    if not os.path.exists(path):
        sys.exit(f"No Lab database at {path}")
    con, who = sqlite3.connect(f"file:{path}?mode=ro", uri=True), sys.argv[1] if len(sys.argv) > 1 else "runner"
    print(arena(con) if who == "arena" else report(con, who))
