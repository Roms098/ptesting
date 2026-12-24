# Builda Online TypeScript Room Mock

This is an open-source, single-process local Mock that runs a local Room directory. It loads the user's TypeScript Room source directly and provides synthetic players, lifecycle, state, message forwarding, several concurrent Rooms and private Rooms, so multiple local clients can be tested against each other.

It does not run Builda Online's production services, and does not simulate the online matchmaking algorithm, Party, invites, real authentication, WebRTC/TURN, distributed recovery, capacity, or security isolation. Those capabilities must be verified online.
It executes Room source with the permissions of the current operating-system user, so only run your own or reviewed code; the local Mock is not a sandbox for untrusted code.

## Player data and payment fulfillment

This Mock provides local player data and fake order fulfillment, so `cloudEnqueue` / `cloudFlush` / `doOrderV2` / `doOrder` / `fulfill` can be tested locally.
This is not production storage, real ext-pay, slot-reservation keys, or security isolation; final online verification must still be done in the App / the official Host.

- Regular writes: as online, a successful `cloudEnqueue` is saved without `cloudFlush`, even if the Room closes right after (for example writes made in `onLeave` / `onDispose` before an empty Room is reclaimed). The Mock applies queued writes right after the current callback, so `cloudRead*` in the same callback does not see them yet. Call `cloudFlush` and wait for `applied` only when you need to confirm the batch; a write the Host rejects (for example `increment` on a non-int64 value) is dropped alone and the flush that covers it reports `failed` with `schema-error`.
- Revision conflict checks (`baseValueRevision`): each Room tracks its own `valueRevision` per `(roleId, key)`, loaded from a snapshot: for players in the Room's start roster it is installed while the Room starts (online this is usual but not guaranteed), and for players who join a running Room only after the join callback returns, as online (inside `onJoin`, reads and `increment` are `not-ready` and `set`/`delete` have no base, so overwriting an existing key there conflicts), and updated by `cloudReadCurrent`, `cloudReadManyCurrent`, `cloudLoadSnapshot` and that Room's own `applied` writes; deleted keys keep their tombstone revision. Locally a later joiner's snapshot is installed right after `onJoin` returns; online it can arrive later, so do not rely on timing: overwrite existing keys only after `cloudLoadSnapshot` completes for that player or once `cloudReadCurrent` no longer returns `not-ready`. `cloudFlush` is `not-ready` while any member of the Room has no ready snapshot. After a leave whose writes have settled the Room drops these revisions and a rejoin reloads them; a rejoin while that Room still has queued writes keeps the old ones. Every `set` or `delete` captures the base revision at enqueue time (later snapshots never rebase already-queued writes; a second queued write on the same key, including after a queued `increment`, keeps the first one's base and merges with it) and fails with `version-conflict`—leaving the stored value untouched—if another Room or `Room.playerData` modified the key first, until this Room re-reads and re-decides. `increment` stays an atomic int64 delta add without a revision check. Multi-`roleId` flushes are still independent per player, and cross-instance recovery or production membership/isolation checks still require online verification.
- Payment: `doOrder` yields an `OrderDeliveryResult` on a later tick; inside the `allowed` callback use only `fulfill(writes)`, and do not call `cloudEnqueue` / `cloudFlush` again.
- Calling `doOrder` again with the same `orderId` yields `already_delivered` (Host poll reports `completed`) and never grants items twice.
- As online, a `doOrder` `allowed` callback that makes no `fulfill` write still completes the order with nothing granted; the Mock warns `room_mock_order_completed_without_fulfill` so a forgotten `fulfill` is caught locally.
- `doOrderV2` completes the order only when the `allowed` callback made a `fulfill` write and returned `GrantResult.Granted`. Otherwise the callback's `fulfill` writes are discarded, the order stays deliverable and the Mock prints `room_mock_order_v2_not_completed` with `reason` `not_granted` or `granted_without_fulfill`; a callback that throws or returns an invalid value (for example `"Granted"`) also logs `doOrderV2 callback threw` / `invalid_grant_result`. Inside the callback, `cloudReadCurrent` already sees that callback's `fulfill` writes. Two calls for one order in the same message grant once; the second gets `already_delivered`.
- An order paid on the Builda local mock payment panel (`Builda.iap.showPayPanel(saleId, { grantBy: "room" })`, requires Builda SDK 0.26.5 or later) is allowed for the current player with `payId=saleId`, so the full loop of client payment → `doOrder` → `fulfill` runs locally with your real product IDs. Keep treating `orderId` as opaque in game code.
- A Scenario can declare `mock_economy.orders`: `[{ "orderId", "userId", "payId" }]`. Any other undeclared `orderId` of the current player defaults to `payId=orderId`.
- Call `doOrder` directly in the authenticated player's synchronous `onMessage` handler, as online. Calls in lifecycle
  callbacks, on tick, or after an await throw `no-authenticated-player`, even in a one-player Room. Only the message sender
  may verify their order. An order completed in another Room of the same Mock process returns `already_delivered` for its owner.
