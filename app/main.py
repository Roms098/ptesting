"""DualDesk Paper: one backend serving the API, the Telegram Mini App and the bot.

PAPER TRADING ONLY. No wallets, no private keys, no on-chain transactions.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import time
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Form, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import devhistory, shield
from . import auth, secretslog
secretslog.install()
from .auth import BOT_TOKEN, DEV_AUTH, current_user
from .feeds import GT_PAGE, Feed, dedupe_pulse, public_token, set_gt_prio
from .skillgate import SkillGate
from .pricing import pool_empty
from .store import MAX_BALANCE, REFILL_SOL, Store, TradeError, price_problem

logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO"), format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("desk")
# httpx logs full request URLs, which contain the bot token for Telegram calls: keep it quiet.
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)

WEB_DIR = os.path.join(os.path.dirname(__file__), "..", "web")
MINT_RE = re.compile(r"^[1-9A-HJ-NP-Za-km-z]{32,44}$")

feed = Feed()
store = Store()
devhistory.attach(store)
shield.attach(store)         # Scam shield: skipped-for-rug coins that later rugged (read-only count)     # dev wallets that rugged coins before (rug filter flags their next coins)
agent_log: dict[int, list[dict]] = {}


def webapp_url() -> str:
    return (os.environ.get("WEBAPP_URL") or os.environ.get("RENDER_EXTERNAL_URL") or "").rstrip("/")


# ----------------------------------------------------------------- agent
from .agent import (AgentEngine, compute_signals, whale_mints, volume_breakout_mints,  # noqa: E402
                    liquidity_inflow_mints, social_mints)
from .chat import DeskChat, PERSONAS  # noqa: E402
from .grok_core import GrokCore  # noqa: E402
from . import real as realmod  # noqa: E402
from . import markets as marketsmod  # noqa: E402
from .smart import SmartTracker  # noqa: E402
from .heaters import rank_heaters  # noqa: E402
from .alerts import AlertTracker  # noqa: E402
from .coin import CoinData  # noqa: E402

HEAT_SINCE: dict = {}

engine = AgentEngine(store, feed)
chat = DeskChat(store, feed, engine)
from .fomolive import FomoLive, key as _fomo_key  # noqa: E402
fomo_live = FomoLive(feed)                   # 👥 optional: needs FOMO_API_KEY
from . import btcai as _btcai
from . import btcdesk as _btcdesk  # noqa: E402
btc_desk = _btcdesk.BtcDesk(feed.client)
from . import btcflow as _btcflow  # noqa: E402
btc_flow = _btcflow.Flow(feed.client)
btc_ai = _btcai.BtcAI(btc_desk, feed.client)     # ₿ BTC tab
smart = SmartTracker(store, feed, engine)
engine.smart_tracker = smart
engine.smart_bonus = smart.cfg()["bonus"]
alerts = AlertTracker(store, feed, engine, smart)
engine.alerts_tracker = alerts
coin = CoinData(feed, smart, store)
chat.coin = coin                            # 🕯 candles for Iris
feed.on_trade = lambda mint, tr: coin.remember_trades(mint, [tr])  # real-time PumpPortal swaps into orderflow tape
engine.guide_report = coin.report           # 📘 GMGN Guide preset: top wallet, top 10 and liquidity lock
engine.orderflow_fp = coin.orderflow_fp     # 📊 Orderflow preset: footprint of real swaps for entry/exit
from .rugrisk import RugRisk  # noqa: E402
from . import socials as _socials, rugrisk as _rugrisk, skills as _skills, thesis as _thesis  # noqa: E402
_socials.BOOK = _socials.SocialBook(store)
rugrisk_svc = RugRisk(store, feed, engine.rugs, engine, chat)
engine.chat = chat
grok = GrokCore(store, engine, chat, feed)   # Grok Core: owner-controlled AI core trader (PAPER only)
engine.grok = grok
chat.grok = grok
from .leaders import Leaders  # noqa: E402
leaders = Leaders(store, feed, smart, alerts, coin)
smart.leaders = leaders
chat.leaders = leaders      # 🔨 Dev Score
skill_gate = engine.skill_gate = SkillGate(chat, engine, smart)      # 🧠 Agent Skills check before paper buys
from .brackets import Brackets  # noqa: E402
brackets = chat.brackets = Brackets(store, feed, chat)   # 🦺 paper take profit / stop loss for your own buys
coin.leaders = leaders      # holder "Top" tags on the token page
realmod.FEED = feed

# 🧪 Lab inside the desk: background PAPER-only lab traders on their own DB (data/lab.db). Never trades, never
# touches agent settings. LAB_IN_DESK=0 turns it off.
from . import lablive  # noqa: E402


SYNC_EXTRA = {"arena11": "Lab arena bot", "arenarug": "Lab Arena #1 + rug variant"}   # auto-sync sources beyond the 6 traders


def _sync_lab_autosync(lab=None) -> int:
    """Apply newly promoted Lab champions to PAPER Agent for users who opted into auto-sync."""
    lab = lab or lab_live
    if not lablive.enabled() or lab is None or lab.engine is None:
        return 0
    from . import labpresets, labsim
    synced = 0
    for row in store.list_lab_autosync():
        if engine.cfg(row["user_id"])[0].get("mirror_only"):      # 🪞 Copy Lab: a Lab sync must not replace the preset
            continue
        trader = row.get("trader")
        if trader in SYNC_EXTRA:
            src = lab.sync_source(trader)
            if src is None or src[0] == row.get("last_pid"):
                continue
            key, kind, params = src
            uid = row["user_id"]
            engine.save_cfg(uid, labpresets.map_lab_trader(kind, params))
            store.update_lab_autosync_pid(uid, key)
            engine.log(uid, "preset", f"Auto-synced {SYNC_EXTRA[trader]} #{key} to Paper Agent")
            synced += 1
            continue
        if trader not in labsim.SPECS:
            continue
        try:
            champ = lab.engine.champion(trader)
        except Exception:  # noqa: BLE001
            continue
        if champ is None or champ.pid == row.get("last_pid"):
            continue
        uid = row["user_id"]
        mapped = labpresets.map_lab_trader(trader, champ.params)
        engine.save_cfg(uid, mapped)
        store.update_lab_autosync_pid(uid, champ.pid)
        label = labsim.LABELS.get(trader, trader)
        engine.log(uid, "preset", f"Auto-synced Lab {label} champion #{champ.pid} to Paper Agent")
        synced += 1
    return synced


lab_live = lablive.LabLive(feed, smart, alerts, heat_since=HEAT_SINCE, on_step=_sync_lab_autosync)
lab_live.fomo = fomo_live
lab_live.of_src = coin                        # 📊 Orderflow lab trader: same footprint source as the Agent
lab_live.rug_look = engine.rugs                  # 🧭 ofall buys only after this rug check ran and passed
engine.mirror_source = lambda: lab_live.arena if lablive.enabled() else None
engine.lab_cands = lambda: lab_live._last_c                                   # 🪞 Copy Lab card: what the bots looked at last
engine.lab_source = lambda: lab_live.engine if lablive.enabled() else None     # 📊 Orderflow bots' Copy buys


# --------------------------------------------------------------- lifespan
@asynccontextmanager
async def lifespan(app: FastAPI):
    if lablive.enabled():
        try:
            lab_live.start()
        except Exception:  # noqa: BLE001
            log.exception("lab module failed to start")
    feed.start()
    engine.start()
    chat.start()
    grok.start()
    btc_ai.start()
    rugrisk_svc.start()
    smart.start()
    brackets.start()
    skill_gate.start()
    fomo_live.start()
    tasks = []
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
                feed.watch_mints = set(store.held_mints()) | engine.scanned_mints() | fomo_live.watch() | lab_live.crowd_held() | lab_live.watching()   # + 🔎 watched scans, 👥 FOMO
            except Exception:  # noqa: BLE001
                log.exception("watch_mints")
            await asyncio.sleep(10)
    tasks.append(asyncio.create_task(_watch_held()))
    alerts.start()
    leaders.start()
    if auth.bot_may_poll():
        from .bot import start_bot
        bot_obj, task = await start_bot(BOT_TOKEN, store, feed, webapp_url())
        tasks.append(task)

        async def _notify(uid, text):
            if auth.is_allowed(uid) and auth.ALLOWED_IDS:
                try:
                    await bot_obj.send(uid, text)
                except Exception:  # noqa: BLE001
                    pass
        engine.notifier = _notify
    else:
        log.warning("Bot polling OFF (needs TELEGRAM_BOT_TOKEN + RUN_BOT=1 + ALLOWED_TELEGRAM_IDS). Auth: %s", auth.auth_mode())
    yield
    await lab_live.stop()
    await engine.stop()
    await chat.stop()
    await grok.stop()
    await btc_ai.stop()
    await rugrisk_svc.stop()
    await smart.stop()
    await brackets.stop()
    await skill_gate.stop()
    await fomo_live.stop()
    await leaders.stop()
    for t in tasks:
        t.cancel()
    if bot_obj:
        await bot_obj.client.aclose()
    await feed.stop()


app = FastAPI(title="PYDEX Paper", lifespan=lifespan)
@app.get("/api/heat/log")
async def heat_log(cu=Depends(current_user)):
    """Read-only: when each coin first heated under the legacy 🔥 score vs the ⚡ fast-heat blend (measurement)."""
    from . import heaters
    return heaters.heat_log()


@app.get("/api/lab")
async def lab_view(cu=Depends(current_user)):
    """Read-only view of the in-desk lab for the 🧪 Lab tab."""
    sub = store.get_lab_autosync(cu["id"])
    autosync_trader = sub["trader"] if sub else None
    if not lablive.enabled():
        return {"paper_only": True, "enabled": False, "autosync_trader": autosync_trader, "traders": []}
    v = await asyncio.to_thread(lab_live.view)
    v["autosync_trader"] = autosync_trader
    _mcfg = engine.cfg(cu["id"])[0]
    v["mirror_arena"] = bool(_mcfg.get("mirror_arena"))
    v["mirror_slot"] = int(_mcfg.get("mirror_slot") or 11)
    v["mirror_slots"] = list(engine._mirror_slots(_mcfg))    # every top-5 seat the Agent is copying right now
    v["mirror_lab"] = list(_mcfg.get("mirror_lab") or [])    # 📊 Orderflow lab bots the Agent is copying
    return FastJSON(v)


@app.get("/api/lab/report")
async def lab_report_view(cu=Depends(current_user)):
    """Read-only 📋 Lab report: a verdict per PAPER bot, and the same as text to copy."""
    if not lablive.enabled() or lab_live.engine is None:
        return {"enabled": False}
    return {**await asyncio.to_thread(lab_live.report), "enabled": True}


@app.get("/api/lab/arena")
async def lab_arena_view(cu=Depends(current_user)):
    """Read-only leaderboard of the 16-bot PAPER scalper arena in the Lab."""
    if not lablive.enabled() or lab_live.engine is None or lab_live.arena is None:
        return {"paper_only": True, "enabled": False, "leaderboard": []}
    v = await asyncio.to_thread(lab_live.arena.view)
    v["enabled"] = True
    return v


@app.get("/api/lab/featuretest")
async def lab_featuretest_view(cu=Depends(current_user)):
    """Read-only 🧬 Feature of the day pair: today's feature, control vs test today, and past days. PAPER only."""
    fa = getattr(lab_live, "featarena", None) if lablive.enabled() else None
    if fa is None:
        return {"paper_only": True, "enabled": False}
    return await asyncio.to_thread(fa.view)


