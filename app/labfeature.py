"""🧬 Feature of the day: a PAPER A/B pair in the Lab that tries one feature of the owner's own Agent strategy per day.

- Two bots, 1 SOL each, same base settings: a frozen copy of arena bot #11's settings taken the first time the pair starts
  (labarena.PINNED_SLOT; scalper defaults if bot #11 is missing). Bot #11 itself is never read again or changed.
- Bot 1 = control (base settings only). Bot 2 = test (base settings + today's feature from FEATURES).
- The feature changes by itself once a day at `switch_hour` (Manila time) from app/lab_feature_test.json, which the desk
  re-reads when it changes. At the switch both bots sell what they hold (reason "day-end"), the day's result is saved in
  feat_days (shown on the Lab card) and both bots restart at 1 SOL with a clean coin memory, so each day is a fair A/B.
- Same sim as the arena (labarena.Arena): 0.1 SOL per entry, max 4 open, fees, slippage, quote guards, Lab rug guard.
  No eliminations, no mutations, no Copy buys / Agent mirror events. Own tables (feat_*).
- Rug bans: the pair READS the Lab's shared ban list but never adds to it, so its trades never change what other bots buy.

PAPER only: no wallets, no signing, no agent settings.
"""
from __future__ import annotations

import datetime as _dt
import json
import logging
import os
import time
from collections import deque

from . import labarena, labsim

log = logging.getLogger("labfeature")

CONFIG_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "lab_feature_test.json")
CONTROL, TEST = 1, 2
HIST_S = 900                 # chase guard: price history kept per coin (15 minutes)
HISTORY_KEEP = 60            # days kept on the card

# The owner's own Agent features (app/agent.py COMMON / presets), with the Agent's default numbers.
# kind "entry" = an extra buy filter on the test bot; "exit" = an extra sell rule; "pause" = stops new buys for a while.
FEATURES = {
    "pump_cap":        ("entry", "Pump cap", "Skip a coin up more than 100% in 5 minutes (Agent max_pump_m5 100)"),
    "liq_floor":       ("entry", "Liquidity floor", "Liquidity at least $10K (Agent liq_floor 10000)"),
    "dev_cap":         ("entry", "Dev cap", "Dev holds at most 6% (Balanced max_dev 6; the Lab only bans above 15%)"),
    "holder_spread":   ("entry", "Holder spread", "Top 10 hold at most 32% and at least 50 holders (Balanced); unknown passes, like the Lab"),
    "buy_share_cap":   ("entry", "Buy share cap", "Skip one-sided buying above 90% buy share (Agent max_buy_ratio)"),
    "h1_floor":        ("entry", "1-hour trend floor", "1h price change at least 0%; unknown fails (Agent chg_h1_min)"),
    "chase_guard":     ("entry", "Chase guard", "5m move at most 80% and price at most 2x its 15-minute low (Agent verify_entry)"),
    "liq_vs_mc":       ("entry", "Liquidity vs market cap", "Liquidity at least 10% of market cap (Agent min_liq_mc_pct)"),
    "breakeven":       ("exit", "Breakeven stop", "Once up 5% net, sell if it falls back to +0.5% net (Agent be_arm_pct 5, be_floor_pct 0.5)"),
    "flat_exit":       ("exit", "Flat exit", "Sell if price stays within 3% for 3 minutes with little trading, not in the first 3 minutes (Agent flat_exit)"),
    "slow_rug":        ("exit", "Slow rug exit", "Sell when the top 10 share fell 8 points since the buy while the trade is losing (Agent slow_rug_drop 8)"),
    "guard_in_profit": ("exit", "Tighter rug guard in profit", "Once up 10% net: liquidity down 10% or price down 12% in 30s sells (Agent pg_profit_pct)"),
    "loss_pause":      ("pause", "Loss-streak pause", "No new buys for 30 minutes after 4 losses in a row (Agent pause_losses 4)"),
}
DEFAULT_ORDER = ["pump_cap", "liq_floor", "dev_cap", "holder_spread", "breakeven", "chase_guard", "flat_exit", "slow_rug",
                 "guard_in_profit", "buy_share_cap", "h1_floor", "liq_vs_mc", "loss_pause"]
DEFAULT_CFG = {"start": "2026-12-23", "switch_hour": 9, "utc_offset_h": 8, "order": DEFAULT_ORDER, "schedule": {}}

