"""Gemini filter advisor: grounded context, suggestion clamping, Apply cards stored with the message."""
import asyncio, os, tempfile
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""
os.environ.pop("XAI_API_KEY", None)

import app.chat as chatmod
from app.chat import DeskChat
from app.store import Store


class F:
    sol_usd = 150
    tokens = {f"m{i}": {"mint": f"m{i}", "mc_usd": 1000 * (i + 1), "vol_usd": 100 * i, "liq_usd": 5000, "source": "pump"} for i in range(10)}
    tokens["s"] = {"mint": "s", "mc_usd": 9e9, "source": "sample"}
    lists = {"new": list(tokens), "stretch": [], "migrated": [], "trending": []}
    status = {"source": "mock"}


class E:
    def cfg(self, uid): return {"preset": "balanced", "mc_min": 30000, "mc_max": 3000000, "sources": ["new"]}, False
    def logs(self, uid, limit=20): return []
    def view(self, uid): return {"stats": {"pnl_sol": 0, "win_rate": None, "open": 0}}


class FakeGate:
    def __init__(self, reply): self.reply, self.seen = reply, None
    async def advise(self, system, question):
        self.seen = system
        return self.reply


def mk(d):
    st = Store(os.path.join(d, "t.db")); st.user(1)
    return DeskChat(st, F(), E())


def test_clean_suggestions():
    c = DeskChat.clean_suggestions
    out = c([
        {"target": "pulse", "column": "new", "filters": {"min_vol": "70", "max_mc": 50000, "evil": 1, "min_fees": 9999999}, "why": "x"},
        {"target": "agent", "filters": {"mc_min": 90000, "mc_max": 10000}},          # impossible range: dropped
        {"target": "agent", "filters": {"liq_min": 40000, "sl": 5}},                  # sl is not allowed
        {"target": "pulse", "column": "bogus", "filters": {"min_vol": 1}},            # bad column: dropped
        {"target": "other", "filters": {"min_vol": 1}},
        "junk",
    ])
    assert len(out) == 2
    assert out[0]["filters"] == {"min_vol": 70.0, "max_mc": 50000.0, "min_fees": 1000.0} and out[0]["column"] == "new"
    assert out[1]["filters"] == {"liq_min": 40000.0}


def test_market_stats_excludes_samples():
    with tempfile.TemporaryDirectory() as d:
        ms = mk(d).market_stats()
        assert ms["new"]["tokens"] == 10 and ms["new"]["mc_usd"]["median"] in (5000, 6000)
        assert ms["new"]["mc_usd"]["p90"] <= 10000          # the 9e9 sample is excluded


def test_advise_posts_apply_card_and_grounds_prompt():
    with tempfile.TemporaryDirectory() as d:
        ch = mk(d)
        g = FakeGate({"text": "Try a higher floor.", "suggestions": [{"target": "pulse", "column": "new", "filters": {"min_vol": 200}, "why": "median volume is low"}]})
        chatmod.gemini_has_key = lambda: True
        chatmod.gemini_gate = lambda: g
        out = asyncio.run(ch.ask(1, "recommend market filters for new pairs"))
        assert out[0]["who"] == "gemini" and out[0]["data"]["suggestions"][0]["filters"] == {"min_vol": 200.0}
        assert '"pulse_market_now"' in g.seen and '"tokens": 10' in g.seen
        msgs = ch.messages(1)
        assert msgs[-1]["data"]["suggestions"][0]["column"] == "new"       # persisted and reloaded
        # a plain question without the button does not call Gemini
        g.seen = None
        asyncio.run(ch.ask(1, "what's my balance?"))
        assert g.seen is None
        # the button forces Gemini even without filter words
        asyncio.run(ch.ask(1, "how is it going", gemini=True))
        assert g.seen is not None


def test_advise_without_key_or_answer():
    with tempfile.TemporaryDirectory() as d:
        ch = mk(d)
        chatmod.gemini_has_key = lambda: False
        out = asyncio.run(ch.ask(1, "recommend filters"))
        assert "GEMINI_API_KEY" in out[0]["text"]
        chatmod.gemini_has_key = lambda: True
        chatmod.gemini_gate = lambda: FakeGate(None)
        out = asyncio.run(ch.ask(1, "recommend filters"))
        assert "didn't answer" in out[0]["text"]
