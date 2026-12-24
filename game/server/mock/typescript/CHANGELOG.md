# Changelog

## 0.23.5

- Fix: assign each Room its own monotonic `matchId` (`local-match` on the first fresh Room, `local-match-<N>` on subsequent Rooms and across persisted Mock restarts) across `RoomContext`, ticket `assignment.match_id`, and `local_room_joined.match_id` so sequential, concurrent, or restarted Matches do not collide on `${matchId}:${round}` settlement idempotency keys.

## 0.23.4

- Document how to script Logic replies, and that a Room calling Logic cannot use `doOrderV2` online yet. Mock behavior is unchanged.

## 0.23.3

- Fix: when two Rooms deliver orders at the same time, each Room's writes and rejected writes now affect only its own order. Before, a write from another Room could complete this Room's order, and a rejected write in another Room could keep this Room's valid delivery from completing.

## 0.23.2

- Reject `increment` on a non-integer value at enqueue with `schema-error`. A rejected grant leaves the order retryable.

## 0.23.0

- Track @cysj/room 0.29.0; Add doOrderV2 and GrantResult: the order completes only after the callback fulfills and returns GrantResult.Granted; otherwise it stays retryable. doOrder is unchanged.
- Fix: as online, `cloudReadCurrent` inside a `doOrderV2` `allowed` callback sees that callback's `fulfill` writes; they are still saved only when the order completes.
- Fix: as online, a `fulfill` write rejected inside a `doOrderV2` `allowed` callback (for example an empty roleId or key) keeps the order undelivered and retryable, even if other writes of that callback were accepted; the Mock warns `room_mock_order_v2_not_completed` with reason `fulfill_rejected`. When two Rooms deliver one order, the Room that finishes second is no longer reported as `granted_without_fulfill`, and a Room never reads another Room's callback writes.
- Add: a `doOrder` `allowed` callback without any `fulfill` write still completes the order, as online, but the Mock now warns `room_mock_order_completed_without_fulfill` (the player received nothing and the order cannot be delivered again).

## 0.22.0

- Track @cysj/room 0.28.2; Clarify that order verification starts in a synchronous authenticated message and match that rule in the local Mock.
- The local Room Mock now keeps rewards separate for each order. Duplicate callbacks grant a reward once, and a failed save no longer adds that reward to the next order.

## 0.21.1

- Align local game minute-period scheduling with online retry limits: retry failed or expired rounds with 1s/2s/4s/8s backoff up to 5 attempts, keep the failed round identity across retries, and enter `blocked` with a one-time `game_lifecycle_event_blocked` warning once all 5 attempts are exhausted.

## 0.21.0

- Add faction matchmaking with solo players while retaining bounded indexes, online-aligned tick timing, and `Uint8Array` handling.
- Reuse idempotency receipts across faction admission and reject Party Admission with `LOCAL_PLATFORM_API_NOT_SIMULATED`.
- Track `@cysj/room` 0.28.1.

## 0.20.1

- Track @cysj/room 0.28.1; align checkpoint and host byte buffer handling with standard `Uint8Array` behavior locally and online.

## 0.20.0

- Track @cysj/room 0.28.0; Internal maintenance; no API or behavior change

## 0.19.5 - 2026-12-01

- Fix: `onTick(deltaMs)` now matches online timing. `deltaMs` is the whole-millisecond step for `tickRate` and alternates at non-integer rates (60 Hz passes 16, 17, 17 instead of always 17), each Room's first tick is due one interval after it starts, the sum of `deltaMs` follows real time, missed ticks are made up with the normal step (at most five per Room per pass), and lag beyond about 1 second is skipped.

## 0.19.4 - 2026-12-02

- Security: update `ws` to 8.23.0.

## 0.19.3 - 2026-12-01

