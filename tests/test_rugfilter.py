"""Rug filter: mocked Solana RPC + RugCheck. No network, no Telegram, no keys."""
import asyncio, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""
os.environ["HELIUS_API_KEY"] = ""
os.environ["SOLANA_RPC_URL"] = "https://rpc.test"

import httpx
from app.rugfilter import RugFilter

MINT = "Mint111111111111111111111111111111111111111"


def mint_result(mint_auth, freeze_auth, supply="1000000000", decimals=6):
    return {"value": {"data": {"parsed": {"type": "mint", "info": {
        "mintAuthority": mint_auth, "freezeAuthority": freeze_auth, "supply": supply, "decimals": decimals}}}}}


def largest(rows):
    return {"value": [{"address": a, "uiAmount": n, "decimals": 6} for a, n in rows]}


def handler(mint_auth=None, freeze_auth=None, holders=None, rug=None, fail_rpc=False):
    def h(req: httpx.Request):
        url = str(req.url)
        if "rugcheck" in url:
            return httpx.Response(200, json=rug or {"score_normalised": 0.1, "risks": []})
        if fail_rpc:
            return httpx.Response(500, json={"error": "down"})
        body = req.read()
        text = body.decode() if body else ""
        if "getAccountInfo" in text:
            return httpx.Response(200, json={"result": mint_result(mint_auth, freeze_auth)})
        if "getTokenLargestAccounts" in text:
            return httpx.Response(200, json={"result": largest(holders or [("curve", 800), ("whale", 50), ("a", 10)])})
        return httpx.Response(404)
    return h


async def inspect(**kw):
    rf = RugFilter()
    tok = {"mint": MINT, "dex": "raydium", "pool": "curve"}
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler(**kw)), timeout=3) as c:
        return await rf.inspect(MINT, tok, client=c), rf, tok


def test_authorities_and_holders():
    async def run():
        info, rf, _ = await inspect(mint_auth="Auth1111111111111111111111111111111111111", freeze_auth=None)
        assert info["mint_auth"] is True and rf.verdict(info, {"max_top10": 30}) == "mint authority on"
        info, rf, _ = await inspect(mint_auth=None, freeze_auth="Frz11111111111111111111111111111111111111")
        assert info["freeze_auth"] is True and "freeze authority on" in rf.verdict(info, {"max_top10": 30})
        # pool (curve) excluded; top10 and whale from the rest
        info, rf, tok = await inspect(mint_auth=None, freeze_auth=None, holders=[("curve", 800), ("whale", 150), ("b", 10)])
        # supply 1000 tokens (from mint supply 1e9 / 1e6)
        assert info["mint_auth"] is False and info["freeze_auth"] is False
        assert rf.verdict(info, {"max_top10": 30}) == "largest holder 15%"  # 150/1000
        # high top 10 excluding curve: 400+100 = 50%
        info, rf, _ = await inspect(mint_auth=None, freeze_auth=None, holders=[("curve", 400), ("a", 250), ("b", 150)])
        why = rf.verdict(info, {"max_top10": 30})
        assert why and "top 10" in why, (why, info)
        # clean
        info, rf, tok = await inspect(mint_auth=None, freeze_auth=None, holders=[("curve", 500), ("a", 40), ("b", 20)])
        assert rf.verdict(info, {"max_top10": 30}) is None
        assert tok["mint_auth"] is False and tok["freeze_auth"] is False and tok["rug_ok"] is True
        assert rf.peek(MINT)["mint_auth"] is False
        print("authorities/holders ok", info)
    asyncio.run(run())


def test_rugcheck_and_fail_open():
    async def run():
        info, rf, _ = await inspect(mint_auth=None, freeze_auth=None, holders=[("curve", 500), ("a", 20)],
                                    rug={"score_normalised": 0.85, "risks": [{"level": "danger", "name": "x"}]})
        assert rf.verdict(info, {"max_top10": 30}) == "RugCheck danger"
        # RPC down: fail open
        info, rf, _ = await inspect(fail_rpc=True, rug={"error": "no"})
        assert info["mint_auth"] is None and rf.verdict(info, {"max_top10": 30}) is None
        print("rugcheck + fail-open ok")
    asyncio.run(run())


def test_agent_skips_when_on():
    from app.agent import AgentEngine
    from app.store import Store
    import tempfile, tests.test_agent as ta

    async def run():
        with tempfile.TemporaryDirectory() as d:
            store, feed = Store(os.path.join(d, "t.db")), ta.FakeFeed()
            uid = 9
            store.user(uid)
            eng = AgentEngine(store, feed)
            eng.save_cfg(uid, {"preset": "aggressive"})
            eng.save_cfg(uid, {"verify_entry": False})  # a lone preset loads exactly its defaults
            eng.save_cfg(uid, {"verify_entry": False, "sources": ["new"], "confirm_s": 0, "rug_filter": True})
            # inject a preloaded fail (mint auth on) so no real RPC
            eng.rugs._cache[ta.MINT] = (time.time(), {"mint_auth": True, "freeze_auth": False, "top10": 5, "whale_pct": 2, "rugcheck": "ok"})
            eng.set_running(uid, True)
            await eng.tick()
            assert not store.positions(uid), eng.logs(uid)
            assert any("rug filter (mint authority on)" in l["msg"] for l in eng.logs(uid)), eng.logs(uid)
            # OFF: same cache, should buy
            eng.save_cfg(uid, {"verify_entry": False, "rug_filter": False})
            eng._skip_until.clear()  # the rug skip has a 5 min cooldown
            await eng.tick()
            assert len(store.positions(uid)) == 1, eng.logs(uid)
            print("agent on/off ok")
            store.db.close()
    asyncio.run(run())


if __name__ == "__main__":
    test_authorities_and_holders()
    test_rugcheck_and_fail_open()
    test_agent_skips_when_on()
    print("PASS")
