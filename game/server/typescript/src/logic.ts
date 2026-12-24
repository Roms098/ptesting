/**
 * Room -> Logic actor calls.
 *
 * A Room can run one command on a Logic actor: the Player actor of a player seated in this Room, or an Entity actor
 * whose command allows Room callers. Calls never block the Room: `logicOf(this).call` returns a call id at once and the
 * outcome arrives later in `Room.onLogicResult`, before `onTick` of a later tick. `logicOf(this).send` is
 * fire-and-forget.
 *
 * The handle is reached through the free function {@link logicOf}, not a `Room` field, so a Room subclass may declare
 * its own member named `logic` (or anything else) without affecting Logic calls.
 *
 * If `onLogicResult` throws, the exception propagates out of the tick like any other Room callback failure (online and
 * in the Mock the Room fails, the same as a panic in the Rust `Room::on_logic_result`). The result being delivered is
 * not delivered again; results that finished in the same tick but were not delivered yet stay queued and are
 * delivered first if the Room keeps running.
 *
 * Every call carries an idempotency key. Reusing a key with the same request returns the stored outcome instead of
 * running the command again, so retries never double-grant. When no key is given, the SDK generates one from the
 * trusted Room clock and a per-millisecond counter (`r<unix_ms>-<n>`). Pending outcomes are not carried across Room
 * transfer or recovery: keep call ids in Room state and reissue them with the same key after `onActivated`.
 */

import { toUint8Array } from "./bytes.ts";
import { currentRoomHost, decodeJson, encodeJson, unixTimeMillis } from "./host.ts";
import type { Room } from "./room.ts";

/** Largest `args` payload in bytes. */
export const LOGIC_MAX_ARGS_BYTES = 64 * 1024;
/** Longest idempotency key in characters. */
export const LOGIC_MAX_IDEMPOTENCY_KEY_LEN = 64;
/** Default deadline used when `deadlineMs` is 0 or omitted. */
export const LOGIC_DEFAULT_DEADLINE_MS = 10_000;
/** Largest accepted deadline. */
export const LOGIC_MAX_DEADLINE_MS = 60_000;
/** Most calls one Room may have in flight; more return `rate_limited`. */
export const LOGIC_MAX_IN_FLIGHT = 16;
/** Longest command name, actor type or actor id in UTF-8 bytes. */
export const LOGIC_MAX_NAME_BYTES = 256;

/** The actor a Room call addresses. */
export type LogicTarget =
  | { kind: "player"; roleId: string }
  | { kind: "entity"; actorType: string; actorId: string };

/** Builders for {@link LogicTarget}. */
export const LogicTarget = {
  /** Address the Player actor of a seated player by `client.roleId`. */
  player(roleId: string): LogicTarget {
    return { kind: "player", roleId };
  },
  /** Address an Entity actor; its command must allow Room callers. */
  entity(actorType: string, actorId: string): LogicTarget {
    return { kind: "entity", actorType, actorId };
  },
};

/** Options for one call or send. */
export type LogicCallOptions = {
  /** 1..64 visible ASCII characters without `|`. Omit to let the SDK generate one. */
  idempotencyKey?: string;
  /** 0 or omitted means the 10000 ms default; at most 60000. */
  deadlineMs?: number;
};

/** Stable snake_case error codes. `codec` is SDK-side only. */
export type LogicErrorCode =
  | "forbidden_target"
  | "game_blocked"
  | "logic_not_published"
  | "idempotency_mismatch"
  | "rate_limited"
  | "unavailable"
  | "expired"
  | "failed"
  | "rejected"
  | "unknown_command"
  | "invalid_request"
  | "codec";

/** Why a Logic call failed. `authorCode` is set for `rejected`, `detail` for `codec`. */
export type LogicError = {
  code: LogicErrorCode;
  authorCode?: string;
  detail?: string;
};

const RETRYABLE = new Set<LogicErrorCode>(["game_blocked", "rate_limited", "unavailable", "expired"]);

/** True when retrying the same request with the same idempotency key may succeed later. */
export function isRetryableLogicError(error: LogicError): boolean {
  return RETRYABLE.has(error.code);
}

/** Result of starting a call or send: the call id (its idempotency key) or a synchronous admission error. */
export type LogicStart = { ok: true; callId: string } | { ok: false; error: LogicError };

/** Raw command outcome. */
export type LogicOutcome = { ok: true; value: Uint8Array } | { ok: false; error: LogicError };

/** The outcome of one `call`, delivered to `Room.onLogicResult`. */
export class LogicCallResult {
  constructor(
    /** The call id returned by `call`; it is the idempotency key of the call. */
    readonly callId: string,
    readonly target: LogicTarget,
    readonly command: string,
    /** Raw result bytes returned by the command, or the error. */
    readonly outcome: LogicOutcome,
  ) {}

  /** True when the command succeeded. */
  get ok(): boolean {
    return this.outcome.ok;
  }

