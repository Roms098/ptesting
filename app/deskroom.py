"""Role-based desk conversation (PAPER desk). Pure functions: real data in, short lines out.

Each persona only speaks about its own job and only from fields the desk actually has:
  Bolt   Sniper    fresh launches            Flux   Volume    whale buys, volume spikes, liquidity inflow
  Mira   Risk      red flags, exits, losses  Vega   Analyst   entries, scan results, PnL
  Echo   Research  the dev and the links     Atlas  Networks  feed health, silent scan nodes
  Ori    Strategy  which node/preset works  Iris   Charts    price direction (5m, 1h)
  Flow   Orderflow real buys against sells (footprint)
Missing data is never filled in: an unknown metric is reported as unchecked or left out.
"""
from __future__ import annotations

import random
import time

from . import chartread
from . import rugrisk
from . import socials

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
    sell = next((x.get("status") for x in sig if x.get("k") == "dev_sell"), "unknown")
    seen = "no dev sell seen" if sell == "ok" else "dev selling not checked yet"
    return f"Rug filter on the dev: holds {hold.get('value')}, {seen}. Dev looks fine, buy.", True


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


BUY_TAIL = "BUY (paper, small size)."
BUY_HALF = "BUY (paper, half size)."          # a yellow (risky) coin with a strong vote and a good narrative


def says_buy(lines: list[tuple[str, str]]) -> bool:
    """True when a desk debate ended in BUY (Ori counts the votes last)."""
    return bool(lines) and lines[-1][0] == "ori" and lines[-1][1].endswith((BUY_TAIL, BUY_HALF))


def says_half(lines: list[tuple[str, str]]) -> bool:
    return says_buy(lines) and lines[-1][1].endswith(BUY_HALF)


NARRATIVE_GOOD = 3


def narrative(t: dict, trending: bool = False, now: float | None = None) -> tuple[int, str]:
    """(score 0-4, words): X profile, website, Telegram, trending. Nobody reads the story itself. Links reused from another
    coin, or changed after launch, are a copycat sign: at most 1."""
    s = socials.summary(t, now)
    p = s["parsed"]
    have = [w for w, ok in (("X profile", (p["x"] or {}).get("kind") == "profile"), ("website", p["web"] and s["web_ok"] is not False),
                            ("Telegram", p["tg"]), ("trending", trending)) if ok]
    if s["recycled"] or s["changed"]:
        return min(1, len(have)), "links reused or changed"
    return len(have), ", ".join(have) or "nothing found"


def fake_size(t: dict) -> str | None:
    """A coin that looks bigger than it is, by its holder count (rules from GMGN's token-buy skill, MIT). None = fine, or holders unknown."""
    h, mc, liq, vol = t.get("holders"), t.get("mc_usd") or 0, t.get("liq_usd") or 0, t.get("vol_h24") or 0
    if not h:
        return None
    if h < 100 and mc >= 1_000_000:
        return f"{usd(mc)} market cap but only {h:.0f} holders, looks like an empty shell"
    if h < 150 and liq and vol > 15 * liq:
        return f"24h volume is {vol / liq:.0f}x the liquidity with only {h:.0f} holders, looks like fake volume"
    return None


FAST_PCT = 100           # up more than this in 5 minutes = too late to chase
CROWD_PCT = 30           # snipers / insiders / bundlers holding this much = Mira says risky
SNIPERS_PCT = 20         # Bolt: too many wallets got in before us
WHALE_FRESH_S = 1800     # an older whale buy is history, not flow
SMART_FRESH_S = 7200     # an older smart-wallet buy is not worth following


def _pct_of(t: dict, k: str) -> float | None:
    v = t.get(k)
    if v is None and k == "snipers":
        v = (t.get("snipers_est") or {}).get("snipers")
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def _bolt_vote(t: dict, age: float) -> tuple[str, bool]:
    """Sniper: is it still early? Age, how far it already ran, how many snipers are in."""
    up, sn = t.get("chg_m5"), _pct_of(t, "snipers")
    if age > BOLT_FRESH_MIN:
        return "The early move is gone, skip.", False
    if up is not None and up > FAST_PCT:
        return f"Already up {up:.0f}% in 5 min, too late to snipe. Skip.", False
    if sn is not None and sn > SNIPERS_PCT:
        return f"Snipers already hold {sn:.0f}%, they sell on us. Skip.", False
    return "Early enough, buy.", True


