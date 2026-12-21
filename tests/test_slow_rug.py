"""Slow rug: top-10 share falls >= slow_rug_drop points while held AND the position is red -> sell; winners kept."""
import os, tempfile
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app.agent import AgentEngine, default_cfg
from app.store import Store
from tests.test_agent import FakeFeed


def test_slow_rug_only_on_falling_top10_while_losing():
    with tempfile.TemporaryDirectory() as d:
        eng = AgentEngine(Store(os.path.join(d, "t.db")), FakeFeed())
        cfg, pos, key = {**default_cfg("balanced"), "slow_rug_drop": 8}, {"opened_at": 100}, (1, "M")
        assert default_cfg("balanced")["slow_rug_drop"] == 0          # off by default (owner choice)
        assert eng._slow_rug(key, {"top10": 40}, cfg, pos, -2) is None              # first sample = baseline
        assert eng._slow_rug(key, {"top10": 35}, cfg, pos, -5) is None              # only 5 points
        assert eng._slow_rug(key, {"top10": 30}, cfg, pos, +20) is None             # healthy pump spreads holders
        assert "40% to 30%" in eng._slow_rug(key, {"top10": 30}, cfg, pos, -6)      # big wallets out + red = sell
        assert eng._slow_rug(key, {"top10": 30}, cfg, {"opened_at": 200}, -6) is None   # new round: new baseline
        assert eng._slow_rug(key, {"top10": None}, cfg, pos, -6) is None            # no holder data: never sells
        assert eng._slow_rug(key, {"top10": 10}, {**cfg, "slow_rug_drop": 0}, pos, -9) is None   # 0 = off