  /** Decode the command result as JSON. An empty result decodes as `null`. */
  json<T = unknown>(): { ok: true; value: T } | { ok: false; error: LogicError } {
    if (!this.outcome.ok) return { ok: false, error: this.outcome.error };
    try {
      return { ok: true, value: (this.outcome.value.length === 0 ? null : decodeJson<T>(this.outcome.value)) as T };
    } catch (error) {
      return { ok: false, error: { code: "codec", detail: String((error as { message?: unknown })?.message ?? error) } };
    }
  }
}

/** One validated request handed to the Host. Platform adapter boundary; not for game code. */
export type HostLogicRequest = {
  target: LogicTarget;
  command: string;
  args: Uint8Array;
  idempotencyKey: string;
  deadlineMs: number;
};

/** Host poll state of one call. Platform adapter boundary; not for game code. */
export type HostLogicPoll = { tag: "pending" } | { tag: "completed"; outcome: LogicOutcome };

/** Host side of Logic calls. Hosts without it answer every call with `unavailable`. */
export type LogicHost = {
  logicCallStart?(request: HostLogicRequest): { ok: true; handle: bigint } | { ok: false; error: LogicError };
  logicCallPoll?(handle: bigint): HostLogicPoll;
  logicSend?(request: HostLogicRequest): { ok: true } | { ok: false; error: LogicError };
};

type PendingCall = { handle: bigint; callId: string; target: LogicTarget; command: string };

const encoder = new TextEncoder();

/** True when `key` is 1..64 visible ASCII characters without `|`. */
export function isValidIdempotencyKey(key: string): boolean {
  if (typeof key !== "string" || key.length === 0 || key.length > LOGIC_MAX_IDEMPOTENCY_KEY_LEN) return false;
  for (let index = 0; index < key.length; index += 1) {
    const code = key.charCodeAt(index);
    if (code < 0x21 || code > 0x7e || code === 0x7c) return false;
  }
  return true;
}

function validName(value: unknown): boolean {
  return typeof value === "string" && value.length > 0 && encoder.encode(value).length <= LOGIC_MAX_NAME_BYTES;
}

function validTarget(target: LogicTarget): boolean {
  if (!target || typeof target !== "object") return false;
  if (target.kind === "player") return validName(target.roleId);
  if (target.kind === "entity") return validName(target.actorType) && validName(target.actorId);
  return false;
}

function logicHost(): LogicHost {
  return (currentRoomHost() ?? {}) as LogicHost;
}

/** Room handle for Logic calls; get the one of a Room with {@link logicOf}, e.g. `logicOf(this).call(...)`. */
export class RoomLogic {
  private pending: PendingCall[] = [];
  /** Finished calls not delivered yet, in start order; only non-empty after `onLogicResult` threw. */
  private ready: LogicCallResult[] = [];
  private keyLastMs: bigint | undefined;
  private keyCounter = 0;

  /** Call `command` on `target` with JSON `args`. The outcome arrives in `Room.onLogicResult` on a later tick. */
  call(target: LogicTarget, command: string, args?: unknown, options: LogicCallOptions = {}): LogicStart {
    const encoded = this.encodeArgs(args);
    if (!encoded.ok) return encoded;
    return this.callBytes(target, command, encoded.bytes, options);
  }

  /** `call` with an already-encoded payload. */
  callBytes(target: LogicTarget, command: string, args: Uint8Array, options: LogicCallOptions = {}): LogicStart {
    if (this.pending.length >= LOGIC_MAX_IN_FLIGHT) return { ok: false, error: { code: "rate_limited" } };
    const request = this.buildRequest(target, command, args, options);
    if (!request.ok) return request;
    const host = logicHost();
    if (!host.logicCallStart || !host.logicCallPoll) return { ok: false, error: { code: "unavailable" } };
    const started = host.logicCallStart(request.request);
    if (!started.ok) return { ok: false, error: started.error };
    this.pending.push({
      handle: started.handle,
      callId: request.request.idempotencyKey,
      target: request.request.target,
      command: request.request.command,
    });
    return { ok: true, callId: request.request.idempotencyKey };
  }

  /** Fire-and-forget: `ok` only means the request was accepted; the outcome is not reported. */
  send(target: LogicTarget, command: string, args?: unknown, options: LogicCallOptions = {}): LogicStart {
    const encoded = this.encodeArgs(args);
    if (!encoded.ok) return encoded;
    return this.sendBytes(target, command, encoded.bytes, options);
  }

  /** `send` with an already-encoded payload. */
  sendBytes(target: LogicTarget, command: string, args: Uint8Array, options: LogicCallOptions = {}): LogicStart {
    const request = this.buildRequest(target, command, args, options);
    if (!request.ok) return request;
    const host = logicHost();
    if (!host.logicSend) return { ok: false, error: { code: "unavailable" } };
    const sent = host.logicSend(request.request);
    if (!sent.ok) return { ok: false, error: sent.error };
    return { ok: true, callId: request.request.idempotencyKey };
  }

