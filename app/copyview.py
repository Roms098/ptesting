"""🪞 Copy Lab card (PAPER, display only): the copied Lab bots, what they hold now, and the coins they might buy next.

A Lab bot buys a coin on the next look once it passes ALL of the bot's rules, so "might buy next" = passes them all, or
misses exactly one rule by a little. labsim.entry_check stays the only judge: a missed rule is put right on a copy of the
coin's data and the same check is asked again, so a second missed rule drops the coin. Never trades, never bans a coin."""
from __future__ import annotations

import math

from . import labarena, labsim, rugrisk

GAP_MAX = 0.5        # a number further than this from the bot's limit is not "nearly"
SIGNAL_GAP = 0.25    # sort place of a coin that waits for a signal (an alert, BUY NOW), between near and far numbers
NEXT_MAX = 20        # the picture draws all of these, the list under it shows the first 8


TREND_KEEP_S = 150   # how far back "getting closer" looks
TREND_MIN_S = 20     # and the least time between the two looks it compares
TREND_STEP = 0.02    # a smaller change of the gap is noise


class Track:
    """Is a coin getting closer to a bot's rules? Remembers the gap of each bot + coin for TREND_KEEP_S."""

    def __init__(self):
        self.seen: dict[tuple, list] = {}

    def move(self, bot: str, mint: str, gap: float, now: float) -> str:
        """"closer", "away", or "" (no real change, or not watched long enough)."""
        h = self.seen.setdefault((bot, mint), [])
        h[:] = [x for x in h if now - x[0] <= TREND_KEEP_S]
        old = next((g for ts, g in h if now - ts >= TREND_MIN_S), None)
        if not h or now - h[-1][0] >= 5:
            h.append((now, gap))
        return "" if old is None or abs(old - gap) < TREND_STEP else "closer" if gap < old else "away"

    def sweep(self, now: float) -> None:
        for k in [k for k, h in list(self.seen.items()) if not h or now - h[-1][0] > TREND_KEEP_S]:
            self.seen.pop(k, None)


def _usd(v: float) -> str:
    return f"${v / 1e6:.1f}M" if v >= 1e6 else f"${v / 1e3:.1f}K" if v >= 1e3 else f"${v:.0f}"


def _low(name: str, now, need, patch: dict, show=lambda v: f"{v:.0f}"):
    """A number under its minimum: (patch, text, gap), or None when it is unknown."""
    if now is None or not need:
        return None
    return patch, f"{name} {show(now)}, needs {show(need)}", (need - now) / abs(need)


def _two(a, b):
    """A rule that checks two numbers at once: fine when only one of them is short."""
    short = [x for x in (a, b) if x and x[2] > 0]
    return short[0] if len(short) == 1 else None


