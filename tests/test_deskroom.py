"""Role-based desk chat: threads come only from real signals, roles stay in their lane, replies are short."""
import asyncio
import os
import tempfile
import time

os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""
os.environ.pop("XAI_API_KEY", None)

from app import deskroom as dr  # noqa: E402
from app.agent import AgentEngine  # noqa: E402
from app.chat import DeskChat, FALLBACK  # noqa: E402
from app.store import Store  # noqa: E402

NOW = time.time()


def tok(**kw):
    t = {"mint": "M1", "symbol": "ABC", "mc_usd": 12000, "liq_usd": 20000, "created_ms": (NOW - 120) * 1000,
         "twitter": "x", "source": "live", "top10": 20, "dev_pct": 2, "mint_auth": False, "freeze_auth": False}
    t.update(kw)
    return t


def test_noteworthy_only_real_signals():
    assert not dr.noteworthy(["new"])                 # plain new listing: silent
    assert not dr.noteworthy(["social"])
    assert dr.noteworthy(["new", "social"])
    assert dr.noteworthy(["whale"]) and dr.noteworthy(["volume"]) and dr.noteworthy(["liquidity"])


def test_signal_thread_roles_and_verdict():
    t = tok(whale_sol=8.0, whale_n=2, whale_last_ts=NOW)
    kinds = dr.signal_kinds("M1", t, {"whale": {"M1"}}, NOW)
    lines = dr.signal_thread(t, kinds, NOW)
    who = [w for w, _ in lines]
    assert who == ["bolt", "flux", "echo", "mira", "ori"], who
    assert "8.0 SOL" in lines[1][1]
    assert "no red flags" in lines[3][1].lower() and "$ABC" in lines[3][1]          # verdict names the coin
    assert who[-1] == "ori"
    bad = tok(whale_sol=6.0, top10=60)
    verdict = [x for w, x in dr.signal_thread(bad, ["whale"], NOW) if w == "mira"][0]
    assert "Top 10 holders own 60%" in verdict and "risky" in verdict and "Skip" in verdict     # the rug filter's own reason
    unk = tok(top10=None)
    assert "unchecked" in [x for w, x in dr.signal_thread(unk, ["whale"], NOW) if w == "mira"][0]


def test_signal_thread_is_a_debate_with_a_vote():
    """Each speaker votes buy or skip with a reason from the data; nobody speaks twice in a row; Ori counts the vote."""
    for t, kinds, result in ((tok(whale_sol=8.0), ["new", "whale"], "BUY"),
                             (tok(whale_sol=6.0, top10=60), ["new", "whale"], "SKIP"),     # rug filter risky beats 3 buys
                             (tok(whale_sol=6.0, dev_pct=None), ["new", "whale"], "BUY")):  # Echo skips, 3-1 buy
        lines = dr.signal_thread(t, kinds, NOW)
        who = [w for w, _ in lines]
        assert all(a != b for a, b in zip(who, who[1:])), who
        assert who[-1] == "ori" and result in lines[-1][1], lines
        for w, x in lines[:-1]:
            assert any(v in x.lower() for v in ("buy", "skip", "pass")), (w, x)
        assert not any(x.startswith(("Bolt, ", "Flux, ", "Mira, ")) for _, x in lines), lines


def test_vote_tally_uses_the_rug_filter():
    clean = dr.signal_thread(tok(whale_sol=8.0), ["new", "whale"], NOW)[-1][1]
    assert "4-0" in clean and "BUY" in clean and "safe" in clean
    risky = dr.signal_thread(tok(whale_sol=6.0, top10=60), ["new", "whale"], NOW)[-1][1]
    assert "3-1" in risky and "risky" in risky and "SKIP" in risky and "looks safe" not in risky
    old = dr.signal_thread(tok(whale_sol=6.0, created_ms=(NOW - 300 * 60) * 1000, dev_pct=None), ["new", "whale"], NOW)
    assert "2-2" in old[-1][1] and "SKIP" in old[-1][1], old


def test_echo_checks_the_dev():
    def echo(**kw):
        return [x for w, x in dr.signal_thread(tok(whale_sol=5.0, **kw), ["new", "whale"], NOW) if w == "echo"][0]
    assert "2%" in echo() and "buy" in echo().lower() and "rug filter" in echo().lower()
    assert "selling" in echo(dev_sold=True).lower() and "skip" in echo(dev_sold=True).lower()
    assert "20%" in echo(dev_pct=20) and "skip" in echo(dev_pct=20).lower()
    assert "unchecked" in echo(dev_pct=None).lower() and "skip" in echo(dev_pct=None).lower()
    t = dr.signal_thread(tok(whale_sol=5.0, dev_sold=True), ["new", "whale"], NOW)
    assert "SKIP" in t[-1][1] and "dev/creator" not in [x for w, x in t if w == "mira"][0]   # Mira doesn't repeat Echo


