# Deployment: builda.online.json v3 and v4 Schema

Back to [Deployment core guide](deployment.md).

## 3. `builda.online.json` v3

Each game maintains only one authoritative game-level configuration per `onlineCompatibilityRevision`. One source build is shared by all `matchKey`s (`1..64`):
**never split multiple `builda.*.online.json` files sharing the same `onlineCompatibilityRevision`**. Deploying another config with the same revision activates a new Server Release that overwrites the single active head for that revision, causing previously active `matchKey`s or Room logic to fail. `builda-online check` and `deploy` scan for sibling `builda.*.online.json` files on the same revision and block with `DUPLICATE_ONLINE_COMPATIBILITY_REVISION` (override with `--allow-duplicate-config-revision` only when explicitly intended).

```json
{
  "schemaVersion": 3,
  "onlineCompatibilityRevision": 1,
  "roomTransfer": {
    "snapshotSchemaVersion": 1,
    "authoritativeState": [
      "state.phase",
      "state.players",
      "state.round",
      "state.closeDeadlineMs"
    ],
    "failureRecovery": "latest-checkpoint",
    "pauseBudgetMillis": 1000
  },
  "source": "rooms/online",
  "roomRoute": "authoritative",
  "roomType": "authoritative",
  "version": "v2",
  "tickRate": 20,
  "matchKeys": {
    "casual-5v5": {
      "mode": "pool",
      "teamCount": 2,
      "teamSize": 5,
      "publicMatchmaking": true,
      "confirmTimeoutSeconds": 30,
      "botPolicy": {
        "enabled": true,
        "defaultFillAfterSeconds": 180,
        "minimumFillAfterSeconds": 60,
        "maximumFillAfterSeconds": 300,
        "minimumHumanPlayers": 2,
        "maximumBotRatio": 0.5
      }
    },
    "public-world": {
      "mode": "room",
      "teamCount": 1,
      "teamSize": 50,
      "publicMatchmaking": true,
      "createPublicRoom": true,
      "recovery": "recoverable"
    }
  },
  "roomParameters": {}
}
```

Rules:

- `schemaVersion` is `3` for equal-team configurations; use `4` when any matchKey declares named `factions`
  (see the named-faction section of the matchmaking guide). `4` also accepts equal-team matchKeys; older versions are no longer compatible;
- `roomTransfer.authoritativeState` must list, item by item, the authoritative state that still affects gameplay after transfer. Players, scores, phases, timers,
  settlement idempotency IDs, room-lock state, and deferred-close flags must not be hidden in other mutable fields of the Room class; whenever `RoomState` fields change, audit every mutable property of `this.state` against `authoritativeState` so none are silently omitted;
- `snapshotSchemaVersion` is the user state format version, currently starting from `1`; `failureRecovery` is fixed to
  `latest-checkpoint`, and `pauseBudgetMillis` is fixed to `1000`;
- `matchKeys` has `1..64` entries; the client passes only keys declared here;
- Each matchKey uses either `teamCount × teamSize` (equal Teams, `1..50`) or, with `schemaVersion: 4`, `factions: [{id, size}]`
  whose sizes total `1..50`; never both. Faction matchKeys support only public `pool` / `rank_pool` without private Rooms.
- To allow Parties on a faction matchKey, declare each Party key and `maxMembers` in root `partyKeys`, list those keys on the
  matchKey, and explicitly choose `partyFactionPolicy: "same_faction"` or `"mixed"`. The Party leader supplies the current
  Party ID/revision and exact member faction map; RankPool also requires every member's score. Local Mocks do not simulate Party admission.
  The platform only passes team information, and the user Room decides whether it is co-op, versus, or FFA;
- Public matchmaking entry points set `publicMatchmaking=true`; any public mode may set `privateRoomsEnabled=true` to let clients create private Rooms joinable only by
  Room ID; the two are independent switches and can also both be off (in which case `createPublicRoom=false`);
- Only `room` may set `createPublicRoom=true`;
- `room` must not configure `confirmTimeoutSeconds`;
- `pool` defaults to 30 seconds and allows only `1..60` seconds;
- A game may have multiple `matchKey`s with completely different policies; never use `defaultQueueName` to override these business Keys;
- `roomParameters` may hold only non-secret string key-value pairs.

A Rust Workspace must also add to the root configuration:

```json
{
  "manifestPath": "Cargo.toml",
  "package": "my-game-room"
}
```

TypeScript must not include these two fields. `source` should match the path passed on the command line; local Mock and the online build run the same Room business source.

Each public auto-matchmaking mode uses only its corresponding single Admission API:

| mode | Control message | Godot | H5 | Unity |
| --- | --- | --- | --- | --- |
| `room` | `join_room` | `join_room_async` | `joinRoom` | `JoinRoomAsync` |
| `pool` | `join_pool` | `join_pool_async` | `joinPool` | `JoinPoolAsync` |
