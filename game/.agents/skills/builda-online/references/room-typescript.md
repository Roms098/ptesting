# TypeScript Room

This page is read only for TypeScript Rooms; for general Room rules see [Room server](development-guide-room.md). For Rust Rooms read
[Rust Room](room-rust.md) instead.

Import public APIs only from `@cysj/room`. If the editor reports that the module cannot be found, check whether the user-provided TypeScript SDK has been wired in through
the project's `package.json` or `tsconfig.json`; do not fake local type declarations, and do not copy platform-internal code.
Locally, use the project's existing TypeScript type check, and `@cysj/room-mock` loads the same `.ts` Room source and the public
SDK directly; the Mock does not generate, read, or execute a local `room.wasm`. WASM build/check is only an optional standalone build pre-check, not a prerequisite for starting the Mock;
the TypeScript option does not need Cargo, nor does it need a generated Rust Workspace or the `wasm32-wasip2` target installed.
At release you still submit the `.ts` source per the [online deployment workflow](deployment.md), and the platform rebuilds it independently. Never rewrite a TypeScript
Room into a Rust Workspace, and never upload locally precompiled WASM.

Use the shipped [supported-modes TypeScript Room](../examples/room-supported-modes.typescript.ts) as the executable API example. It is copied from the same source used by the example's type check and two-client Mock scenarios; adapt only the confirmed gameplay mode.

