# DualDesk Paper - build spec

Telegram trading bot + Telegram Mini App for Solana memecoins, PAPER TRADING ONLY.
Own name and branding: "DualDesk Paper". Do NOT use the DualDex name, logo or assets. Clean-room original code.
No real wallets, no private keys, no wallet connect, no on-chain transactions, ever.

## What already exists in this folder (keep it, extend it, don't rewrite it from scratch)
- app/feeds.py  live public data: GeckoTerminal (new pools, pump-fun bonding-curve pools, pumpswap pools,
  tokens/multi launchpad graduation %, token info holders/top10), DexScreener (socials, prices), CoinGecko/pump.fun SOL price.
  Falls back to clearly labeled SAMPLE data if all feeds are down. Lists: new, stretch, migrated, trending.
- app/store.py  SQLite paper engine per Telegram user id (start 10 SOL, refill, reset, buy/sell with simulated
  price impact + slippage check + 1% fee + priority fee, positions, trade history, notes, settings with P1/P2/P3 presets,
  agent config).
- app/auth.py  Telegram WebApp initData HMAC verification + dev bypass when TELEGRAM_BOT_TOKEN is unset (X-Dev-User header).
- app/bot.py   aiogram 3 bot: /start with Open Desk web-app button, /balance /positions /buy <mint> <sol> /sell <mint> <pct> /reset,
  pasting a mint shows token info with quick paper-buy buttons.
- app/main.py  FastAPI: serves web/index.html at "/" and web/ at /static. API (auth header X-Telegram-Init-Data, or X-Dev-User in dev):
  GET /api/health, GET /api/me, POST /api/settings (partial JSON patch of settings), POST /api/refill {amount},
  POST /api/reset, GET /api/pulse -> {lists:{new,stretch,migrated:[token]}, counts, source, sol_usd, now_ms},
  GET /api/discover -> {trending, gainers}, GET /api/search?q=, GET /api/token/{mint} -> {token, position, sol_usd},
  POST /api/buy {mint, sol, slippage?}, POST /api/sell {mint, pct, slippage?}, GET /api/portfolio,
  GET /api/agent -> {agent, log, open}, GET/POST /api/notes, DELETE /api/notes/{id}. Agent loop runs server-side.
  token fields: mint, symbol, name, image, price_usd, mc_usd, liq_usd, vol_usd, buys, sells, bonding (0-100), complete,
  created_ms, migrated_ms, holders, top10, dev_pct, twitter, website, telegram, pool, ds_pair, dex, chg_m5, chg_h24, source.
  settings: {quick_amount, preset:"P1", presets:{P1:{amount,slippage},P2:..,P3:..}, filters:{min_mc,max_mc,min_holders,max_age_min,socials},
  agent:{enabled, tab, amount, min_mc, max_mc, min_holders, max_age_min, require_socials, max_top10, tp_pct, sl_pct, max_open}}.
Run: .venv/bin/uvicorn app.main:app --port 8080  (web-only dev mode without a token).

## What to build: the Mini App frontend in web/ (index.html, app.css, app.js; vanilla JS, no build step)
Mobile-first for a Pixel 7 (412x915), also works in Telegram (use telegram-web-app.js, Telegram.WebApp.ready()/expand(),
send initData in X-Telegram-Init-Data header).
Look: dark navy / near-black theme with teal-green accents.
- Top bar: app icon (our own simple logo), search icon (opens search sheet: symbol/name/mint), a pill with a SOL logo and the
  paper balance shown in USD (e.g. "$60.50", balance_sol * sol_usd; tap shows SOL), and a teal-outlined "Get SOL" button
  (refills paper balance). Small "PAPER" badge somewhere so it's never mistaken for real money.
- Row: "Quick buy" pill with lightning icon, amount input (e.g. 0.5) + "SOL", and on the right a segmented control P1 | P2 | P3
  (each preset = amount + slippage, editable via long-press/edit sheet, saved through /api/settings).
- Pulse tab: sub-tabs "New Pairs N", "Final Stretch N", "Migrated N" (live counts, active underlined teal), auto-refresh every ~5s.
  A card header "N tokens" with a filter icon (filter sheet: min MC, max MC, min holders, max age, has socials; saved).
  Token rows: rounded-square token image with a small bonding % badge under it; bold symbol + grey name; age in green
  (1s, 34s, 5m, 2h ticking live) with X / website / telegram icons and holder count; two small pills (crown icon + top-10 %,
  colored red/yellow when high, and a dev % pill); right side "MC $5.4K", "V $523", "TX 9", a thin green/red buy-sell ratio bar,
  and a teal-outlined "⚡ 0.5" quick-buy button (paper buy at quick amount + active preset slippage, toast result).
  Tapping a row opens Trade.
- Trade view (#trade/<mint>): header with token, price, MC, liquidity, holders, bonding progress; embedded chart iframe
  (GeckoTerminal embed https://www.geckoterminal.com/solana/pools/<pool>?embed=1&info=0&swaps=0&grayscale=0&light_chart=0
  or DexScreener embed https://dexscreener.com/solana/<pair>?embed=1&theme=dark&info=0), buy panel (amount chips + input,
  slippage), sell panel (25/50/100%), current position with PnL, fee/impact shown on result.
- Discover: trending list + top gainers.
- Agent: rule-based auto paper-buy form (enable toggle, source tab, amount, min/max MC, min holders, max age, require socials,
  max top10, TP %, SL %, max open) + activity log + open agent positions.
- Portfolio: equity, cash, positions value, unrealized + realized PnL (SOL and USD), positions list (tap -> Trade, quick sell),
  trade history, reset button.
- Chat: simple local notes (add/delete) with a red unread badge on the nav icon for notes added since last viewed.
- Bottom nav: Pulse (active teal), Discover, Trade (center, highlighted circle), Agent, Portfolio, Chat.
- Show data source status ("live" vs "SAMPLE DATA") subtly.

Also: README.md (run locally, BotFather setup: /newbot, token into TELEGRAM_BOT_TOKEN, set WEBAPP_URL, /setmenubutton or
/newapp with the https URL; Render deploy), render.yaml (Python web service, persistent disk for data/paper.db,
env TELEGRAM_BOT_TOKEN sync:false, WEBAPP_URL), requirements.txt.

## Safety note
The bot only starts polling when RUN_BOT=1 (render.yaml sets it). Locally the app is web-only dev mode even if a TELEGRAM_BOT_TOKEN is in the environment. Never start the bot while testing.