def _fix(trader: str, p: dict, c: dict, why: str):
    """(patch that makes this one rule pass, plain text, gap) or None when it can't come right soon."""
    pct = lambda v: f"{v:.0f}%"  # noqa: E731
    share = lambda v: f"{v * 100:.0f}%"  # noqa: E731
    br = _low("buyers", c.get("buy_ratio"), p.get("buy_ratio_min"), {"buy_ratio": p.get("buy_ratio_min")}, share)
    if why == "age":
        key = labsim.age_key(trader, c)
        lo = labsim.OF_BANDS[trader][0] if trader in labsim.OF_BANDS else p["age_min_m"]
        age = c[key] / 60 if c.get(key) is not None else None
        return _low("age", age, lo, {key: lo * 60 + 1}, lambda v: f"{v / 60:.0f} h" if lo >= 180 else f"{v * 60:.0f} sec" if lo < 2 else f"{math.floor(v)} min") if age is not None and age < lo else None
    if why == "pool age":
        age, lo = c["mig_age_s"] / 60, p["mig_min_m"]
        return _low("time in the pool", age, lo, {"mig_age_s": lo * 60 + 1}, lambda v: f"{math.floor(v)} min") if age < lo else None
    if why == "no dip" and c.get("chg_m5") is not None:
        return {"chg_m5": -p["drop_min"]}, f"5m move {c['chg_m5']:+.0f}%, waits for a dip to -{p['drop_min']:.0f}%", (c["chg_m5"] + p["drop_min"]) / 20
    if why == "mc":
        if c["mc"] < p["mc_min"]:
            return _low("market cap", c["mc"], p["mc_min"], {"mc": p["mc_min"]}, _usd)
        return {"mc": p["mc_max"]}, f"market cap {_usd(c['mc'])}, needs {_usd(p['mc_max'])} or less", c["mc"] / p["mc_max"] - 1
    if why == "liq":
        return _low("liquidity", c.get("liq"), p["liq_min"], {"liq": p["liq_min"]}, _usd)
    if why == "small pool" and c.get("liq") is not None:
        need = p["liq_mc_min"] * c["mc"]
        return _low("pool", c["liq"], need, {"liq": need}, lambda v: f"{math.floor(v / c['mc'] * 100 + 1e-9)}% of market cap")
    if why == "holders":
        return _low("holders", c.get("holders"), p["holders_min"], {"holders": p["holders_min"]})
    if why == "top10" and c.get("top10") is None:
        return None
    if why == "top10":
        return {"top10": p["top10_max"]}, f"top 10 hold {pct(c['top10'])}, needs {pct(p['top10_max'])} or less", c["top10"] / p["top10_max"] - 1
    if why == "buys":
        return _two(br, _low("5m trades", c.get("tx_m5") or 0, p["min_tx_m5"], {"tx_m5": p["min_tx_m5"]}))
    if why == "buy ratio":
        return br
    if why == "volume":
        return _low("5m volume", c.get("vol_m5") or 0, p["vol_m5_min"], {"vol_m5": p["vol_m5_min"]}, _usd)
    if why == "traction" and trader in labsim.STYLE_BOTS and any(c.get(k) is None for k, n in (("vol_m5", "vol_m5_min"), ("tx_m5", "min_tx_m5")) if n in p):
        return None                                 # not known is not "nearly"
    if why == "traction" and "min_tx_m5" not in p and "buys_m5_min" not in p:
        return _low("5m volume", c["vol_m5"], p["vol_m5_min"], {"vol_m5": p["vol_m5_min"]}, _usd)
    if why == "traction" and "vol_m5_min" not in p:
        return _low("5m trades", c["tx_m5"], p["min_tx_m5"], {"tx_m5": p["min_tx_m5"]})
    if why == "traction":
        k, n, need = ("tx_m5", "5m trades", p["min_tx_m5"]) if "min_tx_m5" in p else ("buys_m5", "5m buys", p["buys_m5_min"])
        return _two(_low("5m volume", c.get("vol_m5") or 0, p["vol_m5_min"], {"vol_m5": p["vol_m5_min"]}, _usd),
                    _low(n, c.get(k) or 0, need, {k: need}))
    if why == "1h traction":
        return _two(_low("1h volume", c["vol_h1"], p["vol_h1_min"], {"vol_h1": p["vol_h1_min"]}, _usd),
                    _low("1h trades", c["tx_h1"], p["tx_h1_min"], {"tx_h1": p["tx_h1_min"]}))
    if why in ("falling", "no momentum", "1h falling"):
        k = "chg_h1" if why == "1h falling" else "chg_m5"
        if c.get(k) is None:
            return None
        return {k: p[k + "_min"]}, f"{'1h' if k == 'chg_h1' else '5m'} move {c[k]:+.0f}%, needs {p[k + '_min']:+.0f}%", (p[k + "_min"] - c[k]) / 20
    if why == "pumped too hard":
        return {"chg_m5": p["chg_m5_max"]}, f"5m move {c['chg_m5']:+.0f}%, needs {p['chg_m5_max']:+.0f}% or less", (c["chg_m5"] - p["chg_m5_max"]) / 100
    if why == "buy share too one-sided":
        return {"buy_ratio": p["buy_ratio_max"]}, f"buyers {share(c['buy_ratio'])}, needs {share(p['buy_ratio_max'])} or less", c["buy_ratio"] - p["buy_ratio_max"]
    if why == "few FOMO buyers":
        n, need = labsim.fomo_buyers(c, p["window_m"]), int(p["buyers_min"])
        return ({"fomo_buys": [{"who": str(i), "age_s": 0.0} for i in range(need)]}, f"{n} FOMO trader{'' if n == 1 else 's'} bought, needs {need}",
                SIGNAL_GAP) if n else None
    if why == "few bots close":
        n, need = labsim.near_bots(c, p["gap_max"]), int(p["bots_min"])
        return ({"near": [{"gap": 0.0, "move": ""}] * need}, f"{n} Lab bot{' is' if n == 1 else 's are'} about to buy, needs {need}", SIGNAL_GAP) if n else None
    if why == "no volume jump":
        now, need = labsim.vol_surge(c), p["vol_surge_min"]
        if now is None:
            return None
        blocks = min(12.0, c["age_s"] / 300) - 1
        return {"vol_m5": 1.001 * need * c["vol_h1"] / (blocks + need)}, f"5m volume {now:.1f} times its usual, needs {need:.1f}", (need - now) / need
    if why == "turning down" and c.get("ret60") is None:
        return None
    if why == "turning down":
        return {"ret60": 0.0}, "price dipped in the last minute", SIGNAL_GAP
    if why == "not rising" and trader == "dip" and c.get("ret60") is None:
        return None
    if why == "not rising" and trader == "dip":
        return {"ret60": max(0.01, p["rise_min_pct"])}, "waiting for the price to turn up", SIGNAL_GAP
    if why == "not rising":
        return {"ret60": p["rise_min_pct"]}, f"price must rise {p['rise_min_pct']:.0f}% in a minute", SIGNAL_GAP
    if why.startswith(("no BUY NOW", "stale BUY NOW")):
        return {"of": "buy", "of_age_s": 0.0}, "waiting for BUY NOW", SIGNAL_GAP
    if why == "no fresh copy buy":
        n = int(p["copy_min_wallets"])
        return {"smart_buys": [{"wallet": str(i), "age_s": 0.0} for i in range(n)]}, "waiting for a smart wallet to buy", SIGNAL_GAP
    kind = {"no fresh alert": "alert", "no early alert": "early", "stale early alert": "early", "no heaters signal": "heaters",
            "stale heaters alert": "heaters"}.get(why)
    if kind:
        return {"alert_kinds": [kind], "alert_ages": {kind: 0.0}, "alert_age_s": 0.0, "alert_mult": 1.0}, \
            "waiting for a new " + ("alert" if kind == "alert" else kind + " alert"), SIGNAL_GAP
    return None                                     # rug, dev, chasing, unknown data: not a coin to wait for