# numbers (Agent defaults)
PUMP_CAP = 100.0
LIQ_FLOOR = 10000.0
DEV_CAP = 6.0
TOP10_MAX, HOLDERS_MIN = 32.0, 50.0
BUY_SHARE_MAX = 0.90
H1_MIN = 0.0
CHASE_M5_MAX, CHASE_LOW_X = 80.0, 2.0
LIQ_MC_MIN = 0.10
BE_ARM, BE_FLOOR = 5.0, 0.5
FLAT_MIN_S, FLAT_BAND, FLAT_GRACE_S, FLAT_DEAD_VOL = 180.0, 0.03, 180.0, 150.0
SLOW_RUG_DROP = 8.0
PG_PROFIT, PG_LIQ_DROP, PG_DUMP, PG_DUMP_S = 10.0, 10.0, 12.0, 30.0
PAUSE_LOSSES, PAUSE_S = 4, 30 * 60

FEAT_SCHEMA = """
CREATE TABLE IF NOT EXISTS feat_days(id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT, feature TEXT, started_ts REAL,
  ended_ts REAL, control TEXT, test TEXT);
"""


def net_pct(px: float, entry: float) -> float:
    """Net % after the Lab's fees and slippage on both sides (labsim.BREAK_EVEN_X = break even)."""
    return ((px / entry) / labsim.BREAK_EVEN_X - 1) * 100


def load_cfg(path: str = CONFIG_PATH) -> dict:
    try:
        with open(path, encoding="utf-8") as f:
            raw = json.load(f)
    except (OSError, ValueError):
        return dict(DEFAULT_CFG)
    cfg = {**DEFAULT_CFG, **{k: v for k, v in raw.items() if not k.startswith("_")}}
    cfg["order"] = [k for k in (cfg.get("order") or []) if k in FEATURES] or list(DEFAULT_ORDER)
    cfg["schedule"] = {d: k for d, k in (cfg.get("schedule") or {}).items() if k in FEATURES}
    return cfg


def day_of(now: float, cfg: dict) -> str:
    """The test day a moment belongs to: Manila date, with the day starting at switch_hour."""
    shift = (float(cfg.get("utc_offset_h", 8)) - float(cfg.get("switch_hour", 9))) * 3600
    return _dt.datetime.fromtimestamp(now + shift, _dt.timezone.utc).date().isoformat()


def feature_for(day: str, cfg: dict) -> str:
    if day in cfg["schedule"]:
        return cfg["schedule"][day]
    try:
        n = (_dt.date.fromisoformat(day) - _dt.date.fromisoformat(str(cfg["start"]))).days
    except ValueError:
        n = 0
    order = cfg["order"]
    return order[max(0, n) % len(order)]


def next_switch_ts(now: float, cfg: dict) -> float:
    shift = (float(cfg.get("utc_offset_h", 8)) - float(cfg.get("switch_hour", 9))) * 3600
    d = _dt.date.fromisoformat(day_of(now, cfg)) + _dt.timedelta(days=1)
    return _dt.datetime(d.year, d.month, d.day, tzinfo=_dt.timezone.utc).timestamp() - shift


class SideRugs:
    """Reads the Lab's shared rug bans; keeps the pair's own rug bans to itself."""

    def __init__(self, shared=None):
        self.shared = shared
        self.ban: dict[str, float] = {}

    def banned(self, mint: str, now: float) -> bool:
        ts = self.ban.get(mint)
        if ts is not None and now - ts < labsim.RUG_BAN_S:
            return True
        return bool(self.shared and self.shared.banned(mint, now))

    def load(self, rows) -> None:
        for r in rows:
            self.ban[r["mint"]] = max(self.ban.get(r["mint"], 0.0), r["exit_ts"])

    def close(self, pos: dict, reason: str, pnl_pct: float, now: float, who: str) -> None:
        if reason.startswith("rug") or pnl_pct <= labsim.RUG_LOSS_PCT:
            self.ban[pos["mint"]] = now


