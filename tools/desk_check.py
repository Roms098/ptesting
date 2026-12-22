"""How much of the desk's paper profit may come from drained pools? Read only, changes nothing.  python tools/desk_check.py

The desk used to sell at the full price when it saw no liquidity. Such a sale always shows a price impact of 0.5-0.9%, so those are the
doubtful ones. Not all are wrong: a coin on its launch curve has no pool number either. With internet it asks DexScreener what is in
the pools of the biggest ones now (it sends only the coin addresses)."""
import json
import os
import sqlite3
import sys
import urllib.request

LO, HI = 0.5, 0.9


def pools(mints):
    """{mint: biggest pool in USD}, or {} when DexScreener does not answer. A launch curve has no number: not listed."""
    try:
        req = urllib.request.Request("https://api.dexscreener.com/tokens/v1/solana/" + ",".join(mints), headers={"User-Agent": "Mozilla/5.0"})
        rows = json.load(urllib.request.urlopen(req, timeout=15))
    except Exception:  # noqa: BLE001
        return {}
    out = {}
    for p in rows:
        liq = (p.get("liquidity") or {}).get("usd")
        if liq is not None:
            m = p["baseToken"]["address"]
            out[m] = max(out.get(m, 0), liq)
    return out


def report(db, look=pools) -> str:
    out = []
    for uid, bal in db.execute("SELECT id, balance_sol FROM users ORDER BY id").fetchall():
        rows = db.execute("SELECT symbol, mint, sol, pnl_sol, impact_pct, reason FROM trades WHERE user_id=? AND side='sell' AND pnl_sol IS NOT NULL", (uid,)).fetchall()
        if not rows:
            continue
        odd = [r for r in rows if r[2] and r[4] is not None and LO <= r[4] <= HI]
        fine = [r for r in rows if r not in odd]
        win = sorted((r for r in odd if r[3] > 0), key=lambda r: -r[3])
        out += [f"Desk {uid}: balance {bal:.3f} SOL, {len(rows)} sales, {sum(r[3] for r in rows):+.3f} SOL",
                f"Pool was known: {len(fine)} sales, {sum(r[3] for r in fine):+.3f} SOL",
                f"Doubtful (no pool seen): {len(odd)} sales, {sum(r[3] for r in odd):+.3f} SOL, wins {sum(r[3] for r in win):+.3f} SOL"]
        now = look(list(dict.fromkeys(r[1] for r in win))[:30]) if win else {}
        for sym, mint, _, pnl, _, why in win[:10]:
            out.append(f"{sym} {pnl:+.3f} SOL {why or ''} | pool now {'?' if mint not in now else f'${now[mint]:,.0f}'}\n  {mint}")
    return "\n".join(out) or "No sales yet"


if __name__ == "__main__":
    path = os.environ.get("DB_PATH") or os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "paper.db")
    if not os.path.exists(path):
        sys.exit(f"No desk database at {path}")
    print(report(sqlite3.connect(f"file:{path}?mode=ro", uri=True)))
