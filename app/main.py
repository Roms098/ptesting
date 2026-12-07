"""DualDesk Paper: one backend serving the API, the Telegram Mini App and the bot.

PAPER TRADING ONLY. No wallets, no private keys, no on-chain transactions.
"""
from __future__ import annotations

import asyncio
import logging
import os
import re
import time
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Form, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import auth, secretslog
secretslog.install()
from .auth import BOT_TOKEN, DEV_AUTH, current_user
from .feeds import Feed, public_token
from .store import Store, TradeError

logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO"), format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("desk")
# httpx logs full request URLs, which contain the bot token for Telegram calls: keep it quiet.
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)

WEB_DIR = os.path.join(os.path.dirname(__file__), "..", "web")
MINT_RE = re.compile(r"^[1-9A-HJ-NP-Za-km-z]{32,44}$")

feed = Feed()
store = Store()
agent_log: dict[int, list[dict]] = {}


def webapp_url() -> str:
    return (os.environ.get("WEBAPP_URL") or os.environ.get("RENDER_EXTERNAL_URL") or "").rstrip("/")


# ----------------------------------------------------------------- agent
def _age_min(t: dict) -> float:
    return (time.time() * 1000 - (t.get("created_ms") or 0)) / 60000


def agent_match(t: dict, a: dict) -> bool:
    mc = t.get("mc_usd") or 0
    if a.get("min_mc") and mc < a["min_mc"]:
        return False
    if a.get("max_mc") and mc > a["max_mc"]:
        return False
    if a.get("min_holders") and (t.get("holders") or 0) < a["min_holders"]:
        return False
    if a.get("max_age_min") and _age_min(t) > a["max_age_min"]:
        return False
    if a.get("require_socials") and not (t.get("twitter") or t.get("website") or t.get("telegram")):
        return False
    if a.get("max_top10") and t.get("top10") is not None and t["top10"] > a["max_top10"]:
        return False
    return bool(t.get("price_usd"))


def _alog(uid: int, msg: str, **kw):
    lst = agent_log.setdefault(uid, [])
    lst.insert(0, {"ts": time.time(), "msg": msg, **kw})
    del lst[50:]


async def agent_tick():
    users = store.agent_users()
    if not users:
        return
    for u in users:
        uid, a = u["id"], u["settings"]["agent"]
        slip = u["settings"]["presets"][u["settings"]["preset"]]["slippage"]
        pos = [p for p in store.positions(uid) if p["source"] == "agent"]
        if pos:
            prices = await feed.prices([p["mint"] for p in pos])
            for p in pos:
                px = prices.get(p["mint"])
                if not px:
                    continue
                value = p["tokens"] * px / feed.sol_usd
                chg = (value / p["cost_sol"] - 1) * 100 if p["cost_sol"] else 0
                why = "TP" if chg >= a["tp_pct"] else "SL" if chg <= -a["sl_pct"] else None
                if why:
                    tok = await feed.quote(p["mint"], max_age=3) or {}
                    try:
                        r = store.sell(uid, tok, 100, max(slip, 50), feed.sol_usd, source="agent")
                        _alog(uid, f"{why} hit on {p['symbol']} ({chg:+.1f}%) - sold for {r['sol']:.4f} SOL", kind=why.lower())
                    except TradeError as e:
                        _alog(uid, f"{why} sell failed on {p['symbol']}: {e}", kind="error")
        open_n = len([p for p in store.positions(uid) if p["source"] == "agent"])
        if open_n >= a["max_open"]:
            continue
        tab = a.get("tab", "new")
        for m in feed.lists.get(tab, []):
            t = feed.tokens.get(m)
            if not t or store.position(uid, m) or not agent_match(t, a):
                continue
            if store.agent_seen(uid, m):
                continue
            tok = await feed.quote(m, max_age=3)
            if not tok:
                continue
            try:
                r = store.buy(uid, tok, float(a["amount"]), slip, feed.sol_usd, source="agent")
                _alog(uid, f"Bought {r['symbol']} for {r['sol']:.4f} SOL at MC ${(tok.get('mc_usd') or 0):,.0f}", kind="buy")
            except TradeError as e:
                _alog(uid, f"Skip {t.get('symbol')}: {e}", kind="error")
            break  # at most one entry per tick


async def agent_loop():
    while True:
        try:
            await agent_tick()
        except Exception:  # noqa: BLE001
            log.exception("agent tick failed")
        await asyncio.sleep(15)