def _flux_vote(t: dict, kinds: list[str], now: float) -> tuple[list[str], str, bool] | None:
    """Volume: is money really coming in? Whale buys, volume pace, liquidity change, buys against sells."""
    bits, good, bad = [], False, None
    if "whale" in kinds and t.get("whale_sol"):
        n, ts = t.get("whale_n") or 1, t.get("whale_last_ts")
        old = bool(ts and now - ts > WHALE_FRESH_S)
        bits.append(f"whale buy {t['whale_sol']:.1f} SOL" + (f" ({n}x)" if n > 1 else "") + (f" but {(now - ts) / 60:.0f}m ago" if old else ""))
        good = not old
    v5, v1 = t.get("vol_m5"), t.get("vol_h1")
    if "volume" in kinds:
        vb = _volume_bit(v5, v1)
        if vb:
            bits.append(vb)
            good = good or not (v1 and v1 >= v5) or v5 / (v1 / 12.0) >= 1
    hist = t.get("liq_hist") or []
    if "liquidity" in kinds and len(hist) >= 2 and hist[0][1] > 0:
        ch = (hist[-1][1] / hist[0][1] - 1) * 100
        bits.append(f"liquidity {ch:+.0f}% to {usd(hist[-1][1])}")
        good = good or ch >= 10
        if ch <= -10:
            bad = "Money is leaving the pool, skip."
    if not bits:
        return None
    b, s = t.get("buys_m5"), t.get("sells_m5")
    if bad is None and b is not None and s is not None and s > b:
        bad = f"But more sells than buys ({s:.0f} to {b:.0f} in 5m), skip."
    if bad is None and not good:
        bad = "Nothing fresh coming in, skip."
    return bits, bad or "Money is coming in, buy.", bad is None


def _iris_vote(t: dict, chart: dict | None = None) -> tuple[str, bool] | None:
    """Charts: the candle pattern when there is one, and which way the price goes now. None when the 5m move is unknown."""
    m5, h1 = t.get("chg_m5"), t.get("chg_h1")
    if m5 is None:
        return None
    line = f"Price {m5:+.0f}% in 5m" + (f", {h1:+.0f}% in 1h" if h1 is not None else "") + ". "
    if chart:
        line = f"Chart: {chart['pattern']} ({chart['score']}/100). " + line
    if m5 > FAST_PCT:
        return line + "Straight up, that is chasing. Skip.", False
    if chart and chart["pattern"] in chartread.BAD:
        return line + "Weak chart, skip.", False
    if chart and chart["pattern"] in chartread.GOOD and m5 > -5:
        return line + "Healthy chart, buy.", True
    if m5 <= 0:
        return line + ("It is falling, skip." if m5 < 0 else "Flat, skip."), False
    return line + "Going up, buy.", True


