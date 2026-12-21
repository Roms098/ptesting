"""Feed._gc also empties the per-mint side tables, so a long run doesn't keep one entry per coin ever seen."""
import os, time
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app.feeds import Feed


def test_gc_drops_side_tables_for_gone_coins_but_keeps_held_ones():
    f = Feed()
    old = time.time() - 10 ** 6
    f.tokens = {"GONE": {"mint": "GONE", "seen": old}, "HELD": {"mint": "HELD", "seen": old, "pinned": True}, "LIVE": {"mint": "LIVE", "seen": time.time()}}
    f.watch_mints = {"HELD"}
    for d in (f.holders_checked, f.gt_px, f.supply, f.xflag, f.quote_cache):
        for m in ("GONE", "HELD", "LIVE", "NEVER_LISTED"):
            d[m] = 1
    f._gc()
    assert "GONE" not in f.tokens and "HELD" in f.tokens and "LIVE" in f.tokens
    for d in (f.holders_checked, f.gt_px, f.supply, f.xflag, f.quote_cache):
        assert set(d) == {"HELD", "LIVE"}