# --------------------------------------------------------------- lifespan
@asynccontextmanager
async def lifespan(app: FastAPI):
    feed.start()
    tasks = [asyncio.create_task(agent_loop())]
    bot_obj = None
    if BOT_TOKEN and not auth.BOT_USERNAME:
        try:  # read-only getMe so /login can render the Telegram Login Widget
            import httpx
            async with httpx.AsyncClient(timeout=15) as c:
                auth.BOT_USERNAME = (await c.get(f"https://api.telegram.org/bot{BOT_TOKEN}/getMe")).json()["result"]["username"]
        except Exception as e:  # noqa: BLE001
            log.warning("getMe failed: %s", type(e).__name__)
    async def _watch_held():
        while True:
            try:
                feed.watch_mints = set(store.held_mints())
            except Exception:  # noqa: BLE001
                log.exception("watch_mints")
            await asyncio.sleep(10)
    tasks.append(asyncio.create_task(_watch_held()))
    if auth.bot_may_poll():
        from .bot import start_bot
        bot_obj, task = await start_bot(BOT_TOKEN, store, feed, webapp_url())
        tasks.append(task)
    else:
        log.warning("Bot polling OFF (needs TELEGRAM_BOT_TOKEN + RUN_BOT=1 + ALLOWED_TELEGRAM_IDS). Auth: %s", auth.auth_mode())
    yield
    for t in tasks:
        t.cancel()
    if bot_obj:
        await bot_obj.client.aclose()
    await feed.stop()


app = FastAPI(title="DualDesk Paper", lifespan=lifespan)


# ------------------------------------------------------------------- API
class Amount(BaseModel):
    amount: float = 10


class BuyReq(BaseModel):
    mint: str
    sol: float
    slippage: float | None = None


class SellReq(BaseModel):
    mint: str
    pct: float = 100
    slippage: float | None = None


class NoteReq(BaseModel):
    text: str


def _slip(u: dict, s: float | None) -> float:
    return float(s) if s else float(u["settings"]["presets"][u["settings"]["preset"]]["slippage"])


@app.get("/api/health")
async def health():
    return {"ok": True, "paper_only": True, "feed": feed.status.get("source"), "updated": feed.status.get("updated"),
            "sol_usd": feed.sol_usd, "bot": auth.bot_may_poll(), "counts": {k: len(v) for k, v in feed.lists.items()},
            "pumpportal": feed.portal.status(), "helius": feed.helius.status()}


@app.get("/api/me")
async def me(cu=Depends(current_user)):
    u = store.user(cu["id"], cu.get("username"))
    return {"id": u["id"], "username": u["username"], "auth": cu["auth"], "balance_sol": u["balance_sol"],
            "sol_usd": feed.sol_usd, "sol_src": feed.sol_src, "settings": u["settings"], "paper_only": True}


@app.post("/api/settings")
async def settings(patch: dict, cu=Depends(current_user)):
    store.user(cu["id"])
    return {"settings": store.save_settings(cu["id"], patch)}


@app.post("/api/refill")
async def refill(body: Amount, cu=Depends(current_user)):
    return {"balance_sol": store.refill(cu["id"], body.amount)}


@app.post("/api/reset")
async def reset(cu=Depends(current_user)):
    store.reset(cu["id"])
    return {"balance_sol": store.user(cu["id"])["balance_sol"]}


@app.get("/api/pulse")
async def pulse(cu=Depends(current_user)):
    out = {k: [public_token(feed.tokens[m]) for m in feed.lists.get(k, []) if m in feed.tokens]
           for k in ("new", "stretch", "migrated")}
    return {"lists": out, "counts": {k: len(v) for k, v in out.items()}, "source": feed.status.get("source"),
            "updated": feed.status.get("updated"), "sol_usd": feed.sol_usd, "now_ms": int(time.time() * 1000)}


@app.get("/api/discover")
async def discover(cu=Depends(current_user)):
    toks = [public_token(feed.tokens[m]) for m in feed.lists.get("trending", []) if m in feed.tokens]
    gainers = sorted([public_token(t) for t in feed.tokens.values() if t.get("chg_h24") is not None and (t.get("liq_usd") or 0) > 5000],
                     key=lambda t: -(t["chg_h24"] or 0))[:15]
    return {"trending": toks, "gainers": gainers, "source": feed.status.get("source"), "now_ms": int(time.time() * 1000)}


