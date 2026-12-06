"""Minimal Telegram bot over the Bot API with httpx long polling (pure Python, Termux-friendly).

PAPER trading only. Private: when ALLOWED_TELEGRAM_IDS is set, everyone else is refused.
The Mini App is the main product; chat commands are a small companion.
"""
from __future__ import annotations

import asyncio
import html
import logging
import re

import httpx

from . import auth
from .store import TradeError

log = logging.getLogger("bot")
MINT_RE = re.compile(r"\b([1-9A-HJ-NP-Za-km-z]{32,44})\b")
API = "https://api.telegram.org/bot{token}/{method}"


def _usd(v):
    if v is None:
        return "-"
    for d, s in ((1e9, "B"), (1e6, "M"), (1e3, "K")):
        if abs(v) >= d:
            return f"${v / d:.1f}{s}"
    return f"${v:.0f}"


class TgBot:
    def __init__(self, token: str, store, feed, webapp_url: str):
        self.token, self.store, self.feed = token, store, feed
        self.webapp_url = webapp_url.rstrip("/")
        self.https = self.webapp_url.startswith("https://")
        self.client = httpx.AsyncClient(timeout=httpx.Timeout(70, connect=15))
        self.offset = 0
        self.username = ""

    async def call(self, method: str, **params):
        r = await self.client.post(API.format(token=self.token, method=method), json=params)
        j = r.json()
        if not j.get("ok"):
            raise RuntimeError(f"{method}: {j.get('description')}")
        return j["result"]

    # ------------------------------------------------------------ setup
    async def setup(self):
        me = await self.call("getMe")
        self.username = me.get("username", "")
        if not auth.BOT_USERNAME:
            auth.BOT_USERNAME = self.username
        await self.call("setMyCommands", commands=[
            {"command": "start", "description": "Open the paper desk"},
            {"command": "balance", "description": "Paper SOL balance"},
            {"command": "positions", "description": "Open paper positions + PnL"},
            {"command": "buy", "description": "/buy <mint> <sol>"},
            {"command": "sell", "description": "/sell <mint> <pct>"},
            {"command": "reset", "description": "Reset paper account"},
        ])
        if self.https:
            await set_menu_button(self.token, self.webapp_url, self.client)
        else:  # no public URL: don't leave a stale Mini App link on the menu button
            await self.call("setChatMenuButton", menu_button={"type": "default"})
        log.info("Bot @%s ready (webapp=%s, allowlist=%s)", self.username, self.webapp_url or "unset",
                 sorted(auth.ALLOWED_IDS) or "OPEN")

    # ---------------------------------------------------------- helpers
    def kb_open(self, path: str = ""):
        if not self.https:
            return None
        return {"inline_keyboard": [[{"text": "📈 Open Desk", "web_app": {"url": f"{self.webapp_url}/{path}"}}]]}

    async def send(self, chat_id: int, text: str, kb=None):
        params = {"chat_id": chat_id, "text": text, "parse_mode": "HTML", "disable_web_page_preview": True}
        if kb:
            params["reply_markup"] = kb
        await self.call("sendMessage", **params)

    def slip(self, uid: int) -> float:
        s = self.store.user(uid)["settings"]
        return s["presets"][s["preset"]]["slippage"]

    # ---------------------------------------------------------- handlers
    async def handle(self, upd: dict):
        if "callback_query" in upd:
            cq = upd["callback_query"]
            uid = cq["from"]["id"]
            if not auth.is_allowed(uid):
                await self.call("answerCallbackQuery", callback_query_id=cq["id"], text="This is a private desk.", show_alert=True)
                return
            await self.call("answerCallbackQuery", callback_query_id=cq["id"], text="Paper order…")
            kind, mint, val = (cq.get("data") or "x:x:x").split(":", 2)
            chat = cq["message"]["chat"]["id"]
            self.store.user(uid, cq["from"].get("username"))
            if kind == "b":
                await self.do_buy(chat, uid, mint, val)
            elif kind == "s":
                await self.do_sell(chat, uid, mint, val)
            return
        msg = upd.get("message")
        if not msg or "from" not in msg:
            return
        uid, chat, text = msg["from"]["id"], msg["chat"]["id"], (msg.get("text") or "").strip()
        if not auth.is_allowed(uid):
            if msg["chat"].get("type") == "private":
                await self.send(chat, "Sorry, this is a private paper-trading desk.")
            log.info("refused user %s", uid)
            return
        self.store.user(uid, msg["from"].get("username") or msg["from"].get("first_name"))
        cmd, _, rest = text.partition(" ")
        cmd = cmd.split("@")[0].lower()
        args = rest.split()
        if cmd == "/start":
            u = self.store.user(uid)
            t = (f"<b>DualDesk Paper</b> 📄\nPaper desk for Solana memecoins. <b>No real money, no wallet, "
                 f"no on-chain transactions.</b>\n\nPaper balance: <b>{u['balance_sol']:.3f} SOL</b> "
                 f"(~${u['balance_sol'] * self.feed.sol_usd:,.2f})\n\nTap <b>Open Desk</b> for the full app. "
                 "Commands: /balance /positions /buy /sell /reset, or paste a mint address.")
            if not self.https:
                t += "\n\n<i>No public https URL yet, so the Open Desk button is hidden.</i>"
            await self.send(chat, t, self.kb_open())
        elif cmd == "/balance":
            u = self.store.user(uid)
            await self.send(chat, f"Paper balance: <b>{u['balance_sol']:.4f} SOL</b> (~${u['balance_sol'] * self.feed.sol_usd:,.2f})")
        elif cmd == "/positions":
            from .main import portfolio_data
            d = await portfolio_data(uid)
            if not d["positions"]:
                await self.send(chat, "No open paper positions.", self.kb_open("#portfolio"))
                return
            lines = [f"<b>Equity</b> {d['equity_sol']:.4f} SOL · Cash {d['balance_sol']:.4f} SOL"]
            for p in d["positions"][:15]:
                pnl = f"{p['pnl_sol']:+.4f} SOL ({p['pnl_pct']:+.1f}%)" if p["pnl_sol"] is not None else "n/a"
                lines.append(f"• <b>{html.escape(p['symbol'] or '?')}</b> {p['value_sol'] or 0:.4f} SOL · {pnl}\n  <code>{p['mint']}</code>")
            await self.send(chat, "\n".join(lines), self.kb_open("#portfolio"))
        elif cmd == "/buy":
            if len(args) != 2 or not MINT_RE.fullmatch(args[0]):
                await self.send(chat, "Usage: /buy &lt;mint&gt; &lt;sol&gt;")
            else:
                await self.do_buy(chat, uid, args[0], args[1])
        elif cmd == "/sell":
            if len(args) not in (1, 2) or not MINT_RE.fullmatch(args[0]):
                await self.send(chat, "Usage: /sell &lt;mint&gt; &lt;pct&gt;")
            else:
                await self.do_sell(chat, uid, args[0], args[1] if len(args) == 2 else "100")
        elif cmd == "/reset":
            self.store.reset(uid)
            await self.send(chat, f"Paper account reset to {self.store.user(uid)['balance_sol']:.2f} SOL.")
        elif MINT_RE.search(text):
            await self.mint_info(chat, uid, MINT_RE.search(text).group(1))

    async def do_buy(self, chat, uid, mint, sol):
        try:
            tok = await self.feed.quote(mint, max_age=3)
            if not tok:
                raise TradeError("No live price for this mint")
            r = self.store.buy(uid, tok, float(sol), self.slip(uid), self.feed.sol_usd)
            await self.send(chat, f"✅ Paper BUY {html.escape(r['symbol'] or '?')}: {r['sol']:.4f} SOL → {r['tokens']:,.0f} tokens\n"
                                  f"impact {r['impact_pct']:.2f}% · fee {r['fee_sol']:.4f} SOL · balance {r['balance_sol']:.4f} SOL")
        except (TradeError, ValueError) as e:
            await self.send(chat, f"❌ {html.escape(str(e))}")

    async def do_sell(self, chat, uid, mint, pct):
        try:
            tok = await self.feed.quote(mint, max_age=3)
            if not tok:
                raise TradeError("No live price for this mint")
            r = self.store.sell(uid, tok, float(str(pct).rstrip("%")), self.slip(uid), self.feed.sol_usd)
            await self.send(chat, f"✅ Paper SELL {html.escape(r['symbol'] or '?')}: → {r['sol']:.4f} SOL "
                                  f"(PnL {r['pnl_sol']:+.4f} SOL) · balance {r['balance_sol']:.4f} SOL")
        except (TradeError, ValueError) as e:
            await self.send(chat, f"❌ {html.escape(str(e))}")

    async def mint_info(self, chat, uid, mint):
        t = await self.feed.quote(mint)
        if not t:
            await self.send(chat, "Couldn't find that mint on DexScreener/GeckoTerminal.")
            return
        if t.get("holders") is None:
            await self.feed.token_info(mint)
        s = self.store.user(uid)["settings"]
        amts = sorted({s["quick_amount"], *(p["amount"] for p in s["presets"].values())})[:4]
        rows = [[{"text": f"⚡ {a:g} SOL", "callback_data": f"b:{mint}:{a:g}"} for a in amts],
                [{"text": "Sell 50%", "callback_data": f"s:{mint}:50"}, {"text": "Sell 100%", "callback_data": f"s:{mint}:100"}]]
        if self.https:
            rows.append([{"text": "📈 Open in Desk", "web_app": {"url": f"{self.webapp_url}/#trade/{mint}"}}])
        bond = "graduated" if t.get("complete") else f"{t.get('bonding') or 0:.0f}% bonded"
        await self.send(chat,
                        f"<b>{html.escape(t.get('symbol') or '?')}</b> · {html.escape(t.get('name') or '')}\n<code>{mint}</code>\n"
                        f"MC {_usd(t.get('mc_usd'))} · Liq {_usd(t.get('liq_usd'))} · Vol {_usd(t.get('vol_usd'))}\n"
                        f"TX {t.get('buys', 0)}↑/{t.get('sells', 0)}↓ · Holders {t.get('holders') or '-'} · {bond}\n<i>Paper trades only.</i>",
                        {"inline_keyboard": rows})

    # ------------------------------------------------------------- loop
    async def run(self):
        await self.setup()
        while True:
            try:
                ups = await self.call("getUpdates", offset=self.offset, timeout=50,
                                      allowed_updates=["message", "callback_query"])
                for u in ups:
                    self.offset = u["update_id"] + 1
                    try:
                        await self.handle(u)
                    except Exception:  # noqa: BLE001
                        log.exception("update failed")
            except asyncio.CancelledError:
                raise
            except Exception as e:  # noqa: BLE001
                log.warning("polling error: %s", e)
                await asyncio.sleep(5)


async def set_menu_button(token: str, url: str, client: httpx.AsyncClient | None = None):
    """Point the bot's chat menu button at the Mini App URL (called on every start)."""
    own = client is None
    client = client or httpx.AsyncClient(timeout=20)
    try:
        r = await client.post(API.format(token=token, method="setChatMenuButton"),
                              json={"menu_button": {"type": "web_app", "text": "Desk", "web_app": {"url": url.rstrip("/") + "/"}}})
        ok = r.json().get("ok")
        log.info("setChatMenuButton -> %s (%s)", ok, url)
        return ok
    finally:
        if own:
            await client.aclose()


async def start_bot(token: str, store, feed, webapp_url: str):
    b = TgBot(token, store, feed, webapp_url)
    task = asyncio.create_task(b.run())
    return b, task
