import { AsyncDriver } from "./async-driver.ts";
import { PlayerData } from "./player-data.ts";
import { toUint8Array } from "./bytes.ts";
import { Client } from "./client.ts";
import { createRoomAndTransfer, roomSwitchOrigin, type RoomSwitchRequest } from "./room-switch.ts";
import {
  broadcast,
  broadcastJson,
  broadcastJsonOn,
  broadcastOn,
  closeRoom,
  decodeJson,
  encodeJson,
  lockRoom,
  log,
  patchState as hostPatchState,
  randomU64,
  releaseRoom,
  sendToUser,
  sendToUserJson,
  sendToUserJsonOn,
  sendToUserOn,
  setState as hostSetState,
  unixTimeMillis as hostUnixTimeMillis,
  cloudEnqueueState as hostCloudEnqueueState,
  cloudFlushBarrier as hostCloudFlushBarrier,
  cloudGetSnapshot as hostCloudGetSnapshot,
  cloudPollFlush as hostCloudPollFlush,
  cloudPollSnapshot as hostCloudPollSnapshot,
  cloudReadCurrent as hostCloudReadCurrent,
  cloudReadManyCurrent as hostCloudReadManyCurrent,
  doOrderFinish as hostDoOrderFinish,
  doOrderPoll as hostDoOrderPoll,
  doOrderStart as hostDoOrderStart,
  doOrderV2Finish as hostDoOrderV2Finish,
  doOrderV2Poll as hostDoOrderV2Poll,
  doOrderV2Start as hostDoOrderV2Start,
  GrantResult,
  CloudStateError,
} from "./host.ts";
import type {
  CloudBufferedReceipt,
  CloudCurrentRead,
  CloudFlushResult,
  CloudSnapshotResult,
  CloudWriteRequest,
  OrderDeliveryCallback,
  OrderDeliveryStatus,
  OrderDeliveryV2Callback,
  VerifiedOrder,
} from "./host.ts";
import {
  discardAsyncRuntimeGeneration,
  guardSyncUserReturn as guardSyncOutcome,
  runManagedTask,
} from "./async-runtime.ts";
import { ConfigTables } from "./config-tables.ts";
import { GameData } from "./game-data.ts";
import { GameLifecycle, type GameLifecycleRegistrar } from "./game-lifecycle.ts";
import { GameQueues, type GameQueueRegistrar, type GameQueueSyncError } from "./managed-queue.ts";
import { discardRoomLogic, driveRoomLogic, type LogicCallResult } from "./logic.ts";
import type {
  DisposeReason,
  JsonValue,
  ActivationReason,
  RoomContext,
  RoomSnapshot,
  RoomChannel,
  CheckpointReason,
} from "./types.ts";

export type MessageHandler = (client: Client, payload: Uint8Array) => void;

function orderDeliveryStatus(tag: string): Exclude<OrderDeliveryStatus, "allowed"> {
  switch (tag) {
    case "completed":
      return "already_delivered";
    case "manual-review":
      return "manual_review";
    case "unavailable":
    case "failed":
      return "unavailable";
    case "expired":
      return "expired";
    default:
      return "rejected";
  }
}

export abstract class Room<TState extends JsonValue = JsonValue> {
  state!: TState;
  context!: RoomContext;
  /** 平台注入的原始建房转场来源，重连和恢复不会改变。 */
  get switchOrigin() { return roomSwitchOrigin(this.context); }

