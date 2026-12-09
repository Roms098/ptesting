"""Rug badge levels, early-exit triggers, warning dedupe."""
import asyncio, os, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app import rugrisk, socials as soc
from app.rugrisk import RugRisk, assess, early_exit, track


def tok(**kw):
    t = {"mint": "M" * 40, "symbol": "TST", "source": "pumpportal", "price_usd": 0.00001, "mc_usd": 50000, "liq_usd": 20000,
         "twitter": "https://x.com/realdev", "soc_known": True, "soc_info": True, "created_ms": (time.time() - 3600) * 1000,
         "mint_auth": False, "freeze_auth": False, "top10": 18, "dev_pct": 1, "buys_m5": 40, "sells_m5": 30, "lp_locked_pct": 100,
         "rc_checked": time.time(), "rc_score": 5}
    t.update(kw)
    return t


def test_levels():
    soc.BOOK = None
    assert assess(tok(), time.time())["level"] == "ok"
    r = assess(tok(mint_auth=True, freeze_auth=True, top10=70), time.time())
    assert r["level"] in ("risky", "rug") and any("authority" in x.lower() for x in r["reasons"])
    now = time.time()
    dead = assess(tok(alert_rug=True), now)
    assert dead["level"] == "rug" and dead["score"] >= 80
    drained = tok(liq_usd=50, dsliq_hist=[[now - 60, 20000.0], [now - 5, 50.0]])
    assert assess(drained, now)["level"] == "rug"


def test_unknown_is_not_ok_but_not_rug():
    t = tok()
    for k in ("mint_auth", "freeze_auth", "top10", "dev_pct", "lp_locked_pct", "rc_score", "rc_checked"):
        t.pop(k)
    a = assess(t, time.time())
    assert a["partial"] and a["not_checked"] and a["level"] != "rug"


def test_early_exit_triggers():
    now = time.time()
    a = {"opened_at": now - 120}

    def run(t):
        t.pop("_rr", None)
        return early_exit(t, a, now, assess(t, now))
    base = tok()
    track(base, now - 100)
    assert run(base) is None
    t = tok(liq_usd=12000, dsliq_hist=[[now - 100, 20000.0], [now - 5, 12000.0]])
    c = run(t)
    assert c and "iquid" in c[1], c
    t = tok(dev_sold=True, dev_pct=0.2, price_usd=0.000008, chg_m5=-25)
    t["rr"] = {"dev": [[now - 90, 6.0]], "top10": [], "whale": []}
    assert run(t) is not None
    t = tok(buys_m5=5, sells_m5=60, chg_m5=-35)
    c = run(t)
    assert c and "sell" in c[1].lower(), c
    t = tok(alert_rug=True)
    assert run(t) is not None
    t = tok(mint_auth=True)
    t["rr"] = {"base": {"mint_auth": False, "freeze_auth": False, "danger": None, "ts": now - 300}, "dev": [], "top10": [], "whale": []}
    assert run(t) is not None


def test_warn_once_posts_once_per_level():
    class Chat:
        def __init__(self):
            self.p, self.seen = [], set()

        def post(self, uid, who, text, **kw):
            self.p.append((who, text))

        def _posted(self, k):
            if k in self.seen:
                return True
            self.seen.add(k)
            return False

    class Feed:
        tokens = {}
    class Eng:
        _wl = {1: {"M" * 40: {}}}
        notifier = None
        sent = []
    sent = []

    async def notif(uid, text):
        sent.append(text)
    Eng.notifier = staticmethod(notif)
    f = Feed()
    f.tokens = {"M" * 40: tok(alert_rug=True)}
    chat = Chat()

    class Store:
        import threading
        lock = threading.RLock()

        class db:
            @staticmethod
            def execute(*a, **k):
                return []
    rr = RugRisk(Store, f, None, Eng, chat)
    first = asyncio.run(rr.warn_once())
    f.tokens["M" * 40].pop("_rr", None)
    second = asyncio.run(rr.warn_once())
    assert len(first) == 1 and second == [] and len(chat.p) == 1 and chat.p[0][0] == "mira"
    assert sent and "RUG" in sent[0]
