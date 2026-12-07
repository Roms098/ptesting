"""Role-based desk conversation (PAPER desk). Pure functions: real data in, short lines out.

Each persona only speaks about its own job and only from fields the desk actually has:
  Bolt   Sniper    fresh launches            Flux   Volume    whale buys, volume spikes, liquidity inflow
  Mira   Risk      red flags, exits, losses  Vega   Analyst   entries, scan results, PnL
  Echo   Research  socials                   Atlas  Networks  feed health, silent scan nodes
  Ori    Strategy  which node/preset works  Iris   Charts    price and 5m move
Missing data is never filled in: an unknown metric is reported as unchecked or left out.
"""
from __future__ import annotations

import time

from .agent import ZERO_HINT

NAME = {"flux": "Flux", "mira": "Mira", "bolt": "Bolt", "vega": "Vega", "iris": "Iris",
        "echo": "Echo", "atlas": "Atlas", "ori": "Ori"}

# question keywords -> persona that owns the topic (first match wins)
ROUTES = (
    (("whale", "volume", "liquidity", "inflow", "breakout", "spike"), "flux"),
    (("risk", "rug", "safe", "danger", "stop loss", "loss", "filter"), "mira"),
    (("social", "twitter", "telegram", "website", "research"), "echo"),
    (("feed", "health", "sample", "connected", "pumpportal", "network", "helius"), "atlas"),
    (("source", "node", "preset", "strategy", "best", "worst", "improve"), "ori"),
    (("price", "chart", "5m"), "iris"),
    (("snipe", "sniper", "new pair", "launch", "fresh"), "bolt"),
)


def route(text: str) -> str:
    t = (text or "").lower()
    for words, who in ROUTES:
        if any(w in t for w in words):
            return who
    return "vega"


def usd(n) -> str | None:
    if n is None:
        return None
    n = float(n)
    return f"${n / 1e6:.2f}M" if n >= 1e6 else f"${n / 1e3:.1f}K" if n >= 1e3 else f"${n:,.0f}"


def short(text: str, limit: int = 220) -> str:
    """Trim to whole sentences where possible so replies stay concise."""
    text = " ".join((text or "").split())
    if len(text) <= limit:
        return text
    cut = text[:limit]
    end = max(cut.rfind(". "), cut.rfind("! "), cut.rfind("? "))
    return (cut[:end + 1] if end > limit * 0.4 else cut.rstrip(" ,;:") + "…")


def _age_min(t: dict, now: float) -> float | None:
    c = t.get("created_ms")
    return (now * 1000 - c) / 60000 if c else None


# ------------------------------------------------------------------ signals
def signal_kinds(mint: str, t: dict, sets: dict, now: float | None = None) -> list[str]:
    now = time.time() if now is None else now
    kinds = [k for k in ("whale", "volume", "liquidity") if mint in sets.get(k, ())]
    if t.get("smart"):
        kinds.append("smart")
    age = _age_min(t, now)
    if age is not None and age < 30:
        kinds.append("new")
    if t.get("twitter") or t.get("website") or t.get("telegram"):
        kinds.append("social")
    return kinds


def noteworthy(kinds: list[str]) -> bool:
    """A token earns a chat thread only on a real signal, or fresh + socials. A plain new listing does not."""
    k = set(kinds)
    return bool(k & {"whale", "volume", "liquidity", "smart"}) or {"new", "social"} <= k


def risk_flags(t: dict) -> tuple[list[str], list[str], bool]:
    """(flags, unchecked, hard). Only fields we have; unknown is listed as unchecked, never assumed fine."""
    flags, unchecked, hard = [], [], False
    liq, top, dev = t.get("liq_usd"), t.get("top10"), t.get("dev_pct")
    if liq is not None and liq < 5000:
        flags.append(f"liq only {usd(liq)}")
        hard = True
    if top is not None and top > 35:
        flags.append(f"top 10 holds {top:.0f}%")
        hard = True
    if dev is not None and dev > 8:
        flags.append(f"dev holds {dev:.0f}%")
        hard = True
    if t.get("mint_auth") is True:
        flags.append("mint authority still on")
        hard = True
    if t.get("rug_ok") is False:
        flags.append("rug check failed")
        hard = True
    if t.get("freeze_auth") is True:
        flags.append("freeze authority on")
    if not (t.get("twitter") or t.get("website") or t.get("telegram")):
        flags.append("no socials")
    if top is None and t.get("holders") is None:
        unchecked.append("top 10 / holders unchecked")
    return flags, unchecked, hard