  /** 创建独立房间并由平台和客户端 SDK 自动切换指定成员。 */
  protected createRoomAndTransfer(request: RoomSwitchRequest) { return createRoomAndTransfer(request); }
  private readonly handlers = new Map<string, MessageHandler>();
  private readonly orderCallbacks = new Map<bigint, OrderDeliveryCallback | undefined>();
  private readonly orderV2Callbacks = new Map<bigint, OrderDeliveryV2Callback | undefined>();
  private readonly flushCallbacks = new Map<bigint, ((result: CloudFlushResult) => void) | undefined>();
  private readonly snapshotCallbacks = new Map<bigint, ((result: CloudSnapshotResult) => void) | undefined>();
  private currentVerifiedOrder?: VerifiedOrder;
  /** Shared game objects, sorted index, queue, and counters. Calls return Operation handles. */
  readonly gameData = new GameData();
  /** Read-only dynamic config tables, read by name. */
  readonly config = new ConfigTables();
  readonly playerData = new PlayerData();
  /** Minute-level platform periodic handlers (explicit registration). */
  readonly gameLifecycle = new GameLifecycle();
  /** Durable Host-managed queues, explicitly configured by the Room author. */
  readonly gameQueues = new GameQueues();

  constructor() {
    const restoreImpl = this.onRestore;
    if (typeof restoreImpl === "function") {
      Object.defineProperty(this, "onRestore", {
        value(this: Room<TState>, context: RoomContext, snapshot: RoomSnapshot, reason: ActivationReason): void {
          const normalizedData = toUint8Array(snapshot?.data);
          if (!normalizedData) {
            throw new TypeError("Room snapshot data must be a Uint8Array");
          }
          const normalizedSnapshot: RoomSnapshot =
            normalizedData === snapshot.data ? snapshot : { ...snapshot, data: normalizedData };
          return restoreImpl.call(this, context, normalizedSnapshot, reason);
        },
        writable: true,
        configurable: true,
        enumerable: false,
      });
    }
  }

  /** Register a handler for the given message type; must be registered in the constructor so it is re-established on migration restore. */
  protected onMessage(messageType: string, handler: MessageHandler): void {
    if (!messageType || this.handlers.has(messageType)) {
      throw new Error(`Duplicate or invalid Room message type: ${messageType}`);
    }
    this.handlers.set(messageType, handler);
  }

  /** Set the full authoritative state and broadcast it to clients. */
  protected setState(state: TState): void {
    this.state = state;
    hostSetState(state);
  }

  /** Submit a state patch; you must still update this.state accordingly. */
  protected patchState(patch: Partial<TState>): void {
    hostPatchState(patch);
  }

  /** Broadcast a reliable binary message. */
  protected broadcast(messageType: string, payload: Uint8Array): void {
    broadcast(messageType, payload);
  }

  /** Broadcast a binary message over the given standard channel. */
  protected broadcastOn(channel: RoomChannel, messageType: string, payload: Uint8Array): void {
    broadcastOn(channel, messageType, payload);
  }

  /** Broadcast a reliable JSON convenience message. */
  protected broadcastJson(messageType: string, payload: unknown): void { broadcastJson(messageType, payload); }

  /** Broadcast a JSON convenience message over the given standard channel. */
  protected broadcastJsonOn(channel: RoomChannel, messageType: string, payload: unknown): void { broadcastJsonOn(channel, messageType, payload); }

  /** Send a binary message to the current connection of the given User ID over the reliable gameplay channel. */
  protected sendToUser(userId: string, messageType: string, payload: Uint8Array): void {
    sendToUser(userId, messageType, payload);
  }

  /** Send a binary message to the current connection of the given User ID over the given standard channel. */
  protected sendToUserOn(channel: RoomChannel, userId: string, messageType: string, payload: Uint8Array): void {
    sendToUserOn(channel, userId, messageType, payload);
  }

  /** Send a reliable JSON convenience message to the current connection of the given User ID. */
  protected sendToUserJson(userId: string, messageType: string, payload: unknown): void { sendToUserJson(userId, messageType, payload); }

  /** Send a JSON convenience message to the current connection of the given User ID over the given standard channel. */
  protected sendToUserJsonOn(channel: RoomChannel, userId: string, messageType: string, payload: unknown): void { sendToUserJsonOn(channel, userId, messageType, payload); }

