# ptesting paper

A private Telegram bot + Telegram Mini App for **paper trading** Solana memecoins, modeled on the
layout of DEX "pulse" terminals. **Paper only:** there are no wallets, no private keys, and no on-chain
transactions. Every trade is simulated against live public prices.

## What's in it
- **Mini App / website** (`web/`, served by the backend): Pulse (New Pairs, Final Stretch, Migrated, with live counts,
  auto-refresh and a filter sheet), quick buy plus P1/P2/P3 presets (amount and slippage, saved per user), search
  by symbol or mint, Get SOL (refills the paper balance), Trade (chart embed, paper buy/sell with simulated price
  impact, slippage check and fees), Portfolio (positions, PnL, history, sell/close, reset), Discover (DexScreener
  trending), Agent (rule-based auto paper-buy with TP/SL), and Chat (local notes). Telegram theming, viewport,
  safe areas and BackButton are handled.
- **Backend** (`app/`, FastAPI + SQLite): per-Telegram-user paper accounts (start 10 SOL). Live Pulse data comes first
  from the free PumpPortal websocket (`subscribeNewToken` / `subscribeMigration`; token trades are subscribed only for
  tokens on screen or in a position, and only if the server allows that stream without a PumpPortal key). DexScreener
  fills images, socials and backup prices. GeckoTerminal is a cached fallback and is polled lightly so it stops 429-ing.
  SOL/USD comes from CoinGecko, pump.fun or DexScreener. Optional `HELIUS_API_KEY` adds top-10 holder share for tokens on screen or held, using two 1-credit RPCs,
  cached 10 minutes, with a default cap of 20,000 credits/day (shared free plans run out otherwise). Holder
  *count* via DAS (10 credits) stays off unless `HELIUS_DAS=1`. Skipped if unset, capped, or rate-limited. If every feed is down, the desk shows clearly labeled SAMPLE data.
- **Bot** (`app/bot.py`, plain Bot API over httpx, no aiogram): /start (Open Desk button), /balance, /positions,
  /buy <mint> <sol>, /sell <mint> <pct>, /reset. Pasting a mint shows token info with quick paper-buy buttons. On
  start it sets the chat menu button to the Mini App URL.

## BTC tab
- Live BTCUSDT chart (Binance), a 0-100 score from five fixed rules, replay, news and play-money trades of that score.
- Not a money maker: over the year to 2026-12-26 the rules lost on 5m, 15m and 1h candles after fees.
- 4h breakout panel: an unproven rule on BTC, ETH and SOL, tested with play money from 2026-12-26 until 90 trades have closed.

## Orderflow (Footprint)
- **Footprint view** (Trade screen, Chart | Footprint switch): per-candle price ladder of **sold × bought** swap USD
  per level, cells shaded by net volume, the **POC** (highest-volume level) outlined, aggressive **diagonal
  imbalances** (>= 3x) in bold blue, a candle body on the left of each column, and **Δ** (buy − sell) / **Σ** (total)
  above and below each bar.
- **Chart overlays** (Orderflow on/off): traded volume profile on the right (sells red, buys green, POC outlined),
  large-trade bubbles on the candles, stacked-imbalance and high-volume zones with labels (`5x | 3`, `1.2k | 57%`),
  and Entry / SL / TP lines for an open paper position (net-based exits are marked ≈).
- **Data:** only real pool swaps from GeckoTerminal `/pools/{pool}/trades`, accumulated per coin (6h, deduped) while it
  is watched, because GeckoTerminal returns only the latest swaps. A DEX pool has no order book, so "bid × ask" is
  executed swap flow, not resting orders. Bars without swaps on the tape say "no swaps"; nothing is estimated.
- **API:** `GET /api/coin/{mint}/orderflow?tf=1|5|15&bars=30` -> bars, profile, big trades, zones, stats, coverage, position.
- **📊 Orderflow preset** (Agent): the normal scan + safety filters pick candidates; the footprint must show aggressive
  buying (last-bar delta >= +15% of volume with 2+ buy imbalances) or buy absorption, and price not under the POC.
  Exits: aggressive selling imbalances, a 2-bar delta flip, or a break 3% under POC support, on top of SL -12% /
  TP +25% net and a 15m max hold. Fewer than 12 swaps in 3 bars = skip; thin data never forces an exit.

## Privacy and access
- `ALLOWED_TELEGRAM_IDS=123,456` (numeric ids; message **@userinfobot** to find yours). When it's set, the bot refuses
  everyone else (commands, pasted mints, button taps), and the API returns **403** for any other Telegram user.
- The bot only polls when `TELEGRAM_BOT_TOKEN` is set, `RUN_BOT=1`, **and** `ALLOWED_TELEGRAM_IDS` is set
  (or `ALLOW_PUBLIC_BOT=1`), so it never goes live open to everyone.
