"""Copy buys of "risky" coins are smaller, never skipped. No network."""
from app import agent
from tests.test_mirror_arena import MINT, event, run, setup, tok


def bought(level, monkeypatch):
    monkeypatch.setattr(agent.rugrisk, "assess_tok", lambda *a, **k: {"level": level, "score": 50, "reasons": []})
    st, f, eng, arena = setup()
    f.tokens[MINT] = tok(MINT)
    run(eng)
    event(arena, "buy")
    run(eng)
    return st.position(1, MINT)["cost_sol"]


def test_risky_copy_buy_is_half_size(monkeypatch):
    full = bought("ok", monkeypatch)
    assert abs(bought("risky", monkeypatch) - full / 2) < full * 0.05
