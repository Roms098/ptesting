---
name: builda-online-diagnostics
description: "Query and analyze Builda Online online Room alerts, user logs, log drop statistics, and runtime notices through unified Builda CLI diagnostics, and guide adding bounded logs to TypeScript or Rust Rooms. Use when the user asks to check server logs or alerts, investigate a Room exiting silently, locate online multiplayer server issues, explain dropped_events/dropped_bytes, design log fields, or assess log performance overhead; ordinary multiplayer gameplay development still uses the builda-online Skill."
---

# Builda Online Log & Alert Diagnostics

Always reply to the user in the language they use. This guidance is written in English; that does not change the language you talk to the user in.

Use the author's existing Builda login and the current project's game binding to query online Room alerts and logs through the unified Builda CLI (`builda diagnostics game-events logs ...`), optionally filtered to a known Room with `--room-id`. Do not create another login state, do not read or show credentials, and do not try to access other games.

## Delivery version gate

The project's Online version lock is `.builda-online/release-version` (committed to Git; legacy Builda SDK `< 0.40.0` projects fall back to `.builda-agent/sdk-version`). Classify scope before repairs: log/alert queries and read-only diagnosis do not install, upgrade, bind games, or modify project dependencies. Read the installation record and both Skills' versions, then run the available `builda-online check`. Report missing installation or `ONLINE_RELEASE_DRIFT` without repairing it; finish independent analysis but do not run dependent online queries with an invalid install. For authorized code changes, follow the main multiplayer Skill's version gate and read-only update discovery; only a user-authorized `builda online upgrade` (or `builda sdk upgrade` on legacy `< 0.40.0` projects) advances the lock. This Skill does not maintain a separate update policy.

Addresses such as `apiBaseUrl` and `buildaAgentApiBaseUrl` in the install record are online config that must not be guessed or replaced. An unreachable manifest alone does not invalidate a locked install that passes local `check`. If the install record is missing, install/upgrade is incomplete, or drift remains, stop dependent diagnostics and report the blocker. Online queries still require valid authorization and a reachable service.

## Identify the evidence source first

Room logs and alerts are not a master log of the whole multiplayer chain. First determine the failure stage per the multiplayer development Skill's lifecycle, then choose evidence; failures that never entered a Room cannot be located by querying Room logs repeatedly:

| Last confirmed stage | Primary evidence | What Room logs / alerts can prove |
| --- | --- | --- |
| Gateway not yet connected / auth rejected | Client diagnostic bundle (`exportDiagnostics` / `export_diagnostics` / `ExportDiagnostics`), `error_code`, `auth_reason`, `trace_id`, `sdkVersion` | Not applicable; there is no Room ID yet |
| Admission/Ticket waiting | Client diagnostic bundle, latest `ticket_id/ticket_version/status`, `error_code`, `busy_kind`, `retry_after_millis`, `trace_id` | Not applicable; Ticket logs are not Room user logs |
| Assignment received, first connection got no `room_joined` | Client diagnostic bundle (`room_id`, `serverConnectionId`, `lastTraceId`, `lastRoomFailure`), actual SDK error (examples: `ROOM_WEBSOCKET_CONNECT_FAILED` / `ROOM_WEBSOCKET_CONNECT_TIMEOUT` / `ROOM_JOIN_TIMEOUT`) | Separate opening Room WSS from waiting for `room_joined`. Room logs only show work that reached the Room runtime |
| Room handle obtained | Client diagnostic bundle, Room ID, Builda `room.alert` / `room.log` (`--room-id`) | Can reconstruct the business stage after `onJoin`, resource/runtime alerts, and user code logs |
| `roomClosed` / `match_closed` received | Close reason, `error_code` (for example `ROOM_RECONNECT_TIMEOUT`), `lastErrorCode` / `lastRoomFailure`, `room.alert` & `room.log` | Judge together with the last business stage, trusted alerts, and exit category; the last log line is not automatically the root cause |