- Guests still must not write keys with the `builda.` prefix.

`/config` carries `simulates_cloud_state=true` and `simulates_ext_pay=true`, indicating local simulation, not proof of online capability.

```bash
builda-room-mock \
  --room src/room.ts \
  --source-root . \
  --sdk node_modules/@cysj/room \
  --scenario builda.room.local.json
```

After startup the Mock stays idle, and the first local Admission creates a Room. When the last human Seat of a Room ends (active leave, the 15-second reconnect grace of an abnormal disconnect, or an unused 15-second reservation), the Mock destroys that Room after a 1-second empty-Room grace; Bots do not keep a Room alive, and other Rooms keep running. A user Room calling `disconnect` remains the normal way to end a match earlier.

A single process creates up to 1000 Rooms in total. Use `--rooms N` to lower the limit; `N` must be `1..1000`, and the process must be explicitly restarted after the limit is reached.

## Calling Builda Logic

A Room can call Builda Logic with `logicOf(this).call(...)`. The Mock runs no Logic code: the Scenario's `logic` section scripts one reply per command.

```json
"logic": {
  "delay_ticks": 1,
  "commands": {
    "grantMatchReward": { "result": { "coins": 150 } },
    "recordResult": { "error": "rejected", "author_code": "season_closed" }
  }
}
```

- A command that is not scripted returns `unknown_command`. `"unavailable": true` makes every call return `unavailable`, as when Logic cannot be reached. For a game without published Logic, script `"error": "logic_not_published"`.
- The Mock applies the same request checks as online: seated player targets, key format, size and deadline limits, 16 calls in flight, and replay by idempotency key.
- Online, a Room that calls Logic cannot use `doOrderV2` yet: the deploy fails. The Mock does not check this. Use `doOrder` in that Room, or deliver the purchase in Logic; never both for one product.

## Rooms, matchKeys and Admission

The Mock keeps a local Room directory. Several Rooms can run at the same time (default 64, `--max-active-rooms <n>` from 1 to 256); each Room evaluates its own copy of the Room module, so module-level variables, Host, state, Seats, tick and empty-Room reclaim are per Room, like separate online instances. One local identity holds at most one Seat at a time, but it may queue while still in a Room: Room-mode Tickets are placed only after the old Room is left, Pool/RankPool Tickets can reach RoomReady meanwhile, and entering the new Room before leaving the old one fails with `ROOM_ROLE_BINDING_BUSY`. Every Admission gets its own Ticket ID.

Game Data is shared by every Room of the Mock process, as game-level data is online: objects, counters and sorted indexes written in one Room are visible to the others. Each Room still settles only its own calls: completions are delivered to the Room that started the operation, with the 64-notification queue, 16 events per poll and rescan kept per Room, so concurrent Rooms never take each other's results. When a Room ends, its unfinished Game Data operations end with it; written data stays.

Pass the project config to get per-matchKey behavior:

