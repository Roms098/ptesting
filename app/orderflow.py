"""Orderflow from real swaps: footprint bars, volume profile, large trades, imbalance zones. PAPER desk only.

Input is the desk's own trade tape: real pool swaps from GeckoTerminal (/pools/{pool}/trades), parsed by
coin.parse_trades into {ts, side, usd, mc, tx}. Prices are market cap (USD), the same axis as the desk chart.

A DEX pool has no order book, so "bid x ask" here means the swap volume that SOLD into the pool (hit the bid) x the
volume that BOUGHT from it (lifted the ask) at each price level. The volume profile is traded volume, not resting
liquidity. Nothing is estimated: a bar with no swaps on the tape is returned with no_ticks=True and no levels.
"""
from __future__ import annotations

import time

import math

IMB_RATIO = 3.0        # buy >= 3x the sell one level below (diagonal) = aggressive buying, and vice versa
IMB_MIN_USD = 5.0      # a level needs at least this much USD on the aggressive side to count as an imbalance
STACK_MIN = 3          # this many imbalances in a row in one bar = a stacked imbalance zone
TARGET_ROWS = 24       # price levels across the visible range
MAX_BARS = 60
BIG_MIN_N = 8          # need this many trades before calling any trade "large"
EXH_TINY = 0.15        # exhaustion: the bar's extreme level has <= 15% of the aggressive volume of the heaviest of the
EXH_HEAVY = 0.30       #   3 traded levels next to it, and those 3 levels carry >= 30% of the bar's volume on that side
EXH_MIN_USD = 20.0     #   (and >= $20 at the heaviest one, so a couple of tiny swaps can't fake it)


def _f(v):
    try:
        return None if v is None else float(v)
    except (TypeError, ValueError):
        return None


def nice_tick(lo: float, hi: float, rows: int = TARGET_ROWS) -> float | None:
    """A round price step (1, 2, 2.5, 5 x 10^k) that splits lo..hi into about rows levels."""
    if lo is None or hi is None or hi <= 0:
        return None
    span = hi - lo
    if span <= 0:
        span = abs(hi) * 0.02 or 1.0
    raw = span / max(1, rows)
    p = 10 ** math.floor(math.log10(raw))
    for m in (1, 2, 2.5, 5, 10):
        if m * p >= raw:
            return m * p
    return 10 * p


def level_of(price: float, tick: float) -> float:
    """Price level (lower edge of its bucket), rounded to kill float noise."""
    k = math.floor(price / tick + 1e-9)
    return round(k * tick, 10)


def _clean(trades: list[dict]) -> list[dict]:
    out = []
    for t in trades or []:
        mc, usd, ts = _f(t.get("mc")), _f(t.get("usd")), _f(t.get("ts"))
        if t.get("side") in ("buy", "sell") and mc and mc > 0 and usd and usd > 0 and ts is not None:
            out.append({"ts": ts, "side": t["side"], "usd": usd, "mc": mc, "tx": t.get("tx")})
    out.sort(key=lambda x: x["ts"])
    return out


def imbalances(levels: list[dict], tick: float, ratio: float = IMB_RATIO, min_usd: float = IMB_MIN_USD) -> None:
    """Mark diagonal imbalances in place. levels: [{p, buy, sell}] any order.
    Buy imbalance at p: buy[p] >= ratio * sell[p - tick]. Sell imbalance at p: sell[p] >= ratio * buy[p + tick].
    A missing opposite level counts as 0, so a lone buy of at least min_usd is aggressive."""
    by_p = {round(lv["p"], 10): lv for lv in levels}
    for lv in levels:
        below = by_p.get(round(lv["p"] - tick, 10))
        above = by_p.get(round(lv["p"] + tick, 10))
        sb = below["sell"] if below else 0.0
        ba = above["buy"] if above else 0.0
        lv["buy_imb"] = lv["buy"] >= min_usd and lv["buy"] >= ratio * sb
        lv["sell_imb"] = lv["sell"] >= min_usd and lv["sell"] >= ratio * ba


