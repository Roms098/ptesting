"""🧪 Lab inside the desk (app/lablive.py): seed snapshot, own DB, paper-only, read-only /api/lab."""
import json, os, re, sqlite3, tempfile, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
os.environ["RUN_BOT"] = "0"
os.environ["TELEGRAM_BOT_TOKEN"] = ""
from app import lablive, labsim

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def counts(p):
    c = sqlite3.connect(f"file:{p}?mode=ro", uri=True)
    try:
        return {t: c.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] for t in ("param_sets", "positions", "trades", "events")}
    finally:
        c.close()


class FakeFeed:
    def __init__(self, toks, lists):
        self.tokens, self.lists = toks, lists


class FakeAlerts:
    def __init__(self, rows):
        self.rows = rows

    def feed_view(self, src, sort):
        return {"rows": self.rows}


def tok(m, price=0.0001, mc=30000, **kw):
    now = time.time()
    d = {"mint": m, "symbol": m.upper(), "price_usd": price, "mc_usd": mc, "liq_usd": 15000, "source": "live",
         "created_ms": (now - 1200) * 1000, "vol_m5": 5000, "buys_m5": 40, "sells_m5": 15, "chg_m5": 12}
    d.update(kw)
    return d


def mk(tmp, feed=None, alerts=None):
    return lablive.LabLive(feed or FakeFeed({}, {}), None, alerts, path=os.path.join(tmp, "lab.db"))