class ArenaApplyReq(BaseModel):
    slot: int | None = None


@app.post("/api/lab/arena/apply")
async def lab_arena_apply(body: ArenaApplyReq | None = None, cu=Depends(current_user)):
    """Copy the best arena bot's settings (or one named bot slot's) onto this user's PAPER Agent (only when the user taps the button)."""
    if not lablive.enabled() or lab_live.engine is None or lab_live.arena is None:
        raise HTTPException(400, "Lab is not running")
    from . import labpresets
    best = lab_live.arena.best_params(body.slot if body else None)
    if not best:
        raise HTTPException(400, "Arena has no bots" if not (body and body.slot) else f"Arena has no bot #{body.slot}")
    slot, params = best
    saved = engine.save_cfg(cu["id"], labpresets.map_lab_trader("scalper", params))
    engine.log(cu["id"], "preset", f"Copied Lab arena scalper bot #{slot} to Paper Agent")
    return {"ok": True, "paper_only": True, "bot": slot, "label": "Arena best scalper", "config": saved}


class LabApplyReq(BaseModel):
    trader: str


@app.post("/api/lab/apply")
async def lab_apply(body: LabApplyReq, cu=Depends(current_user)):
    """Copy a Lab trader's current champion settings onto this user's PAPER Agent."""
    if not lablive.enabled() or lab_live.engine is None:
        raise HTTPException(400, "Lab is not running")
    from . import labpresets, labsim
    trader = (body.trader or "").strip().lower()
    if trader not in labsim.SPECS:
        raise HTTPException(400, f"Unknown lab trader: {trader}")
    if trader in labsim.COPY_ONLY:
        raise HTTPException(400, labsim.COPY_ONLY[trader] + ". Use Copy buys for this bot")
    champ = lab_live.engine.champion(trader)
    mapped = labpresets.map_lab_trader(trader, champ.params)
    saved = engine.save_cfg(cu["id"], mapped)
    label = labsim.LABELS.get(trader, trader)
    engine.log(cu["id"], "preset", f"Copied Lab {label} champion #{champ.pid} to Paper Agent")
    return {"ok": True, "paper_only": True, "trader": trader, "label": label, "pid": champ.pid, "config": saved}


