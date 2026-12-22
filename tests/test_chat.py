"""Rule-based Agent chat: answers and event lines use only provided numbers."""
import asyncio
import os, tempfile, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""
os.environ.pop("XAI_API_KEY", None)

from app.chat import DeskChat
from app.store import Store

class F:
    sol_usd = 150
    tokens, lists, status = {}, {"new": [], "stretch": [], "migrated": [], "trending": []}, {"source": "mock"}

class E:
    def cfg(self, uid): return {"preset": "aggressive", "size": 0.1, "max_open": 5, "tp1": 60, "tp1_sell": 50, "tp2": 160, "sl": 25, "trail": 22}, False
    def logs(self, uid, limit=20): return []
    def view(self, uid): return {"stats": {"pnl_sol": 0, "win_rate": None, "open": 0}}

def test():
    with tempfile.TemporaryDirectory() as d:
        st, f, e = Store(os.path.join(d, "t.db")), F(), E()
        st.user(1)
        ch = DeskChat(st, f, e)
        who, text, _, _ = ch.rule_answer(1, "what's my balance?")
        assert who == "vega" and "10" in text, text  # START_SOL
        who, text, _, _ = ch.rule_answer(1, "is the agent running?")
        assert "stopped" in text and "aggressive" in text
        who, text, _, _ = ch.rule_answer(1, "open positions")
        assert "No open" in text
        # token lookup uses only real fields; missing liq is omitted
        f.tokens["MintABC"] = {"mint": "MintABC", "symbol": "ABC", "name": "Abc", "mc_usd": 12345, "price_usd": 0.001, "source": "pumpportal"}
        f.lists["new"] = ["MintABC"]
        who, text, mint, sym = ch.rule_answer(1, "what is ABC")
        assert who == "iris" and mint == "MintABC" and "$ABC" in text and "$12.3K" in text and "liq" not in text.lower(), text
        # a plain new listing is no longer announced (that was the spam)
        asyncio.run(ch._tick_feed())
        assert not any("ABC" in m["text"] for m in ch.messages(1))
        asyncio.run(ch.ask(1, "what's my balance?"))
        ms = ch.messages(1)
        assert ms[-2]["who"] == "you" and "10" in ms[-1]["text"]
        print("PASS", len(ms), "msgs")
        st.db.close()

if __name__ == "__main__":
    test()