@app.get("/api/search")
async def search(q: str, cu=Depends(current_user)):
    q = q.strip()
    if MINT_RE.match(q):
        t = feed.tokens.get(q) or await feed.quote(q)
        return {"results": [public_token(t)] if t else []}
    ql = q.lower()
    res = [public_token(t) for t in feed.tokens.values()
           if ql and (ql in (t.get("symbol") or "").lower() or ql in (t.get("name") or "").lower())]
    return {"results": res[:30]}


@app.get("/api/token/{mint}")
async def token(mint: str, cu=Depends(current_user)):
    if not MINT_RE.match(mint) and not mint.startswith("SAMPLE"):
        raise HTTPException(400, "Not a Solana mint address")
    t = await feed.quote(mint) if not mint.startswith("SAMPLE") else feed.tokens.get(mint)
    if not t:
        raise HTTPException(404, "Token not found on DexScreener/GeckoTerminal")
    if t.get("source") == "live" and (t.get("holders") is None or t.get("top10") is None):
        if feed.helius.enabled:
            info = await feed.helius.holders(mint)
            if info:
                feed.apply_holder_info(mint, info)
                t = feed.tokens.get(mint) or t
        if t.get("holders") is None and t.get("top10") is None:
            await feed.token_info(mint)
            t = feed.tokens.get(mint) or t
    if t.get("source") == "sample":
        t["price_sol"] = t["price_usd"] / feed.sol_usd
    pos = store.position(cu["id"], mint)
    if pos and t.get("price_usd"):
        pos["value_sol"] = pos["tokens"] * t["price_usd"] / feed.sol_usd
        pos["pnl_sol"] = pos["value_sol"] - pos["cost_sol"]
    return {"token": {**public_token(t), "price_sol": t.get("price_sol")}, "position": pos, "sol_usd": feed.sol_usd,
            "now_ms": int(time.time() * 1000)}


async def _tok_for_trade(mint: str) -> dict:
    if mint.startswith("SAMPLE"):
        t = feed.tokens.get(mint)
        if t:
            t["price_sol"] = t["price_usd"] / feed.sol_usd
        return t or {}
    t = await feed.quote(mint, max_age=3)
    if not t:
        raise HTTPException(404, "No live price for this mint")
    return t


@app.post("/api/buy")
async def buy(req: BuyReq, cu=Depends(current_user)):
    u = store.user(cu["id"])
    tok = await _tok_for_trade(req.mint)
    try:
        return store.buy(cu["id"], tok, req.sol, _slip(u, req.slippage), feed.sol_usd)
    except TradeError as e:
        raise HTTPException(400, str(e))


@app.post("/api/sell")
async def sell(req: SellReq, cu=Depends(current_user)):
    u = store.user(cu["id"])
    tok = await _tok_for_trade(req.mint)
    try:
        return store.sell(cu["id"], tok, req.pct, _slip(u, req.slippage), feed.sol_usd)
    except TradeError as e:
        raise HTTPException(400, str(e))


async def portfolio_data(uid: int) -> dict:
    u = store.user(uid)
    pos = store.positions(uid)
    prices = await feed.prices([p["mint"] for p in pos])
    total_val = 0.0
    total_cost = 0.0
    for p in pos:
        px = prices.get(p["mint"])
        p["price_usd"] = px
        p["value_sol"] = p["tokens"] * px / feed.sol_usd if px else None
        p["pnl_sol"] = (p["value_sol"] - p["cost_sol"]) if p["value_sol"] is not None else None
        p["pnl_pct"] = (p["pnl_sol"] / p["cost_sol"] * 100) if p["pnl_sol"] is not None and p["cost_sol"] else None
        total_val += p["value_sol"] or 0
        total_cost += p["cost_sol"]
    realized = store.realized(uid)
    equity = u["balance_sol"] + total_val
    return {"balance_sol": u["balance_sol"], "positions": pos, "positions_value_sol": total_val,
            "unrealized_sol": total_val - total_cost, "realized_sol": realized, "equity_sol": equity,
            "sol_usd": feed.sol_usd, "trades": store.trades(uid, 100)}


@app.get("/api/portfolio")
async def portfolio(cu=Depends(current_user)):
    return await portfolio_data(cu["id"])


@app.get("/api/agent")
async def agent_state(cu=Depends(current_user)):
    u = store.user(cu["id"])
    return {"agent": u["settings"]["agent"], "log": agent_log.get(cu["id"], []),
            "open": [p for p in store.positions(cu["id"]) if p["source"] == "agent"]}


@app.get("/api/notes")
async def notes(cu=Depends(current_user)):
    return {"notes": store.notes(cu["id"])}