```bash
builda-room-mock --room src/room.ts --sdk node_modules/@cysj/room \
  --scenario builda.room.local.json --online-config builda.online.json
```

With `--online-config`, every request must name a declared `matchKey`, and the request type must match its `mode`:

- Room mode: automatic matchmaking fills the fullest released public Room of the same `matchKey`, then creates one when `createPublicRoom` allows it; otherwise the Ticket stays `waiting` (heartbeat and cancel work, 120-second local deadline) and is placed when a Room releases or frees a Seat. `lockRoom()`/`releaseRoom()` stop or resume automatic matchmaking into the Room.
- Private Rooms: create-and-enter works when `privateRoomsEnabled` is true; other players enter with the shared Room ID, and private Rooms never receive automatic matchmaking.
- Pool/RankPool: waiting Tickets of the same `matchKey` form a Room once `teamCount × teamSize` players are available, oldest first. RankPool takes `rank_score` (default 0), only groups scores within the current `expansionStages` window (it widens with the oldest wait) and balances team averages. With `botPolicy.enabled`, Bots fill the Room after `defaultFillAfterSeconds` within `minimumHumanPlayers` and `maximumBotRatio`. The roster comes from this formation: team IDs are team indexes (`"0"`, `"1"`, ...) like online, and Bots are roster seats without a user. Scenario actors and bots only apply to Room-mode and private Rooms.
- Confirm (allMembers): a player who enters a formed Room is `connected_pending` and receives `match_connection_pending`; the Room sees no `onJoin` and the join does not complete until every human has arrived, then all of them join at once. If the deadline passes first, absent players' Tickets end as `confirm_timeout`, arrived players go back to `waiting` with their original queue age (a new round), and the Room is discarded. The local deadline is `min(confirmTimeoutSeconds, 15 s)` because client SDKs wait at most 20 seconds for a local join.
- Waiting Tickets end as `timeout` after the matchmaking deadline (30 minutes by default). This local Mock does not simulate Party Tickets (`party_id`, `member_rank_scores`, or faction Party maps) and returns `LOCAL_PLATFORM_API_NOT_SIMULATED`; online Party admission is a separate supported capability.
- Errors use the online codes, for example `ROOM_FULL`, `ROOM_NOT_FOUND`, `ROOM_ROLE_BINDING_BUSY`, `ROOM_ADMISSION_MODE_FORBIDDEN`, `MATCH_ACTIVITY_NOT_FOUND`, `MATCH_TICKET_STALE`.

Without `--online-config`, any `matchKey` maps to one Room-mode policy built from the Scenario (`max_players`), so existing single-Room tests keep working. Room IDs are opaque: the first Room keeps the Scenario `room_id`, concurrent Rooms get a suffixed ID. Scenario Bots count toward every Room's capacity.

`GET /health` lists `rooms` with each Room's ID, matchKey, access kind, admission state and occupancy; `/config` lists the loaded `match_keys`.

By default it only listens on `127.0.0.1:7350`. Clients use `local:<player-id>` as the local synthetic identity.
`--source-root` is the source root the Room entry is allowed to import from, defaulting to the entry file's directory; if the entry needs to import sibling directories,
set it to the Room source root of the user's choice; the source directory does not need to be named `server/`.

The user Room's `log` writes structured debug events to local stdout, limited the same way as online to 2 KiB per entry, 20 entries per Room per second, and
16 KiB of body text, with any excess silently dropped. Online, the same SDK entry writes to separate bounded diagnostic storage rather than platform structured logs; authors can use
the Builda Online Diagnostics Skill to query logs by Room ID, retained for up to 7 days.

When the user Room calls `disconnect(reason)`, the Mock, like online, sends
`reason=game_completed`, `error_code=ROOM_CLOSED`, and `message=Room closed normally`; this is a normal terminal state and does not additionally trigger
the client's global error event.

## Game minute periodic events

