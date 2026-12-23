"""🧭 Orderflow 1m+15m+1h: one bot, three views of the same real swaps, and the anti-rug checks. Nothing else buys. No network."""
import asyncio
import os
import tempfile
import time

import pytest

from app import labsim, lablive, orderflow, rugfilter
from tests.test_lab_new_bots import cand, mk

NOW = float(int(time.time()))       # GeckoTerminal gives whole seconds
T = "ofall"


def swaps(rows):
    """rows: (seconds ago, side, usd, mc, wallet)"""
    return [{"ts": NOW - a, "side": s, "usd": u, "mc": mc, "tx": f"tx{i}", "wallet": w} for i, (a, s, u, mc, w) in enumerate(rows)]


def tape(m1="buy", m15="buy", h1="buy", whale=False):
    """An hour of swaps. m1 / m15 / h1 = who leads in the last 4 min, the 11 min before that, and the 45 min before that."""
    out = []
    for i in range(90):                        # 60 to 15 min ago
        out.append((3590 - 30 * i, h1 if i % 3 else "sell" if h1 == "buy" else "buy", 100, 100000, f"a{i}"))
    for i in range(22):                        # 15 to 4 min ago
        out.append((890 - 28 * i, m15 if i % 4 else "sell" if m15 == "buy" else "buy", 100, 100000, "whale" if whale and i % 4 else f"b{i}"))
    for i in range(16):                        # the last 4 min: every price level hit from one side
        out.append((200 - 12 * i, m1, 60, 100000 + (i if m1 == "buy" else -i) * 500, "whale" if whale else f"c{i}"))
    return swaps(out)


def call(rows, tx_h1=None, **kw):
    return orderflow.combined_call(rows, len(rows) if tx_h1 is None else tx_h1, kw, NOW)


def test_buys_when_all_three_views_agree():
    assert call(tape())["action"] == "buy"


@pytest.mark.parametrize("rows,why", [(tape(m1="sell"), "1m"), (tape(m15="sell"), "15m"), (tape(h1="sell"), "1h"), (tape(whale=True), "one wallet"), ([], "1m")])
def test_one_view_against_it_means_no_buy(rows, why):
    out = call(rows)
    assert out["action"] == "wait" and why in out["why"], out


def test_an_hour_that_is_not_really_known_is_not_an_hour():
    rows = tape()
    assert call(rows, tx_h1=len(rows) * 2)["why"].startswith("1h: only")
    assert call(rows, tx_h1=0)["action"] == "wait"                  # the desk does not know how many trades there were
    again = [{**t, "ts": t["ts"] + 0.4, "usd": t["usd"] + 0.01} for t in rows]           # the same swaps seen by both sources
    assert call(rows + again, tx_h1=len(rows) * 2)["why"].startswith("1h: only")


def test_sells_only_when_the_15_minutes_turned_too():
    assert call(tape(m1="sell", m15="sell"))["action"] == "sell"
    big = [dict(t, usd=900) if 240 < NOW - t["ts"] < 880 and t["side"] == "buy" else t for t in tape(m1="sell")]
    assert call(big)["action"] == "wait"


def good(**kw):
    return cand("aaa", **{**dict(age_s=2 * 3600, liq=40000, rug_level="ok", of_all="buy", of_all_age_s=5), **kw})


def test_only_order_flow_and_anti_rug_decide():
    p = labsim.default_params(T)
    ok = lambda **kw: labsim.entry_check(T, p, good(**kw))  # noqa: E731
    assert ok() == (True, "")
    # nothing else may stop it ...
    assert ok(chg_m5=-20, chg_h1=-30, ret60=-3, buy_ratio=0.3, vol_m5=10, tx_m5=1, mc=500000, holders=None, top10=None)[0]
    # ... each anti-rug check does, also when the number is not known ...
    for bad in (dict(age_s=3500), dict(age_s=None), dict(liq=14000), dict(liq=None), dict(rug_level="risky"), dict(rug_level=None), dict(rug=True), dict(dev_pct=20)):
        assert not ok(**bad)[0], bad
    # ... and there is no way around the signal: not strong buyers, not a smart wallet, not the one-view call
    for bad in (dict(of_all="wait"), dict(of_all=None), dict(of_all_age_s=300), dict(of_all=None, of="buy", buy_ratio=0.95, chg_m5=40, copy_n=3, copy_age_s=5)):
        assert not ok(**bad)[0], bad


def test_sells_on_its_own_call_and_on_stops():
    p, pos = labsim.default_params(T), {"entry_mark": 0.0001, "entry_ts": NOW - 60, "state": {}}
    out = lambda **kw: labsim.exit_actions(T, p, pos, good(**{"price": 0.0001, **kw}), NOW)  # noqa: E731
    assert out() == [] and out(of_all="wait", of="sell") == []
    assert out(of_all="sell") == [(1.0, "of-sell")] and out(of_all="sell", of_all_age_s=300) == []
    assert out(price=0.00008) == [(1.0, "sl")] and out(price=0.000135) == [(1.0, "tp")]


