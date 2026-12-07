"""REAL-mode helpers: build UNSIGNED Solana swap transactions. The wallet (Phantom, in the browser)
signs and sends. The server never sees keys, never signs and never broadcasts."""
from __future__ import annotations

import base64
import os
import time

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .feeds import norm_dex

FEED = None  # set from main; used only to read public dexId, never keys


WSOL = "So11111111111111111111111111111111111111112"
PUMP_URL = os.environ.get("PUMPPORTAL_TRADE_URL", "https://pumpportal.fun/api/trade-local")
JUP_KEY = (os.environ.get("JUPITER_API_KEY") or "").strip()  # optional; the keyless lite API is rate limited
JUP = os.environ.get("JUPITER_URL") or ("https://api.jup.ag/swap/v1" if JUP_KEY else "https://lite-api.jup.ag/swap/v1")
JUP_H = {"x-api-key": JUP_KEY} if JUP_KEY else {}
HARD_MAX_SOL = float(os.environ.get("REAL_MAX_SOL_HARD", "5"))  # absolute server-side ceiling per buy
_B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"


def valid_pubkey(s: str) -> bool:
    if not (32 <= len(s) <= 44) or any(c not in _B58 for c in s):
        return False
    n = 0
    for c in s:
        n = n * 58 + _B58.index(c)
    return len(n.to_bytes((n.bit_length() + 7) // 8, "big")) + (len(s) - len(s.lstrip("1"))) == 32


class BuildReq(BaseModel):
    side: str = Field(pattern="^(buy|sell)$")
    mint: str
    pubkey: str
    dex: str | None = None
    sol: float = 0          # buy amount in SOL
    pct: float = 100        # sell percent of the wallet's token balance
    slippage: float = 15    # percent
    priority_fee: float = 0.0005  # SOL
    cap: float = 0.1        # client per-trade cap (SOL); server also applies HARD_MAX_SOL


class RecordReq(BaseModel):
    signature: str
    side: str
    mint: str
    symbol: str | None = None
    sol: float | None = None
    via: str | None = None
    pubkey: str | None = None


def rpc_url() -> str:
    key = (os.environ.get("HELIUS_API_KEY") or "").strip()
    return f"https://mainnet.helius-rpc.com/?api-key={key}" if key else os.environ.get("SOLANA_RPC_URL", "https://api.mainnet-beta.solana.com")


async def rpc(client: httpx.AsyncClient, method: str, params: list):
    r = await client.post(rpc_url(), json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params}, timeout=15)
    j = r.json()
    if "error" in j:
        raise HTTPException(502, "RPC: " + str(j["error"].get("message", j["error"]))[:120])
    return j["result"]


async def token_raw_balance(client, owner: str, mint: str) -> int:
    res = await rpc(client, "getTokenAccountsByOwner", [owner, {"mint": mint}, {"encoding": "jsonParsed"}])
    return sum(int(a["account"]["data"]["parsed"]["info"]["tokenAmount"]["amount"]) for a in res["value"])



def is_pump_route(mint: str, dex: str | None = None) -> bool:
    """PumpPortal only for pump.fun bonding curve and PumpSwap (pump-amm). Everything else uses Jupiter."""
    d = norm_dex(dex)
    if not d and FEED and mint in getattr(FEED, "tokens", {}):
        d = norm_dex(FEED.tokens[mint].get("dex"))
    if d in ("pumpfun", "pumpswap"):
        return True
    if d:
        return False
    return (mint or "").endswith("pump")


async def build_tx(req: BuildReq, client: httpx.AsyncClient) -> dict:
    if not valid_pubkey(req.pubkey) or not valid_pubkey(req.mint):
        raise HTTPException(400, "Bad wallet or mint address")
    if req.side == "buy":
        cap = min(max(req.cap, 0), HARD_MAX_SOL)
        if not (0 < req.sol <= cap + 1e-12):
            raise HTTPException(400, f"Amount {req.sol:g} SOL is over the per-trade cap of {cap:g} SOL")
    slip = max(0.1, min(req.slippage, 50))
    prio = max(0.0, min(req.priority_fee, 0.01))
    why = ""
    # PumpPortal only for pump.fun bonding curve and PumpSwap. Meteora, Orca, Raydium and others use Jupiter.
    if is_pump_route(req.mint, req.dex):
        form = {"publicKey": req.pubkey, "action": req.side, "mint": req.mint, "slippage": str(slip),
                "priorityFee": str(prio), "pool": "auto"}
        if req.side == "buy":
            form.update(amount=str(req.sol), denominatedInSol="true")
        else:
            form.update(amount=f"{max(1, min(req.pct, 100)):g}%", denominatedInSol="false")
        try:
            r = await client.post(PUMP_URL, data=form, timeout=15)
            if r.status_code == 200 and len(r.content) > 100:
                return {"tx": base64.b64encode(r.content).decode(), "via": "pumpportal"}
            why = f"PumpPortal HTTP {r.status_code}"
        except httpx.HTTPError as e:
            why = f"PumpPortal {type(e).__name__}"
    else:
        why = "jupiter route for " + (norm_dex(req.dex) or "non-pump")
    if req.side == "buy":
        inp, out, amount = WSOL, req.mint, int(req.sol * 1e9)
    else:
        bal = await token_raw_balance(client, req.pubkey, req.mint)
        if bal <= 0:
            raise HTTPException(400, "No balance of this token in your wallet")
        inp, out, amount = req.mint, WSOL, int(bal * max(1, min(req.pct, 100)) / 100)
    q = await client.get(f"{JUP}/quote", params={"inputMint": inp, "outputMint": out, "amount": amount,
                                                  "slippageBps": int(slip * 100)}, headers=JUP_H, timeout=15)
    if q.status_code != 200:
        err = q.json().get("error", q.status_code) if q.headers.get("content-type", "").startswith("application/json") else q.status_code
        raise HTTPException(502, f"No route ({why}; Jupiter: {err})")
    quote = q.json()
    sw = await client.post(f"{JUP}/swap", json={"quoteResponse": quote, "userPublicKey": req.pubkey, "wrapAndUnwrapSol": True,
                                               "dynamicComputeUnitLimit": True,
                                               "prioritizationFeeLamports": int(prio * 1e9)}, headers=JUP_H, timeout=20)
    if sw.status_code != 200 or "swapTransaction" not in sw.json():
        raise HTTPException(502, f"Jupiter swap build failed ({sw.status_code}"+(", rate limited: set JUPITER_API_KEY" if sw.status_code == 429 else "")+")")
    return {"tx": sw.json()["swapTransaction"], "via": "jupiter", "out_amount": quote.get("outAmount"), "note": why}



def make_router(current_user, store) -> APIRouter:
    r = APIRouter(prefix="/api/real")
    with store.lock:
        store.db.execute("CREATE TABLE IF NOT EXISTS real_trades(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, ts REAL, "
                         "side TEXT, mint TEXT, symbol TEXT, sol REAL, signature TEXT, via TEXT, wallet TEXT)")
        store.db.commit()

    @r.post("/build")
    async def build(req: BuildReq, cu=Depends(current_user)):
        async with httpx.AsyncClient(headers={"User-Agent": "dualdesk/1"}) as c:
            return await build_tx(req, c)

    @r.get("/balance")
    async def balance(pubkey: str, cu=Depends(current_user)):
        if not valid_pubkey(pubkey):
            raise HTTPException(400, "Bad wallet address")
        async with httpx.AsyncClient() as c:
            return {"sol": (await rpc(c, "getBalance", [pubkey]))["value"] / 1e9}

    @r.post("/record")
    async def record(req: RecordReq, cu=Depends(current_user)):
        with store.lock:
            store.db.execute("INSERT INTO real_trades(user_id, ts, side, mint, symbol, sol, signature, via, wallet) VALUES(?,?,?,?,?,?,?,?,?)",
                             (cu["id"], time.time(), req.side, req.mint, req.symbol, req.sol, req.signature[:100], req.via, req.pubkey))
            store.db.commit()
        return {"ok": True}

    @r.get("/trades")
    async def trades(cu=Depends(current_user)):
        with store.lock:
            return {"trades": [dict(x) for x in store.db.execute(
                "SELECT ts, side, mint, symbol, sol, signature, via FROM real_trades WHERE user_id=? ORDER BY id DESC LIMIT 100", (cu["id"],))]}

    return r