  /** Write a bounded Room log that is visible locally and briefly queryable online. */
  protected log(level: "debug" | "info" | "warn" | "error", message: string): void {
    log(level, message);
  }

  /** Ask the platform to close the current Room. */
  protected disconnect(reason: string): void {
    closeRoom(reason);
  }

  /** Lock the Room, stopping new players from public matchmaking and Room invites. */
  protected lockRoom(): void {
    lockRoom();
  }

  /** Unlock the Room, allowing public matchmaking and Room invites again while it still has capacity. */
  protected releaseRoom(): void {
    releaseRoom();
  }

  /** Return a full host u64 random value; the random sequence migrates with the Room snapshot. */
  protected randomUint64(): bigint {
    return randomU64();
  }

  /** Return a 53-bit random fraction in [0, 1). */
  protected random(): number {
    return Number(this.randomUint64() >> 11n) / 9_007_199_254_740_992;
  }

  /** Return an unbiased integer in [minimum, maximumExclusive). */
  protected randomInt(minimum: number, maximumExclusive: number): number {
    if (!Number.isSafeInteger(minimum) || !Number.isSafeInteger(maximumExclusive) || maximumExclusive <= minimum) {
      throw new RangeError("randomInt requires a valid safe-integer range");
    }
    const width = BigInt(maximumExclusive) - BigInt(minimum);
    const limit = (1n << 64n) - ((1n << 64n) % width);
    let value = this.randomUint64();
    while (value >= limit) {
      value = this.randomUint64();
    }
    return Number(BigInt(minimum) + (value % width));
  }

  /** Get UTC Unix milliseconds sampled by the trusted host, never going backwards for the current Room. */
  protected unixTimeMillis(): bigint {
    return hostUnixTimeMillis();
  }

  /**
   * Verify an existing ext-pay order directly in the authenticated player's synchronous `onMessage` handler.
   * Calls after an await or from other callbacks lack the player identity. `allowed` permits fulfillment.
   * The Host reserves cross-Room claims and marks delivery complete after the writes are applied.
   */
  protected doOrder(orderId: string, callback: OrderDeliveryCallback): void {
    const handle = hostDoOrderStart(orderId, 10_000);
    this.orderCallbacks.set(handle.id, callback);
  }

  /**
   * Recommended payment delivery. On `allowed`, grant goods with `fulfill` only and synchronously return
   * `GrantResult.Granted`. The order completes only when the callback returns `GrantResult.Granted` and at least one
   * `fulfill` write was made; otherwise nothing is recorded and the order can be delivered again later, so the callback
   * may run more than once and must have no other side effects. A thrown error or any other return value counts as
   * `GrantResult.NotGranted`.
   */
  protected doOrderV2(orderId: string, callback: OrderDeliveryV2Callback): void {
    const handle = hostDoOrderV2Start(orderId, 10_000);
    this.orderV2Callbacks.set(handle.id, callback);
  }

  /**
   * Write goods within the payment window. Only call this inside the `allowed` callback of `doOrder`; do not add the `builda.` prefix, and do not also call
   * `cloudEnqueue` / `cloudFlush`.
   */
  protected fulfill(writes: CloudWriteRequest[]): CloudBufferedReceipt[] {
    if (!this.currentVerifiedOrder) {
      throw new CloudStateError("not-ready", "fulfill is only allowed inside a doOrder allowed callback");
    }
    return writes.map((write) => {
      if (write.key.startsWith("builda.")) {
        throw new CloudStateError("schema-error", "platform cloud keys cannot be written by Guest");
      }
      return hostCloudEnqueueState(write);
    });
  }

  /** A successful cloudEnqueue means the write is queued; flush and wait for applied only when you need to confirm the batch has taken effect. Inside payment callbacks use fulfill only. */
  protected cloudEnqueue(request: CloudWriteRequest): CloudBufferedReceipt {
    if (this.currentVerifiedOrder) {
      throw new CloudStateError("not-ready", "cloudEnqueue is forbidden inside a doOrder callback; use fulfill");
    }
    if (request.key.startsWith("builda.")) {
      throw new CloudStateError("schema-error", "platform cloud keys cannot be written by Guest");
    }
    return hostCloudEnqueueState(request);
  }

