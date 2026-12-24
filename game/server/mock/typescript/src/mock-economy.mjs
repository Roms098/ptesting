/**
 * In-process Cloud State + fake order delivery for the local TypeScript Room Mock.
 * This is a local Host simulation for closed-loop verification, not production storage/ext-pay.
 */

function cloudError(code, message = code) {
  const error = new Error(message);
  error.payload = { tag: code };
  error.code = code;
  return error;
}

const MOCK_ORDER_PATTERN = /^mock_order\.([A-Za-z0-9_-]{1,64})\.[A-Za-z0-9_]+$/;

/** payId of a first-seen order: the saleId embedded by the Builda local client mock, else the orderId itself. */
export function mockOrderPayId(orderId) {
  const match = MOCK_ORDER_PATTERN.exec(String(orderId));
  return match ? match[1] : String(orderId);
}

/**
 * @param {{ orders?: Array<{ orderId: string, userId: string, payId: string }>}} [options]
 */
export function createMockEconomy(options = {}) {
  /** @type {Map<string, Map<string, { value: any, revision: bigint, schemaId: string, schemaVersion: number }>>} */
  const store = new Map();
  /** @type {Array<{ mutationId: string, roleId: string, key: string, orderHandle: bigint | null, apply: () => void }>} */
  let pending = [];
  // Like the platform, a queued ordinary write is applied in the background whether or not the Room ever flushes
  // or even still exists; cloudFlush only confirms it. fulfill writes wait for doOrderFinish so reward and order
  // completion are saved together.
  /** @type {Map<string, { mutationId: string, status: string, appliedGameVarsRevision?: bigint, appliedValueRevision?: bigint, reason?: string }>} */
  const outcomes = new Map();
  const MAX_OUTCOMES = 4096;
  let writeBackTimer = null;
  /** @type {Map<bigint, { status: string, maxLocalSequence?: bigint, items?: any[], reason?: string }>} */
  const flushHandles = new Map();
  /** @type {Map<bigint, { status: string, roleId?: string, entries?: any[], reason?: string }>} */
  const snapshotHandles = new Map();
  /** @type {Map<bigint, { orderId: string, userId: string, payId?: string, phase: string, roomState?: object }>} */
  const orderHandles = new Map();
  /** @type {Map<string, { userId: string, payId: string, completed: boolean }>} */
  const orders = new Map();
  let nextSequence = 1n;
  const targetRevisions = new Map();
  let nextHandle = 1n;
  let nextMutation = 1;
  let activeUserId = "";

  for (const [target, name] of [[store, "store"], [targetRevisions, "targetRevisions"], [orders, "orders"]]) {
    if (options.initial?.[name] instanceof Map) for (const [key, value] of options.initial[name]) target.set(key, value);
  }

  for (const entry of options.orders ?? []) {
    if (!entry?.orderId || !entry?.userId || !entry?.payId) continue;
    if (orders.has(String(entry.orderId))) continue;
    orders.set(String(entry.orderId), {
      userId: String(entry.userId),
      payId: String(entry.payId),
      completed: false,
    });
  }

  // A failed save must leave neither values nor a completed order in memory.
  function transaction(action, { rollbackOnError = false } = {}) {
    if (!options.save && !rollbackOnError) return action();
    const before = structuredClone({ store, targetRevisions, orders });
    const pendingBefore = pending.slice();
    try {
      const result = action();
      options.save?.();
      return result;
    } catch (error) {
      for (const [target, name] of [[store, "store"], [targetRevisions, "targetRevisions"], [orders, "orders"]]) {
        target.clear();
        for (const [key, value] of before[name]) target.set(key, value);
      }
      pending = pendingBefore;
      throw error;
    }
  }

  function roleMap(roleId) {
    let map = store.get(roleId);
    if (!map) {
      map = new Map();
      store.set(roleId, map);
    }
    return map;
  }

  function revisionKey(roleId, key) {
    return JSON.stringify([roleId, key]);
  }

  function currentRevision(roleId, key) {
    const revKey = revisionKey(roleId, key);
    return targetRevisions.get(revKey) ?? store.get(roleId)?.get(key)?.revision ?? 0n;
  }

  function createRoomState() {
    return {
      /** @type {Map<string, bigint>} */
      observedRevisions: new Map(),
      /** Players that left this Room and are retired once their queued writes settle. */
      leaving: new Set(),
      /** Joined players whose join snapshot is not installed yet (it installs after the join callback). */
      notReady: new Set(),
      /** Players registered in this Room (start roster or joined), until retired after a settled leave. */
      members: new Set(),
      /**
       * Order handle whose allowed callback is running in this Room; this Room's writes enqueued meanwhile are its
       * fulfill writes. Other Rooms never share it.
       */
      openOrderHandle: null,
    };
  }

  /** Bindings object -> Room state, so the Mock server can report membership without exposing it to the Guest. */
  const roomStates = new WeakMap();

  function hasPendingFor(roomState, roleId) {
    return pending.some((item) => item.roomState === roomState && item.roleId === roleId);
  }

  /** Like the join snapshot online: the Room's base revisions for this player become the current revisions. */
  function loadJoinSnapshot(roomState, roleId) {
    const prefix = JSON.stringify([roleId, ""]).slice(0, -2);
    for (const revKey of [...roomState.observedRevisions.keys()]) {
      if (revKey.startsWith(prefix)) roomState.observedRevisions.delete(revKey);
    }
    for (const [revKey, revision] of targetRevisions) {
      if (revKey.startsWith(prefix)) roomState.observedRevisions.set(revKey, revision);
    }
    for (const [key, record] of store.get(roleId) ?? []) {
      const revKey = revisionKey(roleId, key);
      if (!targetRevisions.has(revKey)) roomState.observedRevisions.set(revKey, record.revision);
    }
  }

  function clearRevisions(roomState, roleId) {
    const prefix = JSON.stringify([roleId, ""]).slice(0, -2);
    for (const revKey of [...roomState.observedRevisions.keys()]) {
      if (revKey.startsWith(prefix)) roomState.observedRevisions.delete(revKey);
    }
  }

  function retireIfSettled(roomState, roleId) {
    if (!roomState.leaving.has(roleId) || hasPendingFor(roomState, roleId)) return;
    roomState.leaving.delete(roleId);
    roomState.notReady.delete(roleId);
    roomState.members.delete(roleId);
    const prefix = JSON.stringify([roleId, ""]).slice(0, -2);
    for (const revKey of [...roomState.observedRevisions.keys()]) {
      if (revKey.startsWith(prefix)) roomState.observedRevisions.delete(revKey);
    }
  }

  /**
   * A player joined this Room. Like online, a fresh join requests a snapshot that is installed only after the
   * join callback returns: until then reads and increments are not-ready and set/delete use base 0 (they are not
   * rebased when the snapshot installs). A rejoin while this Room still has the player's queued writes keeps the
   * old cache (no refresh), as online.
   */
  function memberJoined(bindings, roleId) {
    const roomState = roomStates.get(bindings);
    if (!roomState) return;
    if (roomState.leaving.has(roleId) && hasPendingFor(roomState, roleId)) {
      roomState.leaving.delete(roleId);
      return;
    }
    roomState.leaving.delete(roleId);
    // A start-roster player already has this Room's snapshot (loaded while the Room started).
    if (roomState.members.has(roleId)) return;
    roomState.members.add(roleId);
    clearRevisions(roomState, roleId);
    roomState.notReady.add(roleId);
  }

  /**
   * A player in the Room's start roster: online, the Room registers them when it starts and loads their snapshot
   * during startup, so it is usually installed before onJoin (not guaranteed online; the Mock always has it ready).
   */
  function memberPreloaded(bindings, roleId) {
    const roomState = roomStates.get(bindings);
    if (!roomState || roomState.members.has(roleId)) return;
    roomState.members.add(roleId);
    loadJoinSnapshot(roomState, roleId);
  }

  /** Install pending join snapshots; the Mock server calls this after the join callback has returned. */
  function installJoinSnapshots(bindings) {
    const roomState = roomStates.get(bindings);
    if (!roomState) return;
    for (const roleId of [...roomState.notReady]) {
      roomState.notReady.delete(roleId);
      loadJoinSnapshot(roomState, roleId);
    }
  }

  function requireReady(roomState, roleId) {
    if (roomState.notReady.has(roleId)) {
      throw cloudError("not-ready", `the join snapshot for ${roleId} is not installed yet`);
    }
  }

  /** A player left this Room: once its queued writes settle, the cached revisions are dropped. */
  function memberLeft(bindings, roleId) {
    const roomState = roomStates.get(bindings);
    if (!roomState) return;
    roomState.leaving.add(roleId);
    retireIfSettled(roomState, roleId);
  }

  function snapshotEntry(key, record, revision = record.revision) {
    return {
      key,
      state: "live",
      valueRevision: revision,
      schemaId: record.schemaId,
      schemaVersion: record.schemaVersion,
      value: record.value,
    };
  }

  function setActiveUserId(userId) {
    activeUserId = userId ? String(userId) : "";
  }

  function registerOrder(orderId, userId, payId) {
    orders.set(String(orderId), {
      userId: String(userId),
      payId: String(payId),
      completed: orders.get(String(orderId))?.completed ?? false,
    });
  }

  function resolveOrder(orderId, owner) {
    const existing = orders.get(orderId);
    if (existing) return existing;
    // DX default: a first-seen orderId belongs to the player the Room is serving. A Builda local-mock order id
    // (mock_order.<saleId>.<suffix>) yields payId=saleId; any other id yields payId=orderId.
    if (!owner) return null;
    const created = { userId: owner, payId: mockOrderPayId(orderId), completed: false };
    orders.set(orderId, created);
    return created;
  }

  /** As online, a rejected write inside a doOrderV2 allowed callback means that delivery cannot complete. */
  function cloudEnqueueState(request, roomState) {
    try {
      return enqueueState(request, roomState);
    } catch (error) {
      const record = roomState.openOrderHandle === null ? null : orderHandles.get(roomState.openOrderHandle);
      if (record?.v2) record.fulfillRejected = true;
      throw error;
    }
  }

  function enqueueState(request, roomState) {
    const roleId = String(request.roleId ?? "");
    const key = String(request.key ?? "");
    const operation = request.operation;
    if (!roleId || !key) throw cloudError("schema-error", "roleId and key are required");
    if (key.startsWith("builda.")) {
      throw cloudError("schema-error", "platform cloud keys cannot be written by Guest");
    }
    if (operation === "increment") {
      requireReady(roomState, roleId);
      // Only a set or delete can change the type seen by this Room and delivery.
      // Keep the apply-time check too: another Room can write before the flush.
      const prior = pending.findLast((item) => item.roomState === roomState
        && item.roleId === roleId && item.key === key
        && (item.orderHandle === null || item.orderHandle === roomState.openOrderHandle)
        && (item.operation === "set" || item.operation === "delete"));
      const value = prior
        ? (prior.operation === "delete" ? undefined : prior.request.value)
        : store.get(roleId)?.get(key)?.value;
      if (value && value.tag !== "int64-value") {
        throw cloudError("schema-error", "increment requires int64");
      }
    }
    const localSequence = nextSequence++;
    const mutationId = `mut-${nextMutation++}`;
    const schemaId = String(request.schemaId ?? "");
    const schemaVersion = Number(request.schemaVersion ?? 0);
    const orderHandle = roomState.openOrderHandle;
    const revKey = revisionKey(roleId, key);
    // Capture this Room's base revision at enqueue time: the join snapshot or a later read/applied write.
    // Later snapshots never rebase an already-queued set/delete. A second set/delete on the same key
    // while an earlier one is still queued merges with it: it keeps the earlier base, so they conflict as a whole.
    let baseValueRevision = roomState.observedRevisions.get(revKey) ?? 0n;
    let chainedFromMutationId = null;
    if (operation === "set" || operation === "delete") {
      for (let index = pending.length - 1; index >= 0; index -= 1) {
        const previous = pending[index];
        if (
          previous.roomState === roomState
          && previous.roleId === roleId
          && previous.key === key
          && previous.orderHandle === orderHandle
          && ["set", "delete", "increment"].includes(previous.operation)
        ) {
          chainedFromMutationId = previous.mutationId;
          baseValueRevision = previous.baseValueRevision;
          break;
        }
      }
    }
    const item = {
      localSequence,
      mutationId,
      roleId,
      key,
      revKey,
      operation,
      request,
      schemaId,
      schemaVersion,
      orderHandle,
      roomState,
      baseValueRevision,
      chainedFromMutationId,
      apply(batchAdvanced) {
        const map = roleMap(roleId);
        if (operation === "set" && !request.value) throw cloudError("schema-error", "set requires a value");
        if (operation === "increment" && map.get(key) && map.get(key).value?.tag !== "int64-value") {
          throw cloudError("schema-error", "increment requires int64");
        }
        if (!["set", "increment", "delete"].includes(operation)) {
          throw cloudError("schema-error", `unsupported operation: ${operation}`);
        }
        const currentRev = currentRevision(roleId, key);
        if (operation === "set" || operation === "delete") {
          const expectedBase = item.chainedFromMutationId && batchAdvanced.has(item.chainedFromMutationId)
            ? batchAdvanced.get(item.chainedFromMutationId)
            : item.baseValueRevision;
          if (expectedBase !== currentRev) {
            throw cloudError(
              "version-conflict",
              `baseValueRevision mismatch for ${roleId}/${key}: expected ${expectedBase}, current ${currentRev}`,
            );
          }
        }
        const revision = currentRev + 1n;
        targetRevisions.set(revKey, revision);
        if (operation === "delete") {
          map.delete(key);
          return revision;
        }
        if (operation === "set") {
          map.set(key, {
            value: request.value,
            revision,
            schemaId,
            schemaVersion,
          });
          return revision;
        }
        if (operation === "increment") {
          const delta = request.delta ?? 0n;
          const current = map.get(key);
          const base = current?.value?.tag === "int64-value" ? current.value.val : 0n;
          map.set(key, {
            value: { tag: "int64-value", val: base + BigInt(delta) },
            revision,
            schemaId: current?.schemaId ?? schemaId,
            schemaVersion: current?.schemaVersion ?? schemaVersion,
          });
          return revision;
        }
        return revision;
      },
    };
    pending.push(item);
    if (orderHandle === null) scheduleWriteBack(0);
    return {
      localSequence,
      mutationId,
      disposition: "buffered",
    };
  }

  function scheduleWriteBack(delayMs) {
    if (writeBackTimer) return;
    writeBackTimer = setTimeout(() => {
      writeBackTimer = null;
      writeBack();
    }, delayMs);
  }

  function recordOutcome(item) {
    outcomes.set(item.mutationId, item);
    while (outcomes.size > MAX_OUTCOMES) outcomes.delete(outcomes.keys().next().value);
  }

  function commitAppliedRevisions(appliedUpdates, batchAdvanced) {
    for (const update of appliedUpdates) {
      update.roomState.observedRevisions.set(update.revKey, update.revision);
    }
    for (const remaining of pending) {
      if (remaining.chainedFromMutationId && batchAdvanced.has(remaining.chainedFromMutationId)) {
        remaining.baseValueRevision = batchAdvanced.get(remaining.chainedFromMutationId);
        remaining.chainedFromMutationId = null;
      }
    }
  }

  /** Apply every queued ordinary write. A write the Host rejects is dropped alone; a failed save is retried. */
  function writeBack() {
    const batch = pending.filter((item) => item.orderHandle === null);
    if (batch.length === 0) return true;
    const results = [];
    const appliedUpdates = [];
    const batchAdvanced = new Map();
    try {
      transaction(() => {
        pending = pending.filter((item) => item.orderHandle !== null);
        for (const item of batch) {
          try {
            const appliedValueRevision = item.apply(batchAdvanced);
            batchAdvanced.set(item.mutationId, appliedValueRevision);
            appliedUpdates.push({ roomState: item.roomState, revKey: item.revKey, revision: appliedValueRevision });
            results.push({ mutationId: item.mutationId, status: "applied", appliedGameVarsRevision: 0n, appliedValueRevision });
          } catch (error) {
            const code = error?.code ?? "rejected";
            const status = code === "version-conflict" ? "version-conflict" : "rejected";
            results.push({ mutationId: item.mutationId, status, reason: code });
          }
        }
      });
    } catch {
      scheduleWriteBack(1_000);
      return false;
    }
    commitAppliedRevisions(appliedUpdates, batchAdvanced);
    for (const result of results) recordOutcome(result);
    for (const item of batch) retireIfSettled(item.roomState, item.roleId);
    return true;
  }

  /** Decode bit-pattern values exactly like the Worker Host before reusing the ordinary enqueue path. */
  function fromBitsValue(value) {
    if (value?.tag === "int64-bits") {
      return { tag: "int64-value", val: BigInt.asIntN(64, BigInt(value.val)) };
    }
    if (value?.tag === "float64-bits") {
      const view = new DataView(new ArrayBuffer(8));
      view.setBigUint64(0, BigInt.asUintN(64, BigInt(value.val)));
      return { tag: "float64-value", val: view.getFloat64(0) };
    }
    return value;
  }

  function cloudEnqueueStateBits(request, roomState) {
    const { deltaBits, ...rest } = request;
    return cloudEnqueueState({
      ...rest,
      value: fromBitsValue(request.value),
      delta: deltaBits === undefined ? undefined : BigInt.asIntN(64, BigInt(deltaBits)),
    }, roomState);
  }

  function applyPending(handle) {
    // Ordinary writes may flush here, but another delivery must wait for its own finish.
    const batch = pending.filter((item) => item.orderHandle === null || item.orderHandle === handle);
    pending = pending.filter((item) => item.orderHandle !== null && item.orderHandle !== handle);
    const results = [];
    const appliedUpdates = [];
    const batchAdvanced = new Map();
    for (const item of batch) {
      const appliedValueRevision = item.apply(batchAdvanced);
      batchAdvanced.set(item.mutationId, appliedValueRevision);
      appliedUpdates.push({ roomState: item.roomState, revKey: item.revKey, revision: appliedValueRevision });
      results.push({ mutationId: item.mutationId, status: "applied", appliedGameVarsRevision: 0n, appliedValueRevision });
    }
    return { results, appliedUpdates, batchAdvanced };
  }

  function readCurrentValue(roleId, key) {
    const normalizedRoleId = String(roleId);
    const normalizedKey = String(key);
    const record = store.get(normalizedRoleId)?.get(normalizedKey);
    if (!record) return { tag: "not-found" };
    return { tag: "found", val: snapshotEntry(normalizedKey, record, currentRevision(normalizedRoleId, normalizedKey)) };
  }

  function cloudReadCurrent(roleId, key, roomState) {
    const normalizedRoleId = String(roleId);
    const normalizedKey = String(key);
    requireReady(roomState, normalizedRoleId);
    roomState.observedRevisions.set(
      revisionKey(normalizedRoleId, normalizedKey),
      currentRevision(normalizedRoleId, normalizedKey),
    );
    return withOpenFulfillWrites(roomState, normalizedRoleId, normalizedKey, readCurrentValue(normalizedRoleId, normalizedKey));
  }

  /**
   * As online, a read inside a doOrderV2 allowed callback sees that callback's fulfill writes; they are saved only if
   * the order completes. Another Room never sees them.
   */
  function withOpenFulfillWrites(roomState, roleId, key, read) {
    const { openOrderHandle } = roomState;
    if (openOrderHandle === null || !orderHandles.get(openOrderHandle)?.v2) return read;
    const writes = pending.filter((item) => item.orderHandle === openOrderHandle && item.roomState === roomState
      && item.roleId === roleId && item.key === key);
    if (writes.length === 0) return read;
    let entry = read.tag === "found" ? read.val : null;
    for (const item of writes) {
      const valueRevision = entry?.valueRevision ?? 0n;
      if (item.operation === "delete") {
        entry = null;
      } else if (item.operation === "set") {
        entry = { key, state: "live", valueRevision, schemaId: item.schemaId, schemaVersion: item.schemaVersion, value: item.request.value };
      } else if (item.operation === "increment") {
        const base = entry?.value?.tag === "int64-value" ? entry.value.val : 0n;
        entry = {
          key,
          state: "live",
          valueRevision,
          schemaId: entry?.schemaId ?? item.schemaId,
          schemaVersion: entry?.schemaVersion ?? item.schemaVersion,
          value: { tag: "int64-value", val: base + BigInt(item.request.delta ?? 0n) },
        };
      }
    }
    return entry ? { tag: "found", val: entry } : { tag: "not-found" };
  }

  function cloudReadManyCurrent(roleId, keys, roomState) {
    return (keys ?? []).map((key) => cloudReadCurrent(roleId, key, roomState));
  }

  function cloudFlushBarrier(_deadlineMs, roomState) {
    // Like online, a flush waits until every member of the Room has a ready snapshot.
    if (roomState.notReady.size > 0) throw cloudError("not-ready", "a Room member's join snapshot is not installed yet");
    const id = nextHandle++;
    // Covers this Room's ordinary writes queued so far; the result is reported on the next poll.
    const roomPending = pending.filter((item) => item.orderHandle === null && item.roomState === roomState);
    flushHandles.set(id, {
      status: "waiting",
      mutationIds: roomPending.map((item) => item.mutationId),
      maxLocalSequence: roomPending.length > 0 ? roomPending[roomPending.length - 1].localSequence : nextSequence - 1n,
    });
    return { id };
  }

  function cloudPollFlush(handle) {
    const id = typeof handle === "object" ? handle.id : handle;
    const record = flushHandles.get(id);
    if (!record) return { tag: "failed", val: { reason: "unknown-handle", items: [] } };
    if (record.status === "waiting") {
      if (record.mutationIds.some((mutationId) => !outcomes.has(mutationId)) && !writeBack()) {
        return { tag: "pending" };
      }
      const items = record.mutationIds.map((mutationId) =>
        outcomes.get(mutationId) ?? { mutationId, status: "expired" });
      const rejected = items.find((item) => item.status !== "applied");
      const final = rejected
        ? { status: "failed", reason: rejected.reason ?? rejected.status, items: items.map(({ reason, ...item }) => item) }
        : { status: "applied", maxLocalSequence: items.length > 0 ? record.maxLocalSequence : 0n, items };
      flushHandles.set(id, final);
    }
    const done = flushHandles.get(id);
    if (done.status === "applied") {
      return {
        tag: "applied",
        val: { maxLocalSequence: done.maxLocalSequence, items: done.items },
      };
    }
    if (done.status === "failed") {
      return { tag: "failed", val: { reason: done.reason ?? "failed", items: done.items ?? [] } };
    }
    return { tag: "pending" };
  }

  function cloudGetSnapshot(roleId) {
    const id = nextHandle++;
    snapshotHandles.set(id, { status: "ready", roleId: String(roleId) });
    return { id };
  }

  function cloudPollSnapshot(handle, roomState) {
    const id = typeof handle === "object" ? handle.id : handle;
    const record = snapshotHandles.get(id);
    if (!record) return { tag: "failed", val: { tag: "failed", val: "unknown-handle" } };
    if (record.status === "pending") return { tag: "pending" };
    const roleId = record.roleId;
    // A completed snapshot load is the player's ready snapshot for this Room.
    roomState.notReady.delete(roleId);
    const map = store.get(roleId) ?? new Map();
    const entries = [];
    const seenKeys = new Set();
    for (const [key, value] of map.entries()) {
      seenKeys.add(key);
      const rev = currentRevision(roleId, key);
      roomState.observedRevisions.set(revisionKey(roleId, key), rev);
      entries.push(snapshotEntry(key, value, rev));
    }
    for (const [revKey, rev] of targetRevisions.entries()) {
      const [entryRoleId, key] = JSON.parse(revKey);
      if (entryRoleId !== roleId || seenKeys.has(key)) continue;
      roomState.observedRevisions.set(revKey, rev);
      entries.push({
        key,
        state: "tombstone",
        valueRevision: rev,
        schemaId: "",
        schemaVersion: 0,
      });
    }
    return {
      tag: "ready",
      val: { gameVarsRevision: nextSequence - 1n, entries },
    };
  }

  /** Standalone use in tests: the active user simulates a message caller. */
  const standaloneScope = {
    caller: () => activeUserId,
  };

  /** Like online, order verification uses the sender of the current synchronous Room message. */
  function doOrderStart(orderId, _deadlineMs, roomState, scope = standaloneScope) {
    const caller = scope.caller();
    if (!caller) throw cloudError("no-authenticated-player");
    const id = nextHandle++;
    const key = String(orderId);
    const resolved = resolveOrder(key, caller);
    if (!resolved || resolved.userId !== caller) {
      orderHandles.set(id, { orderId: key, phase: "rejected" });
      return { id };
    }
    orderHandles.set(id, {
      orderId: key,
      userId: resolved.userId,
      payId: resolved.payId,
      phase: resolved.completed ? "completed" : "allowed",
      roomState,
    });
    return { id };
  }

  function doOrderPoll(handle) {
    const id = typeof handle === "object" ? handle.id : handle;
    const record = orderHandles.get(id);
    if (!record) return { tag: "unavailable" };
    if (record.phase === "pending") return { tag: "pending" };
    if (record.phase === "rejected") return { tag: "rejected" };
    if (record.phase === "completed") return { tag: "completed" };
    if (record.phase === "allowed") {
      // Another message may have completed this order between start and poll.
      if (orders.get(record.orderId)?.completed) {
        record.phase = "completed";
        return { tag: "completed" };
      }
      record.roomState.openOrderHandle = id;
      // The allowed callback and doOrderFinish run synchronously right after this poll.
      queueMicrotask(() => closeOrderWindow(record, id));
      return {
        tag: "allowed",
        val: { orderId: record.orderId, payId: record.payId },
      };
    }
    if (record.phase === "finished") return { tag: "completed" };
    return { tag: "unavailable" };
  }

  /** The allowed callback of this handle is over: its Room's later writes are ordinary writes again. */
  function closeOrderWindow(record, id) {
    if (record?.roomState?.openOrderHandle === id) record.roomState.openOrderHandle = null;
  }

  function doOrderFinish(handle, _deadlineMs, scope = standaloneScope) {
    const id = typeof handle === "object" ? handle.id : handle;
    const record = orderHandles.get(id);
    if (!record || record.phase !== "allowed") {
      throw cloudError("not-ready", "order finish requires an allowed delivery window");
    }
    closeOrderWindow(record, id);
    if (orders.get(record.orderId)?.completed) {
      // Its writes are not saved: the order was already delivered.
      pending = pending.filter((item) => item.orderHandle !== id);
      record.phase = "completed";
      return;
    }
    // Same result as online, but say so: a doOrder callback without fulfill completes the order with nothing granted.
    if (!pending.some((item) => item.orderHandle === id)) scope.completedWithoutFulfill?.(record.orderId);
    // Payment path: apply fulfill writes and complete the order in one save, without an explicit cloudFlush.
    let applied;
    transaction(() => {
      applied = applyPending(id);
      const order = orders.get(record.orderId);
      if (order) order.completed = true;
    }, { rollbackOnError: true });
    commitAppliedRevisions(applied.appliedUpdates, applied.batchAdvanced);
    for (const result of applied.results) recordOutcome(result);
    // Discard stale callbacks only after the winning save succeeds.
    const stale = pending.filter((item) => orderHandles.get(item.orderHandle)?.orderId === record.orderId);
    if (stale.length) {
      pending = pending.filter((item) => orderHandles.get(item.orderHandle)?.orderId !== record.orderId);
      for (const item of stale) retireIfSettled(item.roomState, item.roleId);
    }
    record.phase = "finished";
  }

  /**
   * doOrderV2: complete the order only when the callback granted and made fulfill writes. Otherwise discard those
   * writes and end the handle as unavailable; the order stays undelivered so a later doOrderV2 can deliver it again.
   */
  function doOrderV2Finish(handle, granted, deadlineMs, scope = standaloneScope) {
    const id = typeof handle === "object" ? handle.id : handle;
    const record = orderHandles.get(id);
    if (!record || record.phase !== "allowed") {
      throw cloudError("not-ready", "order finish requires an allowed delivery window");
    }
    // Another Room delivered this order first: like doOrderFinish, drop this handle's writes; nothing to report.
    if (orders.get(record.orderId)?.completed) {
      discardOrderHandle(id);
      return;
    }
    const hasWrites = pending.some((item) => item.orderHandle === id);
    if (granted === true && hasWrites && !record.fulfillRejected) {
      try {
        doOrderFinish(handle, deadlineMs);
      } catch (error) {
        // Like the Rust Mock: a failed save drops this handle's writes and leaves the order undelivered.
        discardOrderHandle(id);
        throw error;
      }
      return;
    }
    discardOrderHandle(id);
    const reason = granted !== true ? "not_granted" : record.fulfillRejected ? "fulfill_rejected" : "granted_without_fulfill";
    scope.notCompleted?.(record.orderId, reason);
  }

  /** Drop one order handle and its queued writes; players waiting only on those writes can leave the Room. */
  function discardOrderHandle(id) {
    closeOrderWindow(orderHandles.get(id), id);
    const dropped = pending.filter((item) => item.orderHandle === id);
    pending = pending.filter((item) => item.orderHandle !== id);
    orderHandles.delete(id);
    for (const item of dropped) retireIfSettled(item.roomState, item.roleId);
  }

  /** @param {{ caller: () => string, notCompleted?: (orderId: string, reason: string) => void, completedWithoutFulfill?: (orderId: string) => void }} [scope] the Room these bindings serve */
  function hostBindings(scope) {
    const roomState = createRoomState();
    const bindings = {
      cloudEnqueueState: (request) => cloudEnqueueState(request, roomState),
      cloudEnqueueStateBits: (request) => cloudEnqueueStateBits(request, roomState),
      cloudReadCurrent: (roleId, key) => cloudReadCurrent(roleId, key, roomState),
      cloudReadManyCurrent: (roleId, keys) => cloudReadManyCurrent(roleId, keys, roomState),
      cloudFlushBarrier: (deadlineMs) => cloudFlushBarrier(deadlineMs, roomState),
      cloudPollFlush,
      cloudGetSnapshot,
      cloudPollSnapshot: (handle) => cloudPollSnapshot(handle, roomState),
      doOrderStart: (orderId, deadlineMs) => doOrderStart(orderId, deadlineMs, roomState, scope),
      doOrderPoll,
      doOrderFinish: (handle, deadlineMs) => doOrderFinish(handle, deadlineMs, scope),
      doOrderV2Start: (orderId, deadlineMs) => {
        const handle = doOrderStart(orderId, deadlineMs, roomState, scope);
        const record = orderHandles.get(handle.id);
        if (record) record.v2 = true;
        return handle;
      },
      doOrderV2Poll: doOrderPoll,
      doOrderV2Finish: (handle, granted, deadlineMs) => doOrderV2Finish(handle, granted, deadlineMs, scope),
    };
    roomStates.set(bindings, roomState);
    return bindings;
  }

  return {
    snapshot() { return { store, targetRevisions, orders }; },
    playerDataAuthority: {
      isDirty(role) { return pending.some((p) => p.roleId === role); },
      read(role, key) {
        const record = store.get(role)?.get(key);
        let value = record?.value;
        if (value?.tag === "int64-value") value = { tag: "int64-bits", val: BigInt.asUintN(64, value.val) };
        if (value?.tag === "float64-value") { const b = new DataView(new ArrayBuffer(8)); b.setFloat64(0, value.val); value = { tag: "float64-bits", val: b.getBigUint64(0) }; }
        return { value, valueRevision: targetRevisions.get(revisionKey(role, key)) ?? record?.revision ?? 0n, schemaId: record?.schemaId ?? "", schemaVersion: record?.schemaVersion ?? 0 };
      },
      write(role, key, next) {
        transaction(() => {
          targetRevisions.set(revisionKey(role, key), next.valueRevision);
          if (next.value === undefined) roleMap(role).delete(key);
          else roleMap(role).set(key, { value: fromBitsValue(next.value), revision: next.valueRevision, schemaId: next.schemaId, schemaVersion: next.schemaVersion });
        });
      },
    },
    setActiveUserId,
    registerOrder,
    /** Apply queued ordinary writes now (shutdown); returns false when the save failed. */
    drainWrites() {
      if (writeBackTimer) { clearTimeout(writeBackTimer); writeBackTimer = null; }
      return writeBack();
    },
    hostBindings,
    memberJoined,
    memberPreloaded,
    installJoinSnapshots,
    memberLeft,
    /** Test helper: read applied cloud value. */
    debugRead(roleId, key) {
      return readCurrentValue(roleId, key);
    },
    /** Test helper: whether an order is completed. */
    debugOrderCompleted(orderId) {
      return orders.get(String(orderId))?.completed === true;
    },
  };
}