def signal_thread(t: dict, kinds: list[str], now: float | None = None, flow: tuple[str, bool] | None = None,
                  trending: bool = False, chart: dict | None = None, copy: dict | None = None) -> list[tuple[str, str]]:
    """Desk debate on one coin, from real data only. Each speaker votes buy or skip on its own job and can say no:
    Bolt (still early?), Flux (money coming in?), Iris (price direction), Vega (smart wallets), Flow (orderflow, when it could be read),
    Echo (the dev, socials), Mira (safety; unchecked is never a yes). Ori decides: BUY needs Mira's yes, a majority, and at
    least one yes about the market (Flux, Iris, Flow); Flow saying SELL stops it. A yellow (risky, never red) coin can get a BUY at
    half size when two thirds vote buy, the dev is fine and the narrative is good. chart = chartread.read, copy = copycat.check
    (None = not read, and Echo says so): a copy of a bigger coin is never bought. A BUY never buys by itself: with chat_watch on, the
    Agent starts a 🔔 BUY NOW watch (AgentEngine.chat_vote) and buys only when orderflow and the rug checks agree."""
    now = time.time() if now is None else now
    rng = random.Random(f"{t.get('mint')}:{'+'.join(sorted(kinds))}")
    sym = t.get("symbol") or "?"
    mc = usd(t.get("mc_usd"))
    out: list[tuple[str, str]] = []
    votes: dict[str, bool] = {}

    def say(who, line, vote):
        out.append((who, line))
        votes[who] = vote
    age = _age_min(t, now)
    if "new" in kinds and age is not None:
        open_ = rng.choice(_OPEN_NEW).format(sym=sym, age=f"{age:.0f}", at=f" at {mc}" if mc else "")
        line, ok = _bolt_vote(t, age)
        say("bolt", f"{open_} {line}", ok)
    fx = _flux_vote(t, kinds, now)
    if fx:
        pool = (_FLOW_REPLY if out else _FLOW_FIRST) if fx[2] else ("${sym}: {bits}.",)
        say("flux", rng.choice(pool).format(sym=sym, bits=", ".join(fx[0])) + " " + fx[1], fx[2])
    ch = _iris_vote(t, chart)
    if ch:
        say("iris", *ch)
    if "smart" in kinds:
        n, ts = t.get("smart_n") or t.get("smart"), t.get("smart_last_ts")
        txt = f"{n} tracked smart wallet(s) bought ${sym}" if isinstance(n, int) and not isinstance(n, bool) else f"Smart wallets bought ${sym}"
        if ts and now - ts > SMART_FRESH_S:
            say("vega", f"{txt}, but {(now - ts) / 3600:.0f}h ago. Too old to follow, skip.", False)
        else:
            say("vega", f"{txt}. I follow them, buy.", True)
    if flow is not None:                 # Flow read the real footprint and votes too
        say("flow", flow[0], bool(flow[1]))
    rr = rugrisk.assess(t, now)
    dev_line, dev_ok = _dev_vote(rr)
    story, words = narrative(t, trending, now)
    is_copy = bool(copy and copy["state"] == "copy")
    if is_copy:
        big = copy["of"]
        say("echo", f"${sym} looks like a copy: another coin with the same name is much bigger ({usd(big['mc']) or '?'} MC, {usd(big['liq']) or '?'} liquidity, "
                    f"{big['mint'][:4]}…{big['mint'][-4:]}). Skip.", False)
    else:
        same = (" Copy check: not answered." if copy is None else f" Its ticker is also used by a bigger coin ({copy['of']['name']})." if copy["state"] == "ticker"
                else f" {copy['n']} smaller or equal same-name coin(s)." if copy["n"] else " No copies found.")
        say("echo", f"{dev_line} Narrative {story}/4: {words}.{same}", dev_ok)
    level, score = rr.get("level"), rr.get("score")
    why = [r for r in rr.get("reasons") or [] if "dev/creator" not in r.lower() and "dev wallet" not in r.lower() and "dev made" not in r.lower() and not r.startswith(("Not checked", "No red flags", "Socials look"))][:2]
    unk = rr.get("not_checked") or []
    crowd = [f"{k} hold {_pct_of(t, k):.0f}%" for k in ("snipers", "insiders", "bundlers") if (_pct_of(t, k) or 0) >= CROWD_PCT]
    if level == "ok" and crowd:
        level, why = "risky", crowd
    fake = fake_size(t)
    if level == "ok" and fake:
        level, why, crowd = "risky", [fake], [fake]
    blind = [u for u in unk if u in ("RugCheck / authorities", "holders", "all")]
    if t.get("top10") is None and "holders" not in blind:
        blind.append("top 10 holders")
    if level == "rug":
        verdict = (f"Rug filter says RUG on ${sym} (score {score}): " + ("; ".join(why) if why else "see Echo's dev check")
                   + ". Not safe. Pass.")
    elif level == "risky":
        verdict = f"{'Risky' if crowd else 'Rug filter says risky'} on ${sym} (score {score}): " + ("; ".join(why) or "several small flags") + ". Skip."
    elif blind:
        verdict = f"No red flags on ${sym} so far, but unchecked: {', '.join(blind)}. I don't call that safe. Skip for now."
    else:
        verdict = (f"Rug filter: no red flags on ${sym} (score {score})" + (f", unchecked: {', '.join(unk[:2])}" if unk else "")
                   + ". Buy.")
    say("mira", verdict, level == "ok" and not blind)
    b, s_ = sum(votes.values()), len(votes) - sum(votes.values())
    market = [votes[k] for k in ("flux", "iris", "flow") if k in votes]
    half = (level == "risky" and not blind and dev_ok and story >= NARRATIVE_GOOD and b * 3 >= len(votes) * 2 and any(market)
            and not (flow is not None and ": SELL." in flow[0]))
    if level == "rug":
        tally = f"Mira's veto on ${sym}: rug filter says not safe to buy. SKIP."
    elif is_copy:
        tally = f"Vote {b}-{s_}, but ${sym} looks like a copy of a bigger coin. SKIP."
    elif half:
        tally = f"Vote {b}-{s_}: ${sym} is risky (yellow), but the vote is strong and the narrative is good. Enter only on BUY NOW. {BUY_HALF}"
    elif level != "ok":
        tally = f"Vote {b}-{s_}, but the safety check says risky: ${sym} is not safe enough. SKIP."
    elif blind:
        tally = f"Vote {b}-{s_}, but the safety check on ${sym} is not complete yet. SKIP."
    elif flow is not None and ": SELL." in flow[0]:
        tally = f"Vote {b}-{s_}, but order flow says SELL on ${sym}. SKIP."
    elif market and not any(market):
        tally = f"Vote {b}-{s_}: ${sym} may be safe, but no money is coming in. SKIP."
    elif b > s_:
        tape = "Order flow says BUY too." if flow is not None and flow[1] else "Order flow says wait: enter only on BUY NOW." if flow is not None else "Order flow not read yet: enter only on BUY NOW."
        tally = f"Vote {b}-{s_}: ${sym} passed the safety check. {tape} {BUY_TAIL}"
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
            tp = f"+{cfg['tp_ladder'][0][0]:g}%" if cfg.get("tp_ladder") and not cfg.get("guide_on") else f"+{cfg.get('tp1', 0):g}%"
            tail = f", out by {cfg['max_hold_min']:g}m" if cfg.get("max_hold_min") else ""
            out.append(("mira", f"Vega, exits set: stop -{cfg.get('sl', 0):g}%, TP1 {tp}{tail}."))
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