def _more(mint: str, tokens: dict) -> dict:
    """What the picture and the list show of a coin besides the bots' view of it."""
    t = tokens.get(mint) or {}
    return {"image": t.get("image"), "dex": t.get("dex"), "liq": t.get("liq_usd"), "mc": t.get("mc_usd"), "rug": _rug(t)}


def _rug(t: dict | None) -> dict | None:
    """The desk's own rug badge for the coin. partial = some of its checks have no answer yet, so "ok" is not a clean pass."""
    if not t or not t.get("mint"):
        return None
    a = rugrisk.assess_tok(t)
    return {"level": a["level"], "score": a["score"], "partial": bool(a.get("partial")), "why": (a.get("reasons") or [""])[0]}


def nearly(trader: str, p: dict, c: dict) -> tuple[str, float] | None:
    """("", 0) = passes every rule now, (what is missing, gap) = one rule short, None = not close."""
    c = {"ret60": None, **c}
    ok, why = labsim.entry_check(trader, p, c)
    if ok:
        return "", 0.0
    fix = _fix(trader, p, c, why)
    if fix is None or fix[2] > GAP_MAX or not labsim.entry_check(trader, p, {**c, **fix[0]})[0]:
        return None
    return fix[1], max(0.0, fix[2])


def _blocked(b, trader: str, m: str, rugs, now: float) -> bool:
    """The bot holds it, lost on it, just sold it, or it is banned (read only: rugs.banned would add bans)."""
    if m in b.positions or now - rugs.ban.get(m, 0) < labsim.RUG_BAN_S:
        return True
    last = b.last_exit.get(m)
    if isinstance(last, tuple):                     # arena seat: (ts, reason, pnl)
        ts, wait = last[0], labarena.ARENA_REBUY_COOLDOWN_S if last[1] == "tp" and last[2] > 0 else labsim.REENTRY_COOLDOWN_S
    else:
        ts, wait = last or 0, labsim.REENTRY_COOLDOWN_S
    if trader == "of1h":
        return b.loss_n.get(m, 0) >= labsim.OF1H_MAX_LOSSES or now - ts < b.params.get("reentry_m", 10) * 60
    return m in b.losers or now - ts < wait


def _lab_bots(lab, name: str) -> list:
    """The bots whose trades are copied under this name (the same rule as Engine._copy_event)."""
    out = []
    for v in list(lab.v.values()):
        rug = v.trader == "quality" and getattr(v, "seeded", False) and v.role in ("champion", "challenger")
        if (name == "arenarug" and rug) or (v.trader == name and v.role == "champion" and not rug):
            out.append(v)
    return out


def _cap(trader: str, b) -> int:
    """How many coins this bot may hold. Bot #11 runs in the arena, which has its own limit."""
    return labsim.max_open(trader) if isinstance(b, labsim.Variant) else labsim.MAX_OPEN


