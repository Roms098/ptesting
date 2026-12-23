"""Cheap pre-entry rug checks for the paper agent. Fail open on RPC/API errors. Never logs secrets."""
from __future__ import annotations

import asyncio
import os
import time

import httpx

CACHE_S = 600
TIMEOUT_S = 3.0
RUGCHECK = "https://api.rugcheck.xyz/v1/tokens/{mint}/report/summary"
PUBLIC_RPC = "https://api.mainnet-beta.solana.com"


def rpc_url() -> str:
    key = (os.environ.get("HELIUS_API_KEY") or "").strip()
    if key:
        return f"https://mainnet.helius-rpc.com/?api-key={key}"
    return os.environ.get("SOLANA_RPC_URL", PUBLIC_RPC)


def _pct(amount, supply) -> float | None:
    if not supply:
        return None
    try:
        return round(100.0 * float(amount) / float(supply), 1)
    except (TypeError, ValueError):
        return None


class RugFilter:
    def __init__(self):
        self._cache: dict[str, tuple[float, dict]] = {}

    def peek(self, mint: str, max_age: float | None = None) -> dict | None:
        hit = self._cache.get(mint)
        if hit and time.time() - hit[0] < (CACHE_S if max_age is None else min(CACHE_S, max_age)):
            return hit[1]
        return None

    def apply(self, tok: dict | None, info: dict) -> None:
        if not tok:
            return
        if info.get("mint_auth") is not None:      # a failed re-check (None) never erases what we already knew
            tok["mint_auth"] = info["mint_auth"]
        if info.get("freeze_auth") is not None:
            tok["freeze_auth"] = info["freeze_auth"]
        for k in ("rc_score", "lp_locked_pct", "rc_flags", "rc_danger", "top_owners", "sell_tax_pct", "no_sell"):
            if info.get(k) is not None:
                tok[k] = info[k]
        if info.get("rugcheck"):
            tok["rc_checked"] = info["rugcheck"]
        if info.get("top10") is not None:
            tok["top10"] = info["top10"]
        if info.get("whale_pct") is not None:
            tok["whale_pct"] = info["whale_pct"]
        for k in ("snipers", "insiders", "bundlers"):
            if info.get(k) is not None:
                tok[k] = info[k]
        if info.get("mint_auth") is not None or info.get("rugcheck"):
            tok["rug_ok"] = (info.get("mint_auth") is not True) and (info.get("rugcheck") != "danger")

    def verdict(self, info: dict, cfg: dict) -> str | None:
        if info.get("mint_auth") is True:
            return "mint authority on"
        if info.get("freeze_auth") is True:
            return "freeze authority on"
        max_top = cfg.get("max_top10") or 30
        if info.get("top10") is not None and info["top10"] > max_top:
            return f"top 10 {info['top10']:.0f}% > {max_top:g}%"
        if info.get("whale_pct") is not None and info["whale_pct"] > (cfg.get("max_whale") or 10):
            return f"largest holder {info['whale_pct']:.0f}%"
        if info.get("rugcheck") == "danger":
            return "RugCheck danger"
        return None

    def _http(self) -> httpx.AsyncClient:
        """One client for all checks (a new one per coin sets up TLS again each time). It belongs to one event loop."""
        loop = asyncio.get_running_loop()
        if getattr(self, "_client_loop", None) is not loop:
            self._client, self._client_loop = httpx.AsyncClient(timeout=TIMEOUT_S), loop
        return self._client

    async def inspect(self, mint: str, tok: dict | None = None, client: httpx.AsyncClient | None = None,
                      max_age: float | None = None) -> dict:
        """max_age: re-check (mint/freeze authority + RugCheck) when the cached result is older than this."""
        cached = self.peek(mint, max_age)
        if cached:
            self.apply(tok, cached)
            return cached
        info = {"mint_auth": None, "freeze_auth": None, "top10": None, "whale_pct": None, "rugcheck": None}
        client = client or self._http()
        try:
            mint_info, largest, rc = await _gather(client, mint, tok)
            _parse_mint(info, mint_info)
            _parse_holders(info, largest, tok)
            _parse_rugcheck(info, rc)
        except Exception:  # noqa: BLE001
            pass
        self._cache[mint] = (time.time(), info)
        self.apply(tok, info)
        return info