# ------------------------------------------------------------ votes on a held coin
STALE_HIGH_MIN = 20      # Bolt: no new high for this long and little profit = the move is over
SOFT = ("echo", "mira")  # they count for EXIT only when they see a danger: "nothing wrong" is no reason to stay


def hold_thread(t: dict, pos: dict, now: float | None = None, flow: tuple[str, bool] | None = None, trending: bool = False,
                smart_sells: int = 0, add_block: str | None = None, exits: int = 0, chart: dict | None = None, group: int = 0) -> tuple[list[tuple[str, str]], str]:
    """The desk votes on a coin the Agent holds: (lines, "hold" | "more" | "exit"). pos: net (%), opened_at, high_ts.
    EXIT = more than half of the market bots (Bolt, Flux, Iris, Vega, Flow, plus Echo / Mira when they see a danger), at least 2,
    and Flow does not say BUY. It counts on the second vote in a row (exits = EXIT votes so far). BUY MORE = more than half of all
    votes, Flow says BUY, Mira says safe, in profit, and nothing blocks it (add_block). Missing data = that bot stays silent."""
    now = time.time() if now is None else now
    sym, net = t.get("symbol") or "?", float(pos.get("net") or 0)
    out: list[tuple[str, str]] = []
    votes: dict[str, str] = {}

    def say(who, line, vote):
        word = vote.capitalize() if vote != "more" else "OK to add" if who in SOFT else "Buy more"
        out.append((who, f"{line} {word}."))
        votes[who] = vote
    high = (now - (pos.get("high_ts") or pos.get("opened_at") or now)) / 60
    if high >= STALE_HIGH_MIN and net < 10:
        say("bolt", f"${sym}: no new high for {high:.0f}m, the move looks finished.", "exit")
    elif pos.get("high_ts") and high <= 5 and net > 0:
        say("bolt", f"${sym} made a new high {high:.0f}m ago, still moving.", "more")
    else:
        say("bolt", f"${sym}: last high {high:.0f}m ago, giving it time.", "hold")
    b, s = t.get("buys_m5"), t.get("sells_m5")
    hist = [x for x in t.get("liq_hist") or [] if now - x[0] <= 900]
    ch = (hist[-1][1] / hist[0][1] - 1) * 100 if len(hist) >= 2 and hist[0][1] > 0 else None
    if ch is not None and ch <= -15:
        say("flux", f"Liquidity {ch:+.0f}%, money is leaving the pool.", "exit")
    elif b is not None and s is not None and b + s >= 8:
        nums = f"{b:.0f} buys, {s:.0f} sells in 5m."
        say("flux", nums + (" Money is going out." if s > 1.3 * b else " Money still comes in." if b > 1.3 * s else " About even."),
            "exit" if s > 1.3 * b else "more" if b > 1.3 * s else "hold")
    m5, h1 = t.get("chg_m5"), t.get("chg_h1")
    if m5 is not None:
        line = f"Price {m5:+.0f}% in 5m" + (f", {h1:+.0f}% in 1h" if h1 is not None else "") + "."
        pat = (chart or {}).get("pattern")
        if pat:
            line = f"Chart: {pat} ({chart['score']}/100). {line}"
        say("iris", line, "exit" if m5 <= -10 or (pat in chartread.SELL and m5 <= 0) else "hold" if pat in chartread.BAD else "more" if 0 < m5 <= FAST_PCT and (h1 is None or h1 > 0) else "hold")
    ts = t.get("smart_last_ts")
    if smart_sells:
        say("vega", f"{smart_sells} tracked smart wallet sell(s) since we bought.", "exit")
    elif t.get("smart") and ts and now - ts <= SMART_FRESH_S:
        fresh = ts > (pos.get("opened_at") or now)
        say("vega", "Smart wallets bought after us." if fresh else "Smart wallets bought before us, no sell seen.", "more" if fresh else "hold")
    if flow is not None:
        sell = ": SELL." in flow[0]
        text = flow[0].removesuffix(" Buy.").removesuffix(" Skip.").removesuffix(" Skip for now.").removesuffix(" Skip until it trades.")
        say("flow", text, "more" if flow[1] else "exit" if sell else "hold")
    rr = rugrisk.assess(t, now)
    dev = next((x for x in rr.get("signals") or [] if x.get("k") == "dev_sell" and x.get("status") == "bad"), None)
    story, words = narrative(t, trending, now)
    if dev:
        say("echo", "The dev is selling.", "exit")
    else:
        say("echo", f"No dev sell seen. Narrative {story}/4: {words}.", "more" if story >= NARRATIVE_GOOD else "hold")
    level = rr.get("level")
    blind = t.get("top10") is None or any(u in ("RugCheck / authorities", "holders", "all") for u in rr.get("not_checked") or [])
    if level == "rug":
        say("mira", f"Rug signs (score {rr.get('score')}).", "exit")
    elif level == "risky" or blind:
        say("mira", "Safety checks are not complete." if blind else f"Risky (score {rr.get('score')}), nothing to add.", "hold")
    else:
        say("mira", f"No rug sign (score {rr.get('score')}).", "more")
    n = {v: sum(x == v for x in votes.values()) for v in ("hold", "more", "exit")}
    voters = [w for w in votes if w not in SOFT or votes[w] == "exit"]
    count = f"Exit {n['exit']}, hold {n['hold']}, buy more {n['more']} on ${sym} ({net:+.0f}%)."
    if n["exit"] >= 2 and n["exit"] * 2 > len(voters):
        if votes.get("flow") == "more":
            result, end = "hold", "Order flow still says BUY, so no exit yet. HOLD."
        elif group and not exits:
            result, end = "exit", f"{group} tracked wallets sold it together, so one vote is enough. Your Agent sells. EXIT."
        elif exits:
            result, end = "exit", "Second time in a row, your Agent sells. EXIT."
        else:
            result, end = "exit", "I ask again in about a minute before selling. EXIT (1 of 2)."
    elif n["more"] * 2 > len(votes) and votes.get("flow") == "more" and votes["mira"] == "more" and net > 0:
        result, end = ("hold", f"I would buy more, but {add_block}. HOLD.") if add_block else ("more", "Your Agent buys once more. BUY MORE.")
    else:
        result, end = "hold", "HOLD."
    out.append(("ori", f"{count} {end}"))
    return out, result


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