  /** Read the current cloud variable of a single key. */
  protected cloudReadCurrent(roleId: string, key: string): CloudCurrentRead {
    return hostCloudReadCurrent(roleId, key);
  }

  /** Read the current cloud variables of multiple keys in one batch. */
  protected cloudReadManyCurrent(roleId: string, keys: string[]): CloudCurrentRead[] {
    return hostCloudReadManyCurrent(roleId, keys);
  }

  /** Wait for applied when you need to confirm the batch has taken effect; the result arrives via callback on a later tick. Must not be called inside payment callbacks. */
  protected cloudFlush(deadlineMs: number, callback: (result: CloudFlushResult) => void): void {
    if (this.currentVerifiedOrder) {
      throw new CloudStateError("not-ready", "cloudFlush is forbidden inside a doOrder callback");
    }
    const handleId = hostCloudFlushBarrier(deadlineMs);
    this.flushCallbacks.set(handleId, callback);
  }

  /** Read a role's cloud variable snapshot; the result arrives via callback on a later tick. */
  protected cloudLoadSnapshot(roleId: string, callback: (result: CloudSnapshotResult) => void): void {
    const handleId = hostCloudGetSnapshot(roleId);
    this.snapshotCallbacks.set(handleId, callback);
  }

  private readonly asyncDriver = new AsyncDriver();

  /** @internal: independent safe point; does not invoke gameplay or legacy callbacks. */
  public driveAsync(): boolean { return this.asyncDriver.drive(this.gameData, this.playerData); }

  /**
   * Called by the platform adapter before the user's onTick. Each call advances at most 16 operations and 4 update callbacks.
   * Does not change the existing call sites of driveCloudCallbacks / driveOrderCallbacks.
   */
  public driveGameData(): void {
    this.config.nextTick();
    this.gameData.drive();
    this.playerData.drive();
  }

  /** Platform adapter: advances Game Lifecycle claims, handlers and completion reports. */
  public driveGameLifecycle(): void {
    this.gameLifecycle.drive((work) => this.runAsync(work));
    this.gameQueues.drive((work) => this.runAsync(work));
  }

  /**
   * Load entry shared by onCreate / onRestore: reloads the {@link configureGameLifecycle} registrations, then syncs the Host.
   * Authors only override configureGameLifecycle; do not write register calls in both onCreate and onRestore.
   */
  public loadGameLifecycleRegistrations():
    | { ok: true }
    | { ok: false; error: import("./game-lifecycle-abi.ts").GameLifecycleSyncError } {
    this.gameLifecycle.resetAuthorRegistrations();
    this.configureGameLifecycle(this.gameLifecycle.asRegistrar());
    return this.gameLifecycle.syncRegistrationsToHost();
  }

  /** Shared create/restore registration entry for all Host-driven Room capabilities. */
  public loadGameRegistrations():
    | { ok: true }
    | { ok: false; error: import("./game-lifecycle-abi.ts").GameLifecycleSyncError | GameQueueSyncError } {
    this.gameLifecycle.resetAuthorRegistrations();
    this.configureGameLifecycle(this.gameLifecycle.asRegistrar());
    this.gameQueues.resetAuthorRegistrations();
    this.configureGameQueues(this.gameQueues.asRegistrar());
    const lifecycle = this.gameLifecycle.syncRegistrationsToHost();
    if (!lifecycle.ok) return lifecycle;
    return this.gameQueues.syncRegistrationsToHost();
  }

  /** Override to declare minute-level handlers; the SDK calls it on both the create and restore paths. */
  protected configureGameLifecycle(_registrar: GameLifecycleRegistrar): void {}