  /** Number of calls still waiting for their outcome (the same count as Rust `pending_calls`). */
  pendingCalls(): number {
    return this.pending.length;
  }

  /**
   * @internal Poll pending calls and deliver finished ones in start order. Called by the SDK before `onTick`.
   * A result is dequeued just before its delivery, so a throwing `deliver` loses neither that result's place nor the
   * later ones: they stay queued and are delivered first on the next drive.
   */
  drive(deliver: (result: LogicCallResult) => void): void {
    const host = logicHost();
    if (this.pending.length > 0 && host.logicCallPoll) {
      for (const pending of [...this.pending]) {
        const poll = host.logicCallPoll(pending.handle);
        if (poll.tag !== "completed") continue;
        const index = this.pending.indexOf(pending);
        if (index < 0) continue;
        this.pending.splice(index, 1);
        let outcome: LogicOutcome = poll.outcome;
        if (outcome.ok) {
          const normalized = toUint8Array(outcome.value);
          outcome = normalized
            ? { ok: true, value: normalized }
            : { ok: false, error: { code: "codec", detail: "Invalid byte buffer from logic host" } };
        }
        this.ready.push(new LogicCallResult(pending.callId, pending.target, pending.command, outcome));
      }
    }
    while (this.ready.length > 0) {
      const result = this.ready.shift() as LogicCallResult;
      deliver(result);
    }
  }

  /** @internal Forget pending and undelivered calls: Host handles belong to one Room generation. */
  discard(): void {
    this.pending = [];
    this.ready = [];
  }

  private encodeArgs(args: unknown): { ok: true; bytes: Uint8Array } | { ok: false; error: LogicError } {
    try {
      return { ok: true, bytes: args === undefined ? encodeJson(null) : encodeJson(args) };
    } catch (error) {
      return { ok: false, error: { code: "codec", detail: String((error as { message?: unknown })?.message ?? error) } };
    }
  }

  private buildRequest(
    target: LogicTarget,
    command: string,
    args: Uint8Array,
    options: LogicCallOptions,
  ): { ok: true; request: HostLogicRequest } | { ok: false; error: LogicError } {
    const deadlineMs = options.deadlineMs ?? 0;
    const normalizedArgs = toUint8Array(args);
    if (
      !validTarget(target)
      || !validName(command)
      || !normalizedArgs
      || normalizedArgs.length > LOGIC_MAX_ARGS_BYTES
      || !Number.isInteger(deadlineMs)
      || deadlineMs < 0
      || deadlineMs > LOGIC_MAX_DEADLINE_MS
    ) {
      return { ok: false, error: { code: "invalid_request" } };
    }
    let idempotencyKey: string;
    if (options.idempotencyKey !== undefined) {
      if (!isValidIdempotencyKey(options.idempotencyKey)) return { ok: false, error: { code: "invalid_request" } };
      idempotencyKey = options.idempotencyKey;
    } else {
      idempotencyKey = this.nextIdempotencyKey(unixTimeMillis());
    }
    const normalized: LogicTarget = target.kind === "player"
      ? { kind: "player", roleId: target.roleId }
      : { kind: "entity", actorType: target.actorType, actorId: target.actorId };
    return { ok: true, request: { target: normalized, command, args: normalizedArgs, idempotencyKey, deadlineMs } };
  }

  /** `r<unix_ms>-<n>`: the trusted Room clock never goes backwards and `n` counts calls within one millisecond. */
  private nextIdempotencyKey(nowMs: bigint): string {
    if (this.keyLastMs === undefined || nowMs > this.keyLastMs) {
      this.keyLastMs = nowMs;
      this.keyCounter = 0;
    } else {
      this.keyCounter += 1;
    }
    return `r${this.keyLastMs}-${this.keyCounter}`;
  }
}

/** Each Room's Logic handle; module-private so no Room member name is reserved for it. */
const roomLogics = new WeakMap<object, RoomLogic>();

/**
 * The Logic call handle of `room`, created on first use: `logicOf(this).call(...)` / `logicOf(this).send(...)`.
 * Outcomes of `call` arrive in `Room.onLogicResult`.
 */
export function logicOf(room: Room): RoomLogic {
  if (typeof room !== "object" || room === null) throw new TypeError("logicOf expects a Room instance");
  let logic = roomLogics.get(room);
  if (!logic) {
    logic = new RoomLogic();
    roomLogics.set(room, logic);
  }
  return logic;
}

/** @internal Forget the Room's pending Logic calls; creates nothing when the Room never used Logic. */
export function discardRoomLogic(room: object): void {
  roomLogics.get(room)?.discard();
}

/** @internal Deliver the Room's finished Logic calls; does nothing when the Room never used Logic. */
export function driveRoomLogic(room: object, deliver: (result: LogicCallResult) => void): void {
  roomLogics.get(room)?.drive(deliver);
}
