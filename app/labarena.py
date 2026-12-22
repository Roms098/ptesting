"""Scalper arena: 16 PAPER scalper bots in the Lab, each with its own 1 SOL paper account.

- Bot #1 uses the Lab scalper defaults (labsim.default_params("scalper")); bots #2..#16 start from those defaults with
  different filter / exit settings spread deterministically across labsim.SPECS["scalper"] (golden-ratio
  low-discrepancy sampling, snapped to each param's step).
- Same sim as the lab: 1 SOL start, 0.1 SOL per entry, max 4 open, 1% fee + 3% slippage per side, same entry filters,
  exits, quote guards and the same in-memory candidate feed (no network calls).
- Re-buy: after a bot sells a token with a take-profit exit in profit, it may buy that token again after
  ARENA_REBUY_COOLDOWN_S (60 s) if the token still passes that bot's filters and is not a rug. Tokens the bot lost on,
  and exits that were not a profitable take profit, keep the lab rules (losers blocked, 300 s cooldown).
  Existing lab traders are not changed.
- Elimination: only at the end of a 100-trade round, after the best bot is chosen. A bot with >= ELIM_MIN_TRADES (10) closed trades in that round is eliminated when its win rate <= 40% (same as the
  lab's BAD_STREAK_WR) or when it has negative PnL and sits in the bottom 5 of the ranking. Its seat is refilled by a
  mutated copy of one of the top 3 bots, starting fresh at 1 SOL, so the arena always has 16 bots.
- Ranking: realized paper PnL, tie-break win rate, then profit factor.

PAPER only: no wallets, no signing, no agent settings.
"""
from __future__ import annotations

import json
import math
import random
import time

from . import labsim

ARENA_SIZE = 16
ARENA_START_SOL = labsim.START_SOL          # 1.0 SOL per bot, also for replacements
ARENA_REBUY_COOLDOWN_S = 60
PINNED_SLOT = 11                            # the long-running top bot the Lab shows in its own card above Quality
EXTRA_PINS = 4                              # plus the next 4 best bots (arena ranks 2-5) get their own Lab cards; their SEATS are kept
TOP_COPY = 3                                # the Lab shows the arena's top 3; their buys/sells feed the Agent's Copy buys
TOP_REFRESH_S = 30
ELIM_MIN_TRADES = 10
ELIM_MAX_WR = labsim.BAD_STREAK_WR          # 40%
ELIM_BOTTOM_N = 5
TOP_PARENTS = 3
LOG_KEEP = 500
ROUND_TRADES = 100          # a round ends at 100 closed arena trades (all bots together)
ROUND_MIN_TRADES = 3        # a bot needs this many closed trades in the round to be declared best
ROUND_HISTORY = 10

SCHEMA = """
CREATE TABLE IF NOT EXISTS arena_bots(id INTEGER PRIMARY KEY AUTOINCREMENT, slot INTEGER, gen INTEGER, parent_id INTEGER,
  params TEXT, origin TEXT, created_ts REAL, status TEXT, balance REAL, eliminated_ts REAL, note TEXT);
CREATE TABLE IF NOT EXISTS arena_positions(id INTEGER PRIMARY KEY AUTOINCREMENT, bot INTEGER, mint TEXT, symbol TEXT,
  entry_ts REAL, entry_mark REAL, entry_mc REAL, tokens REAL, cost REAL, realized REAL, state TEXT,
  last_seen REAL, last_price REAL, last_mc REAL);
CREATE TABLE IF NOT EXISTS arena_trades(id INTEGER PRIMARY KEY AUTOINCREMENT, bot INTEGER, mint TEXT, symbol TEXT,
  entry_ts REAL, exit_ts REAL, entry_mc REAL, exit_mc REAL, cost REAL, proceeds REAL, pnl REAL, pnl_pct REAL,
  hold_s REAL, reason TEXT, rebuy INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS arena_log(id INTEGER PRIMARY KEY AUTOINCREMENT, ts REAL, kind TEXT, slot INTEGER, bot INTEGER, msg TEXT);
CREATE INDEX IF NOT EXISTS ix_arena_trades_bot ON arena_trades(bot);
CREATE TABLE IF NOT EXISTS arena_rounds(round INTEGER PRIMARY KEY, start_id INTEGER, end_id INTEGER, started_ts REAL,
  ended_ts REAL, trades INTEGER, winner TEXT);
CREATE TABLE IF NOT EXISTS arena_pins(rank INTEGER PRIMARY KEY, slot INTEGER);
CREATE TABLE IF NOT EXISTS arena_rugs(id INTEGER PRIMARY KEY AUTOINCREMENT, ts REAL, bot INTEGER, mint TEXT, symbol TEXT, reason TEXT,
  pnl_pct REAL, hold_s REAL, entry_mc REAL, exit_mc REAL, rebuy INTEGER, trace TEXT);   -- what the coin looked like just before each rug-size loss
"""

