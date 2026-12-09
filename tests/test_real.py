"""REAL-mode tx building (NO transaction is signed or sent). Run: python tests/test_real.py
Needs node + @solana/web3.js in $W3_DIR to check the tx deserializes; Jupiter part needs network."""
import asyncio, base64, json, os, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import httpx
from fastapi import HTTPException
from app import real

PK = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin"
USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
PUMP = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9Puspump"  # pump.fun-style mint: only these route via PumpPortal
W3 = os.environ.get("W3_DIR", "/tmp/w3")


def check_tx(b64):  # deserialize with the same call the browser uses
    js = f"const w=require('{W3}/node_modules/@solana/web3.js');const t=w.VersionedTransaction.deserialize(Buffer.from('{b64}','base64'));" \
         "console.log(JSON.stringify({v:t.version,sigs:t.signatures.length,keys:t.message.staticAccountKeys.length,payer:t.message.staticAccountKeys[0].toBase58()}))"
    return json.loads(subprocess.check_output(["node", "-e", js]).decode())


def mock_tx():  # unsigned v0 tx (a self-transfer) built with web3.js, same shape as PumpPortal/Jupiter output
    js = f"const w=require('{W3}/node_modules/@solana/web3.js');const k=new w.PublicKey('{PK}');" \
         "const m=new w.TransactionMessage({payerKey:k,recentBlockhash:w.PublicKey.default.toBase58(),instructions:[w.SystemProgram.transfer({fromPubkey:k,toPubkey:k,lamports:1})]}).compileToV0Message();" \
         "process.stdout.write(Buffer.from(new w.VersionedTransaction(m).serialize()).toString('base64'))"
    return subprocess.check_output(["node", "-e", js]).decode()


async def main():
    assert real.valid_pubkey(PK) and not real.valid_pubkey("nope")
    tx = mock_tx(); raw = base64.b64decode(tx)
    async with httpx.AsyncClient() as c:
        try:  # cap enforced before any network call
            await real.build_tx(real.BuildReq(side="buy", mint=USDC, pubkey=PK, sol=0.5, cap=0.1), c); raise SystemExit("cap not enforced")
        except HTTPException as e:
            print("cap check ok:", e.detail)
    # PumpPortal path (mocked: the real API returns 403 to this box) - raw tx bytes in, base64 unsigned tx out
    def pump(req):
        return httpx.Response(200, content=raw) if "pumpportal" in str(req.url) else httpx.Response(500)
    async with httpx.AsyncClient(transport=httpx.MockTransport(pump)) as c:
        for side, kw in (("buy", {"sol": 0.01}), ("sell", {"pct": 50})):
            m = await real.build_tx(real.BuildReq(side=side, mint=PUMP, pubkey=PK, **kw), c)
            info = check_tx(m["tx"]); assert m["via"] == "pumpportal" and info["payer"] == PK and info["sigs"] == 1
            print("pumpportal", side, "->", info)
    # Jupiter fallback path (mocked quote + swap) when PumpPortal fails
    def jup(req):
        u = str(req.url)
        if "pumpportal" in u: return httpx.Response(403)
        if u.endswith("/swap") or "/swap?" in u: return httpx.Response(200, json={"swapTransaction": tx})
        return httpx.Response(200, json={"outAmount": "123"})
    async with httpx.AsyncClient(transport=httpx.MockTransport(jup)) as c:
        m = await real.build_tx(real.BuildReq(side="buy", mint=PUMP, pubkey=PK, sol=0.01), c)
        assert m["via"] == "jupiter" and check_tx(m["tx"])["payer"] == PK; print("jupiter fallback ->", m["via"], m["note"])
    # live Jupiter (optional; keyless API may 429)
    async with httpx.AsyncClient() as c:
        try:
            r = await real.build_tx(real.BuildReq(side="buy", mint=USDC, pubkey=PK, sol=0.01), c); print("LIVE build via", r["via"], check_tx(r["tx"]))
        except HTTPException as e:
            print("live build skipped:", e.detail)
    print("PASS")

if __name__ == "__main__":
    asyncio.run(main())