@app.post("/api/notes")
async def add_note(n: NoteReq, cu=Depends(current_user)):
    if not n.text.strip():
        raise HTTPException(400, "Empty note")
    return store.add_note(cu["id"], n.text.strip())


@app.delete("/api/notes/{nid}")
async def del_note(nid: int, cu=Depends(current_user)):
    store.del_note(cu["id"], nid)
    return {"ok": True}


# ------------------------------------------------------------- static app
def _web_file(name: str, media: str):
    path = os.path.abspath(os.path.join(WEB_DIR, name))
    if not os.path.isfile(path):
        raise HTTPException(404, name)
    return FileResponse(path, media_type=media, headers={"Cache-Control": "no-cache"})


def _is_https(request: Request) -> bool:
    return request.url.scheme == "https" or request.headers.get("x-forwarded-proto", "").startswith("https")


def _set_session(resp, request: Request, uid: int, username: str | None, method: str):
    secure = _is_https(request)
    resp.set_cookie(auth.SESSION_COOKIE, auth.make_session(uid, username, method), max_age=auth.SESSION_TTL,
                    httponly=True, secure=secure, samesite="none" if secure else "lax", path="/")
    return resp


def _page(name: str, **subs) -> HTMLResponse:
    with open(os.path.join(WEB_DIR, name), encoding="utf-8") as f:
        html = f.read()
    for k, v in subs.items():
        html = html.replace("{{" + k + "}}", v)
    return HTMLResponse(html, headers={"Cache-Control": "no-store"})


@app.get("/")
async def index(request: Request):
    # The desk page itself is private: a valid session (or dev mode) gets the app; otherwise a tiny gate page
    # either exchanges Telegram Mini App initData for the app, or sends a normal browser to /login.
    if auth.user_from_request(request):
        return _web_file("index.html", "text/html")
    return _page("gate.html")


@app.post("/app-shell")
async def app_shell(request: Request, cu=Depends(current_user)):
    resp = _web_file("index.html", "text/html")
    return _set_session(resp, request, cu["id"], cu.get("username"), "webapp")


@app.get("/login")
async def login(request: Request, err: str = ""):
    m = auth.auth_mode()
    if auth.user_from_request(request):
        return RedirectResponse("/", 303)
    import html as _h
    widget = ""
    if m["telegram"] and m["bot_username"]:
        widget = ('<script async src="https://telegram.org/js/telegram-widget.js?22" data-telegram-login="'
                  + _h.escape(m["bot_username"]) + '" data-size="large" data-radius="10" '
                  'data-auth-url="/auth/telegram" data-request-access="read"></script>')
    elif m["telegram"]:
        widget = '<p class="muted">Telegram login is starting up; refresh in a moment.</p>'
    pw = ""
    if m["password"]:
        pw = ('<form method="post" action="/auth/password"><input type="password" name="password" '
              'placeholder="Access password" autocomplete="current-password" required><button>Sign in</button></form>')
    if not widget and not pw:
        widget = '<p class="muted">No sign-in method is configured (set TELEGRAM_BOT_TOKEN or ACCESS_PASSWORD).</p>'
    return _page("login.html", WIDGET=widget, PASSWORD=pw, ERROR=_h.escape(err))


@app.get("/auth/telegram")
async def auth_telegram(request: Request):
    u = auth.verify_login_widget(dict(request.query_params), BOT_TOKEN)
    if not u:
        return RedirectResponse("/login?err=Telegram+login+could+not+be+verified", 303)
    if not auth.is_allowed(u["id"]):
        return RedirectResponse("/login?err=This+desk+is+private", 303)
    return _set_session(RedirectResponse("/", 303), request, u["id"], u.get("username"), "widget")


@app.post("/auth/password")
async def auth_password(request: Request, password: str = Form("")):
    if BOT_TOKEN or not auth.check_password(password):
        await asyncio.sleep(1)
        return RedirectResponse("/login?err=Wrong+password", 303)
    return _set_session(RedirectResponse("/", 303), request, auth.password_user_id(), "owner", "password")


@app.get("/logout")
async def logout():
    resp = RedirectResponse("/login", 303)
    resp.delete_cookie(auth.SESSION_COOKIE, path="/")
    return resp


@app.get("/app.css")
async def app_css():
    return _web_file("app.css", "text/css")


@app.get("/app.js")
async def app_js():
    return _web_file("app.js", "text/javascript")


app.mount("/static", StaticFiles(directory=WEB_DIR), name="static")


@app.exception_handler(TradeError)
async def trade_err(_, e: TradeError):
    return JSONResponse({"detail": str(e)}, status_code=400)