- Track @cysj/room 0.26.2.
- Add: bounded sorted indexes (`boundedIndex`) run locally with the online rules: at most the declared number of members, the other end is trimmed, a score equal to the last kept one does not replace it, `keep` and `period` are fixed until `clear`, `maxEntries` above the limit is refused, and `day` / `week` / `month` periods reset on the fixed UTC+8 calendar using the Mock's callback clock. The declaration is saved with the local data.
- Add: `capabilities()` lists `sorted_index_bounded_v1`.
- Add: bounded write results carry `evicted` and `cutoff` as online. A write that pushes members out prints a `game_data_index_members_evicted` warning (once per index per hour of the Mock clock) mirroring the online warn-level `gamedata.index_put` event, and a legacy `setScore` on a namespace with a bounded declaration prints a one-time `game_data_index_mixed_writes` warning. Warnings never change results.
- Add: a list write (`setScore`) whose new member does not beat the last kept score prints a `game_data_index_member_not_retained` warning (once per index per hour), mirroring the online warn-level event.
- Change: the legacy `sortedIndex().setScore` refuses a new member with `capacity_exceeded` / `index_members` once the index holds the platform member limit (10,000 by default; online, `capabilities().boundedIndex.maxEntriesLimit` applies).
- Change: like online, index writes refuse a member id above 2,048 bytes or a namespace above 128 bytes with `capacity_exceeded` / `effective_limit_exceeded`, and refuse to grow an index above its size limit (64 MiB; each member counts its id bytes plus 8) with `index_bytes`.

## 0.18.0 - 2026-11-27

- Add: attach `busy_kind` (`ticket` / `room`) and accurate `retry_after_millis` to `MATCH_ROLE_BUSY` and `ROOM_ROLE_BINDING_BUSY`, attach `error_code: "AUTH_REQUIRED"` and `auth_reason` to auth rejections, attach `connection_id` and `trace_id` to `auth` success and error payloads, and add a programmatic `faults` test seam for deterministic error-path verification.

## 0.17.6 - 2026-11-26

- Fix: Game Data calls in a second or later concurrently running Room always settle. Each Room now has its own completion queue (64 notifications, 16 per poll, rescan on overflow); Game Data stays shared between Rooms.
- Add: game-minute lifecycle events are dispatched locally from one schedule shared by all Rooms of the Mock process (UTC 1/2/5/10-minute rounds, one claimant per round, `latest` merge, `each` in order, failed or abandoned rounds offered again, completed rounds not repeated).
- Docs: the Room cost charges 128 per JSON value and per object key.

## 0.17.5 - 2026-11-25

- Fix: enforce per-Room `baseValueRevision` conflict checking on ordinary `cloudEnqueue` `set` and `delete` writes. Each Room's base revision comes from the snapshot loaded when a player joins, installed while the Room starts for its start roster and only after the join callback returns for players joining a running Room, as online (until then reads, `increment` and `cloudFlush` are `not-ready`, and overwriting an existing key conflicts; online the snapshot can arrive later than locally, even for the start roster); it is dropped after a settled leave and kept on a rejoin while writes are still queued; a write whose key another Room or `Room.playerData` changed since then fails with `version-conflict` without clobbering stored values until the Room re-reads via `cloudReadCurrent` or `cloudLoadSnapshot`, and a second queued write on the same key, including after a queued `increment`, keeps the first one's base; `cloudFlush` now populates `appliedValueRevision`, scopes barriers per Room, and snapshots include tombstone revisions.
- Fix: Game Data objects now follow the online limits: writes above the stored limit (`objectJsonMaxBytes`, 256 KiB) or the Room cost limit (1 MiB; serialized bytes + 2 per string byte + 128 per JSON value) fail with `capacity_exceeded` the way online does (above the Room cost limit a write is refused when it starts with no reason, an `update` whose result is above it fails as `callback_failed`, and above the stored limit the reason is `object_limit_exceeded`). Each key above half of either hard limit (128 KiB stored JSON or 524,288 Room cost) gets one `game_data_object_large` warning on stderr.

## 0.17.3 - 2026-11-17

- Integrate per-Room Scenario config tables with multi-cluster protocol aliases and current local matchmaking and payment behavior.

## 0.17.2

- Fix: Scenario `mock_config_tables` reach the Room again. Since the multi-Room change (0.16.0) the tables were parsed but not connected to any Room, so `this.config.read()` always returned `unavailable`. Each Room now reads them like online: its first read of a table is `pending`, then `ready`.

## 0.17.0

- An order paid on the Builda local mock payment panel (`Builda.iap.showPayPanel(saleId, ...)`, Builda SDK 0.26.5 or later) is allowed for the current player with `payId=saleId`, so the client payment → `doOrder` → `fulfill` loop runs locally with real product IDs. Scenario `mock_economy.orders` still take precedence; other undeclared order IDs keep `payId=orderId`.
- Fix: a successful `cloudEnqueue` is now saved without `cloudFlush`, as online. Before, queued writes were applied only when the Room polled a flush, so writes made just before an empty Room was reclaimed (default 1 second after the last player left), or in a Room that never flushed, were silently lost. Writes are applied right after the current callback and before shutdown; `cloudFlush` only confirms them. A rejected write is dropped alone instead of blocking every later write. `fulfill` writes still wait for the order to finish.
- Fix: `doOrder` no longer uses whichever player acted last in any Room of the process. A first-seen order belongs to the client of the running callback, and an order is delivered only while its owner is in that Room; outside client callbacks a first-seen order is attributed only in a one-player Room, otherwise it is rejected with a `room_mock_order_unattributed` warning.

