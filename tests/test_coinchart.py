"""Live coin chart: padding young tokens from trades/ticks, live last candle, same MC as header. No network."""
import os
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app.coin import merge_points, apply_live, CoinData

def test_merge_and_live():
    step = 60
    gt = [[600, 6000, 6500, 5900, 6400, 900], [660, 6400, 7000, 6300, 6800, 800]]   # GT only has 2 candles
    pts = [(725, 7100, 50), (740, 6900, 30), (790, 8000, 40), (650, 1, 1)]           # 650 is inside GT range -> ignored
    out = merge_points(gt, pts, step)
    assert [c[0] for c in out] == [600, 660, 720, 780], out
    c = out[2]
    assert c[1] == 6800 and c[2] == 7100 and c[3] == 6800 and c[4] == 6900 and c[5] == 80, c
    # live: same bucket -> close moves, high/low stretch
    lv = apply_live(out, 8500, 800, step)
    assert lv[-1][0] == 780 and lv[-1][4] == 8500 and lv[-1][2] == 8500
    # live: new interval -> new candle opens at previous close
    lv2 = apply_live(lv, 8200, 845, step)
    assert lv2[-1][0] == 840 and lv2[-1][1] == 8500 and lv2[-1][4] == 8200
    assert apply_live([], 5000, 845, step)[0][4] == 5000

class F:
    def __init__(self): self.tokens = {}

def test_current_mc_same_source_as_header():
    f = F()
    # pump.fun style: header shows mc_usd 12800, price 0.0000127 -> supply 1.0079e9
    f.tokens["M"] = {"price_usd": 0.0000127, "mc_usd": 12800}
    cd = CoinData(f)
    mc, px = cd.current_mc("M")
    assert round(mc) == 12800 and px == 0.0000127
    f.tokens["M"]["spark"] = [[1, 0.00001], [2, 0.0000127]]
    ticks = cd.live_ticks("M")
    assert round(ticks[-1][1]) == 12800

if __name__ == "__main__":
    test_merge_and_live(); test_current_mc_same_source_as_header(); print("PASS test_coinchart")
