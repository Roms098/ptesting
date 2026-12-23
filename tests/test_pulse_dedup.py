"""Pulse de-duplication: repeated mints and copycat launches (same symbol + name, different mints)."""
import asyncio
import json
import os
import time

os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""

from app.feeds import dedupe_pulse, pulse_identity, pulse_norm

NOW_MS = time.time() * 1000


def tok(mint, symbol, name, created_s=10, **kw):
    d = {"mint": mint, "symbol": symbol, "name": name, "created_ms": NOW_MS - created_s * 1000,
         "mc_usd": 1600, "tx_m5": 0, "vol_m5": 0, "source": "live"}
    d.update(kw)
    return d


def test_norm_and_identity():
    assert pulse_norm(" ITS CALLED FUNGU... ") == "itscalledfungu"
    assert pulse_norm("Fungus") == "fungus"
    assert pulse_identity({"symbol": "?", "name": "Something"}) is None
    assert pulse_identity({"symbol": "ABC", "name": "UNKNOWN"}) is None
    assert pulse_identity({"symbol": "ABC", "name": ""}) is None
    assert pulse_identity({"symbol": "ABC"}) is None
    assert pulse_identity({"symbol": "Fungus", "name": "ITS CALLED FUNGU..."}) == ("fungus", "itscalledfungu")


def test_duplicate_mints_collapsed():
    toks = {"A": tok("A", "AAA", "Alpha"), "B": tok("B", "BBB", "Beta")}
    assert dedupe_pulse(["A", "B", "A", "A", "B"], toks) == ["A", "B"]
    assert dedupe_pulse(["A", "missing", "B"], toks) == ["A", "B"]


def test_copycat_launches_collapsed_to_strongest():
    toks = {
        "F1": tok("F1", "fungus", "ITS CALLED FUNGU...", created_s=9),
        "F2": tok("F2", "Fungus ", "its called fungu", created_s=10),
        "P": tok("P", "PLAN50", "Planet Soljack"),
    }
    # two 0-tx launches tie on traction -> earliest launch (F2, 10s) kept; order preserved
    assert dedupe_pulse(["P", "F1", "F2"], toks) == ["P", "F2"]
    # higher activity wins even if newer
    toks["F1"]["tx_m5"] = 12
    assert dedupe_pulse(["P", "F1", "F2"], toks) == ["P", "F1"]
    toks["F1"]["tx_m5"] = 0
    toks["F2"]["vol_m5"] = 300
    assert dedupe_pulse(["F1", "F2"], toks) == ["F2"]
    toks["F2"]["vol_m5"] = 0
    toks["F1"]["liq_usd"] = 5000
    assert dedupe_pulse(["F1", "F2"], toks) == ["F1"]
    toks["F1"]["liq_usd"] = 0
    toks["F2"]["mc_usd"] = 4000
    assert dedupe_pulse(["F1", "F2"], toks) == ["F2"]


def test_held_or_smart_flagged_never_dropped():
    toks = {
        "F1": tok("F1", "fungus", "ITS CALLED FUNGU...", created_s=9, tx_m5=50, vol_m5=9000),
        "F2": tok("F2", "fungus", "ITS CALLED FUNGU...", created_s=10),
    }
    assert dedupe_pulse(["F1", "F2"], toks) == ["F1"]
    assert dedupe_pulse(["F1", "F2"], toks, held={"F2"}) == ["F2"]
    assert dedupe_pulse(["F1", "F2"], toks, smart_mints={"F2"}) == ["F2"]
    toks["F2"]["smart"] = 2
    assert dedupe_pulse(["F1", "F2"], toks) == ["F2"]
    # both protected -> both kept
    assert dedupe_pulse(["F1", "F2"], toks, held={"F1", "F2"}) == ["F1", "F2"]


def test_different_or_placeholder_names_not_collapsed():
    toks = {
        "A": tok("A", "fungus", "ITS CALLED FUNGU..."),
        "B": tok("B", "fungus", "Fungus The Real One"),       # same symbol, different name
        "C": tok("C", "dog", "ITS CALLED FUNGU..."),          # same name, different symbol
        "U1": tok("U1", "?", "?"),
        "U2": tok("U2", "?", "?"),
        "U3": tok("U3", "UNKNOWN", "Unknown"),
        "U4": tok("U4", "unknown", "unknown"),
        "E1": tok("E1", "", ""),
        "E2": tok("E2", None, None),
    }
    order = list(toks)
    assert dedupe_pulse(order, toks) == order


def test_tokens_dict_untouched():
    toks = {"F1": tok("F1", "fungus", "x y"), "F2": tok("F2", "fungus", "x y")}
    before = {k: dict(v) for k, v in toks.items()}
    dedupe_pulse(["F1", "F2"], toks)
    assert toks == before


def test_api_pulse_dedupes_and_counts_match(monkeypatch):
    import app.main as main
    from tests.test_pulse_sources import StubFeed
    f = StubFeed()
    now = time.time() * 1000
    f.tokens.update({
        "FungusMint1": tok("FungusMint1", "fungus", "ITS CALLED FUNGU...", created_ms=now - 9000),
        "FungusMint2": tok("FungusMint2", "fungus", "ITS CALLED FUNGU...", created_ms=now - 10000),
        "PlanMint111": tok("PlanMint111", "PLAN50", "Planet Soljack", created_ms=now - 9000),
    })
    for t in f.tokens.values():
        t.setdefault("created_ms", now)
    f._rebuild_lists()
    f.lists["new"] = ["PlanMint111", "FungusMint1", "FungusMint2", "FungusMint1"]
    f.lists["trending"] = ["FungusMint2", "FungusMint1"]
    monkeypatch.setattr(main, "feed", f)
    d = json.loads(asyncio.run(main.pulse(cu={"id": 1, "auth": "test"})).body)
    new = [t["mint"] for t in d["lists"]["new"]]
    assert new == ["PlanMint111", "FungusMint2"]
    assert d["counts"]["new"] == len(new) == 2
    assert [t["mint"] for t in d["lists"]["trending"]] == ["FungusMint2"]
    assert d["counts"]["trending"] == 1
    # underlying token dict keeps every mint
    assert "FungusMint1" in f.tokens and "FungusMint2" in f.tokens
