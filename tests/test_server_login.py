"""On a server the desk is on the open internet: a login is needed and password guesses are slow (owner: run the bots 24/7, Dec 24)."""
import asyncio
import re
import time

from app import auth, main


def test_many_guesses_at_once_are_taken_one_by_one(monkeypatch):
    monkeypatch.setattr(auth, "ACCESS_PASSWORD", "right-one")
    real, naps = asyncio.sleep, []

    async def nap(s):
        naps.append(s)
        await real(0.05)
    monkeypatch.setattr(main.asyncio, "sleep", nap)

    async def go():
        t = time.monotonic()
        out = await asyncio.gather(*(main.auth_password(None, "no") for _ in range(6)))
        return out, time.monotonic() - t
    out, took = asyncio.run(go())
    assert naps == [1] * 6 and took >= 0.3 and all("Wrong" in r.headers["location"] for r in out)


def test_the_server_file_needs_a_login_and_holds_no_secret():
    y = open("render.yaml", encoding="utf-8").read()
    assert re.search(r"key: ACCESS_PASSWORD\s+generateValue: true", y) and re.search(r'key: LOCAL_NO_LOGIN[^\n]*\s+value: "0"', y)
    assert "DEV_AUTH" not in y and "mountPath: /opt/render/project/src/data" in y and "/opt/render/project/src/data/paper.db" in y