class FeatureArena(labarena.Arena):
    TRADER = "scalper"
    SIZE = 2
    PREFIX = "feat_"
    PINNED = None
    PIN_EXTRA = 0
    NAME = "feature test"

    def __init__(self, store, base_params: dict | None = None, lookup=None, rng=None, config_path: str = CONFIG_PATH,
                 base_from: str = "arena bot #11"):
        self._base = {k: v for k, v in (base_params or labsim.default_params("scalper")).items()}
        self._base_from = base_from if base_params else "scalper defaults (bot #11 not found)"
        self.config_path = config_path
        self._cfg, self._cfg_mtime = dict(DEFAULT_CFG), None
        self._px: dict[str, deque] = {}
        self._loss_run = 0
        self._pause_until = 0.0
        super().__init__(store, lookup=lookup, rng=rng)
        self.rugs = SideRugs(None)          # the pair's own bans only; attach_rugs() adds read access to the Lab's shared list
        self.rugs.load(self._q("SELECT mint, exit_ts FROM arena_trades WHERE pnl_pct <= ? AND exit_ts > ?", labsim.RUG_LOSS_PCT,
                               time.time() - labsim.RUG_BAN_S))
        self.store.db.executescript(FEAT_SCHEMA)
        self.store.db.commit()
        self._reload_cfg()

    # ------------------------------------------------------------ setup
    def _load(self):
        for r in self._q("SELECT * FROM arena_bots WHERE status='active' ORDER BY id"):
            self.bots[r["slot"]] = labarena.Bot(r)
        if not self.bots:
            now = time.time()
            self._new_bot(CONTROL, 1, dict(self._base), None, "control", now)
            self._new_bot(TEST, 1, dict(self._base), None, "test", now)
            self.log(now, "start", None, None, f"Feature test started from {self._base_from}, {labarena.ARENA_START_SOL:g} SOL each")
        for b in self.bots.values():
            for r in self._q("SELECT * FROM arena_positions WHERE bot=?", b.id):
                r["state"] = json.loads(r["state"])
                r["tokens0"] = r["state"].get("tokens0", r["tokens"])
                b.positions[r["mint"]] = r

    def attach_rugs(self, shared) -> None:
        own = self.rugs.ban if isinstance(self.rugs, SideRugs) else {}
        self.rugs = SideRugs(shared)
        self.rugs.ban.update(own)

    def _reload_cfg(self) -> dict:
        try:
            mt = os.path.getmtime(self.config_path)
        except OSError:
            mt = None
        if mt != self._cfg_mtime:
            self._cfg_mtime = mt
            self._cfg = load_cfg(self.config_path)
        return self._cfg

    def _emit(self, b, kind, pos, now, **kw):   # the pair never feeds Copy buys or the Agent's mirror
        return None

    # ------------------------------------------------------------ the day
    def _open_day(self):
        r = self._q("SELECT * FROM feat_days WHERE ended_ts IS NULL ORDER BY id DESC LIMIT 1")
        return r[0] if r else None

    def today(self, now: float | None = None) -> tuple[str, str]:
        now = time.time() if now is None else now
        cfg = self._reload_cfg()
        d = day_of(now, cfg)
        return d, feature_for(d, cfg)

    def feature(self) -> str | None:
        d = self._open_day()
        return d["feature"] if d else None

    def _rounds(self, now):
        day, feat = self.today(now)
        cur = self._open_day()
        if cur and cur["day"] == day and cur["feature"] == feat:
            return
        if cur:
            self._close_day(cur, now)
        self._x("INSERT INTO feat_days(day, feature, started_ts) VALUES(?,?,?)", day, feat, now)
        self.log(now, "round", None, None, f"Feature of the day {day}: {FEATURES[feat][1]}")

    def _day_stats(self, b, since: float, until: float | None = None) -> dict:
        sql = "SELECT pnl,hold_s,exit_ts,reason FROM arena_trades WHERE bot=? AND exit_ts>?"
        args = [b.id, since]
        if until is not None:
            sql += " AND exit_ts<=?"
            args.append(until)
        s = labsim.stats(self._q(sql, *args))
        return {k: s[k] for k in ("trades", "wins", "win_rate", "pnl_sol", "profit_factor", "max_drawdown")}

    def _close_day(self, cur, now):
        for b in list(self.bots.values()):
            for pos in list(b.positions.values()):
                px, mc = pos.get("last_price") or pos["entry_mark"], pos.get("last_mc") or pos["entry_mc"]
                self._sell(b, pos, px, mc, now, "day-end")
                if pos["mint"] in b.positions:             # a sell the quote guards refused: close at cost, no PnL
                    self._x("DELETE FROM arena_positions WHERE id=?", pos["id"])
                    b.positions.pop(pos["mint"], None)
        res = {name: self._day_stats(self.bots[slot], cur["started_ts"], now) if slot in self.bots else None
               for name, slot in (("control", CONTROL), ("test", TEST))}
        self._x("UPDATE feat_days SET ended_ts=?, control=?, test=? WHERE id=?", now, json.dumps(res["control"]),
                json.dumps(res["test"]), cur["id"])
        self._x("DELETE FROM feat_days WHERE id <= (SELECT MAX(id) FROM feat_days) - ?", HISTORY_KEEP)
        for b in self.bots.values():
            self._set_balance(b, labarena.ARENA_START_SOL)
            b.losers.clear()
            b.last_exit.clear()
        self._loss_run, self._pause_until = 0, 0.0
        self._px.clear()

    # ------------------------------------------------------------ step
    def tick(self, now: float, cands: dict[str, dict]):
        self._rounds(now)                  # switch first, so a new day starts flat
        if self.feature() == "chase_guard":
            for m, c in cands.items():
                if c.get("price"):
                    q = self._px.setdefault(m, deque())
                    q.append((now, c["price"]))
                    while q and now - q[0][0] > HIST_S:
                        q.popleft()
            if len(self._px) > 4000:
                self._px = {m: q for m, q in self._px.items() if q and now - q[-1][0] <= HIST_S}
        for b in list(self.bots.values()):
            self._exits(b, now, cands)
        for b in list(self.bots.values()):
            self._entries(b, now, cands)

    def entry_block(self, c: dict, now: float, feat: str | None = None) -> str | None:
        """Why today's feature stops the TEST bot buying coin c (None = may buy)."""
        feat = feat or self.feature()
        if feat == "pump_cap":
            return "pump cap" if c.get("chg_m5") is not None and c["chg_m5"] > PUMP_CAP else None
        if feat == "liq_floor":
            return "liquidity floor" if c.get("liq") is None or c["liq"] < LIQ_FLOOR else None
        if feat == "dev_cap":
            return "dev cap" if c.get("dev_pct") is not None and c["dev_pct"] > DEV_CAP else None
        if feat == "holder_spread":
            if c.get("top10") is not None and c["top10"] > TOP10_MAX:
                return "top 10 too high"
            return "too few holders" if c.get("holders") is not None and c["holders"] < HOLDERS_MIN else None
        if feat == "buy_share_cap":
            return "buy share too one-sided" if c.get("buy_ratio") is not None and c["buy_ratio"] > BUY_SHARE_MAX else None
        if feat == "h1_floor":
            return "1h falling or unknown" if c.get("chg_h1") is None or c["chg_h1"] < H1_MIN else None
        if feat == "chase_guard":
            if c.get("chg_m5") is not None and c["chg_m5"] > CHASE_M5_MAX:
                return "chasing: 5m move"
            q = self._px.get(c["mint"])
            lo = min([p for _, p in q] + [c["price"]]) if q else None
            return "chasing: over 2x the 15m low" if lo and c["price"] > lo * CHASE_LOW_X else None
        if feat == "liq_vs_mc":
            return "liquidity under 10% of market cap" if not c.get("liq") or not c.get("mc") or c["liq"] / c["mc"] < LIQ_MC_MIN else None
        if feat == "loss_pause":
            return "paused after 4 losses" if now < self._pause_until else None
        return None

    def _entries(self, b, now, cands):
        if b.slot != TEST:
            return super()._entries(b, now, cands)
        feat = self.feature()
        if feat == "loss_pause" and now < self._pause_until:
            return
        cands = {m: c for m, c in cands.items() if not self.entry_block(c, now, feat)}
        return super()._entries(b, now, cands)

    def exit_reason(self, pos: dict, c: dict, now: float, feat: str | None = None) -> str | None:
        """Today's extra sell rule for a TEST bot position (None = keep holding)."""
        feat = feat or self.feature()
        st = pos["state"]
        net = net_pct(c["price"], pos["entry_mark"])
        if feat == "breakeven":
            if net >= BE_ARM:
                st["be"] = True
            return "be-stop" if st.get("be") and net <= BE_FLOOR else None
        if feat == "flat_exit":
            ref, since = st.get("flat_ref"), st.get("flat_since")
            v5, b5, s5 = c.get("vol_m5"), c.get("buys_m5"), c.get("sells_m5")
            quiet = (v5 is not None and v5 < FLAT_DEAD_VOL) or (b5 is not None and s5 is not None and b5 + s5 <= 3)
            if not ref or abs(c["price"] / ref - 1) > FLAT_BAND or not quiet:
                st["flat_ref"], st["flat_since"] = c["price"], now
                return None
            return "flat" if now - since >= FLAT_MIN_S and now - pos["entry_ts"] >= FLAT_GRACE_S else None
        if feat == "slow_rug":
            t10 = c.get("top10")
            if t10 is None:
                return None
            if st.get("t10_base") is None:
                st["t10_base"] = t10
                return None
            return "slow-rug" if st["t10_base"] - t10 >= SLOW_RUG_DROP and net < 0 else None
        if feat == "guard_in_profit":
            s = st.setdefault("gp", [])                   # [ts, mc, liq] since the buy
            s.append([round(now, 1), c.get("mc"), c.get("liq")])
            del s[:-24]
            st["gp_peak"] = max(st.get("gp_peak", net), net)
            if st["gp_peak"] < PG_PROFIT:
                return None
            liqs = [x[2] for x in s if x[2]]
            if c.get("liq") and liqs and c["liq"] <= max(liqs) * (1 - PG_LIQ_DROP / 100):
                return "guard-liq"
            win = [x[1] for x in s if x[1] and now - x[0] <= PG_DUMP_S]
            if c.get("mc") and win and c["mc"] <= max(win) * (1 - PG_DUMP / 100):
                return "guard-dump"
        return None

    def _exits(self, b, now, cands):
        feat = self.feature() if b.slot == TEST else None
        for mint, pos in list(b.positions.items()):
            c = cands.get(mint)
            if c is None and self.lookup and now - pos.get("_lk", 0) > 20:
                pos["_lk"] = now
                try:
                    c = self.lookup(mint)
                except Exception:  # noqa: BLE001
                    c = None
                if c:
                    c.setdefault("ret60", None)
            if c is not None and not labsim.mark_ok(pos, c):
                c = None
            if c is not None:
                pos["last_seen"], pos["last_price"], pos["last_mc"] = now, c["price"], c["mc"]
                pos["state"]["peak"] = max(pos["state"].get("peak", pos["entry_mark"]), c["price"])
                pos["state"]["liq"] = labsim.known_liq(c, labsim.pool_left(pos))
            acts = labsim.exit_actions(self.TRADER, b.params, pos, c, now)
            if not acts and c is not None and feat and FEATURES[feat][0] == "exit":
                r = self.exit_reason(pos, c, now, feat)
                if r:
                    acts = [(1.0, r)]
            if c is not None:
                self._x("UPDATE arena_positions SET last_seen=?,last_price=?,last_mc=?,state=? WHERE id=?",
                        now, c["price"], c["mc"], json.dumps(pos["state"]), pos["id"])
            if c is None and now - (pos.get("last_seen") or pos["entry_ts"]) > labsim.STALE_CLOSE_S:
                acts = [(1.0, "stale")]
            if acts:
                if c is None and self.dead_of and self.dead_of(mint):
                    pos["state"]["liq"] = 0.0
                self._sell(b, pos, c["price"] if c else pos["last_price"], c["mc"] if c else pos["last_mc"], now, acts[0][1])

    def _sell(self, b, pos, px, mc, now, reason):
        super()._sell(b, pos, px, mc, now, reason)
        if b.slot != TEST or reason == "day-end":
            return
        last = b.last_exit.get(pos["mint"])
        if not last or last[0] != now:
            return
        self._loss_run = self._loss_run + 1 if last[2] < 0 else 0
        if self._loss_run >= PAUSE_LOSSES and self.feature() == "loss_pause":
            self._pause_until, self._loss_run = now + PAUSE_S, 0
            self.log(now, "pause", TEST, b.id, f"Test bot paused new buys for {PAUSE_S // 60} min after {PAUSE_LOSSES} losses in a row")

    # ------------------------------------------------------------ view
    def view(self, log_n: int = 0) -> dict:
        now = time.time()
        cfg = self._reload_cfg()
        cur = self._open_day()
        day, feat = (cur["day"], cur["feature"]) if cur else self.today(now)
        since = cur["started_ts"] if cur else now
        bots = {}
        for name, slot in (("control", CONTROL), ("test", TEST)):
            b = self.bots.get(slot)
            if b:
                bots[name] = {**self._day_stats(b, since), "balance": round(b.balance, 4), "open": len(b.positions)}
        hist = []
        for r in self._q("SELECT * FROM feat_days WHERE ended_ts IS NOT NULL ORDER BY id DESC LIMIT ?", HISTORY_KEEP):
            hist.append({"day": r["day"], "feature": r["feature"], "label": FEATURES.get(r["feature"], ("", r["feature"]))[1],
                         "control": json.loads(r["control"]) if r["control"] else None,
                         "test": json.loads(r["test"]) if r["test"] else None})
        nxt = []
        d = _dt.date.fromisoformat(day)
        for i in range(1, 4):
            dd = (d + _dt.timedelta(days=i)).isoformat()
            k = feature_for(dd, cfg)
            nxt.append({"day": dd, "feature": k, "label": FEATURES[k][1]})
        base = self.bots[CONTROL].params if CONTROL in self.bots else self._base
        return {"paper_only": True, "enabled": True, "day": day, "feature": feat, "label": FEATURES[feat][1],
                "about": FEATURES[feat][2], "kind": FEATURES[feat][0], "started_ts": since,
                "next_switch_ts": next_switch_ts(now, cfg), "switch_hour": cfg.get("switch_hour", 9),
                "base": labarena.diff_text(base, None, self.TRADER), "bots": bots, "history": hist, "next": nxt}