def test_never_tuned_and_gets_play_sol_again():
    e = labsim.Engine(mk())
    b = e.champion(T)
    pid, p = b.pid, dict(b.params)
    e._set(b, balance=0.45)
    b.n_closed = 500
    for i in range(3):
        e.tick(NOW + i, {})
    b = e.champion(T)
    assert (b.pid, b.params, b.balance) == (pid, p, 1.0) and p == labsim.default_params(T) and e.challenger(T) is None


def test_a_bot_trading_back_and_forth_does_not_hide_the_whale():
    rows = tape(whale=True) + swaps([(700, "buy", 9000, 100000, "mev"), (690, "sell", 9000, 100000, "mev")])
    assert "one wallet" in call(rows)["why"]


def test_every_swap_in_one_transaction_counts():
    rows = tape()
    dump = [{**rows[95], "side": "sell", "usd": 500 + i, "tx": "bundle"} for i in range(4)]
    assert call(rows + dump)["why"].startswith("15m: net buying")


def test_old_selling_is_no_sell_call():
    old = swaps([(236 - 2 * i, "sell", 60, 100000 - i * 500, f"s{i}") for i in range(16)])       # the last one 206 s ago
    assert call(old)["why"] == "1m: no fresh trades"


class Coin:
    """Live swaps in .rows; .more is what GeckoTerminal adds."""
    def __init__(self):
        self.asked, self.rows, self.more = [], tape(), []

    def tape(self, m):
        return self.rows

    async def trades(self, m):
        self.asked.append(m)
        self.rows = self.rows + self.more


class Feed:
    def __init__(self, toks):
        self.tokens, self.lists, self.gt_limit = toks, {"migrated": list(toks)}, None


class Rug(rugfilter.RugFilter):
    def __init__(self, **info):
        super().__init__()
        self.info, self.looks = info, []

    async def inspect(self, m, tok=None, **kw):
        self.looks.append(m)
        self.apply(tok, self.info)
        return self.info


CLEAN = dict(rugcheck="ok", rc_score=1.0, rc_flags=[], mint_auth=False, freeze_auth=False, top10=15, whale_pct=3, lp_locked_pct=100.0)


def tok(m, **kw):
    # no 5-minute pump and more sellers than buyers in count: no other order flow bot wants it
    return {"mint": m, "symbol": m[:4], "price_usd": 0.0001, "mc_usd": 100000, "liq_usd": 40000, "source": "live", "created_ms": (NOW - 3 * 3600) * 1000,
            "vol_m5": 900, "buys_m5": 9, "sells_m5": 11, "chg_m5": -2, "tx_h1": 128, **kw}


def lab_with(*ms, rug=None, **kw):
    lab = lablive.LabLive(Feed({m: tok(m, **kw) for m in ms}), None, None, path=os.path.join(tempfile.mkdtemp(), "lab.db"))
    lab.open()
    lab.of_src, lab.rug_look = Coin(), rug or Rug(**CLEAN)
    lab.step(NOW)
    return lab


M = "FlowAllMint11111111111111111111111111pump"


def bought(lab, m=M):
    asyncio.run(lab.flow_refresh(NOW))
    lab.step(NOW + 1)
    return m in lab.engine.champion(T).positions


def test_live_lab_buys_from_real_desk_data():
    lab = lab_with(M)
    assert M not in lab.engine.champion(T).positions
    assert bought(lab) and lab.status["of_all"] == {"checked": 1, "full_hour": 1, "buy": 1} and lab.rug_look.looks == [M]
    assert M not in lab.engine.champion("of1h").positions


@pytest.mark.parametrize("info", [{}, dict(CLEAN, rugcheck=None), dict(CLEAN, rugcheck="danger"), dict(CLEAN, mint_auth=True), dict(CLEAN, top10=60), dict(CLEAN, whale_pct=40)])
def test_no_buy_when_the_rug_check_did_not_run_or_failed(info):
    lab = lab_with(M, rug=Rug(**info))
    assert not bought(lab) and "rug check" in lab._flow[M]["why"]


def test_no_buy_without_a_rug_checker():
    lab = lab_with(M)
    lab.rug_look = None
    assert not bought(lab)


def test_a_live_coin_without_its_hour_gets_it_from_geckoterminal():
    lab = lab_with(M)
    rows = lab.of_src.rows
    lab.of_src.rows, lab.of_src.more = rows[-16:] + swaps([(3, "buy", 60, 108000, "live")]), rows[:-16]
    assert lab._live_tape(M, NOW)
    assert bought(lab) and lab.of_src.asked == [M]


def test_every_coin_gets_its_turn_with_one_geckoterminal_call_per_step():
    ms = [f"FlowTurn{i}111111111111111111111111111pump" for i in range(4)]
    lab = lab_with(*ms)
    lab.of_src.rows = []
    for i in range(4):
        asyncio.run(lab.flow_refresh(NOW + 6 * i))
        assert len(lab.of_src.asked) == i + 1
    assert sorted(lab.of_src.asked) == ms
