"""Copy buys: the loss-streak pause works in Copy mode, and a coin we just sold as a rug is not copied again. No network."""
import asyncio
import time

from app import agent
from app.agent import sanitize
from tests.test_mirror_arena import MINT, event, setup, tok

M2 = "MirrorMintBan22222222222222222222222222pump"


def mk():
    st, f, eng, arena = setup()
    eng.save_cfg(1, {"mirror_arena": True})       # the agent_cfg row exists while the desk runs
    return st, f, eng, arena


def go(eng, **over):
    cfg, _ = eng.cfg(1)
    asyncio.run(eng._mirror(1, dict(cfg, mirror_arena=True, max_open=5, budget_sol=5.0, **over)))


def quiet_gate(monkeypatch):
    async def ok(self, mint, tok):
        return None
    monkeypatch.setattr(agent.AgentEngine, "_mirror_gate", ok)


def lose(st, mint, n=1, reason="mirror"):
    """n closed losing agent rounds on `mint` (paper)."""
    for _ in range(n):
        t = tok(mint)
        st.buy(1, t, 0.1, 30, 150.0, source="agent")
        st.sell(1, dict(t, price_sol=t["price_sol"] * 0.5, price_usd=t["price_usd"] * 0.5), 100, 99, 150.0,
                source="agent", reason=reason)


def test_rug_ban_setting_default_and_range():
    assert sanitize({})["mirror_rug_ban_h"] == 24
    assert sanitize({"mirror_rug_ban_h": 999})["mirror_rug_ban_h"] == 168
    assert sanitize({"mirror_rug_ban_h": 0})["mirror_rug_ban_h"] == 0


def test_loss_streak_pauses_copy_buys_but_not_copy_sells(monkeypatch):
    quiet_gate(monkeypatch)
    st, f, eng, arena = mk()
    f.tokens[MINT], f.tokens[M2] = tok(MINT), tok(M2)
    go(eng)                                       # first look: cursor only
    event(arena, "buy", mint=M2, slot=11)
    go(eng)
    assert st.position(1, M2) is not None
    lose(st, "Other1111111111111111111111111111111pump", 4)   # 4 losses in a row (pause_losses default 4)
    event(arena, "buy", mint=MINT, slot=11)
    event(arena, "sell", mint=M2, slot=11, reason="sl")
    go(eng)
    assert st.position(1, MINT) is None, "copy buy must wait while the loss-streak pause is on"
    assert st.position(1, M2) is None, "copy sells keep running during the pause"
    assert eng.pause_state(1) is not None
    assert any(l["kind"] == "pause" for l in eng.logs(1))


def test_copy_pause_auto_resumes_after_the_timer(monkeypatch):
    quiet_gate(monkeypatch)
    st, f, eng, arena = mk()
    f.tokens[MINT] = tok(MINT)
    go(eng)
    with st.lock:
        st.db.execute("UPDATE agent_cfg SET paused_at=? WHERE user_id=1", (time.time() - 31 * 60,))
        st.db.commit()
    event(arena, "buy", mint=MINT, slot=11)
    go(eng, pause_resume_min=30)
    assert eng.pause_state(1) is None
    assert st.position(1, MINT) is not None


def test_coin_sold_as_rug_is_not_copied_again(monkeypatch):
    quiet_gate(monkeypatch)
    for reason in ("rug_guard", "rug_early", "RUG"):
        st, f, eng, arena = mk()
        f.tokens[MINT] = tok(MINT)
        lose(st, MINT, 1, reason=reason)
        go(eng)
        event(arena, "buy", mint=MINT, slot=11)
        go(eng)
        assert st.position(1, MINT) is None, reason
        assert any("rug" in l["msg"].lower() and "MIRR" in l["msg"] for l in eng.logs(1) if l["kind"] == "skip")


def test_ordinary_loss_or_ban_off_still_copies(monkeypatch):
    quiet_gate(monkeypatch)
    st, f, eng, arena = mk()
    f.tokens[MINT] = tok(MINT)
    lose(st, MINT, 1, reason="sl")                # a plain stop loss is not a rug: the bot may re-enter
    go(eng)
    event(arena, "buy", mint=MINT, slot=11)
    go(eng)
    assert st.position(1, MINT) is not None
    st, f, eng, arena = mk()
    f.tokens[MINT] = tok(MINT)
    lose(st, MINT, 1, reason="rug_guard")
    go(eng, mirror_rug_ban_h=0)
    event(arena, "buy", mint=MINT, slot=11)
    go(eng, mirror_rug_ban_h=0)
    assert st.position(1, MINT) is not None


def test_rug_ban_expires(monkeypatch):
    quiet_gate(monkeypatch)
    st, f, eng, arena = mk()
    f.tokens[MINT] = tok(MINT)
    lose(st, MINT, 1, reason="rug_guard")
    with st.lock:
        st.db.execute("UPDATE trades SET ts=ts-25*3600 WHERE user_id=1")
        st.db.commit()
    go(eng)
    event(arena, "buy", mint=MINT, slot=11)
    go(eng)
    assert st.position(1, MINT) is not None
