"""Dev past coins from pump.fun: count made / graduated / dead; serial launcher = hard flag, weak = warning, good = plus.
Lookup failures leave the dev unchecked (never a guess). No network: payloads are canned."""
import asyncio
import time

import httpx

from app import devhistory, rugrisk

NOW = time.time()
H = 3600 * 1000


def coin(i, mc_sol=30, complete=False, age_h=5):
    return {"mint": f"P{i}", "symbol": f"S{i}", "market_cap": mc_sol, "usd_market_cap": mc_sol * 150,
            "complete": complete, "created_timestamp": int(NOW * 1000 - age_h * H)}


def tok(**kw):
    t = {"mint": "NEW", "symbol": "NEW", "creator": "DEVX", "mc_usd": 20000, "liq_usd": 15000,
         "created_ms": (NOW - 600) * 1000, "top10": 20, "dev_pct": 2, "source": "live"}
    t.update(kw)
    return t


def test_summary_verdicts():
    serial = devhistory.summarize([coin(i) for i in range(6)], "NEW", NOW)
    assert serial["verdict"] == "serial" and serial["n"] == 6 and serial["dead"] == 6 and serial["grads"] == 0
    weak = devhistory.summarize([coin(0), coin(1), coin(2), coin(3, mc_sol=200)], "NEW", NOW)
    assert weak["verdict"] == "weak"
    good = devhistory.summarize([coin(0), coin(1, complete=True)], "NEW", NOW)
    assert good["verdict"] == "good" and good["grads"] == 1
    fresh = devhistory.summarize([coin(0, age_h=0.2), coin(1, age_h=0.2), coin(2, age_h=0.2), coin(3, age_h=0.2), coin(4, age_h=0.2)], "NEW", NOW)
    assert fresh["dead"] == 0 and fresh["verdict"] != "serial"          # too young to call dead
    first = devhistory.summarize([], "NEW", NOW)
    assert first["verdict"] == "new" and first["n"] == 0
    assert devhistory.summarize([coin(0), {"mint": "NEW"}], "NEW", NOW)["n"] == 1   # the coin itself is not history


def test_parse_handles_list_and_wrapped_payloads():
    c = [coin(0)]
    assert devhistory.parse_coins(c) == c
    assert devhistory.parse_coins({"coins": c}) == c and devhistory.parse_coins({"data": c}) == c
    assert devhistory.parse_coins({"error": "x"}) is None and devhistory.parse_coins("nope") is None


def setup_function(_):
    devhistory.PF_URLS[:] = ["https://example.test/dev/{wallet}"]       # an outside source for the lookup tests


def teardown_function(_):
    devhistory.PF_URLS[:] = []


def _client(status=200, body=None):
    def h(req):
        return httpx.Response(status, json=body if body is not None else {})
    return httpx.AsyncClient(transport=httpx.MockTransport(h))


def test_lookup_caches_and_rug_filter_flags_serial_launcher():
    devhistory.reset()
    s = asyncio.run(devhistory.lookup("DEVX", "NEW", client=_client(body=[coin(i) for i in range(6)]), now=NOW))
    assert s["verdict"] == "serial" and devhistory.pf_summary("DEVX")["verdict"] == "serial"
    a = rugrisk.assess(tok(), NOW)
    assert a["level"] == "rug" and any(h.startswith("dev serial") for h in a["hard"])
    rugrisk.assess_tok(tok(mint="NEW2"), NOW)                 # flagged only by dev history: never recorded as a rug
    assert devhistory.prior_rugs("DEVX", "zzz") == []
    devhistory.reset()


def test_failed_lookup_stays_unchecked():
    devhistory.reset()
    assert asyncio.run(devhistory.lookup("DEVY", "NEW", client=_client(status=403), now=NOW)) is None
    assert devhistory.pf_summary("DEVY") is None
    sig = [x for x in rugrisk.assess(tok(creator="DEVY"), NOW)["signals"] if x["k"] == "dev_past"]
    assert sig and sig[0]["status"] == "unknown"
    devhistory.reset()


def test_weak_dev_is_a_warning_not_a_block():
    devhistory.reset()
    asyncio.run(devhistory.lookup("DEVW", "NEW", client=_client(body=[coin(0), coin(1), coin(2), coin(3, mc_sol=200)]), now=NOW))
    a = rugrisk.assess(tok(creator="DEVW"), NOW)
    sig = [x for x in a["signals"] if x["k"] == "dev_past"][0]
    assert sig["status"] in ("warn", "bad") and not any(h.startswith("dev serial") for h in a["hard"])
    devhistory.reset()


def test_desk_feed_records_launches_and_builds_the_dev_record():
    import os
    import tempfile
    from app.store import Store
    devhistory.reset()
    with tempfile.TemporaryDirectory() as d:
        devhistory.attach(Store(os.path.join(d, "t.db")))
        sol = 150.0
        toks = [{"mint": f"D{i}", "symbol": f"D{i}", "creator": "SER", "mc_usd": 30 * sol, "created_ms": (NOW - 5 * 3600) * 1000}
                for i in range(6)]
        toks.append({"mint": "NOCREATOR", "mc_usd": 1})
        assert devhistory.record_tokens(toks, sol, NOW) == 6
        s = devhistory.pf_summary("SER")
        assert s["verdict"] == "serial" and s["n"] == 6           # its next coin: 6 past coins, all dead
        new = tok(creator="SER", mint="NEWX")
        assert rugrisk.assess(new, NOW)["level"] == "rug"
        # a graduated coin turns the dev "good"
        devhistory.record_tokens([{"mint": "D0", "symbol": "D0", "creator": "SER", "mc_usd": 90000, "complete": True,
                                   "created_ms": (NOW - 5 * 3600) * 1000}], sol, NOW + 120)
        assert devhistory.pf_summary("SER", now=NOW + 200)["verdict"] == "good"
        devhistory.reset()


def test_report_counts():
    devhistory.reset()
    devhistory.record_tokens([{"mint": f"R{i}", "creator": "RR", "mc_usd": 30 * 150, "created_ms": (NOW - 5 * 3600) * 1000}
                              for i in range(6)], 150.0, NOW)
    r = devhistory.report(NOW)
    assert r["coins"] == 6 and r["devs"] == 1 and r["serial"] == 1
    devhistory.reset()