class LabAutosyncReq(BaseModel):
    trader: str | None = None


@app.get("/api/lab/autosync")
async def lab_autosync_get(cu=Depends(current_user)):
    """Return this user's PAPER-only Lab auto-sync subscription."""
    sub = store.get_lab_autosync(cu["id"])
    return {
        "paper_only": True,
        "trader": sub["trader"] if sub else None,
        "last_pid": sub["last_pid"] if sub else None,
    }


class LabBotReq(BaseModel):
    trader: str
    on: bool


@app.post("/api/lab/bot")
async def lab_bot_set(body: LabBotReq, cu=Depends(current_user)):
    """Remove a Lab bot (on=false) or bring it back. Paper only. Its trades stay saved."""
    if not lablive.enabled() or lab_live.engine is None:
        raise HTTPException(503, "The Lab is not running")
    from . import labsim
    if body.trader not in labsim.ORDER or body.trader in labsim.RETIRED:
        raise HTTPException(400, "No such bot in the Lab")
    lab_live.engine.set_bot(body.trader, body.on)
    return {"ok": True, "paper_only": True, "trader": body.trader, "on": body.on, "label": labsim.LABELS[body.trader]}


class LabRugGuardReq(BaseModel):
    on: bool


@app.post("/api/lab/rugguard")
async def lab_rug_guard_set(body: LabRugGuardReq, cu=Depends(current_user)):
    """🛡 Rug guard after a buy, on / off for every Lab bot (paper only). The dev ban before a buy is separate and always on."""
    if not lablive.enabled() or lab_live.engine is None:
        raise HTTPException(503, "The Lab is not running")
    return {"ok": True, "paper_only": True, "enabled": lab_live.set_rug_guard(body.on)}


@app.post("/api/lab/autosync")
async def lab_autosync_set(body: LabAutosyncReq, cu=Depends(current_user)):
    """Enable (for one Lab trader) or disable (trader=null) PAPER-only Lab auto-sync."""
    trader = (body.trader or "").strip().lower() if body.trader else None
    if not trader:
        store.set_lab_autosync(cu["id"], None, None)
        return {"ok": True, "paper_only": True, "trader": None, "label": None, "last_pid": None}
    from . import labsim
    if trader in SYNC_EXTRA:      # applies on the next lab tick (last_pid None), then follows changes
        res = store.set_lab_autosync(cu["id"], trader, None)
        return {"ok": True, "paper_only": True, "trader": trader, "label": SYNC_EXTRA[trader], "last_pid": None}
    if trader not in labsim.SPECS:
        raise HTTPException(400, f"Unknown lab trader: {trader}")
    if trader in labsim.COPY_ONLY:
        raise HTTPException(400, labsim.COPY_ONLY[trader] + ". Use Copy buys for this bot")
    last_pid = None
    if lablive.enabled() and lab_live.engine is not None:
        try:
            champ = lab_live.engine.champion(trader)
            last_pid = champ.pid if champ is not None else None
        except Exception:  # noqa: BLE001
            last_pid = None
    res = store.set_lab_autosync(cu["id"], trader, last_pid)
    label = labsim.LABELS.get(trader, trader)
    return {"ok": True, "paper_only": True, "trader": trader, "label": label, "last_pid": res["last_pid"]}



# ------------------------------------------------------------------- API
class Amount(BaseModel):
    amount: float = REFILL_SOL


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
    # Get SOL: exactly +1 paper SOL per tap (any larger amount is clamped), balance capped at MAX_BALANCE. Paper only.
    before = store.user(cu["id"])["balance_sol"]
    bal = store.refill(cu["id"], min(max(0.0, body.amount or 0.0), REFILL_SOL))
    return {"balance_sol": bal, "added": round(bal - before, 6), "cap": MAX_BALANCE}