- Every `/api/*` route (except `/api/health`) and the desk page itself require one of:
  1. Mini App `initData`, HMAC-verified with the bot token (`X-Telegram-Init-Data` header);
  2. a signed HttpOnly session cookie (`dd_session`, 7 days) from the **Telegram Login Widget** at `/login`
     (hash verified with the bot token per Telegram docs), or from `ACCESS_PASSWORD` when no bot token is set;
  3. the dev bypass, which works **only** for local runs (no token and no password, or `DEV_AUTH=1`) and never on Render.
- In a normal browser, `/` sends you to `/login`. Inside Telegram, `/` exchanges `initData` for the desk page.
- `SESSION_SECRET` signs cookies. Set it, or sessions reset on every restart.

## Run locally
```sh
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
cp .env.example .env    # fill TELEGRAM_BOT_TOKEN, ALLOWED_TELEGRAM_IDS (chmod 600 .env)
DEV_AUTH=1 .venv/bin/uvicorn app.main:app --port 8787           # web-only dev, no bot
./start.sh              # quick tunnel + server + bot, sets the menu button to the tunnel URL
```
`.env` is git-ignored and loaded automatically. Never commit it.

## BotFather setup
1. `/newbot` → pick a name and username → copy the token into `TELEGRAM_BOT_TOKEN`.
2. Mini App button: `start.sh` (or the server with `WEBAPP_URL=https://…`) calls `setChatMenuButton` on each
   start, so the **Desk** button opens the current URL. You can also set it manually: `/mybots` → Bot Settings →
   Menu Button → the https URL. Optional: `/newapp` to register a named Mini App with the same URL.
3. Browser login (Telegram Login Widget): `/setdomain` → your public host (e.g. `dualdesk.onrender.com`). Quick-tunnel
   hosts change every restart, so on a tunnel use the Telegram app, or set `ACCESS_PASSWORD` with no bot token.
4. Optional: `/setdescription`, `/setuserpic`.

## Deploy on Render (not done yet)
`render.yaml` defines one Python web service with a 1 GB disk for `data/paper.db`. Create a Blueprint from the repo,
then fill the `sync:false` env vars (`TELEGRAM_BOT_TOKEN`, `ALLOWED_TELEGRAM_IDS`, optional `ACCESS_PASSWORD`,
`WEBAPP_URL`) in the dashboard. Only one process may poll a bot token at a time, so stop any phone or box copy first.

## Install on Termux (Pixel 7)

Stop the box copy first — only one process can poll `@Solanaromsbot` at a time. Then, in Termux:

```sh
pkg install git gh
gh auth login
git clone https://github.com/Roms098/dualdex-paper-desk.git
cd dualdex-paper-desk
cp .env.example .env
# Edit .env and set:
#   TELEGRAM_BOT_TOKEN=<from @BotFather>
#   ALLOWED_TELEGRAM_IDS=7871483260
chmod 600 .env
bash install-termux.sh
./start.sh
```

`install-termux.sh` installs Python packages and will skip the token/id prompts if `.env` already has them. `./start.sh` starts a Cloudflare quick tunnel, then points the bot's **Desk** menu button at that URL (it changes on every restart). Keep Termux open; stop with Ctrl+C. More detail is in [TERMUX.md](TERMUX.md).

## Env reference
| var | default | meaning |
|---|---|---|
| TELEGRAM_BOT_TOKEN | | bot token (verification and polling) |
| ALLOWED_TELEGRAM_IDS | | allowlist of numeric Telegram ids |
| RUN_BOT | 0 (`start.sh` sets 1) | start polling |
| SESSION_SECRET | random per start | cookie signing key |
| ACCESS_PASSWORD | | browser login when no bot token is set |
| WEBAPP_URL | RENDER_EXTERNAL_URL | public https URL for the Mini App |
| PORT | 8787 (`start.sh`) | server port |
| DB_PATH | data/paper.db | SQLite file |
| START_SOL | 10 | starting paper balance |
| GT_CALLS_PER_MIN | 6 | GeckoTerminal request budget |
| DEV_AUTH | auto | local dev bypass (ignored on Render) |
| HELIUS_API_KEY | unset | optional; top-10 share via cheap RPCs (never logged) |
| HELIUS_DAILY_CAP | 20000 | max Helius credits this desk spends per day |
| HELIUS_CACHE_S | 600 | holder cache TTL in seconds (minimum 300) |
| HELIUS_DAS | 0 | set to 1 to also fetch holder *count* (10 credits/call) |
| GT_CALLS_PER_MIN | 6 | GeckoTerminal fallback budget |
| GT_REFRESH_S | 180 | seconds between GeckoTerminal fallback sweeps |
