"""/api/pulse builds each coin's row once per request, however many lists the coin is in."""
import os

os.environ.setdefault("DESK_SKIP_DOTENV", "1")


def test_coin_in_two_lists_is_built_once_and_sent_in_both(monkeypatch):
    from fastapi.testclient import TestClient
    import app.main as main
    mint, calls, real = "PulseSpeed1", [], main.public_token
    monkeypatch.setitem(main.feed.tokens, mint, {"mint": mint, "symbol": "FAST", "name": "Fast é", "source": "live"})
    monkeypatch.setitem(main.feed.lists, "new", [mint])
    monkeypatch.setitem(main.feed.lists, "trending", [mint])
    monkeypatch.setattr(main, "public_token", lambda t: calls.append(t["mint"]) or real(t))
    main.app.dependency_overrides[main.current_user] = lambda: {"id": 1, "auth": "test"}
    try:
        r = TestClient(main.app).get("/api/pulse")
    finally:
        main.app.dependency_overrides.clear()
    d = r.json()
    assert r.status_code == 200 and r.headers["content-type"].startswith("application/json")
    assert calls == [mint]
    assert d["lists"]["new"] == d["lists"]["trending"] and d["lists"]["new"][0]["name"] == "Fast é"
    assert d["counts"]["new"] == 1 and "sig" in d["lists"]["new"][0]