@app.post("/api/reset")
async def reset(cu=Depends(current_user)):
    store.reset(cu["id"])
    return {"balance_sol": store.user(cu["id"])["balance_sol"]}


class FastJSON(JSONResponse):
    """For the answers the page asks for every few seconds: FastAPI walks a returned dict value by value in Python, which was
    the desk's biggest CPU cost. Same JSON; its encoder only runs for values plain JSON can't hold."""

    def render(self, content) -> bytes:
        return json.dumps(content, ensure_ascii=False, allow_nan=False, separators=(",", ":"), default=jsonable_encoder).encode()


PULSE_SIGNAL_CAP = int(os.environ.get("PULSE_SIGNAL_CAP", "200"))   # whale/volume/liquidity/social/heaters tabs (was 60)


@app.get("/api/pulse")
async def pulse(cu=Depends(current_user)):
    lists = {k: [m for m in feed.lists.get(k, []) if m in feed.tokens] for k in ("new", "stretch", "migrated", "trending")}
    smart_list = smart.recent_buys(hours=24)
    lists["smart"] = [x["mint"] for x in smart_list if x["mint"] in feed.tokens]
    smart_mints = {x["mint"] for x in smart_list}
    try:
        held = {p["mint"] for p in store.positions(cu["id"])}
    except Exception:  # noqa: BLE001
        held = set()
    live = {m: t for m, t in feed.tokens.items() if t.get("source") != "sample"}
    sig = compute_signals(live)
    # search-node tabs (same logic the agent scans), strongest first
    lists["whale"] = whale_mints(live)[:PULSE_SIGNAL_CAP]
    lists["volume"] = volume_breakout_mints(live)[:PULSE_SIGNAL_CAP]
    lists["liquidity"] = liquidity_inflow_mints(live)[:PULSE_SIGNAL_CAP]
    lists["social"] = social_mints(live)[:PULSE_SIGNAL_CAP]
    lists["heaters"] = rank_heaters(live, HEAT_SINCE)[:PULSE_SIGNAL_CAP]

    built: dict = {}                     # a coin can sit in several lists: build it once per answer

    def pub(m):
        if m not in built:
            built[m] = {**public_token(feed.tokens[m]), "sig": sig.get(m, {})}
        return built[m]
    out = {}
    for k, v in lists.items():
        if k in ("smart", "whale", "volume", "liquidity", "social", "heaters", "trending"):
            ordered = list(v)
        else:
            ordered = sorted(v, key=lambda m: -(feed.tokens[m].get("smart") or 0))
        # display-layer dedup: repeated mints + copycat launches with the same symbol+name (feed.tokens untouched)
        ordered = dedupe_pulse(ordered, feed.tokens, held=held, smart_mints=smart_mints)
        out[k] = [pub(m) for m in ordered]
    return FastJSON({"lists": out, "counts": {k: len(v) for k, v in out.items()}, "source": feed.status.get("source"),
                     "updated": feed.status.get("updated"), "sol_usd": feed.sol_usd, "now_ms": int(time.time() * 1000),
                     "smart_ok": smart.enabled})


@app.get("/api/markets")
async def markets(cu=Depends(current_user)):
    store.user(cu["id"])
    return await marketsmod.payload(feed)


@app.get("/api/discover")
async def discover(cu=Depends(current_user)):
    seen, toks = set(), []
    for lst in ("new", "stretch", "migrated", "trending"):
        for m in feed.lists.get(lst, []):
            if m in seen or m not in feed.tokens:
                continue
            if feed.tokens[m].get("source") == "sample":
                continue
            seen.add(m)
            toks.append(public_token(feed.tokens[m]))
    gainers = sorted([t for t in toks if t.get("chg_h24") is not None and (t.get("liq_usd") or 0) > 5000],
                     key=lambda t: -(t["chg_h24"] or 0))[:15]
    trending = [public_token(feed.tokens[m]) for m in feed.lists.get("trending", []) if m in feed.tokens and m in seen]
    return {"tokens": toks, "trending": trending, "gainers": gainers, "source": feed.status.get("source"), "now_ms": int(time.time() * 1000)}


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


@app.get("/api/btc")
async def api_btc(tf: str = "15m", coin: str = "BTC", cu=Depends(current_user)):
    if tf not in _btcdesk.TFS or coin not in _btcdesk.COINS:
        raise HTTPException(400, "Pick a coin from the list and 5m, 15m or 1h")
    try:
        return FastJSON(await btc_desk.chart(tf, coin))
    except Exception as e:  # noqa: BLE001
        log.warning("btc chart: %s", e)
        raise HTTPException(502, "Binance did not answer. Trying again soon.")


@app.get("/api/btc/flow")
async def api_btc_flow(tf: str = "15m", coin: str = "BTC", cu=Depends(current_user)):
    if tf not in _btcdesk.TFS or coin not in _btcdesk.COINS:
        raise HTTPException(400, "Pick a coin from the list and 5m, 15m or 1h")
    try:
        return FastJSON(await btc_flow.get(coin, tf))
    except Exception as e:  # noqa: BLE001
        log.warning("btc flow: %s", e)
        raise HTTPException(502, "Binance did not answer. Trying again soon.")


@app.get("/api/btc/breakout")
async def api_btc_breakout(cu=Depends(current_user)):
    try:
        return await btc_desk.breakout()
    except Exception as e:  # noqa: BLE001
        log.warning("btc breakout: %s", e)
        raise HTTPException(502, "Binance did not answer. Trying again soon.")


@app.get("/api/btc/ai")
async def api_btc_ai(cu=Depends(current_user)):
    return btc_ai.state()


