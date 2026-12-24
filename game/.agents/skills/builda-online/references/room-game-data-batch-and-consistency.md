# Game Data: Bounded Batch Reads and Consistency

Back to [Game Data core rules](room-game-data.md).

## Bounded batch reads

Do not sequentially `await` independent object reads in a per-item loop. Use `getMany` / `getManyAsync`
(Rust `get_many` / `get_many_async`) with at most `min(20, capabilities.limits.batchReadMax)` keys per batch
(Rust `batch_read_max`). Validate the advertised limit; do not guess a fallback when capabilities fail.
The Host cannot combine calls that you only start after the previous await finishes.

Sequential awaits are still appropriate for pagination, backpressure **between batches**, and operations
that depend on an earlier read or write. `Promise.all` is only for an explicitly bounded set of independent
calls; it is not a substitute for `getMany`, and an unbounded `Promise.all(items.map(...))` is not batching.
Never make dependent reads/writes concurrent merely to reduce calls.

This TypeScript helper reads **one bounded page** and caches `capabilitiesAsync()` per `GameData` instance (once per Room generation) so refreshes do not repeat capabilities RPCs. Call it from an existing Room `runAsync` task, then
validate each present object's business schema before displaying it. `memberId` is the object key here.
It preserves input positions, including duplicate keys; it does not filter results before pairing them.

```typescript
import type { Capabilities, GameData, JSONObject } from "@cysj/room";

type ListingRow =
  | { key: string; score: number; status: "present"; value: JSONObject }
  | { key: string; score: number; status: "missing" }
  | { key: string; score: number; status: "error"; code: string; requestId: string; reason?: string };

// Cache capabilities once per Room generation (never in this.state/checkpoint; clear failed promises so retries work).
const capabilitiesCache = new WeakMap<GameData, Promise<Capabilities>>();

function getCachedCapabilities(data: GameData): Promise<Capabilities> {
  let pending = capabilitiesCache.get(data);
  if (!pending) {
    pending = data.capabilitiesAsync().catch((error) => {
      capabilitiesCache.delete(data);
      throw error;
    });
    capabilitiesCache.set(data, pending);
  }
  return pending;
}

async function readMarketPage(data: GameData, cursor?: string) {
  const { limits, boundedIndex } = await getCachedCapabilities(data);
  if (!Number.isInteger(limits.batchReadMax) || limits.batchReadMax < 1 ||
      !Number.isInteger(limits.pageMax) || limits.pageMax < 1 ||
      !boundedIndex || !Number.isInteger(boundedIndex.maxEntriesLimit) || boundedIndex.maxEntriesLimit < 1) {
    throw new Error("Invalid Game Data read or bounded-index limits");
  }
  const batchSize = Math.min(20, limits.batchReadMax);
  const pageSize = Math.min(60, limits.pageMax); // Game-owned per-refresh entry budget.
  const maxEntries = Math.min(500, boundedIndex.maxEntriesLimit);
  const page = await data.boundedIndex("market", {
    keep: "highest", maxEntries, period: "forever",
  }).rangeAsync({
    order: "descending", limit: pageSize, ...(cursor ? { cursor } : {}),
  });
  if (page.items.length > pageSize) throw new Error("Index page exceeds read budget");
  const objects = data.objects("market-listings");
  const rows: ListingRow[] = [];
  for (let offset = 0; offset < page.items.length; offset += batchSize) {
    const entries = page.items.slice(offset, offset + batchSize);
    const keys = entries.map((entry) => entry.memberId);
    const results = await objects.getManyAsync(keys); // One await per bounded batch, not per item.
    if (results.length !== keys.length) throw new Error("Incomplete object batch");
    for (let position = 0; position < entries.length; position += 1) {
      const { memberId: key, score } = entries[position];
      const item = results[position];
      if (item.key !== key) throw new Error("Object batch position mismatch");
      if ("error" in item) {
        rows.push({ key, score, status: "error", ...item.error });
      } else if (!item.result.found) {
        rows.push({ key, score, status: "missing" });
      } else {
        rows.push({ key, score, status: "present", value: item.result.value });
      }
    }
  }
  return { rows, nextCursor: page.nextCursor };
}
```

For 60 entries and a batch limit of 20, this performs one index call and three object calls per refresh (plus one cached capabilities lookup on the first call of a Room generation, instead of calling `capabilitiesAsync()` on every page). An empty page performs no object call.

