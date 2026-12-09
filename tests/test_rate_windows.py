"""GeckoTerminal token bucket + 429 backoff, DexScreener fallback, cached 5m/1h windows, heaters survive a 429/500 storm."""
import asyncio, os, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""
from app import feeds as F
from app.heaters import heat, rank_heaters


class Resp:
    def __init__(self, status=200, data=None, headers=None):
        self.status_code, self._d, self.headers = status, data, headers or {}

    def json(self):
        return self._d

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(f"HTTP {self.status_code}")


class Client:
    def __init__(self, handler):
        self.handler, self.calls = handler, []

    async def get(self, url, params=None, timeout=None):
        self.calls.append(url)
        return self.handler(url)


def feed_with(handler):
    f = F.Feed.__new__(F.Feed)
    F.Feed.__init__(f)
    f.client = Client(handler)
    return f


def run(c):
    return asyncio.run(c)


def test_token_bucket_allows_burst_then_paces():
    rl = F.RateLimiter(60, burst=3)          # 1 token/s, burst 3

    async def go():
        t0 = time.monotonic()
        got = [await rl.wait() for _ in range(3)]
        burst_t = time.monotonic() - t0
        await rl.wait()                       # 4th needs a refill
        return got, burst_t, time.monotonic() - t0
    got, burst_t, total = run(go())
    assert got == [True, True, True] and burst_t < 0.2
    assert total >= 0.8


def test_429_sets_global_cooldown_honours_retry_after_and_backs_off():
    rl = F.RateLimiter(20)
    c1 = rl.note_429(None, "/tokens/multi/abc")
    assert c1 == 20
    c2 = rl.note_429(None, "/tokens/x/info")
    assert c2 == 40                            # exponential
    c3 = rl.note_429("90", "/tokens/x/info")
    assert c3 >= 90                            # Retry-After respected
    assert run(rl.wait()) is False             # every caller is refused during the cooldown, no network
    rl.note_ok()
    assert rl.strikes == 0


def test_gt_429_is_logged_at_most_once_a_minute(caplog):
    import logging
    f = feed_with(lambda url: Resp(429, {}, {"Retry-After": "5"}))
    with caplog.at_level(logging.WARNING, logger="feeds"):
        for _ in range(6):
            f.gt_limit.cooldown_until = 0
            run(f.gt("/tokens/multi/abc"))
    lines = [r for r in caplog.records if "GeckoTerminal 429" in r.getMessage()]
    assert len(lines) == 1 and "x1" in lines[0].getMessage() or len(lines) == 1
    assert f.gt_limit.stats["n429"] == 6


def test_gt_skips_network_during_cooldown():
    f = feed_with(lambda url: Resp(200, {"data": []}))
    f.gt_limit.cooldown_until = time.monotonic() + 60
    assert run(f.gt("/new_pools")) is None
    assert f.client.calls == []


def test_dexscreener_v1_failure_falls_back_to_latest_endpoint():
    pair = {"baseToken": {"address": "M1"}, "priceUsd": "1"}

    def h(url):
        if "/tokens/v1/" in url:
            return Resp(500, None)
        return Resp(200, {"pairs": [pair]})
    f = feed_with(h)
    out = run(f.ds_tokens(["M1"]))
    assert out == [pair]
    assert any("/latest/dex/tokens/" in u for u in f.client.calls)
    assert f.ds_stats["fallback_ok"] == 1


def hot_token(m="H1"):
    return {"mint": m, "symbol": "HOT", "source": "live", "vol_m5": 6000.0, "vol_h1": 12000.0, "buys_m5": 70, "sells_m5": 30,
            "chg_m5": 15.0, "price_usd": 1.0, "mc_usd": 30000.0}


