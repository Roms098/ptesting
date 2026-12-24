# Builda Online Match and Room Integration Guide

Public guide for game-development AI covering only the public client SDK, user Room SDK, and `builda.online.json`. Completing the user's game does not require reading the Builda Online platform repository; also do not read or infer Builda Online platform service source code, internal storage, scheduling topology, or internal environments.

## Read by topic

| Read when | Guide |
| --- | --- |
| Running the planning interview, clarifying vague asks, or completion checklist | [Requirements Interview, Examples, and Checklist](matchmaking-interview.md) |
| Asymmetric or named-faction matches (`schemaVersion: 4`, `partyKeys`, `partyFactionPolicy`) | [Named Factions and Asymmetric Matches](matchmaking-factions.md) |
| Starting a Pool match while already inside a long-running/shadow Room | [Starting Another Gameplay from a Long-Running Room](matchmaking-long-running-handoff.md) |

## 1. Read the Stable Configuration First

Read only from the user project: `.builda-agent/game.json#gameId`, `.builda-online/installation.json#gatewayUrl` (and public addresses in the install record), project-root `builda.online.json`, and the in-memory token from `builda.request_token()`.

`matchKey` is an independent gameplay entry point (not the install record's default queue name). Match configuration and Room rules live in project config; clients must never upload player counts, modes, Bot settings, or room policies dynamically.

## 2. Take Stock of the Public Capability Boundary First

Survey public capabilities before interviewing the author (reading docs/planning is allowed; writing code/config before plan confirmation is forbidden). Every confirmed capability lands in four places: `builda.online.json`, the single chosen client SDK (Godot/H5/Cocos/Unity), current-language Room source, and verification (local Mock verifies user Room source and public APIs only; real Match, public Room WSS, capacity, and security isolation are online-only).

| Capability | Config | Client | Room | Verification focus |
| --- | --- | --- | --- | --- |
| Room looping room | `mode="room"`, `publicMatchmaking=true`, `createPublicRoom=true` | Public auto-match; no Confirm | `releaseRoom/release_room` while waiting/after settlement, `lockRoom/lock_room` on start, reset in same Room | Newcomers wait for next match; locking never kicks; reopens after settlement |
| Room long-running room | `mode="room"`, world capacity, usually `release`d | Join running world when slot free | Persist across local events; handle mid-session join/leave/snapshots | Newcomers join current progress; `offline_grace` Seats stay reserved |
| Private room (friends room) | `privateRoomsEnabled=true` (coexists with `publicMatchmaking`) | Creator calls `createAndEnterPrivateRoom` and shares Room ID; others call `enterRoomBySharedId` | Same Room logic; no host; start/disband by roster | Private Rooms are not created by Match; full room returns stable error |
| Pool single match | `mode="pool"`, `teamCount/teamSize`, optional `confirmTimeoutSeconds` & `botPolicy` | `joinPool` -> wait Assignment -> connect Room | Always locked; broadcast settlement, let clients actively leave, bounded `disconnect` | No cross-match occupancy; Room never stuck in `finished` |
| Bot fill | `botPolicy.enabled=true` (wait time, min humans, max Bot ratio) | Cannot choose/override Bot policy | Non-human Roster Seat driven by same confirmed rules | No token/Session/data connection; never keeps empty room alive |

For full JSON schema examples, see [builda.online.json v3 and v4 Schema](deployment-config-v3.md).

### Named factions and asymmetric matches

For `schemaVersion: 4` named `factions`, `partyKeys`, `partyFactionPolicy`, `memberFactions`, and `memberRankScores`, see [Named Factions and Asymmetric Matches](matchmaking-factions.md#named-factions-and-asymmetric-matches).

## 3. Multiplayer Requirements Interview and Plan Confirmation

Run the interview, vague-request examples, and completion checklist in [Requirements Interview, Examples, and Checklist](matchmaking-interview.md#3-multiplayer-requirements-interview-and-plan-confirmation).

## 4. Three Match Entry Points

The public entry points provide Room public auto-matchmaking, Pool fixed-Team match assembly, and RankPool score-based pairing; gameplay with private rooms enabled additionally provides direct room creation and joining by Room ID:

| Need | Godot | H5 | Unity |
| --- | --- | --- | --- |
| Room auto-match | `join_room_async(match_key, {"allow_create": allow_create}, "", -1, key)` | `joinRoom(matchKey, {allowCreate, idempotencyKey: key})` | `JoinRoomAsync(matchKey, new MatchJoinOptions { AllowCreate = allowCreate, IdempotencyKey = key })` |
| Fixed-Team Pool | `join_pool_async(match_key, {}, "", -1, key)` | `joinPool(matchKey, {idempotencyKey: key})` | `JoinPoolAsync(matchKey, new MatchJoinOptions { IdempotencyKey = key })` |
| Score RankPool | `join_rank_pool_async(match_key, {}, "", -1, key, rank_score)` | `joinRankPool(matchKey, {idempotencyKey: key, rankScore: score})` | `JoinRankPoolAsync(matchKey, new MatchJoinOptions { IdempotencyKey = key, RankScore = score })` |

- Room admits players one by one (no Confirm); a Ticket losing a last-Seat race keeps waiting. Pool creates a one-time locked Room when filled.
- RankPool solo uses `rankScore` / `rank_score` (`0..9007199254740991`). The platform validates the numeric range but does not verify whether the score is genuine; design anti-tampering if rewards/rankings depend on it.
- Pass `matchKey` and an idempotency key (plus `allowCreate` for Room); never let clients specify player counts, Teams, Bots, or match windows.

### Starting Another Gameplay from a Long-Running Room

For shadow-world-to-dungeon queueing and handoff examples, see [Starting Another Gameplay from a Long-Running Room](matchmaking-long-running-handoff.md#starting-another-gameplay-from-a-long-running-room).

## 5. Locking and Releasing in Room Mode

Only public-matchmaking Rooms (`match_mode=room`) may call TS `this.releaseRoom()` / `this.lockRoom()` or Rust `ctx.release_room()` / `ctx.lock_room()` (Pool rejects them). Controls newcomer Admission only: never kicks players, keeps same-Seat reconnect and `offline_grace` capacity, never oversells, and auto-reopens when a Seat frees. Client SDK renews leases automatically—never fake heartbeats or cache occupancy forever. Persist lock/release state in Room source and migration snapshots.

## 6. Pool Automatic Confirm

Confirm has only `allMembers`, and the platform produces it automatically once the real data-plane connections complete. Game code has no manual Confirm method. Clients may auto-enter on Assignment or show an "Accept" button; `confirmTimeoutSeconds` defaults to 30s (1–60s). Until all members connect, `on_join` has not fired; one timeout rematches remaining Tickets with preserved queue age. Post-commit disconnects belong to Room Presence/reconnect, not Match; a Gateway reconnect only recovers the original Ticket and cannot re-run Admission.

## 7. Room Presence, Leaving, and Reconnection

After a Seat is `Online`, data-plane drops enter `offline_grace` while holding capacity. The SDK reconnects with a higher `presence_epoch`; an old connection cannot overwrite a new connection. Only voluntary leave, kick, grace expiry, or Room close fires final `on_leave`. `on_reconnect` assigns a new `session_id` without firing `on_leave`—key player state by `user_id` (`roleId`), never `session_id`.

## 8. Room Launch Context

Route gameplay only by strongly typed SDK fields (`match_key`, `match_mode`, Activity revision, Roster with `team_id`). `launchContextJson` / `launch_context_json` is supplementary; never trust the first client message to reselect gameplay. User Rooms are restricted WASM Components with no ports, network, files, databases, env vars, or internal services.
