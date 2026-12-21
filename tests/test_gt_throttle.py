"""GeckoTerminal background throttling + quiet Termux access logs."""
import os
import subprocess
import sys
import time
from pathlib import Path

from app import feeds
from app.feeds import Feed, RateLimiter

ROOT = Path(__file__).resolve().parents[1]


def test_defaults_are_throttled(monkeypatch):
    for k in ("GT_CALLS_PER_MIN", "GT_PER_MIN"):
        monkeypatch.delenv(k, raising=False)
    assert Feed().gt_limit.per_minute == 6           # lowered from 12 after 429s on the phone's IP
    assert feeds.XCHECK_S == 45
    assert feeds.GT_ROTATE_EVERY_S == 60
    assert feeds.GT_SPARE_TOKENS == 4


def test_gt_per_min_env_override():
    env = {k: v for k, v in os.environ.items() if k not in ("GT_CALLS_PER_MIN", "GT_PER_MIN")}
    env["GT_PER_MIN"] = "18"
    out = subprocess.run([sys.executable, "-c",
                          "from app.feeds import Feed; print(Feed().gt_limit.per_minute)"],
                         env={**env, "DESK_SKIP_DOTENV": "1"}, cwd=ROOT, capture_output=True, text=True)
    assert out.stdout.strip() == "18", out.stderr


def test_background_ok_requires_spare_and_no_recent_429():
    rl = RateLimiter(12)
    assert rl.capacity == 2
    rl.tokens = rl.capacity
    assert rl.background_ok(4)                 # spare target is capped at the bucket size
    rl.tokens = 1.0
    rl.updated = time.monotonic()
    assert not rl.background_ok(4)             # charts/orderflow are using the budget
    rl.tokens = rl.capacity
    rl.note_429(None, "/tokens/multi/x")
    rl.cooldown_until = 0                      # cooldown over, but the 429 was recent
    rl.tokens = rl.capacity
    assert not rl.background_ok(4)
    rl.last_429 -= feeds.GT_429_QUIET_S + 1
    assert rl.background_ok(4)


def test_background_holder_info_skipped_after_429(monkeypatch):
    import asyncio
    f = Feed()
    calls = []

    async def fake_info(m):
        calls.append(m)

    monkeypatch.setattr(f, "token_info", fake_info)
    monkeypatch.setattr(f, "_holder_targets", lambda: ["A", "B"])
    f.helius.enabled = False
    f.gt_limit.note_429(None, "/new_pools")
    f.gt_limit.cooldown_until = 0
    asyncio.run(f.enrich_holders_once())
    assert calls == []
    f.gt_limit.last_429 -= feeds.GT_429_QUIET_S + 1
    f.gt_limit.tokens = f.gt_limit.capacity
    f.holders_checked.clear()
    asyncio.run(f.enrich_holders_once())
    assert calls == ["A"]                      # at most one background /info per pass (GT_INFO_GAP_S)


def test_gt_quote_fallback_is_throttled_per_coin(monkeypatch):
    import asyncio
    f = Feed()
    gt_calls = []

    async def no_pairs(m):
        return []

    async def fake_gt(path, params=None, limiter=None):
        gt_calls.append(path)
        return None

    async def no_jup(m):
        return None

    monkeypatch.setattr(f, "ds_tokens", no_pairs)
    monkeypatch.setattr(f, "ds_latest", no_pairs)
    monkeypatch.setattr(f, "gt", fake_gt)
    monkeypatch.setattr(f, "_jup_price", no_jup)
    for _ in range(5):
        f.quote_cache.clear()
        asyncio.run(f.quote("NoDsMint", max_age=0))
    assert gt_calls == ["/tokens/NoDsMint"]


def _access_args(desk_access_log=None):
    src = (ROOT / "start.sh").read_text()
    block = src[src.index("ACCESS_LOG_ARGS=(--no-access-log)"):]
    block = block[:block.index("\\n", block.index("uvicorn"))] if "\\n" in block else block
    env = {"PATH": os.environ["PATH"]}
    if desk_access_log is not None:
        env["DESK_ACCESS_LOG"] = desk_access_log
    cmd = block.replace('"$PY"', "echo").split("2>&1")[0]
    return subprocess.run(["bash", "-c", cmd], env=env, capture_output=True, text=True).stdout.split()


def test_start_sh_silences_access_log_by_default():
    src = (ROOT / "start.sh").read_text()
    assert "--no-access-log" in src and "DESK_ACCESS_LOG" in src
    assert "--no-access-log" in _access_args()
    assert "--no-access-log" in _access_args("0")
    assert "--no-access-log" not in _access_args("1")
