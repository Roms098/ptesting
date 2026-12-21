"""AgentEngine._prune_logs forgets old per-coin log/skip throttles so a long run doesn't keep one entry per coin seen."""
import os, tempfile, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app.agent import AgentEngine
from app.store import Store
from tests.test_agent import FakeFeed


def test_prune_drops_old_and_expired_entries_only():
    with tempfile.TemporaryDirectory() as d:
        eng = AgentEngine(Store(os.path.join(d, "t.db")), FakeFeed())
        now = time.time()
        eng._watch_log.update({(1, "OLD"): (now - 7200, "x"), (1, "NEW"): (now - 10, "x"), (1, "OLDF"): now - 7200})
        eng._of_last.update({"OLD": now - 7200, "NEW": now})
        eng._skip_until.update({(1, "DONE"): now - 1, (1, "WAIT"): now + 30})
        eng._prune_logs(now)
        assert set(eng._watch_log) == {(1, "NEW")}
        assert set(eng._of_last) == {"NEW"}
        assert set(eng._skip_until) == {(1, "WAIT")}