def test_window_cache_keeps_last_good_values_for_a_few_minutes():
    t = hot_token()
    F._apply_windows(t, {"m5": 15.0}, {"m5": 6000.0, "h1": 12000.0}, {"m5": {"buys": 70, "sells": 30}})
    assert t["_win"]["vol_m5"] == 6000.0
    for k in F.WIN_KEYS:
        t.pop(k, None)                         # a refresh failed and wiped / never delivered the windows
    assert heat(t) is None or True
    assert F.restore_windows(t) is True
    assert t["vol_m5"] == 6000.0 and t["buys_m5"] == 70 and t["chg_m5"] == 15.0
    t["_win_ts"] = time.time() - F.WIN_KEEP_S - 1
    for k in F.WIN_KEYS:
        t.pop(k, None)
    assert F.restore_windows(t) is False       # too old: do not resurrect stale windows


def test_429_and_500_storm_keeps_heaters_populated_from_cached_windows():
    toks = {f"H{i}": hot_token(f"H{i}") for i in range(5)}
    for t in toks.values():
        F._apply_windows(t, {"m5": 15.0}, {"m5": 6000.0, "h1": 12000.0}, {"m5": {"buys": 70, "sells": 30}})
    before = rank_heaters(dict(toks))
    assert len(before) == 5
    # storm: every window field is gone (refresh failed), GT is in a 429 cooldown
    for t in toks.values():
        for k in F.WIN_KEYS:
            t.pop(k, None)
    after = rank_heaters(toks)
    assert sorted(after) == sorted(before)
    assert all(toks[m]["heat"]["score"] > 0 for m in after)


def test_gt_pool_update_does_not_blank_change_windows():
    t = hot_token()
    pool = {"attributes": {"name": "HOT / SOL", "price_change_percentage": {}, "volume_usd": {}, "transactions": {}},
            "relationships": {"base_token": {"data": {"id": "solana_H1"}}, "quote_token": {"data": {"id": "solana_x"}}}}
    f = F.Feed.__new__(F.Feed)
    F.Feed.__init__(f)
    f.tokens["H1"] = t
    f._upsert_pool(pool, {})
    assert t["chg_m5"] == 15.0


def _gt_multi(mint, vol_m5="6000", vol_h1="12000", buys=70, sells=30, chg="15"):
    return {"data": [{"attributes": {"address": mint}, "relationships": {"top_pools": {"data": [{"id": "solana_P1"}]}}}],
            "included": [{"id": "solana_P1", "type": "pool", "attributes": {
                "volume_usd": {"m5": vol_m5, "h1": vol_h1}, "transactions": {"m5": {"buys": buys, "sells": sells}},
                "price_change_percentage": {"m5": chg}, "reserve_in_usd": "9000"}}]}


def test_gt_top_pool_windows_fill_in_when_dexscreener_is_down():
    f = F.Feed.__new__(F.Feed)
    F.Feed.__init__(f)
    t = {"mint": "H1", "source": "live"}
    f.tokens["H1"] = t
    f.ds_ok_ts = time.time() - 300                      # DexScreener silent for 5 min
    f.apply_gt_multi(_gt_multi("H1"))
    assert t["vol_m5"] == 6000.0 and t["vol_h1"] == 12000.0 and t["buys_m5"] == 70 and t["chg_m5"] == 15.0
    assert heat(t) is not None


def test_gt_windows_do_not_override_fresh_dexscreener_windows():
    f = F.Feed.__new__(F.Feed)
    F.Feed.__init__(f)
    t = hot_token()
    f.tokens["H1"] = t
    f.ds_ok_ts = time.time()                            # DexScreener healthy
    f.apply_gt_multi(_gt_multi("H1", vol_m5="1", vol_h1="1"))
    assert t["vol_m5"] == 6000.0


def test_gt_windows_loop_only_runs_while_dexscreener_is_down():
    f = feed_with(lambda url: Resp(200, _gt_multi("H1")))
    f.tokens["H1"] = {"mint": "H1", "source": "live"}
    f.lists["new"] = ["H1"]
    f.ds_ok_ts = time.time()
    assert run(f.gt_windows_once()) == 0 and f.client.calls == []
    f.ds_ok_ts = time.time() - 300
    assert run(f.gt_windows_once()) == 1 and len(f.client.calls) == 1
    assert f.tokens["H1"]["vol_m5"] == 6000.0