## 0.16.0

- Run several Rooms at once (default 64, `--max-active-rooms`); each Room gets its own module state, Host, seats, tick and empty-Room reclaim.
- `--online-config builda.online.json` reads the project's matchKeys: Room-mode automatic placement, `lockRoom`/`releaseRoom` now stop and resume automatic matchmaking, private Rooms, waiting Tickets with heartbeat and cancel, and Pool/RankPool matchmaking: Rooms form from waiting Tickets with exact team sizes, RankPool score windows that widen with wait time and balanced teams, Bot fill after the configured delay, and allMembers Confirm with timeout requeue (local window at most 15 seconds).
- Pool/RankPool Rooms get the formation roster: team IDs are team indexes (`"0"`, `"1"`) like online; Scenario actors and bots only apply to Room-mode and private Rooms.
- Room errors use the online codes (`ROOM_FULL`, `ROOM_NOT_FOUND`, `ROOM_NOT_JOINABLE`, `ROOM_ROLE_BINDING_BUSY`, `MATCH_TICKET_STALE`, ...); one local identity holds one Seat at a time but may queue while still in a Room, and every Admission gets its own Ticket ID.
- Without `--online-config` existing single-Room projects keep their behavior, except that a locked Room no longer receives automatic placements.
- A Room closed by its own code, by a runtime failure or by empty-Room reclaim ends only that Room. A Pool/RankPool Room closed before every player arrived answers the waiting joins at once and ends its Tickets as `failed` / `room_lost`.
- As online, a Ticket turns `confirmed` only after the join was answered, so its `confirmed` push reaches a client that already holds the Room handle. After leaving a Room, joining it again with the old Ticket or handle fails with `ROOM_PRESENCE_STALE`; a new Admission is needed.

## 0.15.0

- Track @cysj/room 0.25.0; Add server-driven room creation and automatic member transfer with trusted origin metadata.

## 0.14.3

- Track @cysj/room 0.24.3; Doc comments and README for Player Data, Game Data and Cloud State are now in English; no API change.

## 0.14.2

- Track @cysj/room 0.24.2; A config table is asked from the Host at most once per tick; repeated reads in a tick reuse the answer.

## 0.14.1

- Track @cysj/room 0.24.1; Repeated reads of an unchanged config table cost no copy.

## 0.14.0

- Track @cysj/room 0.24.0; Add read-only dynamic config tables through the new builda:game-config@1.0.0 Host import; new Rooms need a Worker that provides it.

## 0.13.1

- Track @cysj/room 0.23.4; Explain traffic allowance errors and retire the fresh read recommendation.

## 0.13.0

- Track @cysj/room 0.23.3; Preserve published persistence and error guidance while integrating local resource diagnostics.

## 0.12.1

- Track @cysj/room 0.23.2; Save completed local Game Data, player data, and mock orders between restarts; roll back changes when saving fails.

## 0.11.1

- Track @cysj/room 0.23.1; Clarify Game Data error reporting and safe recovery guidance.

## 0.11.0

- Track @cysj/room 0.23.0; Explain Game Data limit errors and report persistent limits separately from timeouts.

## 0.10.3

- Track @cysj/room 0.22.3; Document game-wide Game Data objects, sorted indexes, and counters.

## 0.10.2

- Track @cysj/room 0.22.2; Clarify Room guidance and streamline local testing delivery.

## 0.10.1

- Track @cysj/room 0.22.1; Add asynchronous target Player Data and scheduling support; refine Room guidance.

## 0.7.0 - 2026-10-27

- Add nonfatal resource warnings and persistent AI-readable health diagnostics; use exact byte/count limits and 25% time-window headroom.

## 0.6.18

- Ship resource limits 1.1.0 with a 2,000,000,000 fuel hard limit per online lifecycle callback. Include the online bandwidth limits of 20 KB/s upstream and 80 KB/s downstream averaged over 5 seconds, with twice those amounts allowed in 1-second bursts. The local source Mock does not enforce WASM fuel or online bandwidth quotas.