SHORT = {"age_min_m": "age≥", "age_max_m": "age≤", "mc_min": "mc≥", "mc_max": "mc≤", "liq_min": "liq≥",
         "vol_m5_min": "vol≥", "buy_ratio_min": "br≥", "min_tx_m5": "tx≥", "chg_m5_min": "chg≥",
         "tp_pct": "tp", "sl_pct": "sl", "max_hold_m": "hold"}
SHORT.update({"of_max_age_s": "call≤", "of_exit": "sellNOW", "copy_buy": "copy", "copy_max_age_s": "copy≤"})
KEYS = list(labsim.SPECS["scalper"])


def _grid(k, trader="scalper"):
    d, lo, hi, step = labsim.SPECS[trader][k]
    n = int(round((hi - lo) / step))
    return [labsim._clip(trader, k, lo + i * step) for i in range(n + 1)]


def initial_params(trader: str = "scalper", size: int | None = None) -> list[dict]:
    """Deterministic param sets: #1 = the trader's defaults, the rest spread over its ranges (16 for the scalper arena)."""
    size = size or ARENA_SIZE
    base = labsim.default_params(trader)
    keys = list(labsim.SPECS[trader])
    out, seen = [dict(base)], {labsim.pkey(base)}
    phi = (math.sqrt(5) - 1) / 2
    i, attempt = 1, 0
    while len(out) < size and attempt < 5000:
        attempt += 1
        p = dict(base)
        for j, k in enumerate(keys):
            g = _grid(k, trader)
            u = ((i + 1) * (phi * (j + 1) % 1.0) + j * 0.37) % 1.0
            p[k] = g[min(len(g) - 1, int(u * len(g)))]
        i += 1
        if not labsim._valid(trader, p) or labsim.pkey(p) in seen:
            continue
        seen.add(labsim.pkey(p))
        out.append(p)
    return out


def diff_text(p: dict, base: dict | None = None, trader: str = "scalper") -> str:
    base = base or labsim.default_params(trader)
    parts = []
    for k in labsim.SPECS[trader]:
        if k in p and p[k] != base.get(k):
            v = p[k]
            if k == "buy_ratio_min":
                v = f"{v * 100:.0f}%"
            elif k in ("mc_min", "mc_max", "liq_min", "vol_m5_min"):
                v = f"{v / 1000:g}k"
            elif k in ("of_exit", "copy_buy"):
                v = "on" if v else "off"
            parts.append(f"{SHORT.get(k, k)}{v}")
    return " · ".join(parts) if parts else "lab defaults"


class Bot:
    def __init__(self, row):
        self.id = row["id"]
        self.slot = row["slot"]
        self.gen = row["gen"]
        self.origin = row["origin"]
        self.params = json.loads(row["params"])
        self.balance = row["balance"]
        self.created_ts = row["created_ts"]
        self.positions: dict[str, dict] = {}
        self.losers: set[str] = set()
        self.last_exit: dict[str, tuple[float, str, float]] = {}   # mint -> (ts, reason, pnl)