First save and report `stage + error_code + sub-reason (auth_reason / busy_kind / lastErrorCode) + trace_id + room_id (if any)`. When available, ask the user for the SDK's redacted diagnostic export (`exportDiagnosticsJson()` / `export_diagnostics_json()` / `ExportDiagnosticsJson()`), which includes `sdkVersion`, `clientSessionId`, `serverConnectionId`, `authTraceId`, `lastTraceId`, `lastRoomFailure`, and up to 64 sanitized client events. Tokens, credentials, URLs with query tokens, SDP/ICE candidates, and the full Assignment are not diagnostic material; never write them to client logs, Room logs, or the final report.

## Important game alerts

All online Room alerts are queried through unified Builda CLI diagnostics (`--category developer --event-name room.alert`, both game-wide and single-Room via `--room-id`; `--room-id` requires Builda CLI `>= 0.4.230`). The legacy `builda-online alerts` and `builda-online logs` subcommands are retired (the legacy Online endpoints return `410 GONE` / `ROOM_ALERTS_MOVED` and `ROOM_LOGS_MOVED`).

Use UTC RFC3339 timestamps inside the last 7 days (`<=7d` for grouped/measured queries, `<=24h` for individual paginated detail queries; keep filters/limit/window unchanged and pass `nextCursor` via `--cursor` within 15m):

```bash
# 1) Full 24h-7d occurrence totals by alert code (add --room-id <room-id> to focus on one Room)
builda diagnostics game-events logs --category developer --event-name room.alert --group-by attributes.code --measure occurrences --function sum --from <UTC> --to <UTC> --json

# 2) Full 24h-7d peak observed value by alert code (add --room-id <room-id> to focus on one Room)
builda diagnostics game-events logs --category developer --event-name room.alert --group-by attributes.code --measure observed --function max --from <UTC> --to <UTC> --json

# 3) Paginated <=24h detail records (game-wide or single Room; pass --cursor <nextCursor> for next page)
builda diagnostics game-events logs --category developer --event-name room.alert --room-id <room-id> --from <UTC> --to <UTC> --limit 200 --json
```

*(On Windows, run `.\.builda-agent\builda.cmd diagnostics ...`.)*

Alerts are trusted service observations, saved separately from user-written logs. A user `log("warn", ...)` or `log("error", ...)` does not create an alert. Normal game completion and empty-Room cleanup do not create alerts.