def vote(**kw):
    t = tok(**{"vol_m5": 9000, "vol_h1": 40000, "buys_m5": 60, "sells_m5": 30, "chg_m5": 8, "chg_h1": 40, **kw})
    lines = dr.signal_thread(t, dr.debate_kinds(t, NOW), NOW)
    return dict(lines), dr.says_buy(lines)


def test_every_bot_can_say_no_on_its_own_job():
    says, buy = vote()
    assert buy and set(says) == {"bolt", "flux", "iris", "echo", "mira", "ori"}
    for kw, who, word in (
            (dict(chg_m5=400), "bolt", "too late"), (dict(snipers=25), "bolt", "Snipers already hold 25%"),
            (dict(snipers_est={"snipers": 25}), "bolt", "Snipers"), (dict(buys_m5=10, sells_m5=60), "flux", "more sells than buys"),
            (dict(liq_hist=[(NOW - 300, 40000), (NOW, 20000)]), "flux", "liquidity -50%"), (dict(vol_m5=300), "flux", "Nothing fresh"),
            (dict(chg_m5=-35), "iris", "falling"), (dict(chg_m5=0), "iris", "Flat"), (dict(chg_m5=400), "iris", "chasing"),
            (dict(smart_n=2, smart_last_ts=NOW - 9 * 3600), "vega", "Too old"), (dict(dev_sold=True), "echo", "Not safe"),
            (dict(mint_auth=None, freeze_auth=None), "mira", "unchecked"), (dict(bundlers=40), "mira", "bundlers hold 40%")):
        line = vote(**kw)[0][who]
        assert word in line and "skip" in line.lower() and "buy." not in line, (who, line)


def test_ori_skips_what_nobody_is_buying_or_nobody_checked():
    for kw, word in ((dict(chg_m5=-35, buys_m5=10, sells_m5=60), "no money"), (dict(mint_auth=None, freeze_auth=None), "not complete"),
                     (dict(snipers=45, chg_m5=400), "risky")):
        says, buy = vote(**kw)
        assert not buy and says["ori"].endswith("SKIP.") and word in says["ori"], says["ori"]


def test_debate_kinds_from_data():
    t = tok(whale_sol=3.0, vol_m5=100, smart_n=2)
    assert set(dr.debate_kinds(t, NOW)) >= {"new", "whale", "volume", "smart", "social"}


def test_signal_thread_wording_varies_between_coins():
    openers = {dr.signal_thread(tok(mint=f"M{i}", symbol=f"S{i}", whale_sol=5.0), ["new", "whale"], NOW)[0][1].replace(f"S{i}", "X")
               for i in range(12)}
    assert len(openers) >= 3, openers


def test_volume_pace_only_when_numbers_agree():
    sane = dr.signal_thread(tok(vol_m5=5000, vol_h1=12000), ["volume"], NOW)
    assert any("5.0x the hourly pace" in x for _, x in sane), sane
    odd = dr.signal_thread(tok(vol_m5=68100, vol_h1=0.02), ["volume"], NOW)     # 1h from another feed, smaller than 5m
    text = " ".join(x for _, x in odd)
    assert "5m volume $68.1K" in text and "hourly pace" not in text, text


def test_agent_thread_and_review():
    cfg = {"sl": 20, "tp1": 40, "max_hold_min": 5, "pause_losses": 4}
    e = dr.agent_thread("enter", "Entered ABC via whale (sniper) with 0.1000 SOL, score 64", cfg)
    assert [w for w, _ in e] == ["vega", "mira"] and "stop -20%" in e[1][1] and "out by 5m" in e[1][1]
    x = dr.agent_thread("sl", "Stop loss -21% ABC", cfg, streak=2)
    assert [w for w, _ in x] == ["mira", "vega"] and "2 losses" in x[1][1]
    r = dr.review({"running": True, "sources": ["new", "whale"], "counts": {"new": {"found": 3, "pass": 1}, "whale": {"found": 0, "pass": 0}},
                   "stats": [{"src": "new", "active": True, "trades": 4, "win_rate": 25, "pnl_sol": -0.05}], "open": 0,
                   "n_pass": 1, "last_skip": "SKIP X: rug filter", "day_pnl": -0.6, "day_limit": 1.0})
    who = [w for w, _ in r]
    assert who == ["atlas", "ori", "vega"] and "whale is silent" in r[0][1] and "new is 1/4 wins" in r[1][1]
    assert dr.review({"running": True, "sources": ["new"], "counts": {"new": {"found": 2, "pass": 0}}}) == []   # nothing notable: silent


