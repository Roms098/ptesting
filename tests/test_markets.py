"""Exchange routing and dex normalization. No real transactions are sent."""
import asyncio, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""

import httpx
from app.feeds import norm_dex, dex_family
from app.real import is_pump_route, BuildReq, build_tx
from fastapi import HTTPException

def test_norm():
    assert norm_dex("meteora-dlmm") == "meteora"
    assert norm_dex("raydium-clmm") == "raydium"
    assert dex_family("orca") == "orca"
    assert dex_family("phoenix") == "other"
    assert is_pump_route("mint", "meteora") is False
    assert is_pump_route("mint", "orca") is False
    assert is_pump_route("mint", "raydium") is False
    assert is_pump_route("xxpump", "pumpfun") is True
    assert is_pump_route("xxpump", "pumpswap") is True
    print("norm ok")

async def test_jupiter_for_meteora():
    # PumpPortal must not be called for Meteora
    calls = []
    def handler(req: httpx.Request):
        calls.append(str(req.url))
        if "pumpportal" in str(req.url):
            return httpx.Response(200, content=b"SHOULD_NOT_USE")
        if str(req.url).endswith("/quote") or "/quote?" in str(req.url):
            return httpx.Response(200, json={"outAmount": "1", "inputMint": "x"})
        return httpx.Response(200, json={"swapTransaction": "AAAA"})
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as c:
        r = await build_tx(BuildReq(side="buy", mint="4k3Dyjzvzp8e7VSjUgcqvNMrTKhDgEjGmT1hAYYK2EJo",
                                    pubkey="9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin", sol=0.01, cap=0.1, dex="meteora"), c)
    assert r["via"] == "jupiter" and "jupiter route for meteora" in (r.get("note") or "")
    assert not any("pumpportal" in u for u in calls), calls
    print("meteora -> jupiter, pumpportal skipped")

if __name__ == "__main__":
    test_norm()
    asyncio.run(test_jupiter_for_meteora())
    print("PASS")