| Alert code | Meaning / action |
| --- | --- |
| `ROOM_FUEL_WARNING`, `ROOM_EXECUTION_WARNING`, `ROOM_CPU_WARNING` | A measured callback or Room resource crossed a warning threshold; `action=observed`, execution continues |
| `ROOM_CPU_THROTTLED` | Per-second Room CPU exceeded its hard limit (`severity=warning`, `action=compute_throttled`); ticks pause and gameplay messages are dropped until budget recovers |
| `ROOM_MEMORY_WARNING` | WASM memory high-water mark crossed 70% (`severity=warning`, `action=observed`); treat 80%+ (`observed`/`limit`) as critical. Memory never shrinks; cut peak allocations before `ROOM_MEMORY_LIMIT` |
| `ROOM_MEMORY_ALLOCATION_FAILED` | The platform could not allocate memory although the Room was within its limit (`severity=error`, `action=room_unavailable`, not a game quota breach). Do not tell authors to optimize game memory; if repeated, report `room_id` and time |
| `ROOM_SLOW_TICK_WARNING` | `on_tick` repeatedly exceeded its budget in a 30s window (`action=observed`); optimize `on_tick` or lower tick rate |
| `ROOM_BANDWIDTH_WARNING` | Accepted upstream/downstream traffic crossed the 5-second warning threshold |
| `ROOM_BANDWIDTH_LIMITED` | A gameplay frame was dropped; `action=message_dropped`, connection remains available |
| `ROOM_STATE_INVALID` | One state write was rejected for invalid Unicode, JSON depth, or size (`severity=warning`, `action=state_rejected`); Room continues running |
| `ROOM_LOG_TRUNCATED` | A Room log entry exceeded 2048 UTF-8 bytes and was truncated (`severity=warning`, `action=log_truncated`, `metric=none`, `limit=0`; do not compute `observed/limit`; check `room.log_loss` for totals) |
| `ROOM_LOG_DROPPED` | Room logs were dropped due to 20/s, 16 KiB/s, buffer, or upload-queue limits (`severity=warning`, `action=log_dropped`, `metric=none`, `limit=0`; do not compute `observed/limit`; check `room.log_loss` for totals) |
| `ROOM_CHECKPOINT_SIZE_WARNING`, `ROOM_CHECKPOINT_REJECTED`, `ROOM_CHECKPOINT_LIMIT` | Room checkpoint size approached or exceeded the platform limit; inspect the four optional `checkpoint_*_bytes` breakdown fields to pinpoint whether `onCheckpoint` data, Room `state`, pending cloud writes, or platform overhead is dominant, and keep snapshots to authoritative state only |
| `ROOM_FUEL_EXHAUSTED`, `ROOM_MEMORY_LIMIT`, `ROOM_EXECUTION_TIMEOUT`, `ROOM_TABLE_LIMIT` | A trusted resource failure stopped the Room or prevented it from starting |
| `ROOM_RUNTIME_ERROR` | Room execution failed; do not infer a resource limit from user error text |
| `ROOM_UNAVAILABLE` | The Room became unavailable due to a platform interruption (`action=room_unavailable`); distinguish from a game-code crash |
| `ROOM_RESTORE_FAILED` | One Room restore attempt failed; this does not prove recovery has permanently failed |
| `ROOM_RECOVERY_FAILED` | The Room could not be recovered; distinguish this availability incident from a game-code crash |
| `ORDER_DELIVERY_MANUAL_REVIEW` | A claimed paid order ended without confirmed completion and is held for reconciliation (`severity=error`, `action=order_held`). It does not prove the item is missing; do not grant blindly—reconciliation can still deliver for up to 24 hours. Route authors to `builda orders stuck` instead of inventing a separate compensation flow, and keep `role_id`, `order_id`, and `pay_id` out of Room logs and reports |

Each `room.alert` record has top-level `room_id`, `occurred_at_ms`, `level`, and `message`, plus `attributes` containing `code`, `severity`, `action`, `artifact_id`, `generation`, `metric`, `scope`, `observed`, `limit`, `window_millis`, and `occurrences`, along with optional `direction`, `runtime_phase` (`on_tick`, `on_message`, `on_join`, etc.), and sanitized peak-paired `message_type` (`on_message`). Memory alerts (`ROOM_MEMORY_WARNING`, `ROOM_MEMORY_LIMIT`, `ROOM_MEMORY_ALLOCATION_FAILED`) may also include `memory_current_bytes` and `memory_desired_bytes` to show current linear memory vs the denied growth request. Checkpoint size alerts (`ROOM_CHECKPOINT_SIZE_WARNING`, `ROOM_CHECKPOINT_REJECTED`, `ROOM_CHECKPOINT_LIMIT`) also include four optional byte breakdown fields in `attributes` whose sum equals `observed`: `checkpoint_data_bytes` (`onCheckpoint` snapshot data), `checkpoint_state_bytes` (Room `state` from `setState`/`patchState`), `checkpoint_cloud_dirty_bytes` (pending cloud writes), and `checkpoint_platform_bytes` (platform metadata). For `ROOM_CHECKPOINT_SIZE_WARNING` and `ROOM_CHECKPOINT_REJECTED`, these four values are measured in encoded checkpoint JSON bytes; for `ROOM_CHECKPOINT_LIMIT`, they are measured in raw snapshot bytes with `checkpoint_platform_bytes=0`. Use them to isolate the cause: high `checkpoint_state_bytes` usually indicates unbounded `setState`/`patchState` keys (for example not passing `null` in `patchState` to delete departed entries), high `checkpoint_data_bytes` means `onCheckpoint` should drop rebuildable caches and reconstruct them in `onRestore`, high `checkpoint_cloud_dirty_bytes` points to accumulated pending cloud writes, and unusually high `checkpoint_platform_bytes` points to platform overhead rather than game state.

