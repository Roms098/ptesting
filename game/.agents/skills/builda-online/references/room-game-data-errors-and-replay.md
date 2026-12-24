# Game Data: Error Handling, Quotas, and Replay

Back to [Game Data core rules](room-game-data.md).

## Updates and unknown outcomes

`objects.update` runs your function after the runtime provides the current read, and the function returns the next JSON object. An ordinary conflict takes one fresh read and runs the function again, up to 8 times (configurable from 1 to 8). The function must not make any other Game Data call; doing so returns `busy` / `callback_reentrancy` while the original update keeps running. If the function throws, the call rejects with `callback_failed`; if it returns a non-object, it rejects with `invalid_argument` / `invalid_callback_result`. In both cases the compare-and-swap is not committed, **but the call still consumes the write path and write rate limits—never use an aborting `update` / `updateAsync` as a strong-consistent read.**

When the result is `outcome_unknown` and the error carries a recovery handle, call `resume` / `resumeAsync` with it to continue the same operation; without a handle, stop retrying automatically and report that the result is unknown. Do not start a new write to "make up" for it.
A conflict during `resume` is final; the update function is not rerun. While the material is still available, if the query hits busy, an invalid timeout, an unavailable Host or a Host refusal to start,
the result is still `outcome_unknown`, the reason is in `recoveryError`, and the original recovery handle is kept; this does not mean the write failed. When the material has been released,
is not on this server, or the Host judges it expired, the result is still `outcome_unknown` with `recoveryError.code = recovery_expired`, and no handle is attached.
A recovery handle is likewise valid only within the current Room generation and must not be put into a migration snapshot for the next session.

An observed completion result may expire; expiry only means the result is no longer kept, not that the write did not happen. Recovery material and operation results are kept separately;
an expired result does not revoke a recovery handle already obtained. Call `release` promptly after you use a result.

Public error codes are `snake_case`, for example `invalid_argument`, `conflict`, `outcome_unknown`, `busy`, `unavailable`,
`timeout` and `capacity_exceeded`.

### Rate limits and readable error messages

Show developers the `code`, `reason`, a readable message and, when present, the retry wait time. The TypeScript `message` field is optional; when it is missing use `gameDataErrorMessage(error.code, error.reason)`; in Rust use `error.message()` or `Display`. Branch business logic on `code` / `reason` and never parse the message text. Use a generic message for unknown reasons.

| Error code | reason | Meaning and handling |
| --- | --- | --- |
| `rate_limited` | `game_write_limit` | Writes for the current game exceed the limit; write less often. |
| `rate_limited` | `key_write_limit` | Writes to the same key exceed the limit; spread or merge writes. A whole ordered index counts as one key. |
| `rate_limited` | `circuit_open` | After repeated service failures, Game Data requests for this game are temporarily stopped. |
| `rate_limited` | `replica_busy` | The service is temporarily busy. |
| `rate_limited` | `quota_wait_too_long` | The current game's read/write traffic exceeds its quota; read and write less data or less often. |
| `rate_limited` | `quota_queue_full` | Too many requests of the current game are waiting for quota; limit concurrent calls. |
| `rate_limited` | `quota_deadline_short` | The time left for this call is too short to wait for quota; allow a longer timeout or reduce traffic. |
| `rate_limited` | `quota_replica_memory` | The service is temporarily busy. |
| `rate_limited` | `quota_shutdown` | The service cannot accept this request right now. |
| `rate_limited` | `attempt_budget_exhausted` | Rate limiting lasted until the platform's retries were used up; retry later with bounded backoff, or reduce traffic. |
| `forbidden` | `game_data_blocked` | The platform has stopped Game Data for this game; contact the platform. |

For a `rate_limited` result that definitely did not execute, wait at least `retryAfterMs` (`retry_after_ms` in Rust) when it is provided, then retry a limited number of times with backoff; use bounded backoff when there is no hint as well. When retrying a known request, keep the original request identity and arguments, and reuse the original `mutationId` / `mutation_id` if you supplied one explicitly. This rate limit does not prove that an earlier write with that ID did not happen; when an earlier result is unknown, do not change the ID and run the same business action again. For `outcome_unknown`, resume the original request if there is a handle; otherwise stop retrying automatically and report that the result is unknown.

A real timeout can still return `timeout`. Exhausted rate-limit retries may return `rate_limited` instead of the earlier `timeout`; code that only checked `timeout` should handle `rate_limited` too.

### Traffic quota and hot spots

The quota is counted for the whole game, not per Room, and both reads and writes count; even if one Room's code looks infrequent, all Rooms together can exceed the quota.
Requests may be slowed briefly before they are rejected. First reduce the data per read or write, merge duplicate reads and write less often; do not offset rate limits with more retries.