@app.post("/api/btc/ai")
async def api_btc_ai_do(body: dict, cu=Depends(current_user)):
    """{"on": true|false} switches it, {"ask": "ETH"} asks for one opinion now. Both spend the owner's Anthropic credit."""
    if body.get("ask") in _btcdesk.COINS:
        try:
            await btc_ai.test(body["ask"])
        except RuntimeError as e:
            raise HTTPException(400, str(e))
        except Exception as e:  # noqa: BLE001
            log.warning("btc ai: %s", type(e).__name__)
            raise HTTPException(502, "The candles could not be loaded. Try again soon.")
    elif isinstance(body.get("on"), bool):
        if body["on"] and not _btcai.has_key():
            raise HTTPException(400, "No API key yet.")
        btc_ai.switch(body["on"])
    return btc_ai.state()


@app.get("/api/btc/prompt")
async def api_btc_prompt(coin: str = "BTC", cu=Depends(current_user)):
    if coin not in _btcdesk.COINS:
        raise HTTPException(400, "Pick a coin from the list")
    try:
        return {"text": await btc_ai.prompt(coin)}
    except Exception as e:  # noqa: BLE001
        log.warning("btc prompt: %s", type(e).__name__)
        raise HTTPException(502, "Binance did not answer. Try again soon.")


@app.get("/api/btc/news")
async def api_btc_news(coin: str = "BTC", cu=Depends(current_user)):
    return await btc_desk.news(coin)


@app.get("/api/skills")
async def api_skills(cu=Depends(current_user)):
    return {"skills": _skills.listing()}


@app.get("/api/skills/check")
async def api_skills_check(q: str, cu=Depends(current_user)):
    if not q.strip() or len(q) > 64:
        raise HTTPException(400, "Type a coin name or address")
    return await _skills.run(chat, cu["id"], q)


class ThesisReq(BaseModel):
    text: str = ""
    coin: str = ""
    fomo: bool = False      # get the theses from the FOMO app instead of a paste


@app.post("/api/thesis")
async def api_thesis(req: ThesisReq, cu=Depends(current_user)):
    """📝 Bullish or not, next to the coin's real numbers. Information only."""
    if req.fomo and not _fomo_key():
        raise HTTPException(400, "No FOMO key yet. Put FOMO_API_KEY in the .env file and restart the desk")
    if req.fomo and not req.coin.strip():
        raise HTTPException(400, "Type a coin name or address first")
    if not req.fomo and not req.text.strip() or len(req.text) > _thesis.MAX_TEXT:
        raise HTTPException(400, f"Paste a thesis, up to {_thesis.MAX_TEXT} letters")
    if len(req.coin) > 64:
        raise HTTPException(400, "Type a coin name or address")
    return await _thesis.run(chat, cu["id"], req.text, req.coin, fomo_live if req.fomo else None)


@app.get("/api/fomo/live")
async def api_fomo_live(cu=Depends(current_user)):
    return fomo_live.view()


@app.get("/api/rug/{mint}")
async def api_rug(mint: str, cu=Depends(current_user)):
    t = feed.tokens.get(mint)
    if not t:
        raise HTTPException(404, "unknown token")
    a = _rugrisk.assess_tok(t)
    return {"mint": mint, "symbol": t.get("symbol"), **{k: a[k] for k in ("level", "score", "reasons", "not_checked", "partial", "signals", "socials")}}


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
        pos["value_sol"] = 0.0 if pool_empty(t) else pos["tokens"] * t["price_usd"] / feed.sol_usd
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
        raise HTTPException(400, {"msg": str(e), "impact_pct": e.impact_pct,
                                  "can_writeoff": e.impact_pct is not None and e.impact_pct >= 95})


@app.post("/api/writeoff")
async def writeoff(req: SellReq, cu=Depends(current_user)):
    """Close a paper position after a rug: credit the simulated pool output (or 0)."""
    tok = feed.tokens.get(req.mint) or {"mint": req.mint}
    try:
        q = await feed.quote(req.mint, max_age=15)
        if q:
            tok = q
    except Exception:  # noqa: BLE001
        pass
    if not tok.get("price_sol") and tok.get("price_usd") and feed.sol_usd:
        tok["price_sol"] = tok["price_usd"] / feed.sol_usd
    tok.setdefault("mint", req.mint)
    try:
        return store.write_off(cu["id"], tok, feed.sol_usd, source="manual")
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
        empty = pool_empty(feed.tokens.get(p["mint"]) or {})        # drained: worth nothing, whatever the last price says
        p["value_sol"] = 0.0 if empty else p["tokens"] * px / feed.sol_usd if px else None
        if px and not empty and price_problem(feed.tokens.get(p["mint"]) or {}, p["value_sol"] / (p["cost_sol"] or 1e-9)):
            p["value_sol"] = None                 # a wrong price is not profit: count the trade at its cost until it is right
            total_val += p["cost_sol"]
        p["pnl_sol"] = (p["value_sol"] - p["cost_sol"]) if p["value_sol"] is not None else None
        p["pnl_pct"] = (p["pnl_sol"] / p["cost_sol"] * 100) if p["pnl_sol"] is not None and p["cost_sol"] else None
        total_val += p["value_sol"] or 0
        total_cost += p["cost_sol"]
    realized = store.realized(uid)
    equity = u["balance_sol"] + total_val
    return {"balance_sol": u["balance_sol"], "positions": pos, "positions_value_sol": total_val,
            "unrealized_sol": total_val - total_cost, "realized_sol": realized, "equity_sol": equity,
            "sol_usd": feed.sol_usd, "trades": store.trades(uid, 100), **store.sell_counts(uid)}


@app.get("/api/alerts/hitrate")
async def alerts_hitrate(cu=Depends(current_user)):
    d = alerts.stats()
    # the agent's own paper PnL for trades it opened on an alert (Trade on alerts)
    d["agent_pnl"] = [x for x in engine.src_stats(cu["id"], []) if x["src"].startswith("alert:") and x["trades"]]
    return d