def _stacks(levels_desc: list[dict], key: str, n: int = STACK_MIN) -> list[tuple[float, float, int]]:
    """Runs of >= n adjacent levels flagged key. levels_desc: contiguous levels high -> low. -> [(lo, hi, count)]."""
    out, run = [], []
    for lv in levels_desc + [None]:
        if lv is not None and lv.get(key):
            run.append(lv)
            continue
        if len(run) >= n:
            out.append((run[-1]["p"], run[0]["p"], len(run)))
        run = []
    return out


def exhaustion(levels_desc: list[dict], bar_buy: float, bar_sell: float) -> str | None:
    """Finished auction at a bar extreme. 'sell' = sellers exhausted at the low (heavy selling just above the low, almost
    none at the low itself, e.g. 668 / 577 / 446 then 22 x 0) -> bullish. 'buy' = buyers exhausted at the high -> bearish.
    levels_desc: footprint levels high -> low. Needs 4+ traded levels; thin bars return None."""
    traded = [lv for lv in levels_desc if lv["buy"] or lv["sell"]]
    if len(traded) < 4:
        return None

    def done(extreme, near, side, total):
        other = "buy" if side == "sell" else "sell"
        heavy = max(lv[side] for lv in near)
        pushed = sum(lv[side] for lv in near)
        # that side was the aggressor next to the extreme (not a bounce bar with one stray swap), then dried up at it
        return (heavy >= EXH_MIN_USD and extreme[side] <= EXH_TINY * heavy and pushed >= EXH_HEAVY * total
                and pushed >= sum(lv[other] for lv in near))

    sell_out = done(traded[-1], traded[-4:-1], "sell", bar_sell)
    buy_out = done(traded[0], traded[1:4], "buy", bar_buy)
    return "sell" if sell_out and not buy_out else "buy" if buy_out and not sell_out else None


