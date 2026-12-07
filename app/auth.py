"""Access control for DualDesk Paper.

Ways in (any one):
  1. Telegram Mini App: X-Telegram-Init-Data header, HMAC-verified with the bot token.
  2. Session cookie (signed, HttpOnly) created by:
       - Telegram Login Widget on /login (hash verified with the bot token), or
       - ACCESS_PASSWORD login (fallback when no bot token is configured), or
       - /auth/webapp (Mini App initData exchanged for a session so the page itself can be gated).
  3. Dev bypass: ONLY for local runs (no bot token, no ACCESS_PASSWORD, not on Render) or DEV_AUTH=1 set
     explicitly while not on Render.
ALLOWED_TELEGRAM_IDS (comma-separated numeric ids) restricts every path to those Telegram users.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from urllib.parse import parse_qsl

from dotenv import load_dotenv
from fastapi import HTTPException, Request

# Local secrets live in .env (chmod 600, git-ignored). Existing process env wins (so tests can
# set TELEGRAM_BOT_TOKEN= and DESK_SKIP_DOTENV=1 without the file putting a token back).
if os.environ.get("DESK_SKIP_DOTENV") != "1":
    load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"), override=False)

# The token verifies Mini App initData and Login Widget hashes. Polling (the live bot) only starts when
# RUN_BOT=1 AND ALLOWED_TELEGRAM_IDS is set (or ALLOW_PUBLIC_BOT=1), so it never goes live open to everyone.
RUN_BOT = os.environ.get("RUN_BOT", "0") == "1"
ALLOW_PUBLIC_BOT = os.environ.get("ALLOW_PUBLIC_BOT", "0") == "1"
BOT_TOKEN = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
BOT_USERNAME = os.environ.get("TELEGRAM_BOT_USERNAME", "").lstrip("@").strip()  # filled from getMe if empty
ACCESS_PASSWORD = os.environ.get("ACCESS_PASSWORD", "")
ACCESS_USER_ID = os.environ.get("ACCESS_USER_ID", "")
ALLOWED_IDS = {int(x) for x in os.environ.get("ALLOWED_TELEGRAM_IDS", "").replace(" ", "").split(",") if x.isdigit()}
ON_RENDER = bool(os.environ.get("RENDER") or os.environ.get("RENDER_EXTERNAL_URL"))
DEV_AUTH = (not ON_RENDER) and (
    os.environ.get("DEV_AUTH") == "1" or (os.environ.get("DEV_AUTH") != "0" and not BOT_TOKEN and not ACCESS_PASSWORD))
DEV_USER_ID = int(os.environ.get("DEV_USER_ID", "1000"))
SESSION_SECRET = (os.environ.get("SESSION_SECRET") or secrets.token_hex(32)).encode()
SESSION_COOKIE = "dd_session"
SESSION_TTL = 7 * 24 * 3600
MAX_AGE = 24 * 3600


def bot_may_poll() -> bool:
    return bool(BOT_TOKEN) and RUN_BOT and (bool(ALLOWED_IDS) or ALLOW_PUBLIC_BOT)


def is_allowed(uid: int) -> bool:
    return not ALLOWED_IDS or uid in ALLOWED_IDS


# ------------------------------------------------------------ Telegram checks
def verify_init_data(init_data: str, bot_token: str, max_age: int = MAX_AGE) -> dict | None:
    """Mini App initData (https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app)."""
    if not init_data or not bot_token:
        return None
    pairs = dict(parse_qsl(init_data, keep_blank_values=True))
    their_hash = pairs.pop("hash", None)
    if not their_hash:
        return None
    check = "\n".join(f"{k}={v}" for k, v in sorted(pairs.items()))
    secret = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
    ours = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(ours, their_hash):
        return None
    try:
        if time.time() - int(pairs.get("auth_date", "0")) > max_age:
            return None
        return json.loads(pairs.get("user", "{}")) or None
    except (ValueError, json.JSONDecodeError):
        return None


def verify_login_widget(data: dict, bot_token: str, max_age: int = MAX_AGE) -> dict | None:
    """Telegram Login Widget (https://core.telegram.org/widgets/login#checking-authorization)."""
    if not bot_token:
        return None
    data = {k: str(v) for k, v in data.items()}
    their_hash = data.pop("hash", None)
    if not their_hash or not data.get("id", "").isdigit():
        return None
    check = "\n".join(f"{k}={v}" for k, v in sorted(data.items()))
    secret = hashlib.sha256(bot_token.encode()).digest()
    ours = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(ours, their_hash):
        return None
    if time.time() - int(data.get("auth_date", "0") or 0) > max_age:
        return None
    return {"id": int(data["id"]), "username": data.get("username") or data.get("first_name")}


# ----------------------------------------------------------------- sessions
def make_session(uid: int, username: str | None, method: str) -> str:
    body = base64.urlsafe_b64encode(json.dumps(
        {"uid": uid, "u": username, "m": method, "exp": int(time.time()) + SESSION_TTL}).encode()).decode()
    sig = hmac.new(SESSION_SECRET, body.encode(), hashlib.sha256).hexdigest()
    return f"{body}.{sig}"


def read_session(token: str | None) -> dict | None:
    if not token or "." not in token:
        return None
    body, sig = token.rsplit(".", 1)
    if not hmac.compare_digest(hmac.new(SESSION_SECRET, body.encode(), hashlib.sha256).hexdigest(), sig):
        return None
    try:
        d = json.loads(base64.urlsafe_b64decode(body.encode()))
    except (ValueError, json.JSONDecodeError):
        return None
    if d.get("exp", 0) < time.time() or not is_allowed(int(d["uid"])):
        return None
    return d


def password_user_id() -> int:
    if ACCESS_USER_ID.isdigit():
        return int(ACCESS_USER_ID)
    if ALLOWED_IDS:
        return min(ALLOWED_IDS)
    return DEV_USER_ID


def check_password(pw: str) -> bool:
    return bool(ACCESS_PASSWORD) and hmac.compare_digest(pw.encode(), ACCESS_PASSWORD.encode())


# --------------------------------------------------------------- resolver
LOCAL_NO_LOGIN = os.environ.get("LOCAL_NO_LOGIN", "1") == "1"
_LOCAL_HOSTS = {"127.0.0.1", "localhost", "::1", "[::1]"}


def is_local_request(request: Request) -> bool:
    """True only for a browser on this same device hitting 127.0.0.1 directly.
    Anything through the Cloudflare tunnel carries cf-* headers (Cloudflare sets them; clients can't strip them)
    and a trycloudflare Host, so it never counts as local."""
    if not LOCAL_NO_LOGIN:
        return False
    h = request.headers
    if h.get("cf-ray") or h.get("cf-connecting-ip") or h.get("cdn-loop") or h.get("x-forwarded-for") or h.get("x-forwarded-host"):
        return False
    host = (h.get("host") or "").rsplit(":", 1)[0].lower()
    client = request.client.host if request.client else ""
    return host in _LOCAL_HOSTS and client in {"127.0.0.1", "::1"}


def user_from_request(request: Request) -> dict | None:
    """Return {'id','username','auth'} or None. Raises 403 for authenticated-but-not-allowed users."""
    init_data = request.headers.get("x-telegram-init-data")
    if init_data and BOT_TOKEN:
        u = verify_init_data(init_data, BOT_TOKEN)
        if u and u.get("id"):
            if not is_allowed(int(u["id"])):
                raise HTTPException(403, "This desk is private.")
            return {"id": int(u["id"]), "username": u.get("username") or u.get("first_name"), "auth": "telegram"}
    s = read_session(request.cookies.get(SESSION_COOKIE))
    if s:
        return {"id": int(s["uid"]), "username": s.get("u"), "auth": f"session:{s.get('m')}"}
    if is_local_request(request):
        return {"id": password_user_id(), "username": "owner", "auth": "local"}
    if DEV_AUTH:
        x = request.headers.get("x-dev-user") or ""
        return {"id": int(x) if x.isdigit() else DEV_USER_ID, "username": "dev", "auth": "dev"}
    return None


async def current_user(request: Request) -> dict:
    u = user_from_request(request)
    if not u:
        raise HTTPException(401, "Login required (open from the Telegram bot or sign in at /login)")
    return u


def auth_mode() -> dict:
    return {"telegram": bool(BOT_TOKEN), "password": bool(ACCESS_PASSWORD),
            "dev": DEV_AUTH, "allowlist": bool(ALLOWED_IDS), "bot_username": BOT_USERNAME}
