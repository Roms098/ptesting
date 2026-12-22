"""🔬 Token Due-Diligence Score: one 0-100 number, "can I buy this and sell it back safely". Pure arithmetic, no network.

Deductions, weights and bands from GMGN's public "Token Due-Diligence Score" skill (MIT). Each lost point names its reason. A check without
data is never a pass: it is counted as not read, and without the key ones the score can't reach "buyable". GMGN's own rug label is not
available, so the desk's rug check caps the score instead. It never says that a price will go up."""
from __future__ import annotations

WEIGHT = {"contract": .45, "holders": .35, "price": .20}
BANDS = ((80, "buyable"), (60, "buyable with conditions"), (40, "not advised"), (0, "do not buy"))
MIN_CANDLES = 8


def _f(v) -> float | None:
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def _tier(v: float, tiers) -> int:
    """tiers: (limit, points), worst first. Points for the first limit that v is over."""
    return next((p for lim, p in tiers if v > lim), 0)


def score(t: dict, candles: list | None, launches: int | None = None, rug: str | None = None, cap: tuple[int, str] | None = None) -> dict:
    """t: desk token after the safety check. candles: 15-minute [ts, o, h, l, c, v], None = could not be read. launches: coins this dev made (seen). rug: desk level."""
    lost: list[tuple[str, int, str]] = []
    read = {"contract": 0, "holders": 0, "price": 0}
    missing: list[str] = []

    def check(sec: str, name: str, v, pts: int, why: str) -> None:
        if v is None:
            missing.append(name)
            return
        read[sec] += 1
        if pts:
            lost.append((sec, pts, why))

    mint, freeze = t.get("mint_auth"), t.get("freeze_auth")
    check("contract", "mint authority", mint, 25 if mint else 0, "the maker can print more coins")
    check("contract", "freeze authority", freeze, 20 if freeze else 0, "the maker can freeze your coins")
    tax = _f(t.get("sell_tax_pct"))
    check("contract", "sell tax", tax, _tier(tax or 0, ((10, 25), (5, 10))), f"sell tax {tax or 0:.0f}%")
    lock = _f(t.get("lp_locked_pct"))
    check("contract", "liquidity lock", lock, 12 if lock is not None and lock < 50 else 0, f"only {lock or 0:.0f}% of the liquidity is locked")
    liq = _f(t.get("liq_usd"))
    check("contract", "liquidity", liq, 0 if liq is None else 15 if liq < 10_000 else 6 if liq < 50_000 else 0, f"liquidity only ${liq or 0:,.0f}")
    check("contract", "dev launches", launches, _tier(launches or 0, ((499, 18), (199, 14), (49, 10), (9, 6), (2, 3))), f"the dev made {launches or 0} coins or more")
    cs = [c for c in candles or [] if len(c) >= 6 and all(isinstance(x, (int, float)) and x > 0 for x in c[1:5])][-96:]
    n = len(cs)
    young = 0 if candles is None else 12 if n < MIN_CANDLES else 6 if n < 24 else 0
    if young:
        lost.append(("contract", young, "almost no price history yet" if n < MIN_CANDLES else "short price history"))

    top = _f(t.get("top10")) or None                     # 0% does not exist
    check("holders", "top 10", top, _tier(top or 0, ((50, 25), (30, 14), (20, 6))), f"top 10 hold {top or 0:.0f}%")
    hold = _f(t.get("holders")) or None
    check("holders", "holder count", hold, 0 if hold is None else 12 if hold < 200 else 5 if hold < 500 else 0, f"only {hold or 0:.0f} holders")
    for k, name, tiers in (("dev_pct", "dev", ((5, 20), (2, 10))), ("bundlers", "bundles", ((30, 20), (15, 10), (5, 4))),
                           ("snipers", "snipers", ((15, 15), (5, 6))), ("insiders", "insiders", ((5, 12), (1, 5)))):
        v = _f(t.get(k))
        check("holders", name, v, _tier(v or 0, tiers), f"{name} hold{'s' if name == 'dev' else ''} {v or 0:.0f}%")

    if n >= MIN_CANDLES:
        down = (1 - cs[-1][4] / max(c[2] for c in cs)) * 100
        check("price", "drop", down, _tier(down, ((70, 30), (50, 18), (30, 8))), f"{down:.0f}% under its high")
        worst = max((c[1] - c[4]) / c[1] * 100 for c in cs)
        check("price", "worst candle", worst, _tier(worst, ((50, 14), (30, 7))), f"one 15-minute candle fell {worst:.0f}%")
        chg = _f(t.get("chg_h24"))
        check("price", "24h change", chg, 10 if chg is not None and chg < -50 else 0, "price halved in 24h")
        new, old = sum(c[5] or 0 for c in cs[-20:]), sum(c[5] or 0 for c in cs[-40:-20])
        vr = new / old if n >= 40 and old > 0 else None
        check("price", "volume trend", vr, 18 if vr is not None and vr < .2 else 0, "volume dried up")
    else:
        missing.append("price action")

    parts = {s: max(0, 100 - sum(p for x, p, _ in lost if x == s)) for s in WEIGHT if read[s]}
    w = sum(WEIGHT[s] for s in parts)
    total = sum(parts[s] * WEIGHT[s] for s in parts) / w if w else 0.0
    caps = [cap] if cap else []
    if any(x in missing for x in ("mint authority", "freeze authority", "top 10")):
        caps.append((79, "a key check could not be read"))
    if candles is None:
        caps.append((79, "the price history could not be read"))
    if rug == "rug":
        caps.append((39, "the desk's rug check says RUG"))
    elif rug == "risky":
        caps.append((79, "the desk's rug check says risky"))
    if t.get("no_sell"):
        caps.append((0, "holders can't sell this coin"))
    low = min((c for c in caps if c[0] < total), key=lambda c: c[0], default=None)
    total = round(min(total, low[0]) if low else total)
    done, all_ = sum(read.values()), sum(read.values()) + len(missing) + (3 if n < MIN_CANDLES else 0)
    return {"score": total, "band": next(b for lim, b in BANDS if total >= lim), "parts": {k: round(v) for k, v in parts.items()},
            "lost": [{"pts": p, "why": y} for _, p, y in sorted(lost, key=lambda x: -x[1])], "cap": low[1] if low else None,
            "read": done, "of": all_, "missing": missing, "weak": done < all_ / 2}


def words(r: dict) -> str:
    if r["weak"] and r["score"] >= 40:                   # a number here would look like a result; a bad score is still worth saying
        return (f"No score: only {r['read']} of {r['of']} checks could be read." + (" Already lost points: " + ", ".join(x["why"] for x in r["lost"][:4]) + "." if r["lost"] else "")
                + f" Missing: {', '.join(r['missing'][:6])}.")
    s = f"{r['score']}/100, {r['band']}. " + ", ".join(f"{k} {v}" for k, v in r["parts"].items()).capitalize() + "."
    if r["cap"]:
        s += f" Held down because {r['cap']}."
    if r["lost"]:
        s += " Lost points: " + ", ".join(f"{x['why']} (-{x['pts']})" for x in r["lost"][:5]) + "."
    return s + f" {r['read']} of {r['of']} checks read" + (f", missing: {', '.join(r['missing'][:6])}" if r["missing"] else "") + "."