def footprint(trades: list[dict], step: int, tick: float | None = None, candles: list | None = None,
              max_bars: int = MAX_BARS, ratio: float = IMB_RATIO, min_usd: float = IMB_MIN_USD,
              rows: int = TARGET_ROWS) -> dict:
    """Footprint bars from real trades.
    trades: [{ts, side, usd, mc}], step: bar seconds, candles: optional [[t,o,h,l,c,v]] (MC) to show bars with no
    swaps on the tape (marked no_ticks) and to give OHLC. Returns {tick, bars:[...]} oldest first."""
    ts_ = _clean(trades)
    bars: dict[int, dict] = {}
    for t in ts_:
        b = int(t["ts"] // step * step)
        bars.setdefault(b, {"t": b, "trades": []})["trades"].append(t)
    cmap = {}
    for c in candles or []:
        if c and len(c) >= 5:
            cmap[int(c[0])] = c
    keys = sorted(set(bars) | set(cmap))[-max_bars:]
    if not keys:
        return {"tick": tick, "step": step, "bars": []}
    if tick is None:
        prices = [t["mc"] for k in keys for t in bars.get(k, {}).get("trades", [])]
        tick = nice_tick(min(prices), max(prices), rows) if prices else None
    out = []
    for k in keys:
        rows_ = bars.get(k, {}).get("trades", [])
        c = cmap.get(k)
        bar = {"t": k, "n": len(rows_), "no_ticks": not rows_, "levels": [], "delta": 0.0, "total": 0.0,
               "buy": 0.0, "sell": 0.0, "poc": None, "buy_imb": 0, "sell_imb": 0, "stacks": [], "exhaust": None}
        if c:
            bar.update({"o": c[1], "h": c[2], "l": c[3], "c": c[4]})
        if rows_ and tick:
            agg: dict[float, dict] = {}
            for t in rows_:
                p = level_of(t["mc"], tick)
                lv = agg.setdefault(p, {"p": p, "buy": 0.0, "sell": 0.0})
                lv[t["side"]] += t["usd"]
            lo, hi = min(agg), max(agg)
            n_lv = int(round((hi - lo) / tick)) + 1
            levels = []
            for i in range(n_lv):      # contiguous high -> low, empty levels included so the column reads like a ladder
                p = round(hi - i * tick, 10)
                levels.append(agg.get(p) or {"p": p, "buy": 0.0, "sell": 0.0})
            imbalances(levels, tick, ratio, min_usd)
            for lv in levels:
                lv["buy"], lv["sell"] = round(lv["buy"], 2), round(lv["sell"], 2)
                lv["delta"] = round(lv["buy"] - lv["sell"], 2)
            buy = sum(t["usd"] for t in rows_ if t["side"] == "buy")
            sell = sum(t["usd"] for t in rows_ if t["side"] == "sell")
            poc = max(levels, key=lambda lv: (lv["buy"] + lv["sell"], lv["p"]))
            bar.update({"levels": levels, "buy": round(buy, 2), "sell": round(sell, 2), "delta": round(buy - sell, 2),
                        "total": round(buy + sell, 2), "poc": poc["p"],
                        "buy_imb": sum(1 for lv in levels if lv["buy_imb"]),
                        "sell_imb": sum(1 for lv in levels if lv["sell_imb"]),
                        "stacks": [{"side": "buy", "lo": a, "hi": b + tick, "n": n} for a, b, n in _stacks(levels, "buy_imb")]
                                  + [{"side": "sell", "lo": a, "hi": b + tick, "n": n} for a, b, n in _stacks(levels, "sell_imb")]})
            bar["exhaust"] = exhaustion(levels, buy, sell)
            if not c:
                bar.update({"o": rows_[0]["mc"], "h": max(t["mc"] for t in rows_), "l": min(t["mc"] for t in rows_),
                            "c": rows_[-1]["mc"]})
        out.append(bar)
    return {"tick": tick, "step": step, "bars": out}


def volume_profile(trades: list[dict], tick: float | None) -> dict:
    """Traded volume per price level split into sells (hit the bid) and buys (lifted the ask), plus POC and the 70%
    value area. Traded volume, not resting liquidity: a pool has no order book."""
    ts_ = _clean(trades)
    if not ts_ or not tick:
        return {"levels": [], "poc": None, "vah": None, "val": None, "total": 0.0}
    agg: dict[float, dict] = {}
    for t in ts_:
        p = level_of(t["mc"], tick)
        lv = agg.setdefault(p, {"p": p, "buy": 0.0, "sell": 0.0})
        lv[t["side"]] += t["usd"]
    levels = sorted(agg.values(), key=lambda lv: -lv["p"])
    for lv in levels:
        lv["buy"], lv["sell"] = round(lv["buy"], 2), round(lv["sell"], 2)
    tot = sum(lv["buy"] + lv["sell"] for lv in levels)
    poc_i = max(range(len(levels)), key=lambda i: levels[i]["buy"] + levels[i]["sell"])
    # value area: grow from the POC toward the bigger neighbour until 70% of volume is inside
    a = b = poc_i
    inside = levels[poc_i]["buy"] + levels[poc_i]["sell"]
    while inside < 0.7 * tot and (a > 0 or b < len(levels) - 1):
        up = levels[a - 1]["buy"] + levels[a - 1]["sell"] if a > 0 else -1
        dn = levels[b + 1]["buy"] + levels[b + 1]["sell"] if b < len(levels) - 1 else -1
        if up >= dn:
            a -= 1; inside += up
        else:
            b += 1; inside += dn
    return {"levels": levels, "poc": levels[poc_i]["p"], "vah": round(levels[a]["p"] + tick, 10), "val": levels[b]["p"],
            "total": round(tot, 2)}


def big_trades(trades: list[dict], limit: int = 30, min_n: int = BIG_MIN_N) -> dict:
    """Large single swaps: at least 3x the median trade and in the top 10% of the tape. None until min_n trades."""
    ts_ = _clean(trades)
    if len(ts_) < min_n:
        return {"threshold": None, "trades": []}
    sizes = sorted(t["usd"] for t in ts_)
    med = sizes[len(sizes) // 2]
    p90 = sizes[min(len(sizes) - 1, int(math.ceil(0.9 * len(sizes))) - 1)]
    thr = max(3 * med, p90)
    big = [t for t in ts_ if t["usd"] >= thr]
    big = sorted(big, key=lambda t: -t["usd"])[:limit]
    big.sort(key=lambda t: t["ts"])
    return {"threshold": round(thr, 2),
            "trades": [{"ts": int(t["ts"]), "side": t["side"], "usd": round(t["usd"], 2), "mc": round(t["mc"], 2)} for t in big]}


def zones(fp: dict, profile: dict, max_hvn: int = 3) -> list[dict]:
    """Horizontal bands for the chart: stacked imbalances (label "Nx | levels") and high-volume nodes from the
    profile (label "volume | buy%"), the strongest few of each."""
    tick = fp.get("tick")
    out = []
    for bar in fp.get("bars") or []:
        for s in bar.get("stacks") or []:
            lvls = [lv for lv in bar["levels"] if s["lo"] - 1e-9 <= lv["p"] < s["hi"] - 1e-9]
            side, opp = s["side"], ("sell" if s["side"] == "buy" else "buy")
            vol = sum(lv[side] for lv in lvls)
            opv = sum(lv[opp] for lv in lvls)
            r = (vol / opv) if opv else None
            out.append({"kind": f"{side}_imb", "lo": s["lo"], "hi": s["hi"], "t": bar["t"], "usd": round(vol, 2),
                        "label": (f"{r:.0f}x" if r is not None else "∞x") + f" | {s['n']}"})
    levels = profile.get("levels") or []
    if levels and tick:
        tot = profile.get("total") or 0
        mean = tot / len(levels) if levels else 0
        hv = sorted([lv for lv in levels if lv["buy"] + lv["sell"] >= 1.5 * mean and len(levels) >= 4],
                    key=lambda lv: -(lv["buy"] + lv["sell"]))[:max_hvn]
        for lv in hv:
            v = lv["buy"] + lv["sell"]
            out.append({"kind": "hvn", "lo": lv["p"], "hi": round(lv["p"] + tick, 10), "t": None, "usd": round(v, 2),
                        "label": f"{_compact(v)} | {round(100 * lv['buy'] / v)}%"})
    return out


def _compact(v: float) -> str:
    v = float(v or 0)
    if abs(v) >= 1e6:
        return f"{v / 1e6:.1f}M"
    if abs(v) >= 1e3:
        return f"{v / 1e3:.1f}k"
    return f"{v:.0f}"


def stats(fp: dict) -> dict:
    """Compact numbers a strategy or the UI can read: last closed bar delta, cumulative delta, imbalance counts, POC.
    Not wired into the agent's entry rules (optional metric only)."""
    bars = [b for b in fp.get("bars") or [] if not b["no_ticks"]]
    if not bars:
        return {"bars": 0, "cum_delta": None, "last_delta": None, "last_poc": None, "buy_imb": 0, "sell_imb": 0,
                "aggressive": None}
    last = bars[-1]
    cum = round(sum(b["delta"] for b in bars), 2)
    bi = sum(b["buy_imb"] for b in bars[-3:])
    si = sum(b["sell_imb"] for b in bars[-3:])
    agg = "buy" if bi > si and last["delta"] > 0 else "sell" if si > bi and last["delta"] < 0 else "mixed"
    return {"bars": len(bars), "cum_delta": cum, "last_delta": last["delta"], "last_total": last["total"],
            "last_poc": last["poc"], "buy_imb": bi, "sell_imb": si, "aggressive": agg}


def position_levels(pos: dict | None, agent_pos: dict | None, ecfg: dict | None, supply: float | None,
                    sol_usd: float | None) -> dict | None:
    """Entry / SL / TP market caps for an open paper position. SL/TP only for agent positions (manual positions have
    no stop or take profit on the desk). 'net' exits fire on net PnL after fees, so their price lines are approximate."""
    if not pos or not supply:
        return None
    entry_px = _f((agent_pos or {}).get("entry_usd"))
    if not entry_px and pos.get("tokens") and pos.get("cost_sol") and sol_usd:
        entry_px = pos["cost_sol"] * sol_usd / pos["tokens"]
    if not entry_px:
        return None
    out = {"entry_mc": round(entry_px * supply, 2), "sl_mc": None, "tp_mc": None, "tp2_mc": None,
           "basis": None, "source": pos.get("source") or "manual"}
    if agent_pos and ecfg:
        basis = "price" if ecfg.get("exit_gross") else "net"
        sl, tp1, tp2 = _f(ecfg.get("sl")), _f(ecfg.get("tp1")), _f(ecfg.get("tp2"))
        be = bool(agent_pos.get("be_armed")) or bool(agent_pos.get("tp1_done"))
        if be:
            out["sl_mc"] = out["entry_mc"]
        elif sl:
            out["sl_mc"] = round(entry_px * (1 - sl / 100) * supply, 2)
        if tp1 and not agent_pos.get("tp1_done"):
            out["tp_mc"] = round(entry_px * (1 + tp1 / 100) * supply, 2)
        if tp2 and tp2 != tp1:
            out["tp2_mc"] = round(entry_px * (1 + tp2 / 100) * supply, 2)
        out["basis"] = basis
        out["breakeven"] = be
    return out


# ---------------------------------------------------------------- 📊 Orderflow preset: entry / exit triggers
# Calibrated for Solana memecoin swap flow (a few to a few hundred swaps a minute, USD-sized), not futures contracts.
# Missing or thin data never triggers an entry (desk rule: unclear data = skip) and never forces an exit (stops,
# TPs and max hold still run as usual).
OF_DEFAULTS = {
    "of_gate": False, "of_exit": False, "of_tf": "1", "of_bars": 3,
    "of_min_trades": 8,         # swaps needed across the window before orderflow may say anything
    "of_min_delta_pct": 8,      # active bar (or window) delta >= 8% of volume (~54/46 net aggressive buying)
    "of_min_buy_imb": 2,        # buy imbalances across the window (and more than sell imbalances)
    "of_absorb": True,          # buy absorption: heavy selling that failed to push price down also counts as an entry
    "of_exhaust": False,        # finished auction: sellers exhausted at a bar low = entry, buyers exhausted at the high = exit
    "of_exit_sell_imb": 2,      # exit: this many sell imbalances in the last bar (or a stacked sell imbalance)
    "of_exit_delta_pct": 20,    # exit: delta flip, each of the last of_exit_flip_bars bars sells >= 20% net
    "of_exit_flip_bars": 2,
    "of_poc_break_pct": 3,      # exit: price this far under the window POC (support) while delta is negative
}


def _window(fp: dict, n: int) -> list[dict]:
    return [b for b in (fp or {}).get("bars") or [] if not b.get("no_ticks")][-max(1, int(n)):]


def _pct(d, tot):
    return 100.0 * d / tot if tot else 0.0


def _window_poc(bars: list[dict], tick) -> float | None:
    vol: dict = {}
    for b in bars:
        for lv in b.get("levels") or []:
            vol[lv["p"]] = vol.get(lv["p"], 0) + lv["buy"] + lv["sell"]
    if not vol:
        return None
    return max(vol, key=lambda p: (vol[p], p))


def entry_signal(fp: dict, cfg: dict, price: float | None = None) -> tuple[bool, str]:
    """(ok, reason). Entry = aggressive buying (positive delta + buy imbalances) or buy absorption, and price not
    under the window's POC. fp: footprint() of recent swaps; price: last MC (defaults to the last bar close)."""
    c = {**OF_DEFAULTS, **(cfg or {})}
    bars = _window(fp, c["of_bars"])
    n = sum(b["n"] for b in bars)
    if n < c["of_min_trades"]:
        return False, f"orderflow: only {n} swaps in the last {c['of_bars']} bars (need {c['of_min_trades']:g})"
    last = bars[-1]
    price = price or last.get("c")
    poc = _window_poc(bars, fp.get("tick"))
    if poc and price and price < poc * (1 - c["of_poc_break_pct"] / 100):
        return False, f"orderflow: price under the POC support ({_compact(price)} < {_compact(poc)})"
    if last["sell_imb"] >= c["of_exit_sell_imb"] and last["delta"] < 0:
        return False, f"orderflow: aggressive selling now ({last['sell_imb']} sell imbalances, delta {_compact(last['delta'])})"
    if c["of_exhaust"] and last.get("exhaust") == "buy":
        return False, "orderflow: buyers exhausted at the high of the last bar"
    # If the newest bar just opened (< 4 trades) and isn't actively dumping, combine it with the last closed bar
    # so 1-3 swaps in a newly opened minute neither mask a strong closed bar nor get discarded when bullish.
    forming_dump = last["delta"] < 0 and -_pct(last["delta"], last["total"]) >= c["of_exit_delta_pct"]
    if len(bars) >= 2 and last["n"] < 4 and not forming_dump:
        sig_delta = bars[-2]["delta"] + last["delta"]
        sig_total = bars[-2]["total"] + last["total"]
    else:
        sig_delta = last["delta"]
        sig_total = last["total"]
    dpct = _pct(sig_delta, sig_total)
    cum = sum(b["delta"] for b in bars)
    recent_cum = sum(b["delta"] for b in bars[-2:])
    tot_vol = sum(b["total"] for b in bars)
    win_dpct = _pct(cum, tot_vol)
    bi, si = sum(b["buy_imb"] for b in bars), sum(b["sell_imb"] for b in bars)
    delta_ok = (dpct >= c["of_min_delta_pct"] and (cum > 0 or recent_cum > 0)) or (
        sig_delta > 0 and win_dpct >= c["of_min_delta_pct"])
    imb_ok = bi >= c["of_min_buy_imb"] and (bi > si or (bi >= si and win_dpct >= c["of_min_delta_pct"] * 1.5))
    if delta_ok and imb_ok:
        shown = max(dpct, win_dpct) if sig_delta > 0 else dpct
        return True, f"aggressive buying: delta +{shown:.0f}%, {bi} buy vs {si} sell imbalances"
    if c["of_absorb"] and sig_delta >= 0 and not forming_dump:
        for b in bars:
            if (b["delta"] < 0 and -_pct(b["delta"], b["total"]) >= c["of_min_delta_pct"] and b.get("c") is not None
                    and b.get("o") is not None and b["c"] >= b["o"] and b.get("poc") is not None and b["c"] >= b["poc"]):
                return True, f"buy absorption: {_compact(-b['delta'])} net selling did not push price down, delta now +{dpct:.0f}%"
    if c["of_exhaust"] and not forming_dump and price:
        for i in (len(bars) - 1, len(bars) - 2):
            b = bars[i] if i >= 0 else {}
            lows = [lv["p"] for lv in b.get("levels") or [] if lv["buy"] or lv["sell"]]
            after = sum(x["delta"] for x in bars[i + 1:])     # flow since the exhaustion bar (that bar's own selling is the setup)
            if b.get("exhaust") == "sell" and lows and price >= min(lows) and after >= 0:
                return True, f"seller exhaustion: selling dried up at the {_compact(min(lows))} low and price is holding above it"
    why = []
    if not delta_ok:
        if dpct < c["of_min_delta_pct"]:
            why.append(f"delta {dpct:+.0f}% (need +{c['of_min_delta_pct']:g}%)")
        else:
            why.append(f"recent delta negative ({_compact(recent_cum)})")
    if not imb_ok:
        why.append(f"{bi} buy vs {si} sell imbalances (need {c['of_min_buy_imb']:g}+)")
    return False, "orderflow: " + ", ".join(why)


def exit_signal(fp: dict, cfg: dict, price: float | None = None) -> str | None:
    """A reason to sell on orderflow, or None. Aggressive selling imbalances, a delta flip negative, or a break
    under the window's POC support with negative delta. Thin data -> None (the usual stops still apply)."""
    c = {**OF_DEFAULTS, **(cfg or {})}
    bars = _window(fp, max(c["of_bars"], c["of_exit_flip_bars"]))
    if not bars or sum(b["n"] for b in bars) < max(4, c["of_min_trades"] // 2):
        return None
    last = bars[-1]
    price = price or last.get("c")
    stacked = [s for s in last.get("stacks") or [] if s["side"] == "sell"]
    if last["delta"] < 0 and (stacked or (last["sell_imb"] >= c["of_exit_sell_imb"] and last["sell_imb"] > last["buy_imb"])):
        return (f"aggressive selling: {last['sell_imb']} sell imbalances" + (" (stacked)" if stacked else "")
                + f", delta {_compact(last['delta'])}")
    if c["of_exhaust"] and (last.get("exhaust") == "buy" or (len(bars) >= 2 and bars[-2].get("exhaust") == "buy" and last["delta"] < 0)):
        return "buyer exhaustion at the high (buying dried up at the top of the bar)"
    k = int(c["of_exit_flip_bars"])
    tail = bars[-k:]
    if len(tail) == k and len(bars) > k and all(b["delta"] < 0 and -_pct(b["delta"], b["total"]) >= c["of_exit_delta_pct"] for b in tail)             and bars[-k - 1]["delta"] > 0:
        return f"delta flipped negative for {k} bars (from +{_compact(bars[-k - 1]['delta'])})"
    poc = _window_poc(bars, fp.get("tick"))
    if poc and price and last["delta"] < 0 and price < poc * (1 - c["of_poc_break_pct"] / 100):
        return f"broke under POC support ({_compact(price)} < {_compact(poc)}) with negative delta"
    return None


STALE_MIN_S = 120          # newest swap older than max(this, 2 bars) = stale footprint: no buy, no hold call


def is_stale(fp: dict | None, now: float | None = None) -> bool:
    """True when the footprint's newest bar ended long ago (old trades say nothing about now)."""
    bars = [b for b in (fp or {}).get("bars") or [] if not b.get("no_ticks")]
    if not bars:
        return True
    now = time.time() if now is None else now
    step = float((fp or {}).get("step") or 60)
    return now - (bars[-1]["t"] + step) > max(STALE_MIN_S, 2 * step)


def hold_call(fp: dict | None, cfg: dict, now: float | None = None) -> dict:
    """Sell or hold a HELD coin on real swaps: {"action": sell|hold|nodata, "why"}. No / stale / thin data = nodata
    (the normal stops still run)."""
    c = {**OF_DEFAULTS, **(cfg or {})}
    if not fp or is_stale(fp, now):
        return {"action": "nodata", "why": "no fresh swaps"}
    bars = _window(fp, max(c["of_bars"], c["of_exit_flip_bars"]))
    n = sum(b["n"] for b in bars)
    if not bars or n < max(4, c["of_min_trades"] // 2):
        return {"action": "nodata", "why": f"only {n} swaps, too thin to call"}
    ex = exit_signal(fp, c, fp.get("price"))
    if ex:
        return {"action": "sell", "why": ex}
    cum = sum(b["delta"] for b in bars)
    side = "buyers in control" if cum > 0 else "no sell signal yet"
    return {"action": "hold", "why": f"{side}: delta {'+' if cum > 0 else ''}{_compact(cum)} over {len(bars)} bars, {n} trades"}


def now_call(fp: dict | None, cfg: dict) -> dict | None:
    """The desk's BUY NOW / SELL NOW / WAIT call on a footprint with the given of_* settings (the Trade screen strip,
    the 📊 Orderflow lab trader). SELL wins over BUY. None without a footprint."""
    if not fp:
        return None
    ex = exit_signal(fp, cfg, fp.get("price"))
    if ex:
        return {"action": "sell", "why": ex}
    ok, why = entry_signal(fp, cfg, fp.get("price"))
    return {"action": "buy" if ok else "wait", "why": str(why).replace("orderflow: ", "")}


ALL_COVER = 0.7            # the tape must hold this share of the last hour's trades (GeckoTerminal gives only the newest 300)


def combined_call(tape: list[dict], tx_h1: float | None, cfg: dict, now: float | None = None) -> dict:
    """🧭 One call from 1m + 15m + 1h of the same real swaps: {"action": buy|sell|wait, "why", "full"}. The 1m footprint picks the moment;
    the last 15 and 60 minutes must be net buying too, also without their biggest wallet. Sell = SELL NOW on 1m and the 15 minutes
    are no longer net buying. tx_h1: trades in the last hour as DexScreener counts them, to know if the tape really holds that hour."""
    c, now = {**OF_DEFAULTS, **(cfg or {})}, time.time() if now is None else now
    # the live feed and GeckoTerminal both report a swap, with another time and amount: GeckoTerminal's row (whole seconds) wins
    gt = {t["tx"] for t in tape if t.get("tx") and float(t["ts"]).is_integer()}
    hour = [t for t in tape if now - t["ts"] <= 3600 and (float(t["ts"]).is_integer() or t.get("tx") not in gt)]
    m15 = [t for t in hour if now - t["ts"] <= 900]

    def net(rows):
        buy, sell = (sum(t.get("usd") or 0 for t in rows if t["side"] == s) for s in ("buy", "sell"))
        return _pct(buy - sell, buy + sell)

    out = {"action": "wait", "full": bool(tx_h1) and len(hour) >= ALL_COVER * tx_h1}
    fp = footprint([t for t in hour if now - t["ts"] <= 240], 60, max_bars=4)
    m1 = now_call(fp, c)
    if is_stale(fp, now):
        return {**out, "why": "1m: no fresh trades"}
    if m1["action"] == "sell" and net(m15) <= 0:
        return {**out, "action": "sell", "why": f"1m: {m1['why']}, and the last 15m is not net buying"}
    if m1["action"] != "buy":
        return {**out, "why": f"1m: {m1['why']}"}
    if not out["full"]:
        return {**out, "why": f"1h: only {len(hour)} of {tx_h1 or 0:g} trades known"}
    need = c["of_min_delta_pct"]
    for name, rows in (("15m", m15), ("1h", hour)):
        if net(rows) < need:
            return {**out, "why": f"{name}: net buying {net(rows):+.0f}% (need +{need:g}%)"}
        by: dict = {}
        for t in rows:
            if t.get("wallet"):         # bought minus sold: a bot that only trades back and forth is not the big buyer
                by[t["wallet"]] = by.get(t["wallet"], 0) + (t.get("usd") or 0) * (1 if t["side"] == "buy" else -1)
        top = max(by, key=by.get, default=None)
        if net([t for t in rows if top is None or t.get("wallet") != top]) <= 0:
            return {**out, "why": f"{name}: one wallet makes the net buying"}
    return {**out, "action": "buy", "why": f"1m: {m1['why']}; net buying 15m {net(m15):+.0f}%, 1h {net(hour):+.0f}%"}


# Footprint timeframe by coin age: a young coin trades in seconds (1m bars), an older one needs wider bars to show
# who is in control (15m, then 1h). Unknown age = 1m.
TF_AGE_RULES = ((30 * 60, "1"), (6 * 3600, "15"))
TF_LABEL = {"1": "1m", "5": "5m", "15": "15m", "60": "1h"}


def tf_for_age(age_s: float | None) -> str:
    if age_s is None:
        return "1"
    for limit, tf in TF_AGE_RULES:
        if age_s < limit:
            return tf
    return "60"


def tf_for_token(t: dict | None, now: float | None = None) -> str:
    import time as _t
    c = (t or {}).get("created_ms")
    try:
        age = ((now or _t.time()) - float(c) / 1000.0) if c else None
    except (TypeError, ValueError):
        age = None
    return tf_for_age(age)
