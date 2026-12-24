"""Agent page: folded Strategy groups, held coins first, and Lab reads that can't collide (owner: improve the Agent page, Dec 24)."""
import sqlite3
from concurrent.futures import ThreadPoolExecutor

from app import labsim

JS = open("web/agent.js", encoding="utf-8").read()


def test_the_lab_can_be_read_while_it_saves():
    st = labsim.Store(sqlite3.connect(":memory:", check_same_thread=False))

    def work(i):
        for n in range(400):
            if i % 2:
                st.event(n, "scalper", i, "x")
            else:
                st.q("SELECT * FROM events WHERE pid=? ORDER BY id DESC LIMIT ?", i + 1, 20)
    with ThreadPoolExecutor(8) as ex:
        list(ex.map(work, range(8)))                  # raises sqlite3.InterfaceError without the lock
    assert st.q("SELECT COUNT(*) n FROM events")[0]["n"] == 1600


def test_strategy_groups_fold_and_say_what_is_on():
    assert [k for k in ("alerts", "copy", "shadow", "manage", "win") if f'return fold("{k}"' not in JS] == []
    assert '" of " + all + " on"' in JS


def test_coins_you_hold_come_before_the_picture():
    live = JS[JS.index("held = data.positions.length > 0"):]
    assert live.index('(held ? "" : vision)') < live.index("<h3>Positions") < live.index('(held ? vision : "")')