def signal_thread(t: dict, kinds: list[str], now: float | None = None) -> list[tuple[str, str]]:
    """2-3 line thread: the roles that own the signal speak, then Mira gives a verdict addressed to the last speaker."""
    now = time.time() if now is None else now
    sym = t.get("symbol") or "?"
    mc = usd(t.get("mc_usd"))
    out: list[tuple[str, str]] = []
    age = _age_min(t, now)
    if "new" in kinds and age is not None:
        out.append(("bolt", f"${sym} is {age:.0f}m old" + (f" at {mc}." if mc else ".")))
    bits = []
    if "whale" in kinds and t.get("whale_sol"):
        n = t.get("whale_n") or 1
        bits.append(f"whale buy {t['whale_sol']:.1f} SOL" + (f" ({n}x)" if n > 1 else ""))
    v5, v1 = t.get("vol_m5"), t.get("vol_h1")
    if "volume" in kinds and v5 and v1:
        bits.append(f"5m volume {usd(v5)}, {v5 / (v1 / 12.0):.0f}x the hourly pace")
    h = t.get("liq_hist") or []
    if "liquidity" in kinds and len(h) >= 2 and h[0][1] > 0:
        bits.append(f"liquidity +{(h[-1][1] / h[0][1] - 1) * 100:.0f}% to {usd(h[-1][1])}")
    if bits:
        lead = f"{NAME[out[-1][0]]}, " if out else f"${sym}: "
        out.append(("flux", lead + ", ".join(bits) + "."))
    if "smart" in kinds:
        n = t.get("smart_n") or t.get("smart")
        out.append(("vega", f"{n} tracked smart wallet(s) bought ${sym}." if isinstance(n, int) else f"Smart wallets bought ${sym}."))
    if "social" in kinds and len(out) < 2:
        socs = [x for x, k in (("X", "twitter"), ("site", "website"), ("Telegram", "telegram")) if t.get(k)]
        out.append(("echo", f"${sym} has " + ", ".join(socs) + "."))
    out = out[:2]
    flags, unchecked, hard = risk_flags(t)
    prev = NAME[out[-1][0]] if out else None
    shown = [f for f in flags if f != "no socials" or "social" not in kinds][:2]
    if shown:
        verdict = ("Pass." if hard else "Watchable, size small.")
        text = " and ".join(shown) + ". " + verdict
    else:
        text = "No red flags in the data we have" + (f" ({unchecked[0]})." if unchecked else ".")
    out.append(("mira", (f"{prev}, " if prev else "") + (text[0].lower() + text[1:] if prev else text)))
    return out


# ------------------------------------------------------------ agent events
def agent_thread(kind: str, msg: str, cfg: dict, stats: dict | None = None, streak: int = 0) -> list[tuple[str, str]]:
    stats = stats or {}
    if kind == "enter":
        out = [("vega", msg)]
        if "Re-entry" not in msg:
            tail = f", out by {cfg['max_hold_min']:g}m" if cfg.get("max_hold_min") else ""
            out.append(("mira", f"Vega, exits set: stop -{cfg.get('sl', 0):g}%, TP1 +{cfg.get('tp1', 0):g}%{tail}."))
        return out
    if kind in ("tp1", "tp2"):
        out = [("vega", msg)]
        if stats.get("closed"):
            wr = "—" if stats.get("win_rate") is None else f"{stats['win_rate']}%"
            out.append(("ori", f"Vega, {stats['closed']} closed so far, win rate {wr}, PnL {stats.get('pnl_sol', 0):+.3f} SOL."))
        return out
    if kind in ("sl", "trail", "timeout", "rug"):
        out = [("mira", msg)]
        pause = int(cfg.get("pause_losses") or 0)
        if streak and pause and kind != "trail":
            out.append(("vega", f"Mira, {streak} loss{'es' if streak > 1 else ''} in a row; entries pause at {pause}."))
        return out
    return [("vega", msg)]


# ------------------------------------------------------------------ review
def review(f: dict) -> list[tuple[str, str]]:
    """Periodic desk review: only notable, real findings; silence otherwise. Max 3 lines."""
    out: list[tuple[str, str]] = []
    counts, sources = f.get("counts") or {}, f.get("sources") or []
    silent = [s for s in sources if (counts.get(s) or {}).get("found", 0) == 0]
    if silent and f.get("running"):
        out.append(("atlas", f"{', '.join(silent)} {'is' if len(silent) == 1 else 'are'} silent: {ZERO_HINT.get(silent[0], 'nothing found')}."))
    ranked = [x for x in (f.get("stats") or []) if x.get("active") and x.get("trades", 0) >= 3]
    if ranked:
        best, worst = max(ranked, key=lambda x: x["pnl_sol"]), min(ranked, key=lambda x: x["pnl_sol"])
        wins = lambda x: round((x["win_rate"] or 0) * x["trades"] / 100)  # noqa: E731
        if worst["pnl_sol"] < 0 and (worst["win_rate"] or 0) < 40:
            out.append(("ori", f"{worst['src']} is {wins(worst)}/{worst['trades']} wins, {worst['pnl_sol']:+.3f} SOL. Turn it off or tighten it."))
        elif best["pnl_sol"] > 0:
            out.append(("ori", f"{best['src']} leads: {wins(best)}/{best['trades']} wins, {best['pnl_sol']:+.3f} SOL. Keep it on."))
    if f.get("running") and f.get("n_pass") and not f.get("open") and f.get("last_skip"):
        out.append(("vega", f"{f['n_pass']} pass the filters but nothing is open. Last skip: {f['last_skip']}"))
    lim, pnl = f.get("day_limit") or 0, f.get("day_pnl") or 0
    if lim and pnl < 0 and -pnl >= 0.5 * lim:
        out.append(("mira", f"Day PnL {pnl:+.3f} SOL, over half of the {lim:.2f} SOL limit."))
    return out[:3]
