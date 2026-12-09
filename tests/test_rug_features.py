"""Rug-ready exits, early rug auto-sell, socials badge, no_socials_mode, preset switch (full replace + position snapshots)."""
import asyncio, json, os, tempfile, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""
import tests.test_agent as ta
from app import rugready, rugrisk, socials as soc
from app.agent import PRESETS, AgentEngine, default_cfg, sanitize, evaluate
from app.store import Store

BASE = {"verify_entry": False, **ta.EARLY, "confirm_s": 0, "tp_again": False, "flat_exit": False, "be_arm_pct": 0,
        "rug_filter": False, "no_socials_mode": "off"}


class Chat:
    def __init__(self):
        self.posts = []

    def post(self, uid, who, text, **kw):
        self.posts.append((who, text, kw))
        return {}

    def _posted(self, k):
        return False


def setup(extra=None):
    d = tempfile.mkdtemp()
    store, feed = Store(os.path.join(d, "t.db")), ta.FakeFeed()
    store.user(42)
    eng = AgentEngine(store, feed)
    eng.chat = Chat()
    eng.rugs._cache[ta.MINT] = (time.time(), {"mint_auth": False, "freeze_auth": False, "top10": 20, "whale_pct": 2, "rugcheck": "ok"})
    eng.save_cfg(42, {**BASE, **(extra or {})})
    return store, feed, eng


def pos(store):
    return [p for p in store.positions(42) if p["source"] == "agent"]


def kinds(eng):
    return [l["kind"] for l in eng.logs(42)]


def open_pos(extra=None):
    store, feed, eng = setup(extra)
    eng.set_running(42, True)
    asyncio.run(eng.tick())
    assert len(pos(store)) == 1, eng.logs(42)
    return store, feed, eng


def age(eng, secs):
    eng._pos_update(42, ta.MINT, {"opened_at": time.time() - secs})


# ------------------------------------------------------------ preset flags
def test_preset_flags():
    for n in ("calm", "balanced", "aggressive", "alert"):
        c = default_cfg(n)
        assert c["rug_ready"] is True and c["rug_autosell"] is True, n
    s = default_cfg("scalper")
    assert s["rug_ready"] is False and s["rug_autosell"] is False and s["no_socials_mode"] == "off"
    assert [default_cfg(n)["no_socials_mode"] for n in ("calm", "balanced", "aggressive", "alert")] == ["skip", "skip", "cautious", "cautious"]


# ------------------------------------------------------------ rug-ready pure
def test_free_ride_fraction_recovers_cost():
    f = rugready.free_ride_fraction(0.1, 0.0, 40.0, buffer=1.0)
    assert abs(f - 1 / 1.4) < 1e-9                  # sell 71.4% of a +40% position = the initial cost back
    assert rugready.free_ride_fraction(0.1, 0.1, 40.0) == 0.0     # already recovered by the TP ladder
    assert rugready.free_ride_fraction(0.1, 0.0, 0.0, buffer=1.0) is None   # would need everything: not a free ride


def test_fade_and_stale_pure():
    now = 10_000.0
    t = {"vol_m5": 100, "rp": {"px": [], "vol": [[now - 300, 2000]]}}
    assert "volume collapsed" in rugready.fade_reason(t, now)
    t = {"vol_m5": 2000, "buys_m5": 8, "sells_m5": 14, "rp": {"px": [], "vol": []}}
    assert "flipped to sells" in rugready.fade_reason(t, now)
    px = [[now - 350 + i * 10, 1.1 if i < 17 else 1.05 - 0.0025 * (i - 17)] for i in range(36)]
    t = {"vol_m5": 2000, "buys_m5": 30, "sells_m5": 10, "rp": {"px": px, "vol": []}}
    assert "lower highs" in rugready.fade_reason(t, now), rugready.fade_reason(t, now)
    ok = {"vol_m5": 2000, "buys_m5": 30, "sells_m5": 10, "rp": {"px": [[now - 350 + i * 10, 1 + i * 0.01] for i in range(36)], "vol": []}}
    assert rugready.fade_reason(ok, now) is None
    flat = {"rp": {"px": [[now - 650 + i * 10, 1.0 + (i % 2) * 0.01] for i in range(66)]}}
    assert "no meaningful move" in rugready.stale_reason(flat, now - 700, now)
    assert rugready.stale_reason(flat, now - 100, now) is None          # not held long enough
    assert rugready.stale_reason({"rp": {"px": [[now - 100, 1.0]]}}, now - 700, now) is None   # not enough history: never guess
    assert rugready.trail_pct("risky") == 10 and rugready.trail_pct("ok") == 20