def test_seed_snapshot_is_public_and_complete():
    seed = lablive.SEED
    n = counts(seed)
    assert n["param_sets"] >= 12 and n["trades"] >= 143
    c = sqlite3.connect(f"file:{seed}?mode=ro", uri=True)
    tables = {r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    assert tables <= {"param_sets", "positions", "trades", "events", "sqlite_sequence"}
    blob = " ".join(str(r) for t in ("param_sets", "positions", "trades", "events") for r in c.execute(f"SELECT * FROM {t}"))
    c.close()
    for pat in (r"[0-9]{8,10}:[A-Za-z0-9_-]{35}", r"ghp_[A-Za-z0-9]{30,}", r"github_pat_", r"PRIVATE KEY",
                r"(api[_-]?key|secret|password)\s*[=:]", r"[1-9A-HJ-NP-Za-km-z]{87,88}"):
        assert not re.search(pat, blob, re.I), pat


def test_seed_only_when_missing_and_never_overwrites():
    tmp = tempfile.mkdtemp()
    p = os.path.join(tmp, "sub", "lab.db")
    assert lablive.seed_if_missing(p) is True
    assert counts(p) == counts(lablive.SEED)
    c = sqlite3.connect(p)
    c.execute("INSERT INTO events(ts, trader, pid, msg) VALUES (1, 'quality', 6, 'marker')")
    c.commit(); c.close()
    assert lablive.seed_if_missing(p) is False
    c = sqlite3.connect(p)
    assert c.execute("SELECT COUNT(*) FROM events WHERE msg='marker'").fetchone()[0] == 1


def test_db_lives_under_data_next_to_desk_db(monkeypatch):
    monkeypatch.delenv("LAB_DB", raising=False)
    monkeypatch.setenv("DB_PATH", "/x/y/data/paper.db")
    assert lablive.db_path() == "/x/y/data/lab.db"
    monkeypatch.delenv("DB_PATH")
    assert lablive.db_path() == os.path.join(ROOT, "data", "lab.db")


def test_env_switch(monkeypatch):
    monkeypatch.delenv("LAB_IN_DESK", raising=False)
    assert lablive.enabled() is True
    for v in ("0", "false", "off", "no", "OFF"):
        monkeypatch.setenv("LAB_IN_DESK", v)
        assert lablive.enabled() is False


def test_view_reports_champion_stats_open_and_closed_per_trader():
    tmp = tempfile.mkdtemp()
    feed = FakeFeed({"a": tok("a", 0.00012), "b": tok("b")}, {})
    lab = mk(tmp, feed)
    lab.open()
    v = lab.view()
    assert v["paper_only"] is True
    assert [t["trader"] for t in v["traders"]] == list(labsim.ORDER)
    seed = sqlite3.connect(f"file:{lablive.SEED}?mode=ro", uri=True)
    champ = dict(seed.execute("SELECT trader, pid FROM param_sets WHERE role='champion'").fetchall())
    for t in v["traders"]:
        if t["trader"] in champ:
            assert t["champion_pid"] == champ[t["trader"]]
            n = seed.execute("SELECT COUNT(*) FROM trades WHERE pid=?", (t["champion_pid"],)).fetchone()[0]
            assert t["stats"]["trades"] == n
        else:
            assert t["champion_pid"] is not None
            assert t["stats"]["trades"] == 0
        for o in t["open"]:
            assert {"mint", "symbol", "entry_mc", "move_pct", "role", "pid"} <= set(o)
        for c in t["recent"]:
            assert "reason" in c and "mint" in c
    q = next(t for t in v["traders"] if t["trader"] == "quality")
    assert q["challenger_pid"] == 10
    json.dumps(v)


def test_open_move_uses_local_desk_price():
    tmp = tempfile.mkdtemp()
    feed = FakeFeed({}, {})
    lab = mk(tmp, feed)
    lab.open()
    rows = lab.store.q("SELECT p.mint, p.entry_mark FROM positions p JOIN param_sets s USING(pid) WHERE s.role='champion' LIMIT 1")
    if not rows:
        return
    m = rows[0]["mint"]
    feed.tokens[m] = tok(m, rows[0]["entry_mark"] * 1.5)
    moves = [o["move_pct"] for t in lab.view()["traders"] for o in t["open"] if o["mint"] == m]
    assert moves and any(abs(x - 50.0) < 0.2 for x in moves)   # same mint can be open in two variants


def test_candidates_come_from_desk_lists_and_alert_rows():
    now = time.time()
    feed = FakeFeed({"a": tok("a"), "b": tok("b"), "s": tok("s", source="sample"), "d": tok("d")},
                    {"new": ["a", "s"], "stretch": [], "migrated": [], "trending": ["d"]})
    alerts = FakeAlerts([{"mint": "b", "early_ts": now - 60, "reg_ts": None, "first_ts": now - 60, "alert_mc": 10000,
                          "rug": False, "state": "dropped"}])
    lab = mk(tempfile.mkdtemp(), feed, alerts)
    c = lab.candidates(now)
    assert set(c) == {"a", "d"}                 # same as the lab feed: pulse lists + Discover; sample coins dropped
    feed.lists["migrated"] = ["b"]
    c = lab.candidates(now)
    assert c["b"]["dropped"] is True            # alert row marks a listed coin as dropped
    assert "new" in c["a"]["tags"] and "disc" in c["a"]["tags"]


def test_module_never_touches_agent_or_wallets():
    src = open(os.path.join(ROOT, "app", "lablive.py")).read() + open(os.path.join(ROOT, "app", "labsim.py")).read()
    for bad in ("agent_settings", "save_cfg", "from .store", "import store", "realmod", "from .real", "keypair", "httpx", "urllib"):
        assert bad not in src, bad


def test_lab_routes_are_get_only():
    import app.main as main
    routes = [r for r in main.app.routes if getattr(r, "path", "") == "/api/lab"]
    assert routes and all(r.methods <= {"GET", "HEAD"} for r in routes)


def test_api_lab_is_read_only_and_does_not_change_agent(monkeypatch):
    from fastapi.testclient import TestClient
    import app.main as main
    tmp = tempfile.mkdtemp()
    monkeypatch.setenv("LAB_DB", os.path.join(tmp, "lab.db"))
    lab = lablive.LabLive(main.feed, main.smart, main.alerts, path=os.path.join(tmp, "lab.db"))
    lab.open()
    old = main.lab_live
    main.lab_live = lab
    try:
        main.app.dependency_overrides[main.current_user] = lambda: {"id": 1, "auth": "test"}
        c = TestClient(main.app)
        before = c.get("/api/agent").json()
        r = c.get("/api/lab")
        assert r.status_code == 200
        d = r.json()
        assert d["paper_only"] is True and len(d["traders"]) == len(labsim.ORDER)
        assert c.post("/api/lab").status_code == 405
        after = c.get("/api/agent").json()
        bk = before.get("config") or before.get("cfg")
        ak = after.get("config") or after.get("cfg")
        assert bk == ak
    finally:
        main.lab_live = old
        main.app.dependency_overrides.clear()