Handlers registered in `configureGameLifecycle` are dispatched locally. Rounds are UTC boundaries of the period (1, 2, 5 or 10 minutes); the first round of a `(period, key)` is the first boundary after the Mock first sees it registered. The round ledger belongs to the local game, not to a Room: it is shared by every Room of the Mock process, and each due round is handed to exactly one active Room that registered it. `refresh` + `latest` merges a backlog into the latest round; `settlement` + `each` keeps rounds in order, one round of an identity in flight at a time. `eventId` and `scheduledAtMillis` (the original round time) stay the same when a round is retried. A failed or lease-expired (60 seconds) handler retries the same round with exponential backoff of `1 s, 2 s, 4 s, 8 s` up to 5 attempts; a dispatch that is released before lease expiry is offered again without consuming an attempt, and a dispatch belonging to a Room that ended is offered again immediately while counting toward the 5-attempt cap; once 5 attempts are exhausted, the schedule enters `blocked`, emits a one-time `game_lifecycle_event_blocked` warning on stderr, and stops dispatching further rounds until the Mock restarts. A completed round is never dispatched again. Registration and claim caps match online (32 registrations per Room, 16 claims per tick). The ledger is kept in memory only and starts over when the Mock restarts; it does not simulate online scheduling latency or catch-up rates. Rounds keep accruing while no Room is open, so a `settlement` + `each` handler registered after the Mock has run for a long time catches up one round per pass; restart the Mock for a clean ledger. Existing local tests that register handlers now see them run at the next UTC boundary: keep handlers idempotent and assert on business state, not on whether a timer fired.

To see an event quickly, register a `minute-1` handler and keep a Room open: it fires at the next UTC minute boundary, so within 60 seconds. Keep business logic in a function your handler calls, so it can also be tested directly.

## Tick timing

Each Room runs `onTick(deltaMs)` on the same schedule as online: `deltaMs` is the whole-millisecond step for the configured `tickRate` and alternates
at non-integer rates (60 Hz passes 16, 17, 17, ... and adds up to exactly 1000 per second), the first tick is due one interval after the Room starts,
and the sum of `deltaMs` follows real time. When the Mock falls behind, missed ticks are made up with the normal step, at most five per Room per pass,
so `onTick` can run up to roughly twice the nominal number of times within one second; lag beyond about 1 second is skipped. The Mock does not
simulate CPU throttling, so it never skips ticks for a slow callback; online, a Room whose own callbacks exceed their CPU budget skips ticks instead
of catching up. Online, time while a Room is paused, migrated or recovered is not made up either. Catch-up ticks count against the per-second output
limits, so keep per-tick output well under them. The builda-online Skill's Room development guide (Tick Timing) is the full reference.

## Local resource warnings

Resource observations are enabled by default in `warn` mode. Host command counts, callback output bytes, complete frame size, and serialized checkpoint bytes use the public limits. Host output per second and 1s/5s user/room traffic windows have 25% local headroom. Broadcast traffic counts actual recipients. Exceeding these thresholds records a warning; it does not close the Room, discard gameplay commands, or drop gameplay traffic.

Read `GET /health` after every test: `resource_diagnostics.has_warnings` and `warnings` contain each resource, observation count, peak, online limit, and local warning threshold. JSON warnings also appear on stderr with operation `room_mock_resource_warning`, at most once per resource/window per second. Reports persist across Room generations; after fixing an issue, restart and rerun for a fresh report. AI acceptance must inspect this report instead of waiting for a popup or crash. `/config` exposes `resource_policy: "warn"` and `timed_quota_headroom: 1.25`.

Active Rooms run a checkpoint measurement every five seconds. This does not persist or restore state; attempted gameplay Host commands from that probe are ignored and warned. CPU/fuel and WASM memory are not simulated. Existing log truncation/rate limiting, malformed-protocol rejection, and the separate 16 MiB local transport safety ceiling remain. Arbitrary user-code exceptions, infinite loops, or OS memory exhaustion are outside this warning policy. Passing locally is not proof of online capacity.

## Target Player Data

