#!/usr/bin/env bash
# Install DualDesk Paper on Termux (Android, aarch64). PAPER trading only: no wallet, no keys, no chain.
# Run from the project folder:  bash install-termux.sh
set -euo pipefail
cd "$(dirname "$0")"
TUR_INDEX="${DESK_TUR_INDEX:-https://termux-user-repository.github.io/pypi/}"

if command -v pkg >/dev/null 2>&1; then
  pkg update -y || true
  pkg install -y python cloudflared termux-api || pkg install -y python cloudflared
fi
command -v python3 >/dev/null || { echo "python3 missing: pkg install python" >&2; exit 1; }

[ -x .venv/bin/python ] || python3 -m venv .venv
PY=.venv/bin/python
pipi() { "$PY" -m pip install --disable-pip-version-check -q "$@"; }
check() { "$PY" -c 'import fastapi, uvicorn, httpx, dotenv, multipart, pydantic_core, websockets' 2>/dev/null; }

echo "Installing Python packages (pure Python + a prebuilt pydantic-core wheel)..."
if ! check; then
  pipi --extra-index-url "$TUR_INDEX" --only-binary pydantic-core -r requirements-termux.txt 2>/dev/null \
  || pipi --extra-index-url "$TUR_INDEX" --only-binary pydantic-core -r requirements-termux-alt.txt 2>/dev/null \
  || { echo "No prebuilt pydantic-core for this phone; building it (10-20 min, keep Termux open)...";
       pkg install -y rust binutils build-essential || true
       CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-2}" pipi --extra-index-url "$TUR_INDEX" -r requirements-termux.txt; }
fi
check || { echo "Package check failed; run this script again." >&2; exit 1; }

touch .env && chmod 600 .env
getv() { grep -E "^$1=" .env | tail -1 | cut -d= -f2- || true; }
setv() { grep -vE "^$1=" .env > .env.tmp || true; echo "$1=$2" >> .env.tmp; mv .env.tmp .env; chmod 600 .env; }

if [ -z "$(getv TELEGRAM_BOT_TOKEN)" ]; then
  read -r -s -p "Telegram bot token from @BotFather (hidden): " T; echo
  [ -n "$T" ] && setv TELEGRAM_BOT_TOKEN "$T"
fi
if [ -z "$(getv ALLOWED_TELEGRAM_IDS)" ]; then
  echo "Your numeric Telegram id (message @userinfobot to see it). Comma-separate several."
  read -r -p "ALLOWED_TELEGRAM_IDS: " A
  [ -n "$A" ] && setv ALLOWED_TELEGRAM_IDS "$A"
fi
[ -n "$(getv SESSION_SECRET)" ] || setv SESSION_SECRET "$("$PY" -c 'import secrets;print(secrets.token_hex(32))')"
[ -n "$(getv PORT)" ] || setv PORT 8787
chmod +x start.sh
echo
echo "Installed. Start it with:  ./start.sh"
echo "(Keeps the phone awake with termux-wake-lock; stop with Ctrl+C.)"