  /** Override to register durable queue handlers; called on both create and restore. */
  protected configureGameQueues(_registrar: GameQueueRegistrar): void {}

  /** Drops local handles on a new Room generation, restore or destroy. Handles cannot move to the next generation. */
  public discardGameDataGeneration(): void {
    this.gameData.discard();
    this.playerData.discard();
    this.gameLifecycle.discard();
    this.gameQueues.discard();
    discardRoomLogic(this);
    discardAsyncRuntimeGeneration();
  }

  /** Only for the platform adapter to advance at a tick safe point; game logic must not call it directly. */
  public driveCloudCallbacks(): void {
    for (const [id, callback] of [...this.flushCallbacks]) {
      const result = hostCloudPollFlush(id);
      if (result === "pending") continue;
      this.flushCallbacks.delete(id);
      callback?.(result);
    }
    for (const [id, callback] of [...this.snapshotCallbacks]) {
      const result = hostCloudPollSnapshot(id);
      if (result === "pending") continue;
      this.snapshotCallbacks.delete(id);
      callback?.(result);
    }
  }

  /** Only for the platform adapter: delivers finished Logic calls to onLogicResult before onTick. */
  public driveLogicResults(): void {
    driveRoomLogic(this, (result) => {
      guardSyncOutcome("logic-result", this.onLogicResult(result) as unknown);
    });
  }

  /** Only for the platform adapter to advance at a tick safe point; not to be called directly by game logic. */
  public driveOrderCallbacks(): void {
    for (const [id, callback] of [...this.orderCallbacks]) {
      const handle = { id };
      const result = hostDoOrderPoll(handle);
      if (result.tag === "pending") continue;
      if (result.tag === "allowed") {
        if (!callback) continue;
        this.orderCallbacks.set(id, undefined);
        this.currentVerifiedOrder = result.val;
        try {
          callback({ status: "allowed", order: result.val });
        } finally {
          this.currentVerifiedOrder = undefined;
        }
        try {
          hostDoOrderFinish(handle, 10_000);
        } catch {
          // The Host has moved the unconfirmable idempotency marker to manual review; a diagnostic result must not kill the Room.
        }
        continue;
      }
      this.orderCallbacks.delete(id);
      callback?.({ status: orderDeliveryStatus(result.tag) });
    }
    this.driveOrderV2Callbacks();
  }

  /** doOrderV2: only an exact `GrantResult.Granted` is reported as granted; finish is called once per handle. */
  private driveOrderV2Callbacks(): void {
    for (const [id, callback] of [...this.orderV2Callbacks]) {
      const handle = { id };
      const result = hostDoOrderV2Poll(handle);
      if (result.tag === "pending") continue;
      if (result.tag === "allowed") {
        if (!callback) continue;
        this.orderV2Callbacks.set(id, undefined);
        const granted = this.runOrderV2Callback(callback, result.val);
        try {
          hostDoOrderV2Finish(handle, granted, 10_000);
        } catch {
          // The Host ends the order as retryable; a diagnostic result must not kill the Room.
        }
        continue;
      }
      this.orderV2Callbacks.delete(id);
      callback?.({ status: orderDeliveryStatus(result.tag) });
    }
  }

  private runOrderV2Callback(callback: OrderDeliveryV2Callback, order: VerifiedOrder): boolean {
    let value: unknown;
    this.currentVerifiedOrder = order;
    try {
      value = callback({ status: "allowed", order });
    } catch (error) {
      log("error", `doOrderV2 callback threw; treated as GrantResult.NotGranted and the order can be retried: ${String((error as Error)?.message ?? error)}`);
      return false;
    } finally {
      this.currentVerifiedOrder = undefined;
    }
    if (value === GrantResult.Granted) return true;
    if (value !== GrantResult.NotGranted) {
      log("warn", "invalid_grant_result: doOrderV2 callback must synchronously return GrantResult.Granted or GrantResult.NotGranted; treated as GrantResult.NotGranted");
    }
    return false;
  }