> **Eviction & migration warning**: Opening `"market"` with `boundedIndex(..., { keep: "highest", maxEntries, period: "forever" })` silently drops entries beyond `maxEntries` on the low end once writers use the same policy—use an increasing score such as listing timestamp only when keeping the newest `maxEntries` entries is acceptable (a list that must retain every item belongs in bounded objects instead). If `"market"` is an existing legacy `sortedIndex` namespace, the first bounded write permanently deletes excess members; follow [Moving an existing index](room-game-data-indexes.md#moving-an-existing-index) first.

Bound refresh frequency as well as page size;
do not automatically drain every remaining page during one refresh. A whole-call rejection propagates
instead of returning an empty market. Per-item errors retain their code/request ID for a bounded retry
or visible partial-result state; `missing` means no live object was observed, not an empty listing.
Skip unavailable entries in the display while retaining their distinct status. A stale index entry whose
object is missing is expected during two-step writes; it must not crash the page or appear purchasable.
Do not delete an index entry merely because one reader observed missing; it may race with a writer.

Rust uses the same page and batch budgets: cache `capabilities_async` (and `bounded_index_limits_async` when needed) once per Room generation in a `#[serde(skip)]` field instead of calling it on every refresh, then run `bounded_index(...).range_async` (or `sorted_index` on legacy namespaces) and `objects(...).get_many_async` on nonempty slices. Pair each `BatchItem` by input position and match
`BatchItem::Error`, `BatchItem::Ok` with `ObjectRead::Missing`, and `ObjectRead::Found` separately.
Do not collect only successful items and then zip them with the original keys. Start async work as follows;
the single count below illustrates task admission, not a pattern to repeat per listing.

Rust example (start it inside a synchronous hook such as `on_create` / `on_tick`; do not capture `context`, and do not move the Future across threads):

```rust
let data = context.game_data();
let admitted = cysj_room_sdk::spawn_local(async move {
    match data.sorted_index("board").count_async(Default::default()).await {
        Ok(count) => {
            // Use count (write into business state you already own, not &mut context)
        }
        Err(error) => {
            // Handle by error.code / recovery_handle
        }
    }
});
if !admitted {
    // The task slots are full or async-runtime is unavailable
}
```

Synchronous conditional updates still use `objects(...).update(key, (current) => nextObject)`: the callback must be a **synchronous pure function**
that returns the next JSON object; it cannot return a Promise. When you need `await`, use `updateAsync` / `update_async` and await it inside
`runAsync` / `spawn_local` as well; do not fall back to mixing `update` + `poll` just to get a synchronous callback.

`poll` has only three states: still running, completed and expired. Running does not mean failed. Polling after `release` always reports expired,
which does not prove the write did not happen.

Counters are int64: pass a `bigint` in TypeScript and an `i64` in Rust, never a fraction. Scores are safe integers in the range
±(2^53−1). Object values are JSON objects; keys are sorted by UTF-8 and `-0` is written as `0`. Do not submit JSON numbers beyond the safe integer range,
circular references, keys containing NUL, or `undefined` / functions.

Very frequently written counters may be briefly merged by the platform: the total stays accurate, but reads may lag briefly, and the `value` returned by an unbounded `add`
may only be an estimate. Do not use that return value to issue unique numbers or check thresholds; when you need an exact result, use `add` with `min` / `max`,
or `compareExchange` / `compare_exchange`.

To supply your own idempotency ID, use `m1.<decimal milliseconds>.<32 lowercase hex characters>`. When omitted, the runtime assigns one. Do not build IDs yourself from Room random numbers.

The timeout defaults to 5 seconds and can be set explicitly from 1 to 30000 milliseconds.

## Object and index updates are not atomic

`objects.set` followed by `boundedIndex.setScore` (or legacy `sortedIndex.setScore`), and `objects.remove` followed by `boundedIndex.remove`,
are **two independent writes**, not a transaction. The first can succeed while the second fails. Readers
must tolerate index/object disagreement as above; recheck the authoritative object before a purchase.

Use a game-owned durable repair intent (listing ID, desired business revision/state and unfinished phase),
and serialize changes to the same listing. A short convergence algorithm is:

```text
publish intent: confirm object.set → confirm index.setScore → mark intent complete
delete intent:  confirm object.remove → confirm index.remove → mark intent complete
on a retryable failure: keep the unfinished phase; retry it later with bounded backoff
before repair: verify the intent is still the current desired revision; never apply an older edit
```

The arrows are sequential confirmation points, not atomic commits. Keep the intent until both writes
are confirmed so a crash between them can be repaired, including after object removal. Do not blindly
restart the completed first step or run both writes with `Promise.all`. For `outcome_unknown`, resume the
**original** write with its recovery handle; an expired/missing handle is not proof of failure and is not
permission to repeat a reward under a new ID. If no result can be recovered, reconcile the current desired
state under the same serialized ownership before resuming repair; this converges state, not a claim that
a historical write ran exactly once. Cross-Room writers need a shared ownership/conditional-write design,
not a process-local lock. Replaying `setScore` from an old intent can overwrite a newer score.


## The local Mock does not replace online

When started with the local Mock command, confirmed Game Data is saved by default so local testing can continue after a restart; see the matching Mock README for where it is saved and how to clear it. Connections, Room state, unfinished operations and recovery handles are not restored. Local files do not prove online persistence or unknown-write recovery, and a read after a restart alone cannot prove whether a past write succeeded or failed.