async def _gather(client: httpx.AsyncClient, mint: str, tok: dict | None):
    rpc = rpc_url()
    mint_req = {"jsonrpc": "2.0", "id": 1, "method": "getAccountInfo",
                "params": [mint, {"encoding": "jsonParsed", "commitment": "confirmed"}]}
    large_req = {"jsonrpc": "2.0", "id": 2, "method": "getTokenLargestAccounts",
                 "params": [mint, {"commitment": "confirmed"}]}
    mint_info = largest = rc = None
    try:
        mint_info, largest, rc = await _triple(client, rpc, mint_req, large_req, mint)
    except Exception:  # noqa: BLE001
        pass
    return mint_info, largest, rc


async def _triple(client, rpc, mint_req, large_req, mint):
    import asyncio
    async def post_rpc(body):
        try:
            r = await client.post(rpc, json=body)
            if r.status_code != 200:
                return None
            return (r.json() or {}).get("result")
        except Exception:  # noqa: BLE001
            return None

    async def rugcheck():
        try:
            r = await client.get(RUGCHECK.format(mint=mint))
            if r.status_code != 200:
                return None
            return r.json()
        except Exception:  # noqa: BLE001
            return None

    return await asyncio.gather(post_rpc(mint_req), post_rpc(large_req), rugcheck())


def _parse_extensions(info: dict, program, ext) -> None:
    """Sell tax and "can't sell" settings from the mint account. Classic SPL tokens cannot have either."""
    if program not in ("spl-token", "spl-token-2022"):
        return
    tax, no_sell = 0.0, ""
    for e in ext or []:
        if not isinstance(e, dict):
            continue
        kind, st = e.get("extension"), e.get("state") or {}
        if kind == "transferFeeConfig":       # both fees count: the newer one starts within two epochs
            for k in ("newerTransferFee", "olderTransferFee"):
                try:
                    tax = max(tax, float((st.get(k) or {}).get("transferFeeBasisPoints") or 0) / 100)
                except (TypeError, ValueError):
                    pass
        elif kind == "nonTransferable":
            no_sell = "tokens cannot be transferred"
        elif kind == "defaultAccountState" and st.get("accountState") == "frozen":
            no_sell = "new wallets start frozen"
        elif kind == "permanentDelegate" and st.get("delegate"):
            no_sell = "the creator can take tokens out of any wallet"
    info["sell_tax_pct"], info["no_sell"] = tax, no_sell


def _parse_mint(info: dict, result) -> None:
    if not result:
        return
    val = result.get("value") if isinstance(result, dict) else None
    parsed = ((val or {}).get("data") or {}).get("parsed") or {}
    inf = parsed.get("info") or {}
    if not inf and isinstance(val, dict):
        return
    _parse_extensions(info, ((val or {}).get("data") or {}).get("program"), inf.get("extensions"))
    # None / missing authority = revoked (False). A pubkey string = still enabled.
    if "mintAuthority" in inf:
        info["mint_auth"] = bool(inf.get("mintAuthority"))
    if "freezeAuthority" in inf:
        info["freeze_auth"] = bool(inf.get("freezeAuthority"))
    if inf.get("supply") is not None:
        try:
            dec = int(inf.get("decimals") or 0)
            info["_supply"] = float(inf["supply"]) / (10 ** dec if dec else 1)
        except (TypeError, ValueError):
            pass


def _is_pool(addr: str, tok: dict | None) -> bool:
    if not addr or not tok:
        return False
    for k in ("pool", "ds_pair", "curve_pool"):
        v = tok.get(k)
        if v and str(v) == addr:
            return True
    return False


