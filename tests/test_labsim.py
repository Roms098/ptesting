import json
import random, sqlite3, sys, os, unittest
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from app import labsim as T


NOW = [1_000_000.0]


def tok(mint, price, mc=30000, age_m=20, **kw):
    now = NOW[0]
    d = {"mint": mint, "symbol": mint[:4], "price_usd": price, "mc_usd": mc, "liq_usd": 15000, "holders": None, "top10": None,
         "dev_pct": 0, "created_ms": (now - age_m * 60) * 1000, "vol_m5": 5000, "buys_m5": 40, "sells_m5": 15, "chg_m5": 12, "source": "live"}
    d.update(kw)
    return d


class E(unittest.TestCase):
    def setUp(self):
        self.st = T.Store(sqlite3.connect(":memory:"))
        self.e = T.Engine(self.st, random.Random(1), mutate_every=3)
        self.now = 1_000_000.0

    def step(self, toks, dt=10):
        self.now += dt
        self.e.tick(self.now, {t["mint"]: T.make_candidate(t, self.now) for t in toks})

    def test_open_close_fees_and_no_reentry(self):
        self.step([tok("AAAA", 1.0)])
        sc = self.e.champion("scalper")
        self.assertIn("AAAA", sc.positions)
        self.step([tok("AAAA", 0.8)])            # -20% -> SL -15
        self.assertNotIn("AAAA", sc.positions)
        tr = self.st.q("SELECT * FROM trades WHERE pid=?", sc.pid)[0]
        self.assertLess(tr["pnl"], -0.015 - 0.0)  # loss incl. fees/slip
        self.step([tok("AAAA", 1.0)])
        self.assertNotIn("AAAA", sc.positions)    # losing coin, no re-entry
        self.assertAlmostEqual(sc.balance, 1.0 + tr["pnl"], 6)

    def test_max_open_and_win(self):
        self.step([tok(f"C{i}AA", 1.0) for i in range(12)])
        sc = self.e.champion("scalper")
        self.assertEqual(len(sc.positions), 8)
        self.step([tok(f"C{i}AA", 1.4) for i in range(12)])   # +40% >= tp
        self.assertTrue(all(t["pnl"] > 0 for t in self.st.q("SELECT pnl FROM trades WHERE pid=?", sc.pid)))

    def test_mutate_promote(self):
        sc = self.e.champion("scalper")
        for i in range(3):                         # 3 losing trades -> challenger spawns
            self.step([tok(f"L{i}AA", 1.0)]); self.step([tok(f"L{i}AA", 0.7)])
        ch = self.e.challenger("scalper")
        self.assertIsNotNone(ch)
        self.assertTrue(1 <= len(self.st.q("SELECT changes FROM param_sets WHERE pid=?", ch.pid)[0]["changes"]) )
        for k, v in ch.params.items():
            lo, hi = T.SPECS["scalper"][k][1:3]; self.assertTrue(lo <= v <= hi)
        # force the challenger to win 10 trades; champion window has none -> promoted
        ch.params = dict(sc.params)
        for i in range(10):
            self.step([tok(f"W{i}AA", 1.0)]); self.step([tok(f"W{i}AA", 1.5)])
        self.assertTrue(any("PROMOTED" in e["msg"] for e in self.st.q("SELECT msg FROM events")))
        self.assertEqual(self.e.champion("scalper").pid, ch.pid)

    def test_stats(self):
        s = T.stats([{"pnl": 0.02, "hold_s": 60, "exit_ts": 1}, {"pnl": -0.01, "hold_s": 120, "exit_ts": 2}, {"pnl": -0.01, "hold_s": 30, "exit_ts": 3}])
        self.assertEqual(s["win_rate"], 33.3); self.assertEqual(s["profit_factor"], 1.0); self.assertAlmostEqual(s["max_drawdown"], 0.02)

    def test_restart_persistence(self):
        self.step([tok("PPPP", 1.0)])
        e2 = T.Engine(self.st, random.Random(2))
        self.assertIn("PPPP", e2.champion("scalper").positions)



class Streak(unittest.TestCase):
    def setUp(self):
        self.st = T.Store(sqlite3.connect(":memory:"))
        self.e = T.Engine(self.st, random.Random(5), mutate_every=1000)
        self.now = 2_000_000.0
        NOW[0] = self.now

    def close_losing(self, i, trader="scalper"):
        m = f"B{trader[:2]}{i}ZZ"
        self.now += 400
        self.e.tick(self.now, {m: T.make_candidate(tok(m, 1.0), self.now)})
        self.now += 10
        NOW[0] = self.now
        self.e.tick(self.now, {m: T.make_candidate(tok(m, 0.7), self.now)})

    def test_bad_streak_reset_creates_new_champion(self):
        sc = self.e.champion("scalper")
        for i in range(9):
            self.close_losing(i)
        self.assertEqual(self.e.champion("scalper").pid, sc.pid)      # 9 trades: not yet
        self.close_losing(9)
        new = self.e.champion("scalper")
        self.assertNotEqual(new.pid, sc.pid)
        ev = [e["msg"] for e in self.st.q("SELECT msg FROM events")]
        self.assertTrue(any(m.startswith("reset: 10 trades 0% WR") for m in ev), ev)
        ch = json.loads(self.st.q("SELECT changes FROM param_sets WHERE pid=?", new.pid)[0]["changes"])
        self.assertIn(len(ch), (2, 3))
        self.assertEqual(self.st.q("SELECT role FROM param_sets WHERE pid=?", sc.pid)[0]["role"], "reset")
        for k, v in new.params.items():
            lo, hi = T.SPECS["scalper"][k][1:3]; self.assertTrue(lo <= v <= hi)
        self.assertTrue(new.entries)
        # keeps trading: next good coin is bought by the new champion
        self.now += 400
        NOW[0] = self.now
        self.e.tick(self.now, {"NEXTZZ": T.make_candidate(tok("NEXTZZ", 1.0, age_m=5, chg_m5=30), self.now)})
        self.assertIn("NEXTZZ", new.positions)

    def test_good_streak_not_reset(self):
        sc = self.e.champion("scalper")
        for i in range(10):
            m = f"G{i}ZZ"
            self.now += 400
            self.e.tick(self.now, {m: T.make_candidate(tok(m, 1.0), self.now)})
            self.now += 10
            self.e.tick(self.now, {m: T.make_candidate(tok(m, 1.5), self.now)})
        self.assertEqual(self.e.champion("scalper").pid, sc.pid)

    def test_reset_promotes_better_challenger(self):
        sc = self.e.champion("scalper")
        for i in range(9):
            self.close_losing(i)
        ch = self.e._new_variant("scalper", T.default_params("scalper"), "challenger", sc.pid, {}, self.now)
        for j in range(3):          # challenger: 3 winning trades
            self.st.x("INSERT INTO trades(pid,trader,role,mint,symbol,entry_ts,exit_ts,cost,proceeds,pnl,pnl_pct,hold_s,reason,meta)"
                      " VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)", ch.pid, "scalper", "challenger", "x", "x", 0, 1, 0.1, 0.12, 0.02, 20, 60, "tp", "{}")
        ch.n_closed = 3
        self.close_losing(9)
        self.assertEqual(self.e.champion("scalper").pid, ch.pid)
        self.assertTrue(any("promoted challenger" in e["msg"] for e in self.st.q("SELECT msg FROM events")))


if __name__ == "__main__":
    unittest.main()
