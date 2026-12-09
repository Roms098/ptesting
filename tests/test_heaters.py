"""Heaters score/ranking on desk data only. No network."""
import os, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app.heaters import heat, rank_heaters

def tok(**kw):
    base = {"vol_m5": 6000, "vol_h1": 12000, "buys_m5": 70, "sells_m5": 30, "chg_m5": 15, "source": "live"}
    base.update(kw); return base

def test_heaters():
    now = time.time()
    # 5m vol 6000 vs 1h pace 1000 = 6x
    hot = tok()
    flat = tok(vol_m5=800, vol_h1=12000)          # 0.8x pace
    falling = tok(chg_m5=-5)
    dust = tok(vol_m5=100)
    assert heat(hot, now)["accel"] == 6.0
    assert heat(flat, now) is None and heat(falling, now) is None and heat(dust, now) is None
    smart = tok(smart=2, buys_m5=90, sells_m5=10)
    assert heat(smart, now)["score"] > heat(hot, now)["score"]
    since = {}
    toks = {"HOT": hot, "FLAT": flat, "SMART": smart, "S": tok(source="sample")}
    order = rank_heaters(toks, since, now)
    assert order[0] == "SMART" and "FLAT" not in order and "S" not in order, order
    assert set(since) == {"HOT", "SMART"}
    # newest: later heater first regardless of score
    since2 = {"HOT": now, "SMART": now - 300}
    rows = sorted(order, key=lambda m: -since2[m])
    assert rows[0] == "HOT"
    print("PASS test_heaters")

if __name__ == "__main__":
    test_heaters()
