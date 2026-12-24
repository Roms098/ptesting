# Game Data

**Game Data** is stored per game and shared across Rooms (not Player Data, and never uses `cloudEnqueue` / `cloudFlush`). Client SDKs have no Game Data API; TypeScript uses `this.gameData` and Rust uses `context.game_data()`. Use only the chosen Room language API. Local Mock success does not prove online acceptance.

## Read by topic

| Read when | Guide |
| --- | --- |
| Designing leaderboards, rankings, or bounded indexes | [Bounded Indexes and Leaderboards](room-game-data-indexes.md) |
| Implementing paginated batch reads, capability caching, or object/index consistency | [Bounded Batch Reads and Consistency](room-game-data-batch-and-consistency.md) |
| Building player markets, listings, or cross-player trades | [Market Recipe](room-game-data-market.md) |
| Handling unknown write outcomes, rate limits, hot spots, or retries | [Error Handling, Quotas, and Replay](room-game-data-errors-and-replay.md) |
| Building daily resets, accumulating rewards, seasons, or global rounds | [Time-Based Game Rules and Lazy Refresh](room-game-data-timers.md) |

## Structures and core invariants

| Structure | TypeScript | Rust | Use |
| --- | --- | --- | --- |
| Objects | `objects(ns)` | `objects(ns)` | Read, write, conditionally update, delete, list keys of JSON objects |
| Ordered index | `boundedIndex(ns, policy)` | `bounded_index(ns, policy)` | Leaderboards/lists with declared size (`sortedIndex`/`sorted_index` legacy only). See [bounded indexes](#bounded-indexes-and-leaderboards). |
| Counters | `counters(ns)` | `counters(ns)` | Read, add/subtract, compare-and-swap, delete integers |

Core invariants that apply to every Game Data feature:

- **Permission errors (`unauthorized` or `forbidden`)**: stop retrying automatically, tell the user permission is unconfirmed, and never ask for a token. If a write ended in `outcome_unknown`, preserve its original recovery material; a permission error does not prove it failed.
- **Unknown write outcomes (`outcome_unknown`)**: never blindly retry with a new ID or request key; resume with the original recovery material (`resumeAsync` / `resume_async`) or check authoritative state. See [Error Handling, Quotas, and Replay](room-game-data-errors-and-replay.md).
- **Object and index updates are not atomic**: treat the entity object as the source of truth and reconcile bounded indexes rather than assuming both committed together. See [Bounded Batch Reads and Consistency](room-game-data-batch-and-consistency.md).
- **Bounded indexes drop entries** beyond their configured limit; store entity payloads in objects, not only in index scores. See [Bounded Indexes and Leaderboards](room-game-data-indexes.md).
- **Paused message queues**: queue operations fail at runtime with `code: unsupported_capability` and `reason: game_data_message_queue_disabled`. Do not retry or emulate queues with object polling; follow [queue pause notes](room-managed-queues.md). Objects, ordered indexes, and counters are unaffected.
- **Cache capabilities once per Room generation**: **The SDK does not cache capabilities internally** (TS `capabilitiesAsync()` fires two Host RPCs when bounded indexes are supported; Rust uses `capabilities_async` / `bounded_index_limits_async`). Fetch once via a helper such as `getCachedCapabilities(data)` stored in non-serialized memory (TS `private readonly` holder or module-level `WeakMap<GameData, Promise<Capabilities>>`—never a mutable field outside `this.state` or inside checkpoints; Rust `#[serde(skip)]`), clearing failed promises to allow retries. Local Mock limits do not represent online capacity.

## Size limits

**One object holds one entity.** Never let one object grow with players, listings, trades, orders, messages, or days. Store shared collections as many small objects keyed by entity ID plus a bounded index or counters—never under one fixed key such as `catalog`, `pending`, `settlements`, `cancelTokens`, `history`, or `orders`.

Exceeding either online limit fails with `capacity_exceeded`:

| Limit | Value | Notes |
| --- | --- | --- |
| Stored size | `capabilities().limits.objectJsonMaxBytes` (`object_json_max_bytes` in Rust), currently 256 KiB | Writes above it fail with `capacity_exceeded` (`object_limit_exceeded`). |
| Room cost | 1 MiB per object read or written in a Room | Cost = JSON bytes + 2 per string byte + 128 per JSON value **and per object key**. |

Room cost is usually hit first (~8,000 JSON tokens or ~1,200 map entries can hit 1 MiB at ~44 KiB JSON), making an object **unreadable in Rooms**. Keep every object under **32 KiB and a few hundred values**; state entry cap, entry size, bound, and cleanup before adding a key ([plan gate](plan-gate.md)). Writes over Room cost fail with `capacity_exceeded` and no reason (an `update` result over Room cost fails with `callback_failed`). Local Mocks warn once per key (`game_data_object_large`) above half of either limit (128 KiB JSON / 524,288 cost); treat it as a bug. `builda-online check --room-source` runs a heuristic scan for growing fixed keys but cannot prove absence.

## Bounded indexes and leaderboards

Full bounded-index rules, drop behavior, TS/Rust code, and index migration: see [Bounded Indexes and Leaderboards](room-game-data-indexes.md#bounded-indexes-and-leaderboards).

## Calling conventions

Synchronous methods return an `Operation` immediately; poll with `poll` and call `release` when done (they do not return a Promise).
Async methods use `*Async` / `*_async` and can be awaited inside a managed async task across ticks.

Wrap `await` logic with `this.runAsync(async () => { ... })` on the Room instance (not static `Room.runAsync`) in TypeScript, or `cysj_room_sdk::spawn_local` in Rust, calling `*Async` / `resumeAsync` (`*_async` / `resume_async`). Lifecycle hooks stay synchronous and must not return a Promise/thenable. Never await old Promises/Futures after Room destruction or generation change. Without async-runtime support, `*Async` fails before sending while synchronous `Operation` remains available.

## Read freshness

Object `get` / `getMany` reads may be stale for up to the game's cache `ttlMs` (max 30 seconds). Never enforce correctness with read-then-unconditional-write; use `compareExchange` / `compare_exchange` or `update` (every `update` read is authoritative).

**Never abuse `update` / `updateAsync` (or Rust `update` / `update_async`) throwing an error or returning a non-object as a strong-consistent read.** Aborting rejects with `callback_failed` (or `invalid_argument` / `invalid_callback_result`) while still consuming write paths, `game_write_limit` / `key_write_limit`, and error budgets.

Show a player their own change from the confirmed write instead of reading back; note that `objects.set`/`update`/`compareExchange` (and `*Async`) return `WriteResult` (`revision`, `changed`, `replayed`) without the stored `.value`, so capture the computed next object inside the `update` transform callback when you need it for self-echo. Do not set `fresh` (compatibility-only, no guaranteed effect); use default reads (`objects.getAsync(key)` / `getManyAsync(keys)` in TS; `get_async(key, Default::default())` / `get_many_async(&keys, Default::default())` in Rust). Local Mocks have no read cache and do not demonstrate cross-Room visibility timing.

## Market recipe

Complete TypeScript and Rust market recipes (one object per listing + per-player wallet guards): see [Market Recipe](room-game-data-market.md#market-recipe).