# ------------------------------------------------------------ rug-ready in the agent
def test_free_ride_once_then_trail():
    store, feed, eng = open_pos({"rug_ready": True, "rug_autosell": False})
    feed.set_price(0.00001 * 1.5)
    asyncio.run(eng.tick())
    p = pos(store)[0]
    assert kinds(eng).count("free_ride") == 1, eng.logs(42)
    assert p["realized_sol"] >= p["cost_sol"] * 0.99, p        # the rest of the position is a free ride
    asyncio.run(eng.tick())
    assert kinds(eng).count("free_ride") == 1                  # once per position
    feed.set_price(0.00001 * 1.6)
    asyncio.run(eng.tick())
    assert pos(store) and "trail" not in kinds(eng)
    feed.set_price(0.00001 * 1.6 * 0.79)                       # 21% off the peak
    asyncio.run(eng.tick())
    assert not pos(store) and "trail" in kinds(eng), eng.logs(42)


def test_trail_tightens_when_badge_risky():
    store, feed, eng = open_pos({"rug_ready": True, "rug_autosell": False})
    feed.set_price(0.00001 * 1.5)
    asyncio.run(eng.tick())                                    # free ride
    feed.set_price(0.00001 * 1.6)
    asyncio.run(eng.tick())
    feed.tokens[ta.MINT]["mint_auth"] = True                   # mint authority still on: badge risky or worse
    feed.tokens[ta.MINT].pop("_rr", None)
    assert rugrisk.assess_tok(feed.tokens[ta.MINT])["level"] in ("risky", "rug")
    feed.set_price(0.00001 * 1.6 * 0.88)                       # 12% off peak: only the tight trail fires
    feed.tokens[ta.MINT]["mint_auth"] = True
    asyncio.run(eng.tick())
    assert not pos(store) and "trail" in kinds(eng), eng.logs(42)


def test_fade_exit_in_profit():
    store, feed, eng = open_pos({"rug_ready": True, "rug_autosell": False})
    age(eng, 120)
    feed.set_price(0.00001 * 1.12)
    feed.tokens[ta.MINT].update(buys_m5=20, sells_m5=40)       # buys flipped to sells while in profit
    asyncio.run(eng.tick())
    assert not pos(store) and "fade" in kinds(eng), eng.logs(42)


def test_stale_exit_after_10_min():
    store, feed, eng = open_pos({"rug_ready": True, "rug_autosell": False, "max_hold_min": 60})
    now = time.time()
    age(eng, 700)
    feed.tokens[ta.MINT]["rp"] = {"px": [[now - 690 + i * 10, 0.00001] for i in range(70)], "vol": []}
    asyncio.run(eng.tick())
    assert not pos(store) and "stale" in kinds(eng), eng.logs(42)


def test_rug_ready_off_does_nothing():
    store, feed, eng = open_pos({"rug_ready": False, "rug_autosell": False})
    feed.set_price(0.00001 * 1.5)
    asyncio.run(eng.tick())
    assert "free_ride" not in kinds(eng) and pos(store)


# ------------------------------------------------------------ early rug auto-sell
def test_rug_early_on_liquidity_drop_and_chat():
    store, feed, eng = open_pos({"rug_autosell": True, "rug_ready": False})
    now = time.time()
    t = feed.tokens[ta.MINT]
    t["dsliq_hist"] = [[now - 100, 20000.0], [now - 50, 19000.0], [now - 5, 12000.0]]
    t["liq_usd"] = 12000
    asyncio.run(eng.tick())
    assert not pos(store), eng.logs(42)
    lg = [l for l in eng.logs(42) if l["kind"] == "rug_early"]
    assert lg and "iquidity" in lg[0]["msg"], lg
    assert any(w == "mira" and "Early rug exit" in txt for w, txt, _ in eng.chat.posts)
    tr = [x for x in store.db.execute("SELECT reason FROM trades WHERE side='sell'")] if hasattr(store, "db") else []
    assert any(r["reason"] == "rug_early" for r in tr), [dict(r) for r in tr]