Same Room, generation, cause, metric, scope, direction, limit, phase, and window aggregate into 30s buckets. `observed` is the peak measured value for that reported segment; `limit` is its threshold. `metric` describes the unit (`fuel`, `cpu_nanos`, `execution_nanos`, `memory_bytes`, `table_elements`, `bytes`, or `none`), `scope` is `callback`, `room`, or `user`, and `direction` identifies traffic direction when relevant. When `metric=none` and `limit=0` (such as `ROOM_LOG_TRUNCATED` / `ROOM_LOG_DROPPED`), do not divide `observed` by `limit`; read total counts from `room.log_loss` rather than `max(observed)`. Compare bytes over `window_millis`, not bytes directly with KB/s. `window_millis=0` means a callback measurement, not a sliding rate. Fuel counts instructions and is not CPU time; execution duration is elapsed time. A failed memory growth can occur while reported memory is still below its limit.

**Peak & occurrence accounting**: within each 30s bucket, the first observation is emitted immediately for low-latency visibility; if more observations occur before the 30s bucket closes, one window-close delta `room.alert` record is emitted with its own immutable `event_id` carrying the remaining delta `attributes.occurrences` and that delta segment's peak `attributes.observed` (paired with `message_type` and `checkpoint_*_bytes`). Because `room.alert` is `type=track`, default group `events` / `occurrences` count alert records (segments); always use `--measure occurrences --function sum` for exact total occurrences and `--measure observed --function max` for the exact peak observed value across the window. Every dropped frame is counted, while soft warnings are sampled at most once per second per source. User-scoped traffic alerts aggregate across players in the Room and do not expose player identities.

When proactive runtime alert delivery is enabled for the game, severe alerts and daily digests also arrive in the Builda notice inbox (first `show` marks read; first `ack` result is final):

```bash
builda notices list
builda notices show <notice-id>
builda notices ack <notice-id> --result done --observed "<fix and verification>"
```

Delivery is best effort (`completeness=not_guaranteed`): a process failure or prolonged upload pressure can lose observations, so empty results never prove health. Older events are not backfilled.

## Query workflow

1. Locate the game project root and read `.builda-agent/game.json` and `.builda-online/installation.json` (read only the public fields needed to confirm binding and install; do not output full file contents or credentials). If troubleshooting a published beta/test snapshot, resolve its `testGameId` via `builda diagnostics beta --json` and pass `--game-id <testGameId>`.
2. Run `builda check` and `builda auth` (or verify `builda-online check` when checking the Online install lock).
3. If a full Room ID is already known from a client error, matchmaking result, or `room.alert`, pass `--room-id <room-id>`. Otherwise query the game first; never guess a Room ID or substitute a player ID, Ticket ID, or Match Key.
4. Query Room alerts and Room user logs through Builda CLI:

   ```bash
   # Room alerts summary (<=7d) and detail (<=24h)
   builda diagnostics game-events logs --category developer --event-name room.alert --group-by attributes.code --measure occurrences --function sum --from <UTC> --to <UTC> --json
   builda diagnostics game-events logs --category developer --event-name room.alert --room-id <room-id> --from <UTC> --to <UTC> --limit 200 --json

   # Room user logs (<=24h, paginated with --cursor; omit --room-id to inspect game-wide logs)
   builda diagnostics game-events logs --category developer --event-name room.log --room-id <room-id> --from <UTC> --to <UTC> --limit 200 --json

   # Room log drop statistics (<=24h detail or <=7d sum)
   builda diagnostics game-events logs --category platform --service online --event-name room.log_loss --room-id <room-id> --from <UTC> --to <UTC> --json
   ```

   Windows: replace `builda` with `.\.builda-agent\builda.cmd`.

5. `--from` and `--to` must be UTC RFC3339 inside the last 7 days (`<=24h` for detail rows, `<=7d` for grouped/measured queries); `--limit` is `1..200`. Query a short window first and widen only when needed, avoiding repeated fetches. When `limitReached=true` and `nextCursor` is present, repeat the exact same filters and window with `--cursor <nextCursor>` within 15 minutes.
6. Reconstruct the timeline by `occurred_at_ms` per `room_id` and `attributes.generation`; correlate `room.log` entries with `room.alert` records and `room.log_loss` drop counts. Quote the minimum necessary log lines to the user and hide personal data.