def _state(lab, name: str, trader: str, b, rugs, now: float) -> tuple[bool, str]:
    """(can it buy a new coin now, why not)."""
    gone = lab is not None and rugs is lab.rugs and trader in getattr(lab, "off", ()) and name[:5] != "Bot #" and not getattr(b, "seeded", False)
    rest = lab.hold_why(b, now) if trader in labsim.DEX and hasattr(lab, "hold_why") else ""
    full, broke = len(b.positions) >= _cap(trader, b), b.balance < labsim.SIZE_SOL
    return not (gone or rest or full or broke) and getattr(b, "entries", True), \
        "removed in the Lab" if gone else "full" if full else "no play SOL left" if broke else rest


def near_map(lab, arena, cands: dict, track: Track, now: float) -> int:
    """👀 For the Next Up bot: puts near = [{bot, gap, move}] on each coin worth asking about. Only bots that can buy it now count.
    Bot #11 speaks for the arena (16 near copies), Runner for Runner 2 and 3, Dip Bounce for Quick Dip. Returns how many coins were asked about."""
    bots = [(t, t, b) for t in labsim.ORDER if t not in ("nextup", "quickdip", "ofall", "deeppool", "claudedip") and t not in labsim.FOLLOW for b in lab.variants(t, "champion")]
    seat = arena.bots.get(labarena.PINNED_SLOT) if arena is not None else None
    bots += [(f"Bot #{labarena.PINNED_SLOT}", arena.TRADER, seat)] if seat is not None else []
    bots = [x for x in bots if _state(lab, *x, lab.rugs, now)[0]]
    n = 0
    for m, c in cands.items():
        if not labsim.nextup_worth(c) or not labsim.quote_plausible(c):
            continue
        n += 1
        c["near"] = []
        for name, trader, b in bots:
            if _blocked(b, trader, m, lab.rugs, now):
                continue
            near = nearly(trader, b.params, c)
            gap = near[1] if near else 1.0                     # remembered too, so a coin that comes into reach counts as closing in
            move = track.move(name, m, gap, now)
            if near:
                c["near"].append({"bot": name, "gap": gap, "move": move})
    track.sweep(now)
    return n


def view(seats: list[int], names: list[str], arena, lab, cands: dict, tokens: dict, mine: set, now: float, label, track: Track | None = None) -> dict:
    """The card. seats = copied arena bots, names = copied Lab traders, mine = coins the owner's Agent holds as copies."""
    rows = [(f"Bot #{s}", arena.TRADER, arena.bots.get(s), arena.rugs) for s in seats] if arena is not None else []
    rows += [(label(n), "quality" if n == "arenarug" else n, b, lab.rugs) for n in names for b in _lab_bots(lab, n)] if lab is not None else []
    bots, holds, nxt = [], {}, {}
    for name, trader, b, rugs in rows:
        if b is None:
            continue
        open_ = list(b.positions.items())
        can, why_not = _state(lab, name, trader, b, rugs, now)
        bots.append({"name": name, "open": len(open_), "max": _cap(trader, b), "can_buy": can, "why": why_not})
        for m, pos in open_:
            h = holds.setdefault(m, {"mint": m, "symbol": pos.get("symbol") or "?", "bots": [], "pnl_pct": None, "since": pos.get("entry_ts"),
                                     "mine": m in mine})
            h["bots"].append(name)
            if pos.get("last_price") and pos.get("entry_mark"):
                h["pnl_pct"] = round((pos["last_price"] / pos["entry_mark"] - 1) * 100, 1)
        for m, c in list(cands.items()):
            if m in mine or not labsim.quote_plausible(c) or _blocked(b, trader, m, rugs, now):
                continue
            near = nearly(trader, b.params, c)
            if near is None:
                continue
            move = track.move(name, m, near[1], now) if track is not None else ""
            old, n = nxt.get(m), (nxt[m]["n"] if m in nxt else 0) + 1
            if old is None or near[1] < old["gap"]:
                nxt[m] = {"mint": m, "symbol": c.get("symbol") or "?", "bot": name, "why": near[0], "ready": not near[0],
                          "gap": near[1], "move": move}
            nxt[m]["n"] = n
    if track is not None:
        track.sweep(now)
    free = {b["name"]: b["can_buy"] for b in bots}
    order = sorted(nxt.values(), key=lambda x: (not free[x["bot"]], not x["ready"], x["gap"] + {"closer": -0.1, "away": 0.1}.get(x["move"], 0), x["symbol"]))
    return {"bots": bots, "holds": [{**h, **_more(h["mint"], tokens)} for h in sorted(holds.values(), key=lambda h: -(h["since"] or 0))], "next": [{**x, **_more(x["mint"], tokens)} for x in order[:NEXT_MAX]], "next_total": len(order),
            "scanned": len(cands), "lab_on": arena is not None or lab is not None}