def test_rug_early_off_for_switch_and_scalper_preset():
    store, feed, eng = open_pos({"rug_autosell": False, "rug_ready": False})
    now = time.time()
    t = feed.tokens[ta.MINT]
    t["dsliq_hist"] = [[now - 100, 20000.0], [now - 5, 10000.0]]
    t["liq_usd"] = 10000
    asyncio.run(eng.tick())
    assert pos(store) and "rug_early" not in kinds(eng)
    assert default_cfg("scalper")["rug_autosell"] is False


# ------------------------------------------------------------ socials
def book():
    d = tempfile.mkdtemp()
    return soc.SocialBook(Store(os.path.join(d, "s.db")))


def tk(mint, **kw):
    t = {"mint": mint, "symbol": mint[:3], "created_ms": (time.time() - 3600) * 1000, "soc_known": True, "soc_info": True, "source": "pumpportal"}
    t.update(kw)
    return t


def reasons(t, now=None):
    t.pop("_rr", None)
    return rugrisk.assess(t, now or time.time())["reasons"]


def test_social_classification():
    assert soc.classify_x("https://x.com/dogecoin")["kind"] == "profile"
    assert soc.classify_x("https://twitter.com/i/communities/1844")["kind"] == "community"
    assert soc.classify_x("https://x.com/foo/status/123")["kind"] == "status"
    assert soc.classify_x("https://x.com/search?q=abc")["kind"] == "search"
    assert soc.classify_x("https://x.com/")["kind"] == "other"
    assert soc.classify_tg("https://t.me/mycoin")["key"] == "tg:mycoin"
    assert soc.classify_web("https://www.mycoin.xyz/")["key"] == "web:mycoin.xyz"
    assert soc.classify_web("https://pump.fun/abc")["key"] is None          # generic host: never "recycled"


def test_no_socials_signal_and_new_coin_grace():
    soc.BOOK = None
    r = reasons(tk("A" * 40))
    assert any("No X, Telegram or website" in x for x in r), r
    fresh = tk("B" * 40, created_ms=(time.time() - 60) * 1000, soc_info=False)   # 1 minute old, links may not be published yet
    assert not any("No X, Telegram or website" in x for x in reasons(fresh))
    assert soc.has_no_socials(tk("A" * 40)) and not soc.has_no_socials(fresh)


def test_recycled_socials_strong_signal():
    b = soc.BOOK = book()
    try:
        old = tk("O" * 40, twitter="https://x.com/rugdev", website="https://rugdev.xyz")
        b.observe(old)
        for i in range(3):
            b.observe(tk(chr(65 + i) * 40, twitter="https://x.com/RugDev"))
        new = tk("N" * 40, twitter="https://x.com/rugdev")
        r = reasons(new)
        assert any("Recycled socials" in x and "other coin" in x for x in r), r
        a = rugrisk.assess(new, time.time())
        assert a["score"] >= rugrisk.SCORE_RISKY or a["level"] != "ok", a
        # persisted: a fresh book on the same DB still knows the link
        b.flush()
        b2 = soc.SocialBook(b.store)
        assert len(b2.by_link["x:rugdev"]) >= 4
    finally:
        soc.BOOK = None


