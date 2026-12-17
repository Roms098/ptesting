#!/usr/bin/env bash
# DualDesk Paper launcher (Termux or any Linux box). PAPER trading only.
# Starts a Cloudflare quick tunnel, reads its https URL, then runs the server + bot with WEBAPP_URL set to it.
# The bot points its menu button (setChatMenuButton) at the new URL on every start.
# Quick-tunnel URLs change on every restart; that's expected.
set -euo pipefail
cd "$(dirname "$0")"
APP_DIR="$PWD"
LOG_DIR="${DESK_LOG_DIR:-$APP_DIR/logs}"
mkdir -p "$LOG_DIR"
[ -f .env ] && { set -a; . ./.env; set +a; }
PORT="${PORT:-8787}"
# Stop any leftover copy of this desk on the same port (old server or tunnel)
pkill -f "port $PORT" 2>/dev/null || true
pkill -f "127.0.0.1:$PORT" 2>/dev/null || true
sleep 1
PY="${DESK_PYTHON:-$APP_DIR/.venv/bin/python}"
[ -x "$PY" ] || PY=python3

command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock || true

TUNNEL_PID=""
cleanup() { [ -n "$TUNNEL_PID" ] && kill "$TUNNEL_PID" 2>/dev/null || true; }
trap cleanup EXIT INT TERM

URL="${WEBAPP_URL:-}"
if [ "${NO_TUNNEL:-0}" != "1" ]; then
  command -v cloudflared >/dev/null 2>&1 || { echo "cloudflared not found (Termux: pkg install cloudflared)" >&2; exit 1; }
  for attempt in 1 2 3 4 5; do
    : > "$LOG_DIR/tunnel.log"
    cloudflared tunnel --no-autoupdate --url "http://127.0.0.1:$PORT" >"$LOG_DIR/tunnel.log" 2>&1 &
    TUNNEL_PID=$!
    echo "Starting Cloudflare quick tunnel (try $attempt/5)..."
    URL=""
    for _ in $(seq 1 45); do
      URL="$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$LOG_DIR/tunnel.log" | grep -v api.trycloudflare | head -1 || true)"
      [ -n "$URL" ] && break
      kill -0 "$TUNNEL_PID" 2>/dev/null || break
      sleep 1
    done
    [ -n "$URL" ] && break
    kill "$TUNNEL_PID" 2>/dev/null || true
    TUNNEL_PID=""
    echo "Cloudflare didn't give a link yet (it limits quick restarts). Retrying in 20s..."
    sleep 20
  done
  [ -n "$URL" ] || { echo "Tunnel did not start; see $LOG_DIR/tunnel.log" >&2; exit 1; }
  echo "$URL" > "$LOG_DIR/tunnel-url.txt"
  echo "Public URL: $URL"
fi

export WEBAPP_URL="$URL" RUN_BOT="${RUN_BOT:-1}" PORT
if [ -z "${ALLOWED_TELEGRAM_IDS:-}" ] && [ "${ALLOW_PUBLIC_BOT:-0}" != "1" ]; then
  echo "NOTE: ALLOWED_TELEGRAM_IDS is empty, so the bot stays OFF (set it in .env)."
fi
echo "Server on 127.0.0.1:$PORT (logs: $LOG_DIR/server.log)"
# Local browser polling logs (INFO: 127.0.0.1 - "GET /api/...") are off by default; DESK_ACCESS_LOG=1 turns them back on.
ACCESS_LOG_ARGS=(--no-access-log)
[ "${DESK_ACCESS_LOG:-0}" = "1" ] && ACCESS_LOG_ARGS=()
"$PY" -m uvicorn app.main:app --host 127.0.0.1 --port "$PORT" --proxy-headers --forwarded-allow-ips="*" "${ACCESS_LOG_ARGS[@]}" 2>&1 | tee -a "$LOG_DIR/server.log"