@app.get("/api/alerts/feed")
async def alerts_feed(src: str = "all", sort: str = "new", dropped: int = 0, min_runner: float = 0, cu=Depends(current_user)):
    return alerts.feed_view(src if src in ("early", "heaters", "smart") else "all", sort if sort in ("best", "runner") else "new",
                            show_dropped=bool(dropped), min_runner=max(0.0, min(100.0, min_runner)))


@app.get("/api/alerts/runner")
async def alerts_runner(cu=Depends(current_user)):
    """The runner fingerprint: learned weights, how many runners/duds it was fit on, and what separates them."""
    return alerts.runner_report()


def _coin_mint(mint: str) -> str:
    if not MINT_RE.match(mint):
        raise HTTPException(400, "Not a Solana mint address")
    return mint


@app.get("/api/coin/{mint}")
async def coin_overview(mint: str, cu=Depends(current_user)):
    d = await coin.overview(_coin_mint(mint))
    if isinstance(d, dict):
        d = {**d, "runner": alerts.coin_runner(mint)}
        if feed.tokens.get(mint):
            d["rug_risk"] = _rugrisk.badge(feed.tokens[mint])   # not cached with the overview: live score for coins that never alerted
        from . import orderflow as _ofa
        d["auto_tf"] = _ofa.tf_for_token(feed.tokens.get(_coin_mint(mint)))   # chart / footprint timeframe by coin age
    return d


@app.get("/api/coin/{mint}/chart")
async def coin_chart(mint: str, tf: str = "15", cu=Depends(current_user)):
    m = _coin_mint(mint)
    if tf == "auto":                       # first load: the timeframe for the coin's age, so nothing is loaded twice
        from . import orderflow as _oft
        tf = _oft.tf_for_token(feed.tokens.get(m))
    set_gt_prio(GT_PAGE)
    d = await coin.candles(m, tf, ui=True)
    try:
        d["signals"] = await coin.signals(m, d["tf"], d)
    except Exception as e:  # noqa: BLE001
        log.warning("chart signals: %s", e)
        d["signals"] = []
    return d


@app.get("/api/coin/{mint}/trades")
async def coin_trades(mint: str, cu=Depends(current_user)):
    set_gt_prio(GT_PAGE)
    return await coin.trades(_coin_mint(mint), ui=True)


@app.get("/api/agent/scan/{mint}")
async def agent_scan(mint: str, cu=Depends(current_user)):
    """Coin scanner: paste a CA and get the Agent's own verdict on it with the user's current settings (same
    evaluate() the scanner uses on Pulse coins), plus the rug rating. Read-only: never buys."""
    from .agent import evaluate, scaled_cfg
    m = _coin_mint(mint.strip())
    t = feed.tokens.get(m) or await feed.quote(m)
    if not t:
        raise HTTPException(404, "Token not found on DexScreener/GeckoTerminal")
    if t.get("holders") is None and feed.helius.enabled:       # holder checks need data; fetch once if missing
        info = await feed.helius.holders(m)
        if info:
            feed.apply_holder_info(m, info)
            t = feed.tokens.get(m) or t
    cfg, _ = engine.cfg(cu["id"])
    if cfg.get("guide_on") and m in feed.tokens:
        await engine.guide_fetch(m, scaled_cfg(cfg, feed.sol_usd), early_s=15)
        t = feed.tokens[m]
        t["smart_hold"] = engine._smart_holding().get(m, 0)
    ev = evaluate(t, scaled_cfg(cfg, feed.sol_usd))
    rug = _rugrisk.assess_tok(t)
    return {"token": public_token(t), "preset": cfg.get("preset"), "min_score": cfg.get("min_score"), **ev,
            "rug": {k: rug.get(k) for k in ("level", "score", "reasons")}, "rugcheck": _rc_summary(await coin.report(m)),
            "watching": m in engine.scanned(cu["id"]),
            "running": bool(engine.cfg(cu["id"])[1])}


def _rc_summary(rc: dict | None) -> dict | None:
    """RugCheck.xyz full report -> the parts its site leads with: score (higher = riskier), LP locked %, mint/freeze
    authority, and the risk list. None when RugCheck has nothing (very new coin, API down)."""
    if not isinstance(rc, dict) or not rc:
        return None
    lp = None
    for mk in rc.get("markets") or []:
        v = ((mk or {}).get("lp") or {}).get("lpLockedPct")
        if isinstance(v, (int, float)):
            lp = max(lp or 0, float(v))
    risks = [{"name": r.get("name"), "level": r.get("level"), "desc": r.get("description")}
             for r in (rc.get("risks") or []) if isinstance(r, dict) and r.get("name")][:8]
    return {"score": rc.get("score_normalised", rc.get("score")), "lp_locked_pct": lp,
            "mint_auth": bool(rc.get("mintAuthority")), "freeze_auth": bool(rc.get("freezeAuthority")),
            "rugged": bool(rc.get("rugged")), "risks": risks}


class ScanWatch(BaseModel):
    on: bool = True


@app.post("/api/agent/scan/{mint}/watch")
async def agent_scan_watch(mint: str, req: ScanWatch, cu=Depends(current_user)):
    """Watch a scanned coin: the Agent adds it as an extra source for 2 h and buys it only if it passes."""
    m = _coin_mint(mint.strip())
    if req.on:
        t = feed.tokens.get(m) or await feed.quote(m)
        if not t:
            raise HTTPException(404, "Token not found on DexScreener/GeckoTerminal")
        feed.watch_mints = set(feed.watch_mints) | {m}       # start refreshing it now, not in 10 s
    return {"scanned": engine.scan_watch(cu["id"], m, req.on)}


@app.get("/api/agent/buynow")
async def agent_buynow_list(cu=Depends(current_user)):
    """🔔 Coins this user asked the Agent to auto-buy on the Trade screen's BUY NOW call (paper)."""
    return {"buynow": engine.buynow_view(cu["id"]), "running": engine.cfg(cu["id"])[1]}