def test_fake_x_dead_site_changed_and_good():
    b = soc.BOOK = book()
    try:
        c = tk("C" * 40, twitter="https://x.com/i/communities/99")
        assert any("X link is an X community" in x for x in reasons(c))
        w = tk("W" * 40, twitter="https://x.com/realdev", website="https://dead.example")
        b.observe(w)
        b.web["dead.example"] = (False, 404, time.time())
        assert any("does not load" in x for x in reasons(w))
        b.web["dead.example"] = (True, 200, time.time())
        r = reasons(w)
        assert any("Socials look real" in x for x in r) and not any("does not load" in x for x in r), r
        base = rugrisk.assess(dict(w), time.time())["score"]
        # links changed / removed after first seen
        ch = tk("W" * 40, website="https://dead.example")          # the X link vanished
        assert any("X link was removed after first seen" in x for x in reasons(ch)), reasons(ch)
        ch2 = tk("W" * 40, twitter="https://x.com/someoneelse", website="https://dead.example")
        assert any("X link changed after first seen" in x for x in reasons(ch2))
        assert base < rugrisk.assess(tk("W" * 40, website="https://dead.example"), time.time())["score"]
    finally:
        soc.BOOK = None


def test_website_check_cached_and_ssrf_guard():
    b = soc.BOOK = book()
    try:
        class R:
            status_code = 200

        class C:
            n = 0

            async def head(self, url, **kw):
                C.n += 1
                return R()
        real = soc._public_host
        soc._public_host = lambda h: real(h) if h in ("127.0.0.1", "localhost") else True     # no real DNS in tests
        ok = asyncio.run(b.check_web("good.example", C()))
        assert ok is True and C.n == 1 and b.web_status("good.example") is True
        assert asyncio.run(b.check_web("127.0.0.1", C())) is None and C.n == 1     # IP literals never fetched
        assert asyncio.run(b.check_web("localhost", C())) is None and C.n == 1
    finally:
        soc._public_host = real
        soc.BOOK = None


# ------------------------------------------------------------ no_socials_mode
def _no_socials(feed):
    feed.tokens[ta.MINT].update(twitter=None, soc_known=True, soc_info=True, created_ms=(time.time() - 600) * 1000)


def test_no_socials_skip():
    store, feed, eng = setup({"no_socials_mode": "skip"})
    _no_socials(feed)
    eng.set_running(42, True)
    asyncio.run(eng.tick())
    assert not pos(store)
    assert any("no socials" in l["msg"] and l["kind"] == "skip" for l in eng.logs(42)), eng.logs(42)


def test_no_socials_cautious_half_size_tight_stop_free_ride_25():
    store, feed, eng = setup({"no_socials_mode": "cautious", "rug_ready": True, "rug_autosell": False})
    _no_socials(feed)
    eng.set_running(42, True)
    asyncio.run(eng.tick())
    p = pos(store)
    assert p and abs(p[0]["cost_sol"] - 0.05) < 0.003, (p, eng.logs(42))
    snap = json.loads(eng._apos(42)[ta.MINT]["snap"])
    assert snap["sl"] == 10 and snap["free_ride_pct"] == 25          # min(10, 2/3 of 25 = 16.7) and +25%
    assert any("Cautious entry" in l["msg"] and "half size" in l["msg"] for l in eng.logs(42))
    feed.set_price(0.00001 * 1.4)                                    # +40% gross: above the cautious +25% trigger, below +40% net
    asyncio.run(eng.tick())
    assert "free_ride" in kinds(eng), eng.logs(42)


def test_no_socials_off_enters_normally():
    store, feed, eng = setup({"no_socials_mode": "off"})
    _no_socials(feed)
    eng.set_running(42, True)
    asyncio.run(eng.tick())
    p = pos(store)
    assert p and abs(p[0]["cost_sol"] - 0.1) < 0.003


def test_socials_present_not_affected_by_skip_mode():
    store, feed, eng = setup({"no_socials_mode": "skip"})
    feed.tokens[ta.MINT].update(twitter="https://x.com/realproject", soc_known=True)
    eng.set_running(42, True)
    asyncio.run(eng.tick())
    assert pos(store)


# ------------------------------------------------------------ rug badge in the agent
def test_rug_badge_blocks_entry_only_when_rug_filter_on():
    t = ta.FakeFeed().tokens[ta.MINT]
    t.update(alert_rug=True)
    cfg = {**default_cfg("balanced")}
    assert evaluate(dict(t), cfg)["pass"] is False
    ev = evaluate(dict(t), cfg)
    assert any("rug" in str(f).lower() for f in ev["fails"]), ev["fails"]
    off = evaluate(dict(t), {**cfg, "rug_filter": False})
    assert not any("rug badge" in str(f).lower() for f in off["fails"])