class Arena:
    TRADER = "scalper"          # labsim trader whose SPECS / entry_check / exit_actions the bots use
    SIZE = ARENA_SIZE
    PREFIX = "arena_"           # database tables (a subclass gets its own set)
    PINNED = PINNED_SLOT        # seat with its own Lab card / Agent mirror (None = no pinned seats)
    PIN_EXTRA = EXTRA_PINS
    NAME = "scalper"

    def _sql(self, sql: str) -> str:
        return sql if self.PREFIX == "arena_" else sql.replace("arena_", self.PREFIX)

    def _x(self, sql, *a):
        return self.store.x(self._sql(sql), *a)

    def __init__(self, store, lookup=None, rng: random.Random | None = None):
        self.store = store
        self.db = store.db
        self.lookup = lookup
        self.rng = rng or random.Random()
        self.events: list[dict] = []        # trades of the pinned bot, for the Agent's mirror mode (in memory, newest last)
        self.event_seq = 0
        self.rugs = labsim.RugBook()          # shared with the Lab engine by lablive; own book when run alone
        self.watch = None                   # ⏱ labwatch.Watch for every seat but the pinned one (set by lablive)
        self.dead_of = None                 # optional fn(mint) -> True when the pool is known to be drained (set by lablive)
        self.buy_hook = None                # optional fn(slot, event) called on a BUY of any pinned seat (Lab "Copy buys")
        self.db.executescript(self._sql(SCHEMA))
        self.db.commit()
        self.bots: dict[int, Bot] = {}
        self.top: list[int] = []            # seats of the current top TOP_COPY bots (Lab "Scalper top 3"; they send copy events)
        self._top_ts = 0.0
        self._load()
        self.pins: list[int] = self._load_pins()
        self.rugs.load(self._q("SELECT mint, exit_ts FROM arena_trades WHERE pnl_pct <= ? AND exit_ts > ?", labsim.RUG_LOSS_PCT, time.time() - labsim.RUG_BAN_S))
        if not self._q("SELECT round FROM arena_rounds LIMIT 1"):
            self._x("INSERT INTO arena_rounds(round,start_id,started_ts) VALUES(1,?,?)", self._max_trade_id(), time.time())

    def _load_pins(self) -> list[int]:
        """Seats of the 4 best bots after the pinned one (arena ranks 2-5 at the moment each was first set up). The seats are kept,
        so the Lab cards keep following the same seats even when the arena later ranks or replaces bots. Pins that already exist
        are never moved; only missing ones are filled with the best bot that has no card yet."""
        if not self.PIN_EXTRA:
            return []
        rows = self._q("SELECT slot FROM arena_pins ORDER BY rank")
        pins = [r["slot"] for r in rows if r["slot"] in self.bots]
        if len(pins) < EXTRA_PINS and len(self.bots) > EXTRA_PINS:
            for b, _s in self.ranking():
                if len(pins) >= EXTRA_PINS:
                    break
                if b.slot != PINNED_SLOT and b.slot not in pins:
                    pins.append(b.slot)
            self._x("DELETE FROM arena_pins")
            for i, s in enumerate(pins, start=2):
                self._x("INSERT INTO arena_pins(rank, slot) VALUES(?,?)", i, s)
        return pins

    # ------------------------------------------------------------ persistence
    def _q(self, sql, *a):
        return self.store.q(self._sql(sql), *a)

    def _new_bot(self, slot, gen, params, parent_id, origin, now) -> Bot:
        bid = self._x("INSERT INTO arena_bots(slot,gen,parent_id,params,origin,created_ts,status,balance)"
                           " VALUES(?,?,?,?,?,?,'active',?)", slot, gen, parent_id, labsim.pkey(params), origin, now,
                           ARENA_START_SOL)
        b = Bot(self._q("SELECT * FROM arena_bots WHERE id=?", bid)[0])
        self.bots[slot] = b
        return b

    def _load(self):
        for r in self._q("SELECT * FROM arena_bots WHERE status='active' ORDER BY id"):
            self.bots[r["slot"]] = Bot(r)
        if not self.bots:
            now = time.time()
            for slot, p in enumerate(initial_params(self.TRADER, self.SIZE), start=1):
                self._new_bot(slot, 1, p, None, "start", now)
            self.log(now, "start", None, None, f"Arena started: {len(self.bots)} {self.NAME} bots, {ARENA_START_SOL:g} SOL each")
        for b in self.bots.values():
            for r in self._q("SELECT * FROM arena_positions WHERE bot=?", b.id):
                r["state"] = json.loads(r["state"])
                r["tokens0"] = r["state"].get("tokens0", r["tokens"])
                b.positions[r["mint"]] = r
            for r in self._q("SELECT mint,pnl,exit_ts,reason FROM arena_trades WHERE bot=? ORDER BY exit_ts, id", b.id):
                b.last_exit[r["mint"]] = (r["exit_ts"], r["reason"], r["pnl"])
                if r["pnl"] < 0:
                    b.losers.add(r["mint"])
        # arena was trimmed (30 -> ARENA_SIZE): retire the lowest-ranked bots, so the best ones always stay
        if len(self.bots) > self.SIZE:
            now = time.time()
            for b, s in self.ranking()[self.SIZE:]:
                self._retire(b, now, f"arena trimmed to {self.SIZE} bots (ranked below #{self.SIZE})", s)

    def _set_balance(self, b: Bot, bal: float):
        b.balance = bal
        self._x("UPDATE arena_bots SET balance=? WHERE id=?", bal, b.id)

    def log(self, now, kind, slot, bot, msg):
        self._x("INSERT INTO arena_log(ts,kind,slot,bot,msg) VALUES(?,?,?,?,?)", now, kind, slot, bot, msg)
        self.db.execute(self._sql("DELETE FROM arena_log WHERE id <= (SELECT MAX(id) FROM arena_log) - ?"), (LOG_KEEP,))
        self.db.commit()

    # ------------------------------------------------------------ step
    def tick(self, now: float, cands: dict[str, dict]):
        if now - self._top_ts >= TOP_REFRESH_S:
            self._top_ts = now
            self.top = [b.slot for b, _ in self.ranking()[:TOP_COPY]]
        for b in list(self.bots.values()):
            self._exits(b, now, cands)
        for b in list(self.bots.values()):
            self._entries(b, now, cands)
        self._rounds(now)   # elimination happens only when a 100-trade round ends

    def _exits(self, b: Bot, now, cands):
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
                self._x("UPDATE arena_positions SET last_seen=?,last_price=?,last_mc=?,state=? WHERE id=?",
                             now, c["price"], c["mc"], json.dumps(pos["state"]), pos["id"])
            acts = labsim.exit_actions(self.TRADER, b.params, pos, c, now)
            if c is None and now - (pos.get("last_seen") or pos["entry_ts"]) > labsim.STALE_CLOSE_S:
                acts = [(1.0, "stale")]
            if acts:
                if c is None and self.dead_of and self.dead_of(mint):
                    pos["state"]["liq"] = 0.0
                self._sell(b, pos, c["price"] if c else pos["last_price"], c["mc"] if c else pos["last_mc"], now, acts[0][1])

    def _emit(self, b: Bot, kind: str, pos, now: float, **kw) -> None:
        if b.slot != self.PINNED and b.slot not in self.pins and b.slot not in self.top:
            return
        self.event_seq += 1
        ev = {"seq": self.event_seq, "kind": kind, "mint": pos["mint"], "symbol": pos["symbol"], "ts": now, "slot": b.slot, **kw}
        self.events.append(ev)
        del self.events[:-400]
        if kind == "buy" and self.buy_hook is not None:
            try:
                self.buy_hook(b.slot, ev)
            except Exception:  # noqa: BLE001  (a copy-buy problem must never break the arena)
                pass

    def events_since(self, seq: int, slot: int | None = PINNED_SLOT) -> list[dict]:
        """Trades of the pinned bot (default, used by the Agent's Mirror mode) or of another pinned seat (slot=N, None = all)."""
        return [e for e in self.events if e["seq"] > seq and (slot is None or e.get("slot", PINNED_SLOT) == slot)]

    def _sell(self, b: Bot, pos, px, mc, now, reason):
        if not px or not math.isfinite(px) or px <= 0:
            return
        if pos["entry_mark"] and px / pos["entry_mark"] > labsim.MAX_MARK_MULT:
            return
        proceeds = labsim.sale_proceeds(pos, pos["tokens"], px)
        if proceeds > (pos["cost"] or labsim.SIZE_SOL) * labsim.MAX_MARK_MULT:
            return
        pnl = proceeds - pos["cost"]
        self._x("INSERT INTO arena_trades(bot,mint,symbol,entry_ts,exit_ts,entry_mc,exit_mc,cost,proceeds,pnl,pnl_pct,hold_s,reason,rebuy)"
                     " VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)", b.id, pos["mint"], pos["symbol"], pos["entry_ts"], now,
                     pos["entry_mc"], mc, pos["cost"], proceeds, pnl, pnl / pos["cost"] * 100, now - pos["entry_ts"], reason,
                     1 if pos["state"].get("rebuy") else 0)
        self._x("DELETE FROM arena_positions WHERE id=?", pos["id"])
        self.rugs.close(pos, reason, pnl / pos["cost"] * 100, now, f"arena #{b.slot}")
        if pnl / pos["cost"] * 100 <= labsim.RUG_LOSS_PCT or reason.startswith("rug"):
            tr = [{"t": round(x[0] - now), "mc": x[1], "liq": x[2], "br": x[3], "h": x[4]} for x in (pos["state"].get("rg") or [])[-8:]]
            self._x("INSERT INTO arena_rugs(ts,bot,mint,symbol,reason,pnl_pct,hold_s,entry_mc,exit_mc,rebuy,trace) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                         now, b.id, pos["mint"], pos["symbol"], reason, pnl / pos["cost"] * 100, now - pos["entry_ts"], pos["entry_mc"], mc,
                         1 if pos["state"].get("rebuy") else 0, json.dumps(tr))
            self._x("DELETE FROM arena_rugs WHERE ts < ?", now - 14 * 86400)
        b.positions.pop(pos["mint"], None)
        self._set_balance(b, b.balance + proceeds)
        b.last_exit[pos["mint"]] = (now, reason, pnl)
        if pnl < 0:
            b.losers.add(pos["mint"])
        self._emit(b, "sell", pos, now, reason=reason, pnl=round(pnl, 6))

    def _can_enter(self, b: Bot, m: str, now: float) -> bool:
        if m in b.positions or m in b.losers or self.rugs.banned(m, now):
            return False
        last = b.last_exit.get(m)
        if last is None:
            return True
        ts, reason, pnl = last
        if reason == "tp" and pnl > 0:          # re-buy a token that just hit take profit
            return now - ts >= ARENA_REBUY_COOLDOWN_S
        return now - ts >= labsim.REENTRY_COOLDOWN_S

    def _entries(self, b: Bot, now, cands):
        if len(b.positions) >= labsim.MAX_OPEN or b.balance < labsim.SIZE_SOL:
            return
        ok = []
        for m, c in cands.items():
            if not self._can_enter(b, m, now):
                continue
            if not labsim.quote_plausible(c):
                continue
            good, _ = labsim.entry_check(self.TRADER, b.params, c)
            if good:
                ok.append(c)
        ok.sort(key=lambda c: -labsim.entry_score(self.TRADER, c))
        watch = self.watch if b.slot != self.PINNED else None
        if watch is not None:
            ok = watch.ready(f"{self.PREFIX}{b.id}", ok, now)
        for c in ok:
            if len(b.positions) >= labsim.MAX_OPEN or b.balance < labsim.SIZE_SOL:
                break
            self._buy(b, c, now)
            if watch is not None:
                watch.bought(f"{self.PREFIX}{b.id}", c, now)

    def _buy(self, b: Bot, c, now):
        mark = c["price"]
        tokens = labsim.SIZE_SOL * (1 - labsim.FEE) / (mark * (1 + labsim.SLIP))
        last = b.last_exit.get(c["mint"])
        rebuy = bool(last and last[1] == "tp" and last[2] > 0)
        st = {"peak": mark, "tokens0": tokens, "rebuy": rebuy, "rg": labsim.rg_seed(c, now)}
        pid = self._x("INSERT INTO arena_positions(bot,mint,symbol,entry_ts,entry_mark,entry_mc,tokens,cost,realized,state,last_seen,last_price,last_mc)"
                           " VALUES(?,?,?,?,?,?,?,?,0,?,?,?,?)", b.id, c["mint"], c["symbol"], now, mark, c["mc"], tokens,
                           labsim.SIZE_SOL, json.dumps(st), now, mark, c["mc"])
        b.positions[c["mint"]] = {"id": pid, "mint": c["mint"], "symbol": c["symbol"], "entry_ts": now, "entry_mark": mark,
                                  "entry_mc": c["mc"], "tokens": tokens, "tokens0": tokens, "cost": labsim.SIZE_SOL,
                                  "realized": 0.0, "state": st, "last_seen": now, "last_price": mark, "last_mc": c["mc"]}
        self._set_balance(b, b.balance - labsim.SIZE_SOL)
        self._emit(b, "buy", b.positions[c["mint"]], now, mc=c["mc"], rebuy=rebuy)

    # ------------------------------------------------------------ ranking / elimination
    def bot_stats(self, b: Bot) -> dict:
        return labsim.stats(self._q("SELECT pnl,hold_s,exit_ts,reason FROM arena_trades WHERE bot=?", b.id))

    def ranking(self) -> list[tuple[Bot, dict]]:
        rows = [(b, self.bot_stats(b)) for b in self.bots.values()]

        def key(x):
            s = x[1]
            pf = s["profit_factor"]
            return (-s["pnl_sol"], -(s["win_rate"] if s["win_rate"] is not None else -1),
                    -(pf if pf is not None else -1), x[0].slot)
        rows.sort(key=key)
        return rows

    def _eliminate(self, now, scores, winner):
        """Called only at the end of a 100-trade round, after the best bot is chosen.
        Losers are judged on that round's trades. The round winner and the current #1 are never removed.
        A seat already replaced earlier in the round is skipped, so its new bot is not removed before it trades."""
        by_id = {d["bot_id"]: d for d in scores}
        ranked = sorted(self.bots.values(), key=lambda b: (
            -(by_id[b.id]["pnl_sol"] if b.id in by_id else 0.0), b.slot))
        n = len(ranked)
        overall_best = self.ranking()[0][0].id
        out = []
        for i, b in enumerate(ranked):
            d = by_id.get(b.id)
            if d is None or b.id == overall_best or (winner and b.id == winner["bot_id"]):
                continue
            if d["trades"] < ELIM_MIN_TRADES:
                continue
            rank = i + 1
            wr = d["win_rate"] if d["win_rate"] is not None else 0.0
            if wr <= ELIM_MAX_WR:
                out.append((b, d, f"round: {d['trades']} trades, {wr:g}% win rate (<= {ELIM_MAX_WR:g}%)"))
            elif d["pnl_sol"] < 0 and rank > n - ELIM_BOTTOM_N:
                out.append((b, d, f"round: negative PnL {d['pnl_sol']:+.4f} SOL and rank {rank}/{n} (bottom {ELIM_BOTTOM_N})"))
        # if nobody met the 10-trade bar, still remove the worst bot of the round when it lost money
        if not out:
            losers = [b for b in ranked if b.id in by_id and by_id[b.id]["pnl_sol"] < 0
                      and b.id != overall_best and not (winner and b.id == winner["bot_id"])]
            if losers:
                b = losers[-1]
                d = by_id[b.id]
                out.append((b, d, f"round: worst bot, PnL {d['pnl_sol']:+.4f} SOL"))
        if not out:
            return
        gone = {b.slot for b, _, _ in out}
        parents = [b for b in ranked if b.slot not in gone][:TOP_PARENTS]
        if not parents:
            return
        active_keys = {labsim.pkey(b.params) for b in self.bots.values()}
        for b, s, why in out:
            self._retire(b, now, why, s)
            parent = self.rng.choice(parents)
            newp, changes = self._mutate(parent, active_keys)
            active_keys.add(labsim.pkey(newp))
            nb = self._new_bot(b.slot, b.gen + 1, newp, parent.id, f"mutated from #{parent.slot}", now)
            info = ", ".join(f"{k} {a}->{c}" for k, (a, c) in changes.items()) or "same settings"
            self.log(now, "replace", b.slot, nb.id,
                     f"Seat #{b.slot}: new bot (gen {nb.gen}) = mutated copy of #{parent.slot} ({info}); starts at {ARENA_START_SOL:g} SOL")

    def _mutate(self, parent: Bot, tried: set) -> tuple[dict, dict]:
        for _ in range(10):
            p, ch = labsim.mutate(self.TRADER, parent.params, self.rng, tried)
            if ch and labsim.pkey(p) not in tried:
                return p, ch
        return dict(parent.params), {}

    def _retire(self, b: Bot, now, why, s):
        # close any open paper positions at their last good price so the eliminated bot's record is final
        for mint, pos in list(b.positions.items()):
            self._sell(b, pos, pos["last_price"], pos["last_mc"], now, "eliminated")
            if mint in b.positions:       # unsellable mark: drop at cost (0 PnL)
                self._x("DELETE FROM arena_positions WHERE id=?", pos["id"])
                b.positions.pop(mint, None)
                self._set_balance(b, b.balance + pos["cost"])
        self._x("UPDATE arena_bots SET status='eliminated', eliminated_ts=?, note=? WHERE id=?", now, why, b.id)
        self.bots.pop(b.slot, None)
        self.log(now, "eliminate", b.slot, b.id,
                 f"Eliminated #{b.slot} (gen {b.gen}): {why}; PnL {s['pnl_sol']:+.4f} SOL")


    # ------------------------------------------------------------ 100-trade rounds
    def _max_trade_id(self) -> int:
        return self._q("SELECT COALESCE(MAX(id),0) AS m FROM arena_trades")[0]["m"]

    def _round_scores(self, start_id: int, end_id: int | None = None) -> list[dict]:
        """Per bot (one generation of one seat) stats for trades with start_id < id <= end_id.
        Scored per bot, not per seat: when a seat is replaced mid-round, the eliminated bot keeps its own round record
        and the replacement starts its own, so two different settings are never mixed."""
        sql = ("SELECT t.bot, b.slot, b.gen, b.params, t.pnl, t.hold_s, t.exit_ts, t.reason FROM arena_trades t"
               " JOIN arena_bots b ON b.id=t.bot WHERE t.id>?" + (" AND t.id<=?" if end_id is not None else ""))
        args = (start_id,) if end_id is None else (start_id, end_id)
        by: dict[int, dict] = {}
        for r in self._q(sql, *args):
            d = by.setdefault(r["bot"], {"bot_id": r["bot"], "slot": r["slot"], "gen": r["gen"],
                                         "params": json.loads(r["params"]), "rows": []})
            d["rows"].append(r)
        out = []
        for d in by.values():
            st = labsim.stats(d.pop("rows"))
            d.update(trades=st["trades"], win_rate=st["win_rate"], profit_factor=st["profit_factor"], pnl_sol=st["pnl_sol"])
            d["diff"] = diff_text(d["params"], None, self.TRADER)
            out.append(d)

        def key(d):
            pf = d["profit_factor"]
            return (-d["pnl_sol"], -(d["win_rate"] if d["win_rate"] is not None else -1),
                    -(pf if pf is not None else -1), d["slot"])
        out.sort(key=key)
        return out

    def _rounds(self, now):
        while True:
            cur = self._q("SELECT * FROM arena_rounds WHERE end_id IS NULL ORDER BY round DESC LIMIT 1")[0]
            ids = [r["id"] for r in self._q("SELECT id FROM arena_trades WHERE id>? ORDER BY id LIMIT ?",
                                           cur["start_id"], ROUND_TRADES)]
            if len(ids) < ROUND_TRADES:
                return
            end_id = ids[-1]
            scores = self._round_scores(cur["start_id"], end_id)
            ok = [d for d in scores if d["trades"] >= ROUND_MIN_TRADES]
            w = ok[0] if ok else None
            if w:
                w = {k: w[k] for k in ("bot_id", "slot", "gen", "trades", "win_rate", "profit_factor", "pnl_sol", "diff", "params")}
                msg = (f"Round {cur['round']} done ({ROUND_TRADES} trades): best bot #{w['slot']}"
                       f"{'' if w['gen'] == 1 else ' gen ' + str(w['gen'])} PnL {w['pnl_sol']:+.4f} SOL, "
                       f"{(w['win_rate'] or 0):g}% win, {w['trades']} trades")
            else:
                msg = f"Round {cur['round']} done ({ROUND_TRADES} trades): no bot had {ROUND_MIN_TRADES}+ trades, no winner"
            self._x("UPDATE arena_rounds SET end_id=?, ended_ts=?, trades=?, winner=? WHERE round=?",
                         end_id, now, ROUND_TRADES, json.dumps(w) if w else None, cur["round"])
            self._x("INSERT INTO arena_rounds(round,start_id,started_ts) VALUES(?,?,?)", cur["round"] + 1, end_id, now)
            self.log(now, "round", w["slot"] if w else None, w["bot_id"] if w else None, msg)
            self._eliminate(now, scores, w)

    def rounds_view(self) -> dict:
        cur = self._q("SELECT * FROM arena_rounds WHERE end_id IS NULL ORDER BY round DESC LIMIT 1")[0]
        n = self._q("SELECT COUNT(*) AS n FROM arena_trades WHERE id>?", cur["start_id"])[0]["n"]
        scores = self._round_scores(cur["start_id"])
        leader = next((d for d in scores if d["trades"] >= ROUND_MIN_TRADES), None) or (scores[0] if scores else None)
        hist = []
        for r in self._q("SELECT * FROM arena_rounds WHERE end_id IS NOT NULL ORDER BY round DESC LIMIT ?", ROUND_HISTORY):
            hist.append({"round": r["round"], "ended_ts": r["ended_ts"], "trades": r["trades"],
                         "winner": json.loads(r["winner"]) if r["winner"] else None})
        strip = lambda d: d and {k: v for k, v in d.items() if k != "params"}  # noqa: E731
        return {"round": cur["round"], "round_trades": n, "round_size": ROUND_TRADES, "round_min_trades": ROUND_MIN_TRADES,
                "leader": strip(leader), "last_round": hist[0] if hist else None, "history": hist}

    # ------------------------------------------------------------ view
    def view(self, log_n: int = 15) -> dict:
        ranked = self.ranking()
        base = labsim.default_params(self.TRADER)
        elim = self._q("SELECT COUNT(*) AS n FROM arena_bots WHERE status='eliminated'")[0]["n"]
        rebuys = self._q("SELECT COUNT(*) AS n FROM arena_trades WHERE rebuy=1")[0]["n"]
        rows = []
        for i, (b, s) in enumerate(ranked):
            rb = self._q("SELECT COUNT(*) AS n FROM arena_trades WHERE bot=? AND rebuy=1", b.id)[0]["n"]
            rows.append({
                "rank": i + 1, "bot": b.slot, "gen": b.gen, "origin": b.origin,
                "diff": diff_text(b.params, base, self.TRADER), "trades": s["trades"], "win_rate": s["win_rate"],
                "profit_factor": s["profit_factor"], "pnl_sol": s["pnl_sol"], "balance": round(b.balance, 4),
                "open": len(b.positions), "rebuys": rb, "params": b.params,
            })
        log = self._q("SELECT ts,kind,slot,msg FROM arena_log WHERE kind IN ('eliminate','replace','start','round')"
                      " ORDER BY id DESC LIMIT ?", log_n)
        return {"paper_only": True, "size": self.SIZE, "trader": self.TRADER, "active": len(self.bots), "start_sol": ARENA_START_SOL,
                "eliminated_total": elim, "rebuys": rebuys, "leaderboard": rows,
                "best": rows[0] if rows else None, "defaults": base, "log": log,
                "pinned": self.bot_detail(self.PINNED) if self.PINNED else None,
                "pins": [d for d in (self.bot_detail(s) for s in self.pins) if d],
                "top": [d for d in (self.bot_detail(b.slot) for b, _ in ranked[:TOP_COPY]) if d],
                **self.rounds_view(),
                "rules": {"rebuy_cooldown_s": ARENA_REBUY_COOLDOWN_S, "elim_min_trades": ELIM_MIN_TRADES,
                          "elim_max_wr": ELIM_MAX_WR, "elim_bottom_n": ELIM_BOTTOM_N}}

    def bot_detail(self, slot: int, recent: int = 8) -> dict | None:
        """Open positions + last closed trades of the bot currently in a slot (for the pinned Lab card)."""
        b = self.bots.get(slot)
        if not b:
            return None
        now = time.time()
        opens = []
        for pos in sorted(b.positions.values(), key=lambda r: r["entry_ts"]):
            mv = (pos["last_price"] / pos["entry_mark"] - 1) * 100 if pos.get("last_price") and pos.get("entry_mark") else None
            opens.append({"mint": pos["mint"], "symbol": pos["symbol"], "entry_mc": pos["entry_mc"], "last_mc": pos.get("last_mc"),
                          "move_pct": round(mv, 1) if mv is not None else None, "age_s": int(now - pos["entry_ts"]),
                          "rebuy": bool((pos.get("state") or {}).get("rebuy"))})
        closed = self._q("SELECT mint,symbol,exit_ts,pnl,pnl_pct,hold_s,reason,rebuy FROM arena_trades WHERE bot=? "
                         "ORDER BY exit_ts DESC, id DESC LIMIT ?", b.id, recent)
        return {"slot": slot, "open": opens, "recent": closed}

    def best_params(self, slot: int | None = None) -> tuple[int, dict] | None:
        """(slot, params) of the top-ranked bot, or of a given slot's current bot."""
        if slot is not None:
            b = self.bots.get(slot)
            return (b.slot, dict(b.params)) if b else None
        ranked = self.ranking()
        if not ranked:
            return None
        b = ranked[0][0]
        return b.slot, dict(b.params)


class OfArena(Arena):
    """📊 Orderflow arena: 20 PAPER bots with different coin filters (any coin age; labsim.SPECS["ofa"]), each buying only on
    a fresh BUY NOW call (or a copy buy when its copy_buy is on) and selling on SELL NOW, SL, TP or max hold. Same rounds,
    elimination, mutation and re-buy rules as the scalper arena, own tables (ofa_*), no pinned seats."""
    TRADER = "ofa"
    SIZE = 20
    PREFIX = "ofa_"
    PINNED = None
    PIN_EXTRA = 0
    NAME = "orderflow"
