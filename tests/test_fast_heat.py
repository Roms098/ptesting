"""⚡ Fast heat: 60s deltas off per-mint snapshots. No network, no new deps."""
import os, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
import pytest
from app import heaters as H

NOW = 1_000_000.0


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    for d in (H.SNAPS, H.FIRST, H.LOG):
        d.clear()
    monkeypatch.setattr(H, "MODE", "on")
    yield
    for d in (H.SNAPS, H.FIRST, H.LOG):
        d.clear()


def tok(mint="M1", age_s=600, **kw):
    t = {"mint": mint, "symbol": "TST", "source": "live", "price_usd": 1.0, "mc_usd": 20000.0, "liq_usd": 12000.0,
         "created_ms": (NOW - age_s) * 1000, "vol_m5": 3000.0, "vol_h1": 9000.0, "chg_m5": 4.0,
         "buys_m5": 40, "sells_m5": 30, "spark": []}
    t.update(kw)
    return t


def feed(t, ts, tx, buys, vol, px=None, base=50000):
    """One feed poll: cumulative counters for the window (a pair younger than 1h: h1 == everything)."""
    for w in ("h1", "h6", "h24"):
        t[f"buys_{w}"], t[f"sells_{w}"], t[f"vol_{w}"] = buys, tx - buys, vol + base   # pair already traded a while: 5m looks flat vs the hour
    if px is not None:
        t["price_usd"] = px
        t["spark"] = [p for p in t["spark"] if ts - p[0] <= 300] + [[ts, px]]
    H.observe(t, ts)


def spike(t, start=NOW, base=50000):
    """Quiet, then a hot last minute: +40 tx (85% buys), +$2,400 volume, price +6%."""
    feed(t, start - 60, 100, 55, 9000, 1.00, base)
    feed(t, start - 30, 112, 63, 9800, 1.02, base)
    feed(t, start, 140, 91, 11400, 1.06, base)


def test_legacy_misses_the_spike_but_fast_catches_it():
    t = tok(vol_m5=3200, vol_h1=60000)         # 5m window still looks like the hour's pace: legacy sees nothing
    spike(t)
    old, fast, new = H._eval(t, NOW)
    assert old is None
    assert fast and fast["tx_min"] >= 8 and fast["buy"] >= 60 and fast["px60"] > 1
    assert new and new["fast"] is True and new["score"] >= H.FAST_LIST_MIN * 0.9
    h = H.heat(t, NOW)
    assert h["fast"] is True and h["old_score"] is None


def test_off_and_shadow_do_not_change_the_score_or_list(monkeypatch):
    t = tok(vol_m5=3200, vol_h1=60000)
    spike(t)
    monkeypatch.setattr(H, "MODE", "shadow")
    assert H.heat(t, NOW) is None
    assert H.rank_heaters({"M1": t}, None, NOW) == []
    assert H.LOG["M1"]["new_ts"] == NOW and "old_ts" not in H.LOG["M1"]    # shadow still logs the earlier flag
    monkeypatch.setattr(H, "MODE", "off")
    H.SNAPS.clear()
    t2 = tok("M2", vol_m5=3200, vol_h1=60000)
    spike(t2)
    assert H.SNAPS == {} and H.heat(t2, NOW) is None


def test_blend_never_lowers_a_legacy_score_and_exposes_fields():
    t = tok(vol_m5=6000, vol_h1=12000, chg_m5=15, buys_m5=70, sells_m5=30)
    spike(t, base=0)                                # young pair: 5m window caught up too, so both signals are on
    legacy = H._legacy(t, NOW)
    out = {}
    order = H.rank_heaters({"M1": t}, out, NOW)
    h = t["heat"]
    assert order == ["M1"] and h["score"] >= legacy["score"] and h["fast"] is True
    assert h["old_score"] == legacy["score"] and h["heat_age_s"] == 0 and "tx_min" in h and "px60" in h
    H.rank_heaters({"M1": t}, out, NOW + 42)
    assert t["heat"]["heat_age_s"] == 42


