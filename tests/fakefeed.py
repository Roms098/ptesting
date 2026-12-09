"""A real Feed (real price resolver) with the network stubbed out: tests set .pairs (DexScreener) and .gt_multi."""
import os
os.environ.setdefault("DESK_SKIP_DOTENV", "1")
from app.feeds import Feed as _Feed


class FakeFeed(_Feed):
    def __init__(self):
        super().__init__()
        self.pairs, self.calls, self.gt_json = [], 0, None

    async def ds_tokens(self, mints):
        self.calls += 1
        return [p for p in self.pairs if (p.get("baseToken") or {}).get("address") in set(mints)] or self.pairs

    async def gt(self, path, params=None):
        return self.gt_json

    async def ds_latest(self, mints):
        return await self.ds_tokens(mints)


def gt_multi(rows):
    """rows: [(mint, price, reserve, supply, completed, top_dex)] -> a GeckoTerminal /tokens/multi?include=top_pools body."""
    data, inc = [], []
    for m, px, res, sup, done, dex in rows:
        data.append({"attributes": {"address": m, "price_usd": str(px), "normalized_total_supply": sup,
                                    "launchpad_details": {"completed": done}, "total_reserve_in_usd": str(res)},
                     "relationships": {"top_pools": {"data": [{"id": "pool_" + m}]}}})
        inc.append({"id": "pool_" + m, "type": "pool", "attributes": {"reserve_in_usd": str(res)},
                    "relationships": {"dex": {"data": {"id": dex}}}})
    return {"data": data, "included": inc}
