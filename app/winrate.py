"""Win-rate helpers for the Paper Agent (PAPER only, pure functions, no network).

* Take-profit ladder: up to 6 steps "gain% : sell%". Each step sells a share of the ORIGINAL position, so
  "20:25, 40:25, 80:25, 150:25" sells a quarter at +20%, +40%, +80% and +150%. The ladder lock moves the stop up
  behind the price: after step 2 the rest is sold if profit falls back to step 1's level, after step 3 back to step 2's, ...
* Strong-coin hold (runner): a held coin that is in profit, has a clean rug badge and shows several signs of real
  demand (trending, socials, more buys than sells, rising volume, deep liquidity, many holders, near its high) is kept
  longer: no max-hold / flat / stale / fade exit and a wider trailing stop. Stop loss, breakeven, ladder lock and every
  rug exit still apply.
"""
from __future__ import annotations

import re

LADDER_MAX_STEPS = 6
DEFAULT_LADDER = [[20, 25], [40, 25], [80, 25], [150, 25]]


def parse_ladder(v) -> list[list[float]]:
    """'20:25, 40:25' or [[20, 25], [40, 25]] -> [[20.0, 25.0], [40.0, 25.0]].
    Gains are sorted and unique (1..10000), sells are 1..100 and stop once the steps add up to 100%. Bad input -> []."""
    pairs = []
    if isinstance(v, str):
        for a, b in re.findall(r"(-?\d+(?:\.\d+)?)\s*[:/@x]\s*(-?\d+(?:\.\d+)?)", v):
            pairs.append((a, b))
    elif isinstance(v, (list, tuple)):
        for x in v:
            if isinstance(x, (list, tuple)) and len(x) == 2:
                pairs.append((x[0], x[1]))
            elif isinstance(x, dict):
                pairs.append((x.get("gain"), x.get("sell")))
    out, seen = [], set()
    for g, s in pairs:
        try:
            g, s = float(g), float(s)
        except (TypeError, ValueError):
            continue
        if not (1 <= g <= 10000) or not (1 <= s <= 100) or g in seen:
            continue
        seen.add(g)
        out.append([round(g, 4), round(s, 4)])
    out.sort(key=lambda p: p[0])
    total, keep = 0.0, []
    for g, s in out[:LADDER_MAX_STEPS]:
        s = min(s, 100 - total)
        if s <= 0:
            break
        keep.append([g, round(s, 4)])
        total += s
    return keep


def ladder_text(ladder) -> str:
    return ", ".join(f"{g:g}:{s:g}" for g, s in (ladder or []))


def ladder_step(ladder, steps_done: int, gain: float):
    """The ladder sell due now, or None. Returns (new_steps_done, pct_of_current_bag, label).
    A jump over several levels sells them together. pct is of what is left now (100 = close it)."""
    if not ladder or gain is None or steps_done >= len(ladder):
        return None
    j = steps_done
    while j < len(ladder) and gain >= ladder[j][0]:
        j += 1
    if j == steps_done:
        return None
    sold_before = sum(s for _, s in ladder[:steps_done])
    sell_now = sum(s for _, s in ladder[steps_done:j])
    left = 100 - sold_before
    if left <= 0:
        return None
    last = sold_before + sell_now >= 99.999          # steps that add up to < 100% leave the rest riding
    pct = 100.0 if last else round(min(100.0, sell_now / left * 100), 2)
    lv = f"TP{j}" if j - steps_done == 1 else f"TP{steps_done + 1}-{j}"
    label = f"Ladder {lv} (+{ladder[j - 1][0]:g}%): sold {sell_now:g}% of the bag" + ("" if last else f", {left - sell_now:g}% rides")
    return j, pct, label


def ladder_floor(ladder, steps_done: int):
    """Profit floor (same unit as the ladder gains) once 2+ steps are done: the level of the step before the last one."""
    if not ladder or steps_done < 2:
        return None
    return ladder[min(steps_done, len(ladder)) - 2][0]


def liq_mc_pct(t: dict):
    liq, mc = t.get("liq_usd"), t.get("mc_usd")
    try:
        return float(liq) / float(mc) * 100 if liq and mc else None
    except (TypeError, ValueError, ZeroDivisionError):
        return None


def _rising_volume(rp) -> bool | None:
    v = (rp or {}).get("vol") or []
    if len(v) < 2:
        return None
    first, last = v[0][1], v[-1][1]
    return bool(first is not None and last is not None and last >= first * 1.1 and last > 0)


STRONG_MIN_SIGNS = 4
# Once a coin is held as strong it stays strong while it keeps 2+ signs and half the profit line (no flip-flop exits).
KEEP_MIN_SIGNS = 2


def strength(t: dict, *, trending: bool, has_socials: bool | None, rug_level: str, net: float, peak: float | None,
             min_net: float = 30.0, min_signs: int = STRONG_MIN_SIGNS) -> tuple[bool, list[str]]:
    """(strong, signs). Strong = in profit >= min_net, rug badge 'ok' and at least min_signs demand signs."""
    if rug_level != "ok" or net is None or net < min_net:
        return False, []
    signs = []
    if trending:
        signs.append("trending")
    if has_socials:
        signs.append("socials")
    b, s = t.get("buys_m5"), t.get("sells_m5")
    if b is not None and s is not None and b >= max(5, s * 1.2):
        signs.append("buyers ahead")
    if _rising_volume(t.get("rp")):
        signs.append("volume rising")
    if (t.get("chg_h1") or 0) > 0 and (t.get("chg_m5") or 0) >= 0:
        signs.append("uptrend")
    if (t.get("liq_usd") or 0) >= 30000:
        signs.append("deep liquidity")
    if (t.get("holders") or 0) >= 300:
        signs.append("many holders")
    px = t.get("price_usd")
    if px and peak and px >= peak * 0.9:
        signs.append("near its high")
    return len(signs) >= min_signs, signs