@app.post("/api/agent/buynow/{mint}")
async def agent_buynow_watch(mint: str, req: ScanWatch, cu=Depends(current_user)):
    """Start / stop watching a coin for BUY NOW: the Agent buys it once (preset size, any preset) when the orderflow
    call says BUY NOW and the rug checks pass, then its normal exits manage it. Watches last 2 h. PAPER only."""
    m = _coin_mint(mint.strip())
    if req.on:
        t = feed.tokens.get(m) or await feed.quote(m)
        if not t:
            raise HTTPException(404, "Token not found on DexScreener/GeckoTerminal")
        feed.watch_mints = set(feed.watch_mints) | {m}       # keep its price and swap tape fresh from now on
    return {"buynow": engine.buynow_watch(cu["id"], m, req.on), "running": engine.cfg(cu["id"])[1]}


@app.get("/api/coin/{mint}/live")
async def coin_live(mint: str, since: float = 0, cu=Depends(current_user)):
    """Live trades feed: swaps newer than `since` from the in-memory tape (no outside API call). Polling it marks
    the coin as viewed so PumpPortal streams its swaps."""
    m = _coin_mint(mint)
    feed.viewing[m] = time.time()
    return coin.live(m, since)


@app.get("/api/coin/{mint}/orderflow")
async def coin_orderflow(mint: str, tf: str = "1", bars: int = 30, cu=Depends(current_user)):
    """Footprint + orderflow overlays from real swaps, plus this user's open paper position lines (entry/SL/TP)."""
    from . import orderflow as _of
    m = _coin_mint(mint)
    if tf == "auto":
        tf = _of.tf_for_token(feed.tokens.get(m))
    set_gt_prio(GT_PAGE)
    d = await coin.orderflow(m, tf, bars)
    d["position"] = None
    try:
        pos = store.position(cu["id"], m)
        if pos and pos.get("tokens"):
            with store.lock:
                r = store.db.execute("SELECT * FROM agent_pos WHERE user_id=? AND mint=?", (cu["id"], m)).fetchone()
            ap = dict(r) if r else None
            ecfg = None
            if ap:
                cfg, _ = engine.cfg(cu["id"])
                try:
                    snap = json.loads(ap["snap"]) if ap.get("snap") else None
                except (TypeError, ValueError):
                    snap = None
                ecfg = {**cfg, **(snap or engine.snap_for(cfg))}     # read-only: never writes the snapshot
            d["position"] = _of.position_levels(pos, ap, ecfg, coin.supply(m), feed.sol_usd)
    except Exception as e:  # noqa: BLE001
        log.warning("orderflow position lines: %s", e)
    d["now"] = _of_now(d)
    return d


def _of_now(d: dict) -> dict | None:
    """BUY NOW / SELL NOW / WAIT from the same rules the 📊 Orderflow preset trades on (entry_signal / exit_signal with
    that preset's of_* settings), on the footprint just built. Informational: paper desk, nothing is traded here."""
    from . import orderflow as _of
    from .agent import default_cfg
    try:
        ocfg = {k: v for k, v in default_cfg("orderflow").items() if k.startswith("of_")}
        fp = {"tick": d.get("tick"), "bars": d.get("bars") or []}
        ex = _of.exit_signal(fp, ocfg)
        if ex:
            return {"action": "sell", "why": ex}
        ok, why = _of.entry_signal(fp, ocfg)
        return {"action": "buy" if ok else "wait", "why": why.replace("orderflow: ", "")}
    except Exception as e:  # noqa: BLE001
        log.warning("orderflow now: %s", e)
        return None


@app.get("/api/portfolio")
async def portfolio(cu=Depends(current_user)):
    return await portfolio_data(cu["id"])


from .real import make_router  # noqa: E402

app.include_router(make_router(current_user, store))
from . import shadowlive  # noqa: E402
shadow = shadowlive.Shadow(store, lambda uid: engine.cfg(uid)[0])
app.include_router(shadowlive.make_router(current_user, shadow, lambda uid: engine.cfg(uid)[0]))


@app.get("/api/agent")
async def agent_state(cu=Depends(current_user)):
    store.user(cu["id"])
    return FastJSON(engine.view(cu["id"]))


@app.post("/api/agent/settings")
async def agent_settings(patch: dict, cu=Depends(current_user)):
    return {"cfg": engine.save_cfg(cu["id"], patch)}


@app.post("/api/agent/start")
async def agent_start(cu=Depends(current_user)):
    store.user(cu["id"])
    engine.set_running(cu["id"], True)
    return engine.view(cu["id"])


@app.post("/api/agent/resume")
async def agent_resume(cu=Depends(current_user)):
    """Clear a loss-streak pause (new entries start again; the streak counts from now)."""
    engine.resume(cu["id"])
    return engine.view(cu["id"])


@app.post("/api/agent/stop")
async def agent_stop(cu=Depends(current_user)):
    engine.set_running(cu["id"], False, "stopped by you")
    return engine.view(cu["id"])


@app.post("/api/agent/reset")
async def agent_reset(cu=Depends(current_user)):
    return {"cfg": engine.reset_cfg(cu["id"])}


@app.get("/api/grok")
async def grok_get(cu=Depends(current_user)):
    """Grok Core status (never includes the API key)."""
    store.user(cu["id"])
    return grok.status(cu["id"])


@app.get("/api/grok/log")
async def grok_log_get(limit: int = 100, cu=Depends(current_user)):
    """Grok Core history, newest first. Reads the saved log only: never calls xAI."""
    return {"log": grok.log_rows(cu["id"], limit)}


