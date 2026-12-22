"""📘 GMGN Guide preset: the "24/7 Solana memecoin sniper" article's filters, checked in order on a PAPER coin.

Pure rules, no network. A known failure in any step stops the coin; otherwise missing safety data makes it wait (the Agent
looks the data up and checks again). Bundlers and snipers are often never reported by the desk's sources, so an unknown value
there is shown but does not block. Smart wallets are a bonus (owner's choice), never a block."""
from __future__ import annotations

import time

from . import rugrisk

LIQ_SOL = 30.0            # liquidity in SOL
LP_MIN = 90.0             # % of the liquidity locked or burned
TAX_MAX = 5.0             # sell tax %
TOP_WALLET_MAX = 15.0     # biggest holder, pools left out
SMART_N = 3               # tracked wallets still holding = bonus
SNIPER_WAIT_S = 120        # longest wait for the sniper estimate (snipers.py), then it stays "not known"
RETRY_S = 120             # ask again for missing data
REFRESH_S = 600           # refresh known data
TITLES = {1: "Find", 2: "Safety", 3: "Crowd", 4: "Smart money", 5: "Desk checks"}


def _num(v):
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def walk(t: dict, cfg: dict, sol_usd: float | None, now: float | None = None) -> dict:
    now = time.time() if now is None else now
    rules: dict[int, list] = {1: [], 2: [], 3: [], 4: []}

    def add(n, k, label, value, bad, why="", optional=False):
        """bad: True / False, ignored when the value is unknown."""
        status = ("unknown" if optional else "wait") if value is None else "fail" if bad else "ok"
        rules[n].append({"k": k, "label": label, "value": value, "status": status,
                         "why": why if status == "fail" else f"{label.lower()} not known yet" if value is None else ""})

    # 1 Find
    age = (now * 1000 - t["created_ms"]) / 60000 if t.get("created_ms") else None
    cap = float(cfg.get("max_age_min") or 1440)
    add(1, "age", "Age", age, age is not None and age > cap, f"too old: {(age or 0) / 60:.0f}h, limit {cap / 60:.0f}h")
    liq = _num(t.get("liq_usd"))
    sol = liq / sol_usd if liq is not None and sol_usd else None
    add(1, "liq_sol", "Liquidity", None if sol is None else f"{sol:,.0f} SOL", sol is not None and sol < LIQ_SOL,
        f"liquidity only {sol or 0:,.0f} SOL, needs {LIQ_SOL:g}")

    # 2 Safety
    for k, label, why in (("mint_auth", "Mint authority", "mint authority is on: more tokens can be printed"),
                          ("freeze_auth", "Freeze authority", "freeze authority is on: your tokens can be frozen")):
        v = t.get(k)
        add(2, k, label, None if v is None else "on" if v else "off", bool(v), why)
    flow = next((s for s in rugrisk.assess_tok(t, now)["signals"] if s["k"] == "flow" and s["status"] == "bad"), None)
    ns = t.get("no_sell")
    add(2, "no_sell", "Selling allowed", "no" if ns or flow else None if ns is None else "yes", bool(ns or flow),
        f"may be a honeypot: {ns}" if ns else f"may be a honeypot: almost only buys ({flow['value']})" if flow else "")
    tax = _num(t.get("sell_tax_pct"))
    add(2, "tax", "Sell tax", tax, tax is not None and tax > TAX_MAX, f"sell tax {tax or 0:g}%, limit {TAX_MAX:g}%")
    if t.get("complete") is False or (t.get("bonding") is not None and not t.get("complete") and t["bonding"] < 100):
        add(2, "lp", "Liquidity lock", "bonding curve", False)             # no pool yet, so nothing can be pulled
    else:
        lp = _num(t.get("lp_locked_pct"))
        add(2, "lp", "Liquidity lock", lp, lp is not None and lp < LP_MIN, f"liquidity only {lp or 0:.0f}% locked, needs {LP_MIN:g}%")
    # Holders come from the full report only: the quick chain check guesses which wallet is the pool and can hide a whale.
    top1 = _num(t.get("guide_top1"))
    add(2, "top1", "Top wallet", top1, top1 is not None and top1 > TOP_WALLET_MAX, f"top wallet owns {top1 or 0:.0f}%, limit {TOP_WALLET_MAX:g}%")

    # 3 Crowd
    cap = float(cfg.get("max_top10") or 25)
    top = _num(t.get("guide_top10"))
    add(3, "top10", "Top 10", top, top is not None and top > cap, f"top 10 own {top or 0:.0f}%, limit {cap:g}%")
    h, need = _num(t.get("holders")), float(cfg.get("min_holders") or 50)
    add(3, "holders", "Holders", h, h is not None and h < need, f"only {h or 0:.0f} holders, needs {need:.0f}")
    b, cap = _num(t.get("bundlers")), float(cfg.get("max_bundlers") or 30)
    add(3, "bundlers", "Bundlers", b, b is not None and b >= cap, f"bundlers hold {b or 0:.0f}%, must be under {cap:g}%", optional=True)
    s, cap, est = _num(t.get("snipers")), float(cfg.get("max_snipers") or 20), t.get("snipers_est") or {}
    e = _num(est.get("snipers"))
    if e is not None and (s is None or e > s):         # the riskier number wins
        add(3, "snipers", "Snipers", f"~{e:g}% ({est['read']} of {est['total']} wallets checked)", e > cap,
            f"snipers hold about {e:.0f}%, limit {cap:g}%")
    else:
        add(3, "snipers", "Snipers", s, s is not None and s > cap, f"snipers hold {s or 0:.0f}%, limit {cap:g}%",
            optional=now >= (t.get("sniper_until") or 0))
    if est.get("same_block"):                          # shown, never a block: on a busy launch it can be chance
        rules[3].append({"k": "same_block", "label": "Same-block buyers", "value": est["same_block"], "status": "unknown", "why": ""})

    # 4 Smart money (bonus only)
    n = int(t.get("smart_hold") or 0)
    rules[4].append({"k": "smart_hold", "label": "Smart wallets holding", "value": n, "status": "ok" if n >= SMART_N else "none", "why": ""})

    steps, stop = [], None
    for st in ("fail", "wait"):                 # a known failure beats missing data in an earlier step
        for num, rs in rules.items():
            r = next((r for r in rs if r["status"] == st), None)
            if r and stop is None:
                stop = {"n": num, "k": r["k"], "label": r["label"], "status": st, "why": r["why"],
                        "text": f"Step {num} {'✗' if st == 'fail' else '⏳'} {r['why']}"}
    for num, rs in rules.items():
        sts = [r["status"] for r in rs]
        steps.append({"n": num, "title": TITLES[num], "rules": rs,
                      "status": "fail" if "fail" in sts else "wait" if "wait" in sts else "none" if num == 4 and "ok" not in sts else "ok"})
    return {"steps": steps, "pass": stop is None, "stop": stop}


def wants_data(t: dict, w: dict, now: float) -> bool:
    """Should the Agent look this coin's safety data up now? Never for a coin a known rule already rejected."""
    if w["stop"] and w["stop"]["status"] == "fail":
        return False
    at = t.get("guide_at")
    return at is None or now - at > (RETRY_S if w["stop"] else REFRESH_S)