The local Mock supports the new same-game target Player Data API, typed CloudValue reads,
tombstone revisions, conditional Set/Delete/Keep and synchronous close admission.
It does not validate real accounts, permissions, production capacity, durable unknown-write
recovery or live sharing between Mock processes. Unknown writes require the online runtime for acceptance.

## Saved local data

The CLI saves completed Game Data writes, player data, completed mock orders, and the monotonic `matchId` sequence (`"local-match"` on the first Room, then `"local-match-2"`, `"local-match-3"`, ... across subsequent Rooms and restarts) to `.builda-online/mock-data/typescript.bin` under the current working directory. Restart from the same directory to continue without colliding on `${matchId}:${round}` settlement keys. Data is tied to the Scenario game ID; use `--data-file <file>` to choose a separate file for another game. Stop the Mock before deleting the file to start over. Keep it out of version control and use one Mock process per file.

Connections, Room state, pending writes and recovery handles are not restored. The Rust Mock uses a separate local data directory. This convenience does not simulate production durability or prove recovery after interruption.

The programmatic `startMockServer` entry only saves data when its `dataFile` option is supplied.

## Sorted index limits

Sorted indexes follow the same per-index member limit as the platform default (10,000 in the Mock; online, the value reported by `capabilities().boundedIndex.maxEntriesLimit` applies). The legacy `sortedIndex().setScore` write refuses a new member once the index is full with `capacity_exceeded` / `index_members`; it never trims. Bounded indexes (`boundedIndex`) behave as online: at most `maxEntries` members, the other end is trimmed, a score equal to the last kept one does not replace it, `keep` and `period` are fixed until `clear`, and `day` / `week` / `month` periods reset on the fixed UTC+8 calendar using the Mock's callback clock. The declaration is saved with the local data. Write results carry `evicted` and `cutoff` as online. A write that pushes members out prints a `game_data_index_members_evicted` warning and a list write whose new member does not get in prints `game_data_index_member_not_retained` (each once per index per hour of the Mock clock), and a legacy `setScore` on a namespace with a bounded declaration prints a one-time `game_data_index_mixed_writes` warning; warnings never change results. Index writes also follow the platform's other index limits: a member id above 2,048 bytes or a namespace above 128 bytes is refused with `capacity_exceeded` / `effective_limit_exceeded`, and a write that would grow an index above 64 MiB (each member counts its id bytes plus 8) with `index_bytes`.

## Game Data object limits

Game Data objects follow the online limits: the stored limit `objectJsonMaxBytes` (256 KiB of serialized JSON, also returned by `capabilities()`) and the Room cost limit of 1 MiB (serialized bytes + 2 per byte inside strings + 128 per JSON value and per object key, that is for every string token, object and array, and each number, boolean or null). As online, a write above the cost limit is refused when it starts with `capacity_exceeded` and no reason, an `update` whose result is above it fails as `callback_failed`, and a write above the stored limit fails with `capacity_exceeded` / `object_limit_exceeded`. Each key above half of either hard limit (128 KiB stored JSON or 524,288 Room cost) prints one `game_data_object_large` warning; split such objects into one object per entity as described in the builda-online Skill's Game Data guide. The recommended design target stays well below that: under 32 KiB per object.

### Named faction matching

`schemaVersion: 4` configurations may declare named `factions: [{id, size}]` for public Pool/RankPool.
Each player joins individually with one `faction_id`; Tickets retain the selected faction, exact per-faction capacity
and named roster Team IDs through Confirm and requeue. Rank windows never move a player to another faction; enabled
Bots fill only the remaining faction seats. As online, the same idempotency key with a different faction returns
`MATCH_IDEMPOTENCY_CONFLICT`, and a new key while a Ticket is active returns `MATCH_ROLE_BUSY`.
This local Mock does not simulate Party admission, including Party faction maps, and returns `LOCAL_PLATFORM_API_NOT_SIMULATED`. Online Party faction admission is supported when the `matchKey` declares its Party keys and faction policy; use online validation for that behavior.
Room-mode, private-Room and Room-transfer faction targets are unsupported. See the bundled matchmaking guide for the complete configuration.
