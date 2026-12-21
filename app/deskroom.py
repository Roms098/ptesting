"""Role-based desk conversation (PAPER desk). Pure functions: real data in, short lines out.

Each persona only speaks about its own job and only from fields the desk actually has:
  Bolt   Sniper    fresh launches            Flux   Volume    whale buys, volume spikes, liquidity inflow
  Mira   Risk      red flags, exits, losses  Vega   Analyst   entries, scan results, PnL
  Echo   Research  socials                   Atlas  Networks  feed health, silent scan nodes
  Ori    Strategy  which node/preset works  Iris   Charts    price and 5m move
Missing data is never filled in: an unknown metric is reported as unchecked or left out.
"""
from __future__ import annotations

import random
import time

from . import rugrisk

from .agent import ZERO_HINT

NAME = {"flow": "Flow", "flux": "Flux", "mira": "Mira", "bolt": "Bolt", "vega": "Vega", "iris": "Iris",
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
    if t.get("dev_sold"):
        flags.append("dev sold")
        hard = True
    for k, label in (("snipers", "snipers"), ("insiders", "insiders"), ("bundlers", "bundlers")):
        v = t.get(k)
        if isinstance(v, (int, float)) and v >= 10:
            flags.append(f"{label} hold {v:.0f}%")
    h = t.get("holders")
    if isinstance(h, (int, float)) and h < 20:
        flags.append(f"only {h:.0f} holders")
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


# Wording pools. A coin always gets the same pick (seeded by mint + signal kinds), different coins get different ones.
_OPEN_NEW = ("${sym} just launched, {age}m old{at}.", "Fresh one: ${sym}, {age}m old{at}.",
             "New pair on my radar: ${sym}, {age}m in{at}.", "${sym} is {age}m old{at}. Anyone seeing flow?")
_FLOW_REPLY = ("Flow is real on it: {bits}.", "Not just a launch, {bits}.", "Yes, {bits}.", "I see it too, {bits}.")
_FLOW_FIRST = ("${sym}: {bits}.", "Heads up on ${sym}, {bits}.", "${sym} is moving: {bits}.")
_VERDICT_HARD = ("Careful. ${sym} has {flags}. Pass.", "Red flags on ${sym}: {flags}. Pass.", "${sym}: {flags}. Pass from me.")
_VERDICT_SOFT = ("${sym} has {flags}. Watchable, size small.", "Only issue on ${sym}: {flags}. Small size if anything.")
_VERDICT_OK = ("No red flags on ${sym} in the data we have{unk}.", "${sym} checks out, no red flags in our data{unk}.")
BOLT_FRESH_MIN = 120     # Bolt votes buy only while the coin is this young
DEV_KEYS = ("dev_history", "dev_past", "dev_pct", "dev_sell")


def _dev_vote(rr: dict) -> tuple[str, bool]:
    """Echo's dev check, from the rug filter's own dev signals only: (line, buy?)."""
    sig = [x for x in rr.get("signals") or [] if x.get("k") in DEV_KEYS]
    for st in ("bad", "warn"):
        hit = [x for x in sig if x.get("status") == st]
        if hit:
            why = hit[0].get("reason") or f"{hit[0].get('label')}: {hit[0].get('value')}"
            return f"Rug filter on the dev: {why[0].lower() + why[1:]}. Not safe, skip.", False
    hold = next((x for x in sig if x.get("k") == "dev_pct"), None)
    if not hold or hold.get("status") == "unknown":
        return "Rug filter has no dev holding yet (unchecked). I can't vouch for the dev, skip.", False
    return f"Rug filter on the dev: holds {hold.get('value')}, no dev sell seen. Dev looks safe, buy.", True


def _volume_bit(v5, v1) -> str | None:
    """5m volume, plus its pace vs the hour only when the numbers agree (1h includes the 5m, so at most 12x)."""
    if not v5:
        return None
    if v1 and v1 >= v5:
        return f"5m volume {usd(v5)}, {v5 / (v1 / 12.0):.1f}x the hourly pace"
    return f"5m volume {usd(v5)}"       # 1h figure from another feed, or missing: no ratio


def debate_kinds(t: dict, now: float | None = None) -> list[str]:
    """Signal kinds a coin has data for (used when the owner asks "should we buy $X?")."""
    now = time.time() if now is None else now
    k = []
    age = _age_min(t, now)
    if age is not None:
        k.append("new")
    if t.get("whale_sol"):
        k.append("whale")
    if t.get("vol_m5"):
        k.append("volume")
    if len(t.get("liq_hist") or []) >= 2:
        k.append("liquidity")
    if t.get("smart_n") or t.get("smart"):
        k.append("smart")
    if t.get("twitter") or t.get("website") or t.get("telegram"):
        k.append("social")
    return k


def flow_read(fp: dict | None, sym: str, now: float | None = None, cfg: dict | None = None) -> tuple[str, bool]:
    """Flow (orderflow expert) reads the footprint of real swaps: (line, buy vote). No / stale tape = no vote for buy."""
    from . import orderflow as of
    c = {**of.OF_DEFAULTS, **(cfg or {})}
    if not fp or of.is_stale(fp, now):
        return f"No fresh swaps on ${sym}, I can't read the tape right now. Skip until it trades.", False
    call = of.now_call(fp, c) or {"action": "wait", "why": "no call"}
    st = of.stats(fp)
    nums = (f"cum delta {'+' if (st['cum_delta'] or 0) > 0 else ''}{of._compact(st['cum_delta'] or 0)}, "
            f"{st['buy_imb']} buy vs {st['sell_imb']} sell imbalances")
    if call["action"] == "buy":
        return f"Tape on ${sym}: BUY. {call['why'][0].upper() + call['why'][1:]}; {nums}. Buy.", True
    if call["action"] == "sell":
        return f"Tape on ${sym}: SELL. {call['why'][0].upper() + call['why'][1:]}; {nums}. Skip.", False
    return f"Tape on ${sym}: WAIT. {call['why'][0].upper() + call['why'][1:]}; {nums}. Skip for now.", False


def signal_thread(t: dict, kinds: list[str], now: float | None = None, flow: tuple[str, bool] | None = None) -> list[tuple[str, str]]:
    """Desk debate on one coin, from real data only. Each speaker gives facts and votes buy or skip:
    Bolt (age), Flux (money flow), Vega (smart wallets), Echo (the dev), Mira (safety; a hard red flag is a veto).
    Ori counts the votes: safe to buy or not. Chat only: the Agent still trades on its own filters."""
    now = time.time() if now is None else now
    rng = random.Random(f"{t.get('mint')}:{'+'.join(sorted(kinds))}")
    sym = t.get("symbol") or "?"
    mc = usd(t.get("mc_usd"))
    out: list[tuple[str, str]] = []
    votes: list[bool] = []
    age = _age_min(t, now)
    if "new" in kinds and age is not None:
        fresh = age <= BOLT_FRESH_MIN
        open_ = rng.choice(_OPEN_NEW).format(sym=sym, age=f"{age:.0f}", at=f" at {mc}" if mc else "")
        out.append(("bolt", open_ + (" Early enough, buy." if fresh else " The early move is gone, skip.")))
        votes.append(fresh)
    bits = []
    if "whale" in kinds and t.get("whale_sol"):
        n = t.get("whale_n") or 1
        bits.append(f"whale buy {t['whale_sol']:.1f} SOL" + (f" ({n}x)" if n > 1 else ""))
    if "volume" in kinds:
        vb = _volume_bit(t.get("vol_m5"), t.get("vol_h1"))
        if vb:
            bits.append(vb)
    hist = t.get("liq_hist") or []
    if "liquidity" in kinds and len(hist) >= 2 and hist[0][1] > 0:
        bits.append(f"liquidity +{(hist[-1][1] / hist[0][1] - 1) * 100:.0f}% to {usd(hist[-1][1])}")
    if bits:
        line = rng.choice(_FLOW_REPLY if out else _FLOW_FIRST).format(sym=sym, bits=", ".join(bits))
        out.append(("flux", line + " Money is coming in, buy."))
        votes.append(True)
    if "smart" in kinds:
        n = t.get("smart_n") or t.get("smart")
        txt = f"{n} tracked smart wallet(s) bought ${sym}." if isinstance(n, int) else f"Smart wallets bought ${sym}."
        out.append(("vega", txt + " I follow them, buy."))
        votes.append(True)
    if flow is not None:                 # owner-asked debate: Flow reads the real footprint and votes too
        out.append(("flow", flow[0]))
        votes.append(bool(flow[1]))
    rr = rugrisk.assess(t, now)
    dev_line, dev_ok = _dev_vote(rr)
    out.append(("echo", dev_line))
    votes.append(dev_ok)
    level, score = rr.get("level"), rr.get("score")
    why = [r for r in rr.get("reasons") or [] if "dev/creator" not in r.lower() and "dev wallet" not in r.lower() and "dev made" not in r.lower() and not r.startswith(("Not checked", "No red flags", "Socials look"))][:2]
    unk = rr.get("not_checked") or []
    if level == "rug":
        verdict = (f"Rug filter says RUG on ${sym} (score {score}): " + ("; ".join(why) if why else "see Echo's dev check")
                   + ". Not safe. Pass.")
    elif level == "risky":
        verdict = f"Rug filter says risky on ${sym} (score {score}): " + ("; ".join(why) or "several small flags") + ". Skip."
    else:
        verdict = (f"Rug filter: no red flags on ${sym} (score {score})" + (f", unchecked: {', '.join(unk[:2])}" if unk else "")
                   + ". Buy.")
    out.append(("mira", verdict))
    hard = level == "rug"
    votes.append(level == "ok")
    b, s_ = sum(votes), len(votes) - sum(votes)
    if hard:
        tally = f"Mira's veto on ${sym}: rug filter says not safe to buy. SKIP."
    elif level != "ok":
        tally = f"Vote {b}-{s_}, but the rug filter says risky: ${sym} is not safe enough. SKIP."
    elif b > s_:
        tally = f"Vote {b}-{s_}: ${sym} looks safe to buy on the rug filter data. BUY (paper, small size)."
    else:
        tally = f"Vote {b}-{s_}: not convinced on ${sym}. SKIP."
    out.append(("ori", tally))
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
