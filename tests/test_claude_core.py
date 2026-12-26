"""Claude Core: with ANTHROPIC_API_KEY the AI core calls Anthropic's Messages API instead of xAI."""
import asyncio, os, tempfile
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app import grok_core as gc


def test_provider_follows_keys_and_override(monkeypatch):
    for k in ("ANTHROPIC_API_KEY", "XAI_API_KEY", "CORE_PROVIDER"):
        monkeypatch.delenv(k, raising=False)
    assert gc.provider() == "grok" and not gc.has_key() and gc.key_name() == "XAI_API_KEY"
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-test")
    assert gc.provider() == "claude" and gc.has_key() and gc.core_name() == "Claude Core"
    assert gc.model_name().startswith("claude-") and gc.tune_model_name().startswith("claude-")
    monkeypatch.setenv("CORE_PROVIDER", "grok")
    assert gc.provider() == "grok" and not gc.has_key()


def test_reads_anthropic_reply_and_skips_search_blocks():
    msg = {"type": "message", "content": [{"type": "server_tool_use", "name": "web_search"},
                                           {"type": "web_search_tool_result", "content": []},
                                           {"type": "text", "text": '{"decision": "skip"'}, {"type": "text", "text": "}"}]}
    assert gc.response_text(msg) == '{"decision": "skip"}'


def test_ask_sends_messages_payload_with_web_search(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-test")
    monkeypatch.delenv("CORE_PROVIDER", raising=False)
    from app.store import Store
    with tempfile.TemporaryDirectory() as d:
        core = gc.GrokCore(Store(os.path.join(d, "t.db")), engine=None)
        sent = {}

        async def fake_post(payload, timeout=None):
            sent.update(payload)
            return 200, {"type": "message", "content": [{"type": "text", "text": "ok"}]}
        core._post = fake_post
        out = asyncio.run(core.ask(1, "sys", "check $DOG", x=True, max_tokens=200))
        assert out == "ok" and sent["system"] == "sys" and sent["messages"][0]["role"] == "user"
        assert sent["tools"][0]["name"] == "web_search" and "input" not in sent and sent["max_tokens"] >= 200


def test_402_says_out_of_credits_and_keys_are_scrubbed(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-secret123")
    from app.store import Store
    with tempfile.TemporaryDirectory() as d:
        core = gc.GrokCore(Store(os.path.join(d, "t.db")), engine=None)

        async def fake_post(payload, timeout=None):
            return 402, {"error": {"message": "credit balance too low"}}
        core._post = fake_post
        assert asyncio.run(core.ask(1, "s", "u")) is None
        err = core.status(1)["last_error"]
        assert "Anthropic http 402" in err and "credits" in err
        assert "sk-ant-secret123" not in gc.GrokCore._scrub("key sk-ant-secret123 leaked")


def test_models_that_think_first_get_room_to_answer(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-test")
    monkeypatch.delenv("CORE_PROVIDER", raising=False)
    from app.store import Store
    with tempfile.TemporaryDirectory() as d:
        core, sent = gc.GrokCore(Store(os.path.join(d, "t.db")), engine=None), []

        async def fake_post(payload, timeout=None):
            sent.append((payload, timeout))
            return 200, {"type": "message", "content": [{"type": "text", "text": "ok"}]}
        core._post = fake_post
        asyncio.run(core.ask(1, "s", "u", max_tokens=120))
        asyncio.run(core.ask(1, "s", "u", max_tokens=120, model="claude-haiku-4-5"))
        (new, t), (old, _) = sent
        assert new["max_tokens"] >= 4000 and new["output_config"] == {"effort": "low"} and t >= 30
        assert old["max_tokens"] == 120 and "output_config" not in old