@app.post("/api/grok")
async def grok_set(body: dict, cu=Depends(current_user)):
    """Owner control: state running|paused|stopped and the entry_gate / exit_gate / auto_tune / x_search toggles."""
    body = body or {}
    uid = cu["id"]
    store.user(uid)
    if "state" in body:
        st = str(body["state"])
        if st not in ("running", "paused", "stopped"):
            raise HTTPException(400, "state must be running, paused or stopped")
        if st != grok.get(uid)["state"]:
            grok.set_state(uid, st)
            chat.post(uid, "grok", {"running": "Grok Core running.", "paused": "Grok Core paused. The paper desk keeps running normally.",
                                    "stopped": "Grok Core stopped. The paper desk keeps running normally on its current settings."}[st])
    patch = {k: bool(body[k]) for k in ("entry_gate", "exit_gate", "auto_tune", "x_search") if k in body}
    if "tune_interval_s" in body:
        try:
            patch["tune_interval_s"] = float(body["tune_interval_s"])
        except (TypeError, ValueError):
            raise HTTPException(400, "tune_interval_s must be a number")
    if patch:
        grok.update(uid, **patch)
    return grok.status(uid)


@app.post("/api/grok/tune")
async def grok_tune(cu=Depends(current_user)):
    """One Grok review/tune right now (only while Grok is running and XAI_API_KEY is set)."""
    uid = cu["id"]
    st = grok.status(uid)
    if st["state"] != "running" or not st["has_key"]:
        raise HTTPException(409, "Grok Core must be running with XAI_API_KEY set")
    res = await grok.tune(uid, manual=True)
    return {**res, "status": grok.status(uid)}


@app.get("/api/chat")
async def chat_get(cu=Depends(current_user)):
    store.user(cu["id"])
    return {"messages": chat.messages(cu["id"]), "personas": PERSONAS, "banter": chat.banter_on(cu["id"])}


@app.post("/api/chat/banter")
async def chat_banter(body: dict, cu=Depends(current_user)):
    on = chat.set_banter(cu["id"], bool(body.get("banter", True)))
    return {"banter": on}


@app.post("/api/chat")
async def chat_ask(body: dict, cu=Depends(current_user)):
    text = str((body or {}).get("text") or "").strip()
    if not text:
        raise HTTPException(400, "Empty question")
    store.user(cu["id"])
    added = await chat.ask(cu["id"], text, gemini=bool((body or {}).get("gemini")))
    return {"messages": chat.messages(cu["id"]), "added": added}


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


_pw_gate = asyncio.Lock()      # one guess at a time, so many at once still means one a second


@app.post("/auth/password")
async def auth_password(request: Request, password: str = Form("")):
    async with _pw_gate:
        if not auth.check_password(password):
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


@app.get("/api/smart")
async def smart_get(cu=Depends(current_user)):
    return smart.status()


@app.post("/api/smart/wallets")
async def smart_add(body: dict, cu=Depends(current_user)):
    try:
        smart.add_wallet(str(body.get("address") or ""), str(body.get("label") or ""))
    except ValueError as e:
        raise HTTPException(400, str(e))
    return smart.status()


@app.delete("/api/smart/wallets/{address}")
async def smart_del(address: str, cu=Depends(current_user)):
    smart.remove_wallet(address)
    return smart.status()


@app.post("/api/smart/cfg")
async def smart_cfg(body: dict, cu=Depends(current_user)):
    smart.save_cfg(body)
    engine.smart_bonus = smart.cfg()["bonus"]
    return smart.status()


@app.get("/api/leaders")
async def leaders_board(period: str = "24h", offset: int = 0, limit: int = 25, cu=Depends(current_user)):
    return leaders.board(period, max(0, offset), max(1, min(50, limit)))


@app.get("/api/leaders/me")
async def leaders_me(cu=Depends(current_user)):
    return leaders.mine(cu["id"])


@app.get("/api/leaders/wallet/{address}")
async def leaders_detail(address: str, cu=Depends(current_user)):
    return leaders.detail(address) or {"address": address, "recent": [], "per": {}}


@app.post("/api/leaders/add")
async def leaders_add(body: dict, cu=Depends(current_user)):
    try:
        return leaders.add_to_smart(str(body.get("address") or ""))
    except ValueError as e:
        if "Up to" in str(e):
            raise HTTPException(400, "Smart wallets are full (20/20). Remove one first, or use 'Replace weak with top earners'.")
        raise HTTPException(400, str(e))


@app.post("/api/smart/replace-weak")
async def smart_replace_weak(cu=Depends(current_user)):
    r = leaders.replace_weak()
    return {**r, "status": smart.status()}


@app.get("/lab.js")
async def lab_js():
    return _web_file("lab.js", "text/javascript")


@app.get("/leaders.js")
async def leaders_js():
    return _web_file("leaders.js", "text/javascript")


@app.get("/smart.js")
async def smart_js():
    return _web_file("smart.js", "text/javascript")


@app.get("/chat.js")
async def chat_js():
    return _web_file("chat.js", "text/javascript")


@app.get("/real.js")
async def real_js():
    return _web_file("real.js", "text/javascript")


@app.get("/coin.js")
async def coin_js():
    return _web_file("coin.js", "text/javascript")


@app.get("/orderflow.js")
async def orderflow_js():
    return _web_file("orderflow.js", "text/javascript")


@app.get("/agent.js")
async def agent_js():
    return _web_file("agent.js", "text/javascript")


@app.get("/vision.js")
async def vision_js():
    return _web_file("vision.js", "text/javascript")


@app.get("/skills.js")
async def skills_js():
    return _web_file("skills.js", "text/javascript")


@app.get("/btc.js")
async def btc_js():
    return _web_file("btc.js", "text/javascript")


@app.get("/guide.js")
async def guide_js():
    return _web_file("guide.js", "text/javascript")


app.mount("/static", StaticFiles(directory=WEB_DIR), name="static")


@app.exception_handler(TradeError)
async def trade_err(_, e: TradeError):
    return JSONResponse({"detail": str(e)}, status_code=400)
