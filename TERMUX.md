# DualDesk Paper on Termux (Pixel 7 / Android aarch64)

Paper trading only: no wallet, no private keys, nothing is sent on-chain.


## 0. Get the code (private repo)

Stop the box copy first — only one process can poll `@Solanaromsbot` at a time.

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

`gh auth login` signs you into GitHub so the private clone works. A personal access token with `repo` scope also works in place of `gh` (`git clone https://<TOKEN>@github.com/Roms098/dualdex-paper-desk.git`). `install-termux.sh` will skip the token and id prompts if they are already in `.env`.

## 1. Install
1. Install **Termux** from F-Droid (the Play Store build is outdated).
2. Copy this folder to the phone (e.g. `~/dualdesk-paper`), then:
   ```sh
   cd ~/dualdesk-paper
   bash install-termux.sh
   ```
   It runs `pkg install python cloudflared`, creates `.venv`, installs pure-Python packages
   (FastAPI's `pydantic-core` comes as a prebuilt Android wheel from the TUR index, the same way as
   `solana-desk-termux`; it only builds from source with Rust as a last resort), and asks for:
   - `TELEGRAM_BOT_TOKEN`: from @BotFather (input hidden).
   - `ALLOWED_TELEGRAM_IDS`: your numeric Telegram id. Message **@userinfobot** to see it.
   These go into `.env` (chmod 600). It also creates `SESSION_SECRET` and `PORT=8787`.

## 2. Start
```sh
./start.sh
```
- Takes a wake lock (`termux-wake-lock`) so Android doesn't sleep the desk.
- Starts a **Cloudflare quick tunnel** (no account), reads its `https://…trycloudflare.com` URL
  (saved in `logs/tunnel-url.txt`), then starts the server + bot with that URL.
- On every start the bot calls `setChatMenuButton`, so the **Desk** menu button in your bot chat
  always opens the current URL. The URL changes on each restart; that's normal for quick tunnels.
- Stop with Ctrl+C (the tunnel stops too). Logs: `logs/server.log`, `logs/tunnel.log`.
- No systemd. To survive closing the app, use Termux:Boot or run inside `tmux`.

## 3. Use
Open your bot in Telegram, tap **Desk** (menu button) or send /start → **Open Desk**.
Only the ids in `ALLOWED_TELEGRAM_IDS` can use the bot or the app; everyone else is refused.
In a normal browser, the tunnel URL shows a sign-in page (Telegram Login Widget; needs
BotFather `/setdomain` set to the tunnel host, which changes each restart, so the Telegram app is the easy path).

Options in `.env`: `PORT`, `GT_CALLS_PER_MIN` (GeckoTerminal budget, default 12), `START_SOL`,
`NO_TUNNEL=1` with your own `WEBAPP_URL`, `ACCESS_PASSWORD` (browser login when no bot token is set).

## Optional Helius holders

Add to `.env` (never commit this file):

```
HELIUS_API_KEY=your_key_here
# HELIUS_DAILY_CAP=20000
# HELIUS_CACHE_S=600
# HELIUS_DAS=0
```

Restart `./start.sh`. Lookups only run for tokens on screen or in a paper position, cost 2 credits each
(`getTokenSupply` + `getTokenLargestAccounts`), and are cached for 10 minutes. The default cap is 20,000
credits/day so this desk does not burn a shared free plan (1M credits/month). When the cap is hit or Helius
returns 429, it falls back silently. Leave `HELIUS_DAS=0` unless you explicitly want holder *counts* (10 extra
credits per call). When the key is unset, Helius is skipped.
