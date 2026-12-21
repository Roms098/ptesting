"""Gemini 2.0 Flash was shut down by Google (June 2026): default to the auto-updating Flash alias and report real errors."""
import asyncio
import os

import httpx

from app import gemini


def test_default_model_is_the_live_flash_alias(monkeypatch):
    monkeypatch.delenv("GEMINI_MODEL", raising=False)
    assert gemini.DEFAULT_MODEL == "gemini-flash-latest"
    assert gemini.model_name() == "gemini-flash-latest"


def test_retired_model_in_env_is_replaced(monkeypatch):
    monkeypatch.setenv("GEMINI_MODEL", "gemini-2.0-flash")
    assert gemini.model_name() == "gemini-flash-latest"
    monkeypatch.setenv("GEMINI_MODEL", "gemini-3.5-flash")
    assert gemini.model_name() == "gemini-3.5-flash"


def test_http_error_is_kept_for_the_chat(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    g = gemini.GeminiGate()

    def h(req):
        return httpx.Response(404, json={"error": {"code": 404, "status": "NOT_FOUND", "message": "models/x is not found for API version v1beta"}})
    client = httpx.AsyncClient(transport=httpx.MockTransport(h))
    text, _ = asyncio.run(g.generate("hi", client=client))
    assert text is None
    assert "404" in g.last_error and "not found" in g.last_error and "k" not in g.last_error.replace("not found", "")