# ------------------------------------------------------------ preset switch: full replace
def test_preset_switch_full_replace_a_b_a():
    store, feed, eng = setup()
    eng.save_cfg(42, {"preset": "balanced"})
    a1 = eng.cfg(42)[0]
    assert a1 == sanitize(default_cfg("balanced"))
    eng.save_cfg(42, {"sl": 4, "rug_ready": False, "no_socials_mode": "off", "flat_exit": False, "size": 0.77})   # manual edits
    assert eng.cfg(42)[0]["sl"] == 4
    eng.save_cfg(42, {"preset": "scalper"})
    b = eng.cfg(42)[0]
    assert b == sanitize(default_cfg("scalper")), {k: (b.get(k), default_cfg("scalper").get(k)) for k in b if b.get(k) != default_cfg("scalper").get(k)}
    assert b["preset"] == "scalper" and b["rug_ready"] is False and b["exit_gross"] is True
    eng.save_cfg(42, {"preset": "balanced"})
    a2 = eng.cfg(42)[0]
    assert a2 == sanitize(default_cfg("balanced")) and a2 == a1          # exactly A again, manual edits gone
    assert a2["sl"] == PRESETS["balanced"]["sl"] and a2["size"] == PRESETS["balanced"]["size"]
    assert a2["rug_ready"] is True and a2["no_socials_mode"] == "skip" and a2["exit_gross"] is False
    for k in ("flat_exit", "tp_again", "be_arm_pct", "scale_in", "verify_entry", "rug_filter", "liq_drop_skip", "exit_gross",
              "rug_autosell", "rug_ready", "no_socials_mode", "size", "max_open"):
        assert a2[k] == default_cfg("balanced")[k], k
    notes = [l["msg"] for l in eng.logs(42) if l["kind"] == "preset"]
    assert any(m.startswith("Preset → 🧪 Scalper (lab)") for m in notes) and any(m.startswith("Preset → Balanced") for m in notes)
    assert [t for w, t, _ in eng.chat.posts if t.startswith("Preset → ")]


def test_preset_switch_with_extra_keys_still_replaces_old_preset():
    store, feed, eng = setup()
    eng.save_cfg(42, {"preset": "scalper"})
    eng.save_cfg(42, {"preset": "aggressive", "size": 0.3})        # an Advanced save of a complete draft
    c = eng.cfg(42)[0]
    want = sanitize({**default_cfg("aggressive"), "size": 0.3})
    assert c == want and c["exit_gross"] is False and c["rug_filter"] is True


def test_open_positions_keep_exit_rules_after_switch():
    store, feed, eng = open_pos({"rug_ready": True, "rug_autosell": False, "sl": 25})
    snap = json.loads(eng._apos(42)[ta.MINT]["snap"])
    assert snap["sl"] == 25 and snap["rug_ready"] is True
    eng.save_cfg(42, {"preset": "scalper"})                        # Scalper: SL 15 gross, rug_ready off, 10m hold
    lab_sl = eng.cfg(42)[0]["sl"]                                  # whatever the lab champion's stop is (follows app/lab_presets.json)
    assert lab_sl < 25
    feed.set_price(0.00001 * (1 - (lab_sl + 1) / 100))             # just past the Scalper stop: stops out there, not under the old 25% stop
    asyncio.run(eng.tick())
    assert pos(store), eng.logs(42)
    ex = eng._exit_cfg(42, ta.MINT, eng._apos(42)[ta.MINT], eng.cfg(42)[0])
    assert ex["sl"] == 25 and ex["rug_ready"] is True and ex["exit_gross"] is False
    assert any("keep their original exit rules" in l["msg"] for l in eng.logs(42) if l["kind"] == "preset")


def test_view_presets_are_complete_configs():
    store, feed, eng = setup()
    v = eng.view(42)
    for k in PRESETS:
        assert v["presets"][k] == default_cfg(k)
    assert v["presets"]["scalper"]["rug_ready"] is False and v["presets"]["calm"]["rug_ready"] is True