All members of an ordered index share one write limit, so switching members does not spread writes. Submit a leaderboard only when a score actually improves, and merge in the Room before submitting periodically;
when you really need more write volume, use different namespaces per season or partition. Ordered-index member counts have a platform limit: declare the size with a
[bounded index](room-game-data-indexes.md#bounded-indexes-and-leaderboards) so a full index trims instead of failing; object size limits are
described in [Size limits](room-game-data.md#size-limits). Do not assume a board can grow without limit.

### Common scenarios

| Scenario | Recommendation |
| --- | --- |
| Global settings, event state | Store them in objects; accept a short delay, and read on Room entry or on a periodic refresh instead of every tick. |
| Leaderboards | Use a [bounded index](room-game-data-indexes.md#bounded-indexes-and-leaderboards) with `submit`; submit only when a score improves; read just the top page instead of the whole board; use `period` for daily, weekly or monthly boards and a namespace per custom season or partition. |
| Server-wide counts | Use counter `add` instead of read-then-write; read periodically for display and do not rely on the value `add` returns. |
| Limited stock, flash sales, reward claims | Use `update` or `compareExchange` and give players a clear result on failure; do not decide whether stock remains from a read. |
| Markets, listings | One object per listing plus an ordered index; after paging, batch-read with `getMany` and handle mismatches between the two as described above. Never keep listings, pending deliveries, settlements or cancel tokens in one object; follow the [market recipe](room-game-data-market.md#market-recipe). |
| Shared state such as guilds or teams | Split into separate keys per guild or team and keep objects small; do not put all data into one object. |
| Many Rooms doing the same thing | Calls from all Rooms add up; prefer player actions as triggers, use the timer for scheduled work, and do not poll from every Room. |


## Game Data replay and time-based game rules

Game Data is shared by a game; Player Data belongs to a player. These recipes describe SDK behavior and
local validation, not proof that the target online environment has completed deployment acceptance.
The replay changes retain the Game Data call signatures. New builds also include independent
asynchronous scheduling; continuations can run between gameplay ticks. Game Data message queues remain unavailable.

## Replay, retries and unknown outcomes

The published ID validity window and receipt retention are different guarantees. Within the published
window, a bounded number of the most recent recorded decisions per resource can be replayed exactly,
including recorded rejections/conflicts. A resource is one object key, one counter key, or
one whole sorted index (all members share the receipts). Capabilities publish the validity window, not the retained count,
so do not assume a fixed count. On a busy sorted index, receipts can age out quickly; retry promptly. If the validity window is missing or invalid, writes can return
`unavailable`; reads can still continue.

A supplied `mutationId` / `mutation_id` retries a known request with the same method and arguments.
After receipt eviction, an explicit ID can return `idempotency_expired`; this does not prove that the
original effect did not occur. Never retry the same business effect under a different ID.

- A new Operation with an explicit old ID can return `idempotency_expired`, without a recovery handle.
  This only means this call cannot execute/replay it; it does **not** prove the historical write failed.
  Never change the ID to grant the same reward again.
- An Operation that was already unknown, including a resume, remains `outcome_unknown` when the receipt
  expires. Its `recoveryError.code` is `idempotency_expired`; the mutation ID and available original
  recovery handle remain unchanged. Resume does not rerun the transform or create a new mutation.
- Recovery materials use a frozen deadline: at most ten minutes from the first unknown and no later
  than the original ID's validity deadline. Refreshing capabilities or resuming cannot extend it.
  Unknown may have no handle when materials cannot be retained. Expired/released materials do not
  prove cancellation. Handles stay in the current Room generation.
- Counter overflow is `invalid_argument` with `reason=integer_overflow`; bounds violations use
  `reason=value_out_of_range`. `rate_limited` may include `retryAfterMs` (`retry_after_ms` in Rust).
  The Host handles bounded retries under the original deadline. `unavailable` with `commit_conflict`
  is also retried under the same mutation and can ultimately be unknown. Do not add a second business write.

TypeScript, inside the Room's `runAsync` task (handle only a bounded number of recovery attempts):

```typescript
try {
  await this.gameData.counters("world").addAsync("visits", 1n);
} catch (cause) {
  const error = cause as GameDataError<WriteResult & { value: bigint }>;
  if (error.code !== "outcome_unknown" || !error.recoveryHandle) throw cause;
  await this.gameData.resumeAsync(error.recoveryHandle);
}
```

Rust uses the same distinction: `error.code == "outcome_unknown"`, then
`data.resume_async(&handle, Default::default()).await`; never build a replacement mutation ID.
Both source Mocks save completed local data between restarts. They do not restore live operations or
prove online durability, transport retry behavior, quotas, or recovery after interruption.
