"""🧮 Wallet Address Score: is this trader good (0-100), can YOU copy it (0-100), and what you might keep. Pure arithmetic, no network.

Weights, factors and style tags from GMGN's public "Wallet Address Score" skill (MIT), over the last 7 days of trades that were read. Changed here:
the desk's own copy delay instead of 3 seconds, coins it never sold count at today's price, and a factor that could not be measured is left out
and named. The four gates in walletcheck stay the final call; this only adds numbers."""
from __future__ import annotations

DAY = 86400
MIN_COINS = 5
TRACK_W = {"tail": .34, "upside": .28, "roi": .16, "win": .10, "size": .12}
COPY_W = {"entry": .22, "profit": .22, "hold": .20, "feasible": .18, "edge": .18}
SLIP, GAS_USD, DRIFT_S = .05, .2, .015        # one side, per trade, price move per second on a small coin (GMGN's defaults)
SELF_DEAL = .45                               # a wallet that mostly trades its own launches


def _clamp(x: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return max(lo, min(hi, x))


def _flips(swaps: list[dict]) -> float:
    """Share of buy-then-sell pairs that took 5 seconds or less."""
    last, pairs, fast = {}, 0, 0
    for s in swaps:
        if s["side"] == "buy":
            last[s["mint"]] = s["ts"]
        elif last.get(s["mint"]) is not None:
            pairs, fast = pairs + 1, fast + (s["ts"] - last.pop(s["mint"]) <= 5)
    return fast / pairs if pairs else 0.0


def score(swaps: list[dict], closes: list[dict], rois: dict[str, float], made: set, sol_usd: float, now: float, delay_s: float) -> dict | None:
    """swaps, closes: oldest first. rois: coin -> result so far (-1 = all lost), only coins that could be judged. None = too little to score."""
    swaps, closes = [s for s in swaps if s["ts"] >= now - 7 * DAY], [c for c in closes if c["ts"] >= now - 7 * DAY]
    live = {s["mint"] for s in swaps}
    res = [r for m, r in rois.items() if m in live]
    cost = sum(c["cost_sol"] for c in closes)
    buys = [s for s in swaps if s["side"] == "buy"]
    if len(res) < MIN_COINS or cost <= 0 or not sol_usd or not buys:
        return None
    n, profit = len(res), sum(c["pnl_sol"] for c in closes)
    trades = len(swaps) / _clamp((now - swaps[0]["ts"]) / (7 * DAY), 1 / 7)      # a short read counts as a week at the same speed
    won, lost, big = sum(r > 0 for r in res) / n, sum(r < -.5 for r in res) / n, sum(r >= 1 for r in res) / n
    roi, hold, flip = profit / cost, sum(c["hold_s"] for c in closes) / len(closes), _flips(swaps)
    buy_usd = sum(b["sol"] for b in buys) / len(buys) * sol_usd
    caps = sorted(b["sol"] / b["tokens"] * 1e9 * sol_usd for b in buys if b["mint"].endswith("pump"))      # Pump.fun coins: 1B supply
    early = sum(c < 100_000 for c in caps) / len(caps) if len(caps) >= len(buys) / 2 else None

    track = {"tail": 1 - lost, "upside": won, "roi": _clamp((roi + .05) / .35), "win": _clamp(won / .5), "size": _clamp((n - 20) / 300)}
    copy = {"profit": _clamp(profit * sol_usd / len(closes) / 80), "hold": _clamp((1 - flip * 1.6) * _clamp(hold / (2 * DAY) + .15)),
            "feasible": _clamp(1 - trades / 2500)}
    if early is not None:
        copy.update(entry=_clamp(1.12 - early), edge=_clamp(1 - .6 * early - .6 * flip))
    dealer = len(made & live) > len(live) / 2
    k = 100 * (SELF_DEAL if dealer else 1)
    keep = None if early is None else max(-1, roi - delay_s * DRIFT_S * (.3 + .7 * early) - 2 * SLIP - GAS_USD / buy_usd)      # entry not known: no guess

    tags = [t for t, yes in (
        ("mostly trades its own launches", dealer), ("bot speed", trades >= 2000), ("flips in seconds", flip >= .3),
        ("sniper, buys under $100K", not dealer and early is not None and early >= .8), ("diamond hands", hold >= 5 * DAY and trades < 200),
        ("whale", buy_usd >= 5000), ("high win rate", not dealer and won >= .65 and len(swaps) >= 15),
        ("skilled, few big losses", profit * sol_usd > 20_000 and lost <= .05), ("many big losses", lost >= .3 and profit < 0),
        ("gambler, lives on a few big wins", big >= .02 and won < .35 and profit > 0), ("fast trader", hold < 3600 and flip < .3 and trades >= 30),
        ("slow and steady", trades < 60 and profit > 0 and flip < .1)) if yes]
    return {"track": round(k * sum(TRACK_W[x] * v for x, v in track.items())),
            "copy": round(k * sum(COPY_W[x] * v for x, v in copy.items()) / sum(COPY_W[x] for x in copy)),
            "roi_pct": round(roi * 100), "keep_pct": None if keep is None else round(keep * 100), "delay_s": round(delay_s), "coins": n, "tags": tags[:3],
            "dealer": dealer, "entry_known": early is not None}


def words(s: dict | None) -> str:
    if not s:
        return "No score: too few finished coins in the last 7 days."
    out = f"Trader {s['track']}/100, copy {s['copy']}/100 (last 7 days, {s['coins']} coins)."
    if s["tags"]:
        out += " " + ", ".join(s["tags"]).capitalize() + "."
    out += f" It made {s['roi_pct']:+d}%."
    if s["entry_known"]:
        out += f" With a {s['delay_s']}s delay, slippage and fees you would get about {s['keep_pct']:+d}%, an estimate."
    else:
        out += " Its entry market cap is not known, so what you would get can't be estimated and that part is not scored."
    if s["dealer"]:
        out += " Scores are cut because it trades its own coins." + (f" As a dev: {s['dev']}/100." if s.get("dev") is not None else " Its Dev Score is not known.")
    return out
