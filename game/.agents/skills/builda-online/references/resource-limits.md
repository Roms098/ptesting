# Builda Online Room Resource Limits

This page is the single source for the boundaries on user Room runtime, source upload, logs, and config counts. Machine-readable values ship with the Room SDK/Mock in
`contracts/resource-limits.json`. Do not infer a different set of limits from error message text, the platform implementation, or local machine performance.

## Contents

- [Runtime Hard Limits](#runtime-hard-limits)
- [Startup Memory and Large Strings](#startup-memory-and-large-strings)
- [Room Network Limits](#room-network-limits)
- [Log Limits](#log-limits)
- [Source Upload Limits](#source-upload-limits)
- [Config Count Limits](#config-count-limits)
- [Design Approaches for Different Game Types](#design-approaches-for-different-game-types)
- [What the Local Mock Can Prove](#what-the-local-mock-can-prove)

## Runtime Hard Limits

| Resource | Current limit | Result when exceeded | How game code should respond |
| --- | ---: | --- | --- |
| Room WASM memory per Room | 64 MiB | Allocation fails or the Room is closed protectively | Keep only authoritative data in state; do not cache map copies, historical frames, or unbounded collections |
| Single complete `CYR1` frame | 65535 bytes | SDK/runtime refuses to send or process it | The 14-byte header, message type, and payload all count; split large state into summaries, patches, or pages |
| Single checkpoint | 4 MiB | Checkpoint/restore fails | Save only the authoritative state needed for recovery; keep temporary indexes and rebuildable caches out of snapshots |
| fuel per lifecycle callback | 2,000,000,000 | An extreme runaway callback is aborted | Do not treat fuel as a time unit; every loop must be capped by player count, object count, or a fixed number of iterations |
| Host commands per callback | 256 | `ROOM_COMMAND_LIMIT_EXCEEDED` or protective close | Merge broadcasts and state patches; never call the Host per object, per cell, or per player |
| Host output per callback | 1 MiB | Output is rejected or the Room is closed protectively | Merge similar messages; do not broadcast the whole world plus many targeted copies in one tick |
| Host output per Room per second | 4 MiB | Output is rejected or the Room is closed protectively | Send high-frequency state over `state-unreliable`, send only changes, and aggregate at a fixed rate |

Host output includes the bodies the Room hands to the platform, such as `broadcast/send/set_state/patch_state`. One broadcast counts as one Host command,
but its body still counts toward output bytes. Regular CPU, fuel, and outbound volume are also observed online; crossing an observation threshold does not by itself close the Room, but the
structural hard limits and runaway-protection caps above still reject or terminate out-of-bounds execution.

A lifecycle callback consuming more than 200,000,000 fuel produces a rate-limited warning; the fuel hard limit is 2,000,000,000 per callback.
Execution-time protection applies independently, so a larger fuel budget does not guarantee a longer execution time. Keep every callback bounded.

## Startup Memory and Large Strings

WASM memory only grows: a peak reached once stays counted against the 64 MiB limit until the Room closes. Two patterns use most of it before gameplay starts or in a single call.

**Large data at module top level.** The online build runs the top level of TypeScript Room source once and stores the result in the Artifact, so every Room starts with that data already in memory. An empty TypeScript Room starts at about 9 MiB, and one ordinary live game measured 13-15 MiB in its first minute. When the starting memory is above 24 MiB, `builda-online deploy` prints `WARN roomInitialMemory` with the measured value. It is a reminder: the build and the release continue.

- Do not build big config tables, maps, or object trees in top-level `const`s, static class fields, or imported data modules. Objects take far more memory than their source text.
- Keep only what every match needs. Prefer compact forms (typed arrays, one array per column, short delimited strings) and create objects for the current level or item on demand.
- Move tables that change or are only partly used to [dynamic config tables](room-config-tables.md). A read returns the whole table, so split it into smaller tables (by level or category) and read only the one you need.
- Rust: large `static` arrays and embedded files (`include_bytes!`) count as starting memory too.

**One very long string passed to `JSON.stringify` (TypeScript).** Memory use depends on the longest single string, not on the total size. Approximate values, measured in a fresh Room that starts at 9 MiB:

| Value passed to `JSON.stringify` | Room memory afterwards |
| --- | ---: |
| One 256 KiB string | 25 MiB |
| One 512 KiB string | 42 MiB |
| One 768 KiB string | 74 MiB; over the limit, so the Room closes |
| 2 MiB total, as an array of 64 KiB strings | 15 MiB |

- Keep every single string at or below 64 KiB. Typical offenders are base64 blobs, and JSON text stored as a string inside another object.
- `encodeJson`, `setState`, `patchState`, `broadcastJson`, `sendJson`, and the default checkpoint of `this.state` all use `JSON.stringify`, so the same rule applies to strings kept in `this.state`.
- Split longer content, or store it as separate fields or records:

```ts
const CHUNK = 64 * 1024;
const parts: string[] = [];
for (let i = 0; i < text.length; i += CHUNK) parts.push(text.slice(i, i + CHUNK));
const json = JSON.stringify({ parts }); // read back with parts.join("")
```

- Do not stringify an object, put the text in a field, and stringify again; nest the object itself.
- Save and sync only what changed instead of re-serializing the whole save every time.

## Room Network Limits

All online Rooms enforce network limits, with `1 KB = 1024 bytes`. Quotas include message bodies and protocol overhead.
Both online transport modes share the user's quota, and reconnecting does not immediately reset the quota.

| Scope | Upstream hard-limit base rate a | Downstream hard-limit base rate a | Result when exceeded |
| --- | ---: | ---: | --- |
| Per user | 20 KB/s | 80 KB/s | The current gameplay message is dropped and `ROOM_BANDWIDTH_LIMIT_EXCEEDED` is reported |
| Per Room | 20 × `effective_users` KB/s | 80 × `effective_users` KB/s | The current excess output is rejected and the same error is reported |

Each scope and each direction checks two sliding windows at once: **the total over the past 5 seconds must not exceed 5a, and the total over the past 1 second must not exceed 2a**.
For each user, this allows at most 100 KB upstream / 400 KB downstream over 5 seconds, and 40 KB upstream / 160 KB downstream over 1 second.
A 5-second average above 10 KB/s upstream or 40 KB/s downstream produces a rate-limited warning while messages remain allowed; Room warning thresholds scale by `effective_users`. Warnings do not emit the bandwidth-limit error.
Accounting uses 100ms buckets, and window boundaries may be conservatively delayed by at most 100ms; sends do not need to be spread evenly across every millisecond.
For example, a single user can send 40 KB upstream in a burst, but at most 100 KB in total over any 5 seconds, and cannot keep sending 40 KB every second.
Time before a new Room existed and idle periods with no sends count as zero; after exceeding the limit, you must wait for the corresponding historical traffic to expire, and waiting one second is not guaranteed to restore it.

`effective_users = min(active_users + 1, max_players)`, where `active_users` is the current number of deduplicated connected users.
For example, a Room with a maximum of 5 players uses a 2-player quota when 1 player is online and a 5-player quota when 5 players are online; a Room with a maximum of 1 player always uses a 1-player quota.
Broadcasts are metered by the actual number of receiving connections, and targeted sends count only the target user's connections. Multiple connections of the same user share that user's personal quota.

Limit-exceeded errors, join/leave confirmations, and migration notifications do not consume gameplay quota. Exceeding the limit does not by itself close the Room; once quota recovers, new messages are processed again,
and rejected messages are not resent automatically. Reliable transport only guarantees delivery of messages that were already accepted; it cannot guarantee that excess business messages are accepted.
Games should reduce send frequency, scope, and fields; operations that require confirmation should use business-level acknowledgments and bounded idempotent retries, rather than resending immediately and creating a flood.

When you receive `ROOM_RESOURCE_BUDGET_EXCEEDED`, `ROOM_COMMAND_LIMIT_EXCEEDED`, or `ROOM_STATE_INVALID`, first check:

1. Whether any loop, recursion, collection, or queue lacks a fixed cap;
2. Whether one callback sends a separate message for each player or object;
3. Whether every tick broadcasts the full state, map, paths, or history;
4. Whether the checkpoint contains rebuildable caches, presentation data, or stale players;
5. Whether a TypeScript Room is handling complex physics, full-map pathfinding, or large-scale object simulation, in which case lower the frequency or switch to Rust.

## Log Limits

| Resource | Current limit | Result when exceeded |
| --- | ---: | --- |
| Single entry body | 2048 bytes | Truncated or dropped, and counted in stats |
| Entries per Room per second | 20 | Dropped and counted in `dropped_events` |
| Body per Room per second | 16 KiB | Dropped and counted in `dropped_bytes` |
| In-memory buffer per Room | 256 KiB | Old/new logs dropped and counted in stats |
| Single query | 200 entries | A larger limit is rejected |
| Maximum retention | 7 days | Not queryable after expiry |

Exceeding log limits only drops logs; it does not block, trap, or close the Room. The TypeScript/Rust local Mock applies the same limits to single entry size, entries per second, and body per second,
but local stdout does not simulate online buffering, storage, or querying. Business state, retries, and settlement must not depend on log writes succeeding.

## Source Upload Limits

| Input | Current limit |
| --- | ---: |
| TypeScript single-file entry | 16 MiB |
| File count of a TypeScript directory or Rust Workspace | 2048 |
| Total expanded Workspace size | 64 MiB |
| Deterministic source archive | 16 MiB |

The deploy client checks these limits before authorization and upload. Dependency directories, build output, logs, databases, saves, backups, and local WASM must not
go into the Room source root; do not bypass the checks by splitting archives, changing extensions, or using symbolic links.

## Config Count Limits

| Config | Current limit |
| --- | ---: |
| `matchKeys` | 1..64 entries |
| `teamCount * teamSize` | 1..50 |
| `confirmTimeoutSeconds` | 1..60 seconds |
| `snapshotSchemaVersion` | 1..65535 |

These are per-game config limits, not a suggestion to fill the config to the maximum. Declare only game modes that actually exist in the client entry and Room routing.

## Design Approaches for Different Game Types

Treat each Room as a **lightweight, single-threaded, snapshottable Actor** (similar to Cloudflare Durable Objects): scale concurrency horizontally across many compact Rooms rather than packing players into one giant Room, keep only current-match hot state in memory/checkpoints (putting cross-Room shared data in Game Data and long-lived player assets in Player Data), stay event-driven when idle, and prefer Rust for new Rooms.

- Turn-based, board, and card games: event-driven updates; do not broadcast when there is no input, and the checkpoint saves the game state, the turn, and the settlement idempotency ID.
- Action, shooter, MOBA: inside a 64 MiB WASM Room, avoid duplicating heavy 3D physics engines or full-map collision meshes. A practical default for responsive feel and low server cost is **client-simulated movement/aiming/hit detection with server plausibility validation and authoritative settlement**: the client reports position, facing, and hit target/part; the Room validates plausibility (max displacement/speed per `deltaMs`, map bounds, fire rate/cooldown/ammo, target alive, range, and rough aim-angle/hitbox tolerance) while remaining strictly authoritative over damage, HP, deaths, currency/inventory, and settlement. State the tamper-risk trade-off per the SKILL's trust model; when stricter anti-cheat is required for ranked or high-reward play, tighten validation (e.g. lightweight server AABB blockers or tighter position windows) or move specific critical checks to server simulation within the Room's resource budget. Use the reliable channel for key events and `state-unreliable` for droppable snapshots or deltas.
- CF-style looping room: the waiting and settlement phases are low-frequency or event-driven; lock the Room when a round starts, and release it after a full reset; keep only the necessary summary of past rounds.
- MMO/long-lived shadow room: shard the world across multiple compact Rooms/channels rather than cramming everyone into one Room; send state by region or area of interest, not the whole world to all players; periodically clean up offline entities and expired events.
- Many Bots: Bots only produce input under the same authoritative rules; set fixed caps on the number of Bots, pathfinding nodes, and decisions per tick.

By default, keep state sync at or below 4Hz first; raise it only when the gameplay truly requires it, and estimate Host output per second using the actual maximum player count and the worst-case payload.
Do not treat `tickRate` as equal to the broadcast rate. Online, missed ticks are made up in quick succession (up to roughly twice the nominal count within
one second) and count against the same per-second limits, so keep per-tick output well under them; see [tick timing](development-guide-room.md#tick-timing).

## What the Local Mock Can Prove

The Mock verifies lifecycle, Roster/Team/Bot input, messages, state, lock/release, game end, and local multi-client flows.
Resource checks are **warnings**, not simulated online shutdowns: exceeding a measured budget does not close the Room, discard its gameplay commands, or drop gameplay traffic.

| Measurement | Online limit | Local warning threshold |
| --- | ---: | ---: |
| Complete message frame | 65535 bytes | Same |
| Host commands per callback | 256 | Same |
| Host output per callback | 1 MiB | Same |
| Serialized checkpoint | 4 MiB | Same |
| Host output per second | 4 MiB | 5 MiB |
| Per-user upstream / downstream average | 20 / 80 KiB/s | 25 / 100 KiB/s |

Traffic observations use 1s/5s windows and count every broadcast recipient. The short window allows twice the average rate; the room budget scales with active users plus one, capped by maxPlayers. Time-based warnings have 25% headroom for local scheduling differences; this does not increase online limits. Byte/count checks use the public limits exactly. Existing bounded log truncation/rate limiting remains in place and now records resource warnings.

Every five seconds while a Room is active, the Mock calls the actual checkpoint callback to measure its serialized bytes. This does not save or restore a Room. Gameplay Host commands attempted during this diagnostic callback are ignored with a warning, so the probe cannot emit gameplay commands. Keep checkpoint callbacks free of side effects.

Warnings appear as `room_mock_resource_warning` JSON on stderr and remain in `GET /health` under `resource_diagnostics` for the process lifetime, including across Room generations. The report contains `mode: "warn"`, `has_warnings`, and bounded `warnings` with `resource`, `error_code`, `count` (observations), `peak`, `online_limit`, and `warning_threshold`. It contains no gameplay payloads or player identities. Repeated warnings are coalesced and terminal output is rate-limited. `/config` declares `resource_policy: "warn"` and `timed_quota_headroom: 1.25`.

The AI must read this report after tests, explain unresolved warnings, fix the cause, then restart the Mock and rerun affected cases for a clean report. A running game, no popup, or HTTP 200 is not resource acceptance. Do not alter SDK thresholds merely to silence a warning.

CPU/fuel and WASM memory are not simulated by these source/native Mocks. Neither are real capacity, public Room WSS, matchmaking, security isolation, or distributed recovery. The local transport still rejects malformed protocol messages and has a separate 16 MiB message safety ceiling. Resource warnings cannot prevent arbitrary user-code exceptions, infinite loops, or operating-system memory exhaustion. Verify online resource usage and recovery with real identities; do not read platform implementation or hardcode internal addresses.