def _parse_holders(info: dict, result, tok: dict | None) -> None:
    if not result:
        return
    accs = (result.get("value") if isinstance(result, dict) else result) or []
    if not accs:
        return
    rows = []
    for a in accs:
        ui = a.get("uiAmount")
        if ui is None and a.get("amount") is not None:
            try:
                ui = float(a["amount"]) / (10 ** int(a.get("decimals") or 0) or 1)
            except (TypeError, ValueError):
                ui = 0
        rows.append((a.get("address") or "", float(ui or 0)))
    supply = info.get("_supply") or sum(v for _, v in rows)
    pumpish = bool((tok or {}).get("dex") in ("pumpfun", "pumpswap") or str((tok or {}).get("mint") or "").endswith("pump")
                   or (tok or {}).get("complete") is False)
    excluded, rest = [], []
    for addr, amt in rows:
        if _is_pool(addr, tok):
            excluded.append(amt)
        else:
            rest.append((addr, amt))
    if pumpish and not excluded and rest:
        # bonding curve usually the largest account; drop it when we have no pool id
        rest = sorted(rest, key=lambda x: -x[1])
        excluded.append(rest[0][1])
        rest = rest[1:]
    if rest or excluded:
        top_amts = [amt for _, amt in rest[:10]]
        # top 10 of remaining (plus nothing of the curve)
        info["top10"] = _pct(sum(top_amts[:10]), supply)
        if rest:
            info["whale_pct"] = _pct(max(amt for _, amt in rest), supply)
    info.pop("_supply", None)


def _parse_rugcheck(info: dict, data) -> None:
    if not isinstance(data, dict):
        return
    risks = data.get("risks") or data.get("riskLevels") or []
    danger = False
    for r in risks:
        if isinstance(r, dict):
            lvl = str(r.get("level") or r.get("severity") or r.get("risk") or "").lower()
            if lvl in ("danger", "critical", "high", "rug"):
                danger = True
        elif str(r).lower() in ("danger", "critical"):
            danger = True
    score = data.get("score_normalised")
    if score is None:
        score = data.get("scoreNormalized")
    try:
        score = float(score) if score is not None else None
    except (TypeError, ValueError):
        score = None
    # RugCheck's score_normalised is 0-100 where HIGHER = riskier (a clean token reports 1). Reading values <= 1 as a 0-1
    # fraction made every clean token "danger" (score 1 >= 0.7) and blocked nearly every entry.
    if score is not None and score >= 70:
        danger = True
    flags = []
    for r in risks:
        if isinstance(r, dict) and r.get("name"):
            flags.append({"name": str(r["name"])[:40], "level": str(r.get("level") or "").lower(), "value": str(r.get("value") or "")[:20]})
    owners = [h.get("owner") for h in (data.get("topHolders") or []) if isinstance(h, dict) and h.get("owner")]
    if owners:
        info["top_owners"] = owners[:10]          # wallet owners of the top holders (wallet-age check)
    if risks or score is not None:
        info["rc_flags"] = flags
        info["rc_danger"] = sorted({f["name"] for f in flags if f["level"] == "danger"})
        if score is not None:
            info["rc_score"] = score
    try:
        if data.get("lpLockedPct") is not None:
            info["lp_locked_pct"] = float(data["lpLockedPct"])
    except (TypeError, ValueError):
        pass
    if danger:
        info["rugcheck"] = "danger"
    elif risks or score is not None:
        info["rugcheck"] = "ok"
    for dest, names in (
        ("snipers", ("snipers", "sniperPct", "snipersPct", "snipers_pct", "sniper_percentage")),
        ("insiders", ("insiders", "insiderPct", "insidersPct", "insiders_pct", "graphInsiders", "insiderNetworks")),
        ("bundlers", ("bundlers", "bundlerPct", "bundlersPct", "bundlers_pct", "bundles")),
    ):
        if info.get(dest) is not None:
            continue
        for name in names:
            if name in data:
                pct = _share_pct(data[name])
                if pct is not None:
                    info[dest] = pct
                    break


def _share_pct(val) -> float | None:
    """Best-effort percent from a RugCheck field (number, or list of {pct} rows). Missing → None."""
    if val is None:
        return None
    if isinstance(val, (int, float)):
        v = float(val)
        return round(v * 100.0, 1) if 0 <= v <= 1 else round(v, 1)
    if isinstance(val, list):
        total, found = 0.0, False
        for it in val:
            if isinstance(it, dict):
                raw = it.get("pct", it.get("percentage", it.get("percent", it.get("holding"))))
            elif isinstance(it, (int, float)):
                raw = it
            else:
                raw = None
            if raw is None:
                continue
            try:
                v = float(raw)
            except (TypeError, ValueError):
                continue
            total += v * 100.0 if 0 <= v <= 1 else v
            found = True
        return round(total, 1) if found or val == [] else None
    return None
