"""Scripted chat banter uses only real desk facts. No LLM, no network, no Telegram."""
import os, random, tempfile, time

os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""

from app.banter import TEMPLATES, pick
from app.chat import DeskChat, PERSONAS
from app.agent import AgentEngine
from app.store import Store


class FakeFeed:
    sol_usd = 150.0
    tokens, lists = {}, {"new": [], "stretch": [], "migrated": []}
    status = {"source": "mock"}


def test_banter():
    assert "echo" in PERSONAS and PERSONAS["echo"]["role"] == "Research"
    assert PERSONAS["atlas"]["role"] == "Networks" and PERSONAS["ori"]["role"] == "Strategy"
    assert len(TEMPLATES) >= 40
    # no last-exit template fires without a real close
    facts = {"n_open": 0, "max_open": 5, "balance": "10.0000 SOL", "preset": "Early",
             "agent_state": "stopped", "rug_filter": "on", "ai_label": "off", "day_pnl": "+0.0000 SOL"}
    for i in range(80):
        _, lines = pick(facts, rng=random.Random(i))
        assert lines and 2 <= len(lines) <= 4
        blob = " ".join(t for _, t in lines)
        assert "$MOCK" not in blob and "Last close on" not in blob and "We closed" not in blob

    with tempfile.TemporaryDirectory() as d:
        st = Store(os.path.join(d, "t.db"))
        st.user(1)
        eng = AgentEngine(st, FakeFeed())
        ch = DeskChat(st, FakeFeed(), eng)
        # default ON, posts 2-4 lines grounded in the 10 SOL balance / Early preset
        msgs = ch.post_banter(1, now=time.time(), rng=random.Random(1))
        assert 2 <= len(msgs) <= 4
        assert {m["who"] for m in msgs} <= set(PERSONAS)
        assert "you" not in {m["who"] for m in msgs}
        text = " ".join(m["text"] for m in msgs)
        # if a grounded line ran, it must use the real balance or preset — never a fake ticker
        assert "FAKE" not in text
        # toggle off: no posts
        ch.set_banter(1, False)
        assert ch.banter_on(1) is False
        assert ch.post_banter(1, rng=random.Random(2)) == []
        # recorded exit is used, never invented
        tok = {"mint": "Mint1", "symbol": "MOCK", "price_sol": 0.0001, "price_usd": 0.015,
               "liq_usd": 20000, "price_ts": time.time()}
        st.buy(1, tok, 0.1, 50, 150, source="agent")
        r = st.sell(1, tok, 100, 50, 150, source="agent")
        st.db.execute("UPDATE trades SET reason=? WHERE id=?", ("TP2", r["id"] if "id" in r else None))
        # sell return may not include id — set reason on the only sell
        with st.lock:
            st.db.execute("UPDATE trades SET reason='TP2' WHERE user_id=1 AND side='sell'")
            st.db.commit()
        ch.set_banter(1, True)
        facts = ch.desk_facts(1)
        assert facts["last_exit_sym"] == "MOCK"
        assert facts["last_exit_reason"] == "TP2"
        assert "last_pnl" in facts
        # force a last-exit template
        hit = False
        for seed in range(200):
            _, lines = pick(facts, rng=random.Random(seed))
            blob = " ".join(t for _, t in lines)
            if "MOCK" in blob:
                assert facts["last_pnl"] in blob or "TP2" in blob
                assert "RUG" not in blob  # we did not invent a different reason
                hit = True
                break
        assert hit, "expected a grounded last-exit template to be pickable"
        print("PASS test_banter", len(TEMPLATES), "templates")
        st.db.close()


if __name__ == "__main__":
    test_banter()