  /**
   * Registers a bounded background async task (limit 32). Call it explicitly inside a synchronous lifecycle or message handler;
   * pass a lazy factory (`() => Promise<...>`), and do not start async work before a slot is taken;
   * false means capacity is full and `work` will not be called. Lifecycle hooks stay synchronous and must not return a Promise.
   */
  public runAsync(work: () => Promise<void>): boolean {
    return runManagedTask(work);
  }

  /** Platform adapter: checks for a thenable after a synchronous user hook; throws a fixed Error and does not run it. */
  public static guardSyncUserReturn<T>(kind: string, outcome: T): T {
    return guardSyncOutcome(kind, outcome);
  }

  /** Dispatches a user message already parsed by the platform adapter layer; only the platform runtime adapter calls it. */
  public dispatchMessage(client: Client, messageType: string, payload: Uint8Array): void {
    const handler = this.handlers.get(messageType);
    if (!handler) return;
    const normalized = toUint8Array(payload);
    if (!normalized) throw new TypeError("Message payload must be a Uint8Array");
    const outcome = handler(client, normalized) as unknown;
    Room.guardSyncUserReturn("message-handler", outcome);
  }

  /** Platform adapter helper (Mock / Online). */
  invokeSyncUserHook(kind: string, hook: () => void): void {
    guardSyncOutcome(kind, hook() as unknown);
  }

  /**
   * Initializes business state when a new Room is created. It must finish synchronously; for async initialization call `runAsync` explicitly inside the method.
   * Must not return a Promise (the platform adapter reports an error for a thenable).
   */
  abstract onCreate(context: RoomContext): void;

  /** Update game state when a player joins. */
  onJoin(_client: Client): void {}

  /** The player is temporarily disconnected; the Seat is kept, so do not run final leave cleanup here. */
  onDisconnect(_client: Client, _reason: string, _reconnectDeadlineAtMillis: bigint): void {}

  /** The player reconnected within the grace period. */
  onReconnect(_client: Client): void {}

  /** Update game state when a player leaves. */
  onLeave(_client: Client, _reason: string): void {}

  /** Advances authoritative logic on a fixed tick; synchronous, must not return a Promise. */
  onTick(_deltaMs: number): void {}

  /** Produces the full Room state at a consistent tick boundary; synchronous, must not return a Promise or modify Host state. */
  onCheckpoint(_reason: CheckpointReason): RoomSnapshot {
    return { schemaVersion: 1, data: encodeJson(this.state) };
  }

  /** Restores state from a JSON checkpoint by default; synchronous, must not return a Promise; the restore path does not call onCreate. */
  onRestore(context: RoomContext, snapshot: RoomSnapshot, _reason: ActivationReason): void {
    const normalizedData = toUint8Array(snapshot?.data);
    if (!normalizedData) {
      throw new TypeError("Room snapshot data must be a Uint8Array");
    }
    if (snapshot.schemaVersion !== 1) {
      throw new Error(`Unsupported Room snapshot version: ${snapshot.schemaVersion}`);
    }
    if (normalizedData !== snapshot.data) {
      snapshot = { ...snapshot, data: normalizedData };
    }
    this.context = context;
    this.state = decodeJson<TState>(snapshot.data);
  }

  /**
   * Receives the outcome of each `logicOf(this).call`, before `onTick` of a later tick; synchronous. If it throws, the
   * tick fails like any Room callback (as a Rust panic does); results not delivered yet are kept for the next tick.
   */
  onLogicResult(_result: LogicCallResult): void {}

  /** Notify user logic after the Directory commits a new generation. */
  onActivated(_reason: ActivationReason): void {}

  /** Releases user state before the Room is destroyed; synchronous, must not return a Promise. */
  onDispose(_reason: DisposeReason): void {}
}