The query uses the author's Builda read-only diagnostics grant bound to the current game. On `401`, re-authorize with `builda auth`; `403`/`404` means the current identity or game ownership does not match. `429` (`queryRateLimited`) is retriable: wait at least `Retry-After` seconds instead of polling repeatedly. `503` means temporarily unavailable, not an empty result. Never replace a failed query with a claim that no alerts or logs exist.

## Interpreting results

- `room_id` / `attributes.generation`: identify the Room and runtime generation of each entry; never combine different Rooms or generations as one timeline.
- `attributes.artifact_id`: the public Artifact identifier the Room actually ran, which can be checked against `.builda-online/last-deployment.json` (and passed to `builda-online verify --room-id <room-id> --observed-artifact-id <artifact-id>`); if empty, do not guess the target version.
- `events`: returned records (newest first), up to `--limit` (max 200 per page); follow `nextCursor` when `limitReached=true`.
- `groups`: aggregated counts when using `--group-by` / `--measure` / `--interval day`; for `room.alert`, read `metric` from `--measure occurrences --function sum` or `--measure observed --function max`.
- `room.log_loss` (`attributes.dropped_events`, `attributes.dropped_bytes`, plus optional breakdown fields `truncated_events`, `truncated_bytes`, `dropped_rate_limit_events`, `dropped_bytes_limit_events`, `dropped_buffer_events`, `dropped_queue_events`): counts of log entries and bytes truncated (>2048 B) or dropped due to rate, byte, buffer, or queue limits. When greater than zero, the logs are not a complete transcript.
- `coverage=observed_events` / `completeness=not_guaranteed`: empty results never prove health; an alert identifies a measured event, not automatically the root cause.

Combine the last business stage by time with trusted `room.alert` codes, client `lastRoomFailure`/`roomClosed` reasons, and `room.log_loss` drop counts to reach a conclusion, clearly separating facts from inferences.

## Writing logs

TypeScript Room uses:

```ts
this.log("info", `round_started round=${roundId}`)
```

Rust Room uses:

```rust
context.log("info", &format!("round_started round={round_id}"));
```

Use only `debug`, `info`, `warn`, `error`. Messages can be any UTF-8 text, but prefer stable event names and a few business identifiers, e.g. `phase=settlement round=42`. Never log tokens, cookies, passwords, private keys, payment data, full player input, chat text, or other unnecessary personal data.

At minimum, log at the user Room's key business boundaries: creation complete, player join result, match start, phase changes, settlement, active close, and exhausted retries or unrecoverable errors. Keep the same event names and field names across TypeScript/Rust; when including player identifiers, log only the stable business IDs needed for diagnosis. Do not log every successful heartbeat, tick, state broadcast, or network packet.

The trusted bounds for each online Room are: at most 2048 bytes per message, at most 20 entries per second, at most 16 KiB of text per second, and an in-memory buffer of at most 256 KiB; queries return at most 200 entries per page, retained for at most 7 days. Exceeding limits only drops logs and accumulates statistics; it never blocks, traps, or closes the Room. The local Mock uses the same limits per message, entries per second, and text per second, but local terminal output is not the same as what is saved online. Other runtime resource bounds follow `references/resource-limits.md` in the multiplayer development Skill.

Logs still cost serialization, host calls, memory, and upload. Never log every tick, every player position, every network packet, or on each loop iteration; for high-frequency state use phase transitions, error boundaries, periodic summaries, or sampling. Business correctness, settlement, and recovery must never depend on whether logs were written.

## Diagnostic conclusion

The final report includes: game and the returned Rooms relevant to the issue, query window and any truncation, key timeline, drop statistics, alert codes/peaks, most likely cause, still-missing evidence, and the next minimal code change or reproduction step. Do not claim you have read platform-internal logs, databases, or ops information.