- Message handlers, checkpoint restore (`onRestore`), and Player Data / Cloud State byte fields receive standard `Uint8Array` instances (consistent between local Mock and newly built online Rooms; existing Rooms deployed before the runtime update need a rebuild and redeploy to take effect): decode JSON with `decodeJson`, and for binary payloads read via `new DataView(payload.buffer, payload.byteOffset, payload.byteLength)` with explicit length and field validation. A TypeScript cast does not decode or validate network input; do not assume `byteOffset === 0` or check `payload.buffer instanceof ArrayBuffer`.
- Do not build large tables at module top level, and never pass one very long string to `JSON.stringify`: a single 768 KiB string closes the Room. See [Startup Memory and Large Strings](resource-limits.md#startup-memory-and-large-strings).
- Use `broadcastJson` / `sendJson` for JSON objects; `broadcast` / `send` accept binary bytes.
- Key persistent player state by authenticated `client.userId`. `client.sessionId` identifies only one connection: `onReconnect` delivers a new `client.sessionId` and does NOT invoke `onLeave` for the old connection.
- Preserve state on `onDisconnect`, refresh any connection mappings on `onReconnect`, and clean up only on final `onLeave`. Do not treat temporary disconnect as final leave. Prefer `this.sendToUser*` by `userId` directly (no manual `sessionId` map gate is needed); any non-serialized derived map kept outside `this.state` starts empty after checkpoint migration and must be rebuilt in `onRestore`.

For shared H5 logic, follow [the deployment source layout](deployment.md#shared-typescript-code-and-upload-boundaries) before choosing import paths.

Public capabilities:

- `this.onMessage(type, handler)`: register messages in the constructor.
- `this.setState(state)`: replace and broadcast the complete authoritative state.
- `this.patchState(patch)`: broadcast a patch; you must update `this.state` accordingly before calling it.
- `this.broadcast(type, payload)`: reliably broadcast a binary payload; when JSON is needed, explicitly use `broadcastJson`.
- `client.send(type, payload)`: reliably unicast a binary payload; when JSON is needed, explicitly use `sendJson`.
- `this.broadcastOn` / `client.sendOn`: binary broadcast or unicast on a chosen logical channel; the corresponding JSON convenience methods are
  `broadcastJsonOn` / `sendJsonOn`. Online Room WSS carries binary gameplay frames on three logical channels.
- `this.sendToUser` / `this.sendToUserJson` / `this.sendToUserOn` / `this.sendToUserJsonOn`: unicast directly to a player by `userId` (`roleId`) without keeping a manual `sessionId` lookup map (including from async callbacks such as `runAsync` where no `Client` handle is in scope).
- `this.log(level, message)`: write bounded Room logs that are visible locally and queryable online for a short time; for query, quota, privacy, and performance rules,
  read the separate `builda-online-diagnostics` Skill. Over the limit only logs are dropped; never rely on logs to carry business state.
- `this.disconnect(reason)`: request that the Room be closed. A close initiated by the user Room is delivered as a normal terminal state both online and in the local Mock: public `reason=game_completed`, `error_code=ROOM_CLOSED`, and it does not additionally trigger a client global error event. Pass a stable `game_completed` so local business code and debug logs stay consistent; custom text does not become a platform error category.
- `this.random()`, `this.randomInt(min, maxExclusive)`, `this.randomUint64()`: use the migratable host random sequence.
- `this.unixTimeMillis()`: read trusted UTC Unix milliseconds as a `bigint`. It is fixed within one lifecycle callback, and within the same Room it does not go backward across callbacks,
  migration, or failure recovery; use it only for event times and absolute deadlines.
- `this.doOrderV2(orderId, callback)` / `this.fulfill(writes)` (recommended): verify an ext-pay order, write the goods with `fulfill` inside the `allowed`
  callback and return `GrantResult.Granted`; the order completes only then, otherwise it can be delivered again later. The older `this.doOrder(orderId, callback)`
  remains as a fallback. Do not read or write `builda.`, and do not call `cloudEnqueue` / `cloudFlush` in the callback. The order is in
  `result.order`. `already_delivered` means it was already granted. See [Development guide "Server-side fulfillment of paid orders"](development-guide.md#server-side-fulfillment-of-paid-orders) for details.
- `this.cloudEnqueue(...)`: enqueue cloud variable set/increment/delete; on failure it throws `CloudStateError`. A type conflict is
  `schema-error` (Host rule; SDK ≥ 0.14.3 maps it correctly from jco `payload.tag`), and a WIT/ABI exception is `guest-abi`
  (usually impossible to inject deliberately online; see the responsibility table in the reference). **You must catch it inside the Room**; an uncaught exception closes the Room on the tick.
  `this.cloudReadCurrent` / `this.cloudReadManyCurrent` read current values; `this.cloudFlush(deadlineMs, callback)`
  A successful `cloudEnqueue` means the write is queued; when you need to confirm this batch of writes has taken effect, call `cloudFlush` and wait for `applied`. Existing snapshots are not refreshed automatically.
  `this.cloudLoadSnapshot(roleId, callback)` reads a role snapshot. `roleId` must use `client.userId`;
  the client SDK does not provide a player data API. The TypeScript local Mock can simulate in process; the Rust Mock mainly covers `fulfill` in the payment window. Neither passes itself off as production storage.

For complete examples in both languages, how to write verify probes, and the final acceptance checklist, see [Player data and payment fulfillment](room-cloud-state-and-payment.md).

The platform sets `this.context` before calling `onCreate` and `onRestore`; other lifecycle methods can read it directly. Host random numbers can be called in
all lifecycle methods such as `onCreate`, `onJoin`, and `onTick`; there is no tick-context restriction.

Never use Node.js APIs, arbitrary npm packages, network, files, databases, environment variables, `Math.random()`, `Date.now()`, or an uncontrolled
system clock. Advance gameplay elapsed time and countdowns with `onTick(deltaMs)`; never use Unix timestamps to advance physics simulation, generate unique IDs,
or decide replayable random results. Every loop must have an explicit upper bound, and `onTick` must not block or allocate without bound.
Accumulate `deltaMs` rather than counting calls: online `deltaMs` alternates at non-integer rates (60 Hz: 16, 17, 17) and missed ticks are made up in quick
succession; see [tick timing](development-guide-room.md#tick-timing).

The platform currently only observes regular CPU, fuel, and outbound byte budgets as online alerts and does not close a Room for crossing these observation thresholds; the sandbox still keeps
extreme protection against runaway callbacks occupying the execution thread for long periods, and structural boundaries such as memory, message size, Host command count, and output size still reject or
terminate out-of-bounds execution. Read the specific values only from [Room resource limits](resource-limits.md). Do not run heavy logic every tick during waiting, empty-Room, and lobby phases:
respond only to events such as join, leave, ready, Room lock, release, and countdown.
Prefer event-driven snapshots and state broadcasts; when periodic display is truly needed, keep it at no more than 4Hz and send only summaries or deltas. Use high-frequency sync only in the
playing phase, and every per-tick loop must be bounded by player count, object count, or a fixed upper limit. Complex physics, pathfinding,
large-scale object simulation, or full-state broadcasts should still lower the tick/snapshot frequency, or first confirm with the user to switch to a Rust Room.

When gameplay has produced an irreversible final settlement and the Room will not be reused, first broadcast the final result and save state, then wait for clients to receive the settlement and
actively leave the Room. Online, the platform closes the Room immediately after the last human's final `onLeave` returns (except up to 30 s while Room->Logic calls are still in flight), so finish all settlement, saving, and reporting no later than that `onLeave` (do not assume another `onTick` runs once the last human leaves); putting `closeOnNextTick` and a bounded `closeDeadlineMs` fallback in migratable state lets remaining-client fallback and local Mock teardown close on a subsequent tick.
`settlementId` must be determined by authoritative state such as the existing `roundId` and a monotonic settlement sequence number; it must not use system time. The fields and methods below should
be mapped to the current gameplay; in this close check, `players` contains human players who have not finally left, including temporarily disconnected players, and bot gameplay state should be stored separately:

```ts
type GameResult = {
  settlementId: string;
  winner: string;
};

type LifecycleState = {
  phase: "playing" | "finished";
  players: Record<string, { ready: boolean }>;
  finalResult: GameResult | null;
  closeDeadlineMs: number;
  closeOnNextTick: boolean;
};

/** Finish a match and start bounded reclamation; every win/loss, surrender, and timeout path calls this. */
private finishGame(result: GameResult): void {
  if (this.state.phase === "finished") return;
  this.state.phase = "finished";
  this.state.finalResult = result;
  this.state.closeDeadlineMs = 5_000;
  this.setState(this.state);
  this.broadcastJson("199", result);
}

/** Remove human players after their final Room leave; register the deferred close only after everyone has left. */
onLeave(client: Client): void {
  delete this.state.players[client.userId];
  if (this.state.phase === "finished" && Object.keys(this.state.players).length === 0) {
    this.state.closeOnNextTick = true;
  }
  this.setState(this.state);
}

/** Handle close first, then the settlement fallback, and only then advance gameplay still in progress. */
onTick(deltaMs: number): void {
  if (this.state.closeOnNextTick) {
    this.state.closeOnNextTick = false;
    this.disconnect("game_completed");
    return;
  }
  if (this.state.phase === "finished") {
    this.state.closeDeadlineMs = Math.max(0, this.state.closeDeadlineMs - deltaMs);
    if (this.state.closeDeadlineMs === 0) this.state.closeOnNextTick = true;
    return;
  }
  this.advanceGame(deltaMs);
}
```

After receiving message `199`, the client must first save the result, then automatically wait for the public SDK's active Room leave to succeed, and only then open the next matchmaking.
The close check must be at the start of `onTick`; never only set `phase = "finished"`, and never call `disconnect` in the same callback
that broadcasts the final message.

By default the SDK writes the complete `this.state` into the checkpoint as JSON, and the platform restores it. The gameplay's players, phase, score,
timers, settlement idempotency ID, and deferred close flag must all be placed in `state` and listed in `builda.online.json#roomTransfer.authoritativeState`.
Override `onCheckpoint`, `onRestore`, and `onActivated` only when the state format is upgraded or non-serializable derived objects need to be rebuilt after
restore. `onCheckpoint` must not send messages or modify Host state; switching of run location, routing, and client connections is always done by the platform.
Host random state is saved independently by the platform; do not generate random seeds yourself.

## Checkpoint and Restore (`onRestore`)

Migration and failure recovery instantiate a **fresh** Room instance and invoke `onRestore(context, snapshot, reason)` **without calling `onCreate` first**.
Until `onRestore` restores `this.state`, `this.state` is `undefined`. Never override `onRestore` to read or mutate `this.state` before restoring it, and never ignore `snapshot` in a stateful Room.

Choose one of these three patterns:

1. **Default restore (recommended)**: do not override `onRestore`. `Room.prototype.onRestore` validates `snapshot.schemaVersion === 1`, sets `this.context = context`, and decodes `this.state = decodeJson(snapshot.data)`.
2. **Default restore + reset transient fields**: call `super.onRestore(context, snapshot, reason)` **first**, then update transient fields on `this.state`:

```ts
onRestore(context: RoomContext, snapshot: RoomSnapshot, reason: ActivationReason): void {
  super.onRestore(context, snapshot, reason);
  for (const player of Object.values(this.state.players)) {
    player.online = false;
  }
}
```

3. **Custom checkpoint codec**: decode `snapshot.data`, validate `snapshot.schemaVersion`, and assign `this.context = context` and `this.state = ...` **before** reading `this.state`:

```ts
onCheckpoint(_reason: CheckpointReason): RoomSnapshot {
  return { schemaVersion: 2, data: encodeJson(this.state) };
}

onRestore(context: RoomContext, snapshot: RoomSnapshot, _reason: ActivationReason): void {
  if (snapshot.schemaVersion !== 2) {
    throw new Error(`Unsupported Room snapshot version: ${snapshot.schemaVersion}`);
  }
  this.context = context;
  this.state = decodeJson<DemoState>(snapshot.data);
}
```

### Static check coverage and boundaries

Both local `builda-online check` / `builda-online deploy` and the online Room builder run a static `onRestore` guard before building an artifact:

- **Blocked (`ROOM_ON_RESTORE_UNINITIALIZED_STATE`)**:
  - Reading, mutating, destructuring, spreading, or passing uninitialized `this.state` (directly or through a same-class helper method) before `super.onRestore(...)`, `this.state = ...`, or `this.setState(...)` — including 0-argument `onRestore()`, full-argument `onRestore(context, snapshot, reason)` ignoring `snapshot`, and reading `this.state` before a later `super.onRestore(...)`.
  - Overriding `onRestore` on a Room that uses `this.state` / `this.setState` elsewhere without calling `super.onRestore(...)` or assigning `this.state`.
- **Advisory warning only (`ROOM_ON_RESTORE_ADVISORY`, never blocks)**:
  - Patterns that cannot be statically decided: dynamic property writes (`this[key] = ...`), `Object.assign(this, ...)` / `Reflect.set(this, ...)`, passing `this` to an external helper, calling an unresolved method on `this`, partial-branch initialization, or assigning `this.state` without referencing `snapshot`.

### Existing project rebuild migration guide

Already-deployed online Room versions are not affected by this check. When rebuilding or redeploying an existing TypeScript Room that overrides `onRestore`:

1. Run `./.builda-online/bin/builda-online check --local --project-root . --room-source <path> --activity-config builda.online.json`.
2. If `ROOM_ON_RESTORE_UNINITIALIZED_STATE` is reported at `<file>:<line>`, either remove the unnecessary `onRestore` override, move `super.onRestore(context, snapshot, reason)` above all `this.state` reads/mutations, or decode `snapshot.data` into `this.state` before reading it.
3. Verify `onCheckpoint` -> fresh instance `onRestore` -> `onTick` in local tests (including invalid `schemaVersion` rejection), then run `builda-online deploy` to publish the rebuilt artifact.