def test_route_and_short():
    assert dr.route("any whale buys?") == "flux" and dr.route("is it safe") == "mira" and dr.route("hello") == "vega"
    s = dr.short("One short sentence. " + "word " * 80, 60)
    assert len(s) <= 61 and s.startswith("One short sentence.")


class F:
    sol_usd = 150
    status = {"source": "live", "pumpportal": {"healthy": True}}

    def __init__(self):
        self.tokens, self.lists = {}, {"new": [], "stretch": [], "migrated": [], "trending": []}


def test_chat_posts_signal_threads_once_and_answers_by_role():
    async def run():
        with tempfile.TemporaryDirectory() as d:
            st, f = Store(os.path.join(d, "t.db")), F()
            st.user(1)
            eng = AgentEngine(st, f)
            ch = DeskChat(st, f, eng)
            f.tokens["M1"] = tok(whale_sol=9.0, whale_n=1, whale_last_ts=time.time())
            f.tokens["M2"] = tok(mint="M2", symbol="PLAIN", twitter=None, created_ms=None)   # plain token: no thread
            await ch._tick_feed()
            texts = [m["text"] for m in ch.messages(1)]
            assert any("9.0 SOL" in t for t in texts) and not any("PLAIN" in t for t in texts), texts
            n = len(texts)
            ch._last_sig = 0
            await ch._tick_feed()
            assert len(ch.messages(1)) == n                  # same token + same signal: not repeated
            r = await ch.ask(1, "any whale buys?")
            assert r[0]["who"] == "flux" and "$ABC" in r[0]["text"]
            r = await ch.ask(1, "how is the feed?")
            assert r[0]["who"] == "atlas" and "live" in r[0]["text"]
            r = await ch.ask(1, "what are my scan sources doing")
            assert r[0]["who"] == "ori" and r[-1]["who"] in ("ori", "flux")
            r = await ch.ask(1, "blah blah")
            assert r[0]["text"] == FALLBACK and len(r) == 1
            # agent stopped: why-question points to Start, no filler second line
            r = await ch.ask(1, "why no trades?")
            assert r[0]["who"] == "vega" and "stopped" in r[0]["text"]
            st.db.close()
    asyncio.run(run())


def test_review_posts_only_when_notable_and_not_repeated():
    with tempfile.TemporaryDirectory() as d:
        st, f = Store(os.path.join(d, "t.db")), F()
        st.user(1)
        eng = AgentEngine(st, f)
        ch = DeskChat(st, f, eng)
        eng.save_cfg(1, {"verify_entry": False, "preset": "aggressive", "sources": ["new", "momentum"]})
        assert ch.post_review(1) == []                       # agent stopped: silent
        eng.set_running(1, True)
        eng._src_counts[1] = {"new": {"found": 2, "pass": 0}, "momentum": {"found": 0, "pass": 0}}
        out = ch.post_review(1)
        assert out and out[0]["who"] == "atlas" and "momentum is silent" in out[0]["text"]
        assert ch.post_review(1) == []                       # identical review is not repeated
        st.db.close()


def test_owner_can_ask_for_a_debate_on_a_coin():
    async def run():
        with tempfile.TemporaryDirectory() as d:
            st, f = Store(os.path.join(d, "t.db")), F()
            st.user(1)
            ch = DeskChat(st, f, AgentEngine(st, f))
            f.tokens["M1"] = tok(whale_sol=9.0)
            for q in ("is $ABC safe to buy?", "should we buy abc", "debate $ABC"):
                r = await ch.ask(1, q)
                assert r[-1]["who"] == "ori" and ("BUY" in r[-1]["text"] or "SKIP" in r[-1]["text"]), (q, r)
                assert any(m["who"] == "echo" for m in r) and r[-1]["mint"] == "M1"
            r = await ch.ask(1, "is $NOPE safe to buy?")
            assert len(r) == 1 and "NOPE" in r[0]["text"] and "can't find" in r[0]["text"]
            st.db.close()
    asyncio.run(run())