@pytest.mark.parametrize("name,mut", [
    ("sell heavy minute", lambda t: feed(t, NOW, 140, 68, 11400, 1.06)),        # 56% buys over the minute -> fail
    ("falling price", lambda t: feed(t, NOW, 140, 91, 11400, 0.97)),
    ("flat price", lambda t: feed(t, NOW, 140, 91, 11400, 1.0)),
    ("too few txns", lambda t: feed(t, NOW, 104, 59, 11400, 1.06)),
    ("tiny volume", lambda t: feed(t, NOW, 140, 91, 9100, 1.06)),
])
def test_not_heating_cases(name, mut):
    t = tok(vol_m5=3200, vol_h1=60000)
    feed(t, NOW - 60, 100, 55, 9000, 1.00)
    feed(t, NOW - 30, 112, 63, 9500, 1.02)
    mut(t)
    assert H.fast_heat(t, NOW) is None, name


def test_guards_liquidity_age_stale_and_bad_counters():
    t = tok(liq_usd=2500, vol_m5=3200, vol_h1=60000)
    spike(t)
    assert H.fast_heat(t, NOW) is None                              # thin pool
    t = tok("OLD", age_s=3 * 86400, vol_m5=3200, vol_h1=60000)
    spike(t)
    assert H.fast_heat(t, NOW) is None                              # window no longer covers the pair's life: skipped
    t = tok("STALE", vol_m5=3200, vol_h1=60000)
    spike(t)
    assert H.fast_heat(t, NOW + 200) is None                        # last snapshot too old
    t = tok("BACK", vol_m5=3200, vol_h1=60000)
    feed(t, NOW - 60, 140, 91, 11400, 1.0)
    feed(t, NOW, 120, 70, 11000, 1.06)
    assert H.fast_heat(t, NOW) is None                              # counters went backwards
    t = tok("SHORT", vol_m5=3200, vol_h1=60000)
    feed(t, NOW - 20, 100, 55, 9000, 1.0)
    feed(t, NOW, 140, 91, 11400, 1.06)
    assert H.fast_heat(t, NOW) is None                              # need ~60s of history, not 20s
    t = tok("SUS", vol_m5=3200, vol_h1=60000, suspect=True)
    spike(t)
    assert H.fast_heat(t, NOW) is None


def test_snapshots_are_bounded_and_deduped():
    t = tok()
    for i in range(100):
        feed(t, NOW + i, 100 + i, 50 + i // 2, 9000 + i * 10, 1.0)
    assert len(H.SNAPS["M1"]) <= H.SNAPS["M1"].maxlen
    n = len(H.SNAPS["M1"])
    H.observe(t, NOW + 99.5)                       # same counters, a moment later: no new point
    assert len(H.SNAPS["M1"]) == n


def test_fast_heat_uses_no_network_or_extra_deps():
    src = open(H.__file__).read()
    for bad in ("httpx", "requests", "urllib", "geckoterminal", "asyncio", "aiohttp"):
        assert bad not in src.lower(), bad


def test_first_heated_log_records_old_vs_new_with_mc():
    t = tok(vol_m5=3200, vol_h1=60000)
    spike(t)
    H.rank_heaters({"M1": t}, None, NOW)
    # later the 5m window catches up: legacy now flags it too
    t.update(vol_m5=9000, vol_h1=12000, chg_m5=20, buys_m5=80, sells_m5=20, mc_usd=31000.0)
    H.rank_heaters({"M1": t}, None, NOW + 90)
    e = H.LOG["M1"]
    assert e["new_ts"] == NOW and e["old_ts"] == NOW + 90
    assert e["new_mc"] == 20000.0 and e["old_mc"] == 31000.0 and e["peak_mc"] == 31000.0
    lg = H.heat_log()
    assert lg["mode"] == "on" and lg["rows"][0]["mint"] == "M1"


def test_absurd_volume_jump_is_a_data_glitch_not_heat():
    t = tok(mc_usd=7400.0, vol_m5=3200, vol_h1=60000)
    feed(t, NOW - 60, 100, 55, 9000, 1.00)
    feed(t, NOW - 30, 112, 63, 9800, 1.02)
    feed(t, NOW, 4200, 3000, 150000, 3.3)            # +$141K in a minute on a $7.4K coin
    assert H.fast_heat(t, NOW) is None
