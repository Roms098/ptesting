"""Chat tab v2: phone look plus three fixes (scroll jump, waiting state, lost question on error). No server change."""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
JS = (ROOT / "web" / "chat.js").read_text()
HTML = (ROOT / "web" / "index.html").read_text()


def test_refresh_does_not_pull_reader_to_the_bottom():
    assert "near || onChat()" not in JS
    assert "chatNew" in HTML and "chatNew" in JS


def test_waiting_state_and_question_restored_on_error():
    send = JS[JS.index("function send("):JS.index("function boot(")]
    assert "pending" in send and "inp.value = text" in send


def test_debate_result_badge_reads_the_server_tally():
    from app import deskroom
    rx = re.search(r"var TALLY = /(.+)/;", JS).group(1)
    src = Path(deskroom.__file__).read_text()
    tallies = re.findall(r'tally = f"(.+)"', src)
    assert len(tallies) == 8
    for t in tallies:
        assert re.search(rx, t.replace("{BUY_TAIL}", deskroom.BUY_TAIL).replace("{BUY_HALF}", deskroom.BUY_HALF)), t


def test_quick_questions_only_use_commands_the_server_answers():
    assert "data-chatq" in JS and "data-chatfill" in JS
    assert "grok" not in HTML[HTML.index('id="view-chat"'):HTML.index('id="chatForm"')].lower()