## 0.6.17

- Track @cysj/room 0.14.11; code comments, the README and the changelog are now in English; no API or behavior changes.

## 0.6.16

- Track @cysj/room 0.14.10; Cloud State writes use the bit-pattern host channel so negative int64, float64 and increment deltas no longer trap the Room

## 0.6.15

- Track @cysj/room 0.14.9; docs: package README title changed to Player Data

## 0.6.14

- Track @cysj/room 0.14.8; docs: developer docs consistently say player data, keeping function names such as cloudEnqueue

## 0.6.13

- Track @cysj/room 0.14.7; docs: enqueue means queued, flush waits until applied takes effect

## 0.6.12

- Track @cysj/room 0.14.6; docs: flush waits for Host APPLIED, which does not mean the storage write-back has completed

## 0.6.11

- Track @cysj/room 0.14.5; docs: enqueue hands data to the Host for background saving, and flush is only used to confirm APPLIED

## 0.6.10

- Track @cysj/room 0.14.4; align the Room payment public surface with the local Mock Cloud/fake payment simulation

## Unreleased

- Add in-process Cloud State and fake order delivery Host bindings for local closed-loop checks (`doOrder` / `fulfill` / `cloudFlush`).
- Drive order and cloud callbacks on tick and after room messages.
- Document Scenario `mock_economy.orders`; keep platform `builda.` keys rejected.

## 0.6.9

- Track @cysj/room 0.14.3; fix jco ComponentError enum payload mapping to schema-error

## 0.6.8

- Track @cysj/room 0.14.2; unify CloudStateError as kebab-case, classify ABI exceptions as guest-abi; doOrder compatibly extends outcome

## 0.6.7

- Track @cysj/room 0.14.1; fix CloudValueV1 to use WIT kebab-case tags so online jco no longer rejects int64Value

## 0.6.6

- Track @cysj/room 0.14.0; add the TypeScript Room cloud variable public API

## 0.6.5

- Track @cysj/room 0.13.0; sync the two doOrder interfaces and the minimal trusted order fields.

## 0.6.4

- Track @cysj/room 0.12.0; add secure doOrder order delivery and trusted product context

## 0.6.3

- Track @cysj/room 0.11.1; complete the Host capability for targeted sends to users and the compatibility gate

## 0.6.2

- Track @cysj/room 0.11.0; add an API for sending binary messages targeted by User ID.

## 0.6.1

- Track @cysj/room 0.10.0; add a trusted unixTimeMillis API that never goes backwards across callbacks and recovery

## 0.6.0

- Start the first Room lazily on local Admission and automatically reap it after Ticket, reconnect, and empty-room grace periods expire.
- Keep one concurrent Room while allowing up to 1000 sequential Room generations by default.

## 0.5.0

- Upgrade `ws` to 8.21.0 to resolve published high-severity advisories.
- Add bounded `--rooms N` sequential Room runs so repeated local scenarios do not require restarting the Mock process.

## 0.4.4

- Track @cysj/room 0.9.1; the local Mock aligns any author-initiated close to the ROOM_CLOSED normal terminal state

## 0.4.3

- Track @cysj/room 0.9.0; add public encodeJson/decodeJson APIs that reuse a module-level UTF-8 encoder/decoder.

## 0.4.2

- Pin `@cysj/room` 0.8.1 in the package, keeping the Mock consistent with the delivered Room SDK version.

## 0.4.1

- Local `log` now matches online at 2 KiB per entry, 20 entries per Room per second, and 16 KiB of body text, avoiding passing locally but being truncated online.

## 0.4.0

- The local Room WebSocket tunnel now carries complete `CYR1` frames via `frame_base64`.
- Room handlers, broadcasts, and targeted sends keep opaque bytes end to end and no longer parse gameplay payloads.

## 0.3.0

- The user Room's `log` is only output by the local Mock, uniformly limited to 4 KiB per entry, 20 entries per Room per second, and 64 KiB.
- Local logs normalize levels and use stable `operation/error_code/room_id/room_log_message` fields.

## 0.2.0

- Complete the local authentication, Ticket Assignment, and confirmation flow shared by the three client SDKs.
- Decode the client binary JSON envelope so the public send entry points of H5, Godot, and Unity can all drive Room messages directly.

## 0.1.0

- First open-source TypeScript Room Mock, executing user Room source directly.
- Provides a single Room, synthetic identities, Scenario, state, messages, tick, and loopback WebSocket integration testing.
