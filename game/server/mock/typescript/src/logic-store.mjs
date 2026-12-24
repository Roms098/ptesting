// Scriptable in-process fake Logic for the TypeScript Room Mock.
//
// The Scenario `logic` section scripts one reply per command:
//
//   "logic": {
//     "delay_ticks": 1,
//     "commands": {
//       "grantMatchReward": { "result": { "coins": 150 } },
//       "recordResult": { "error": "rejected", "author_code": "season_closed" }
//     }
//   }
//
// Commands that are not scripted return `unknown_command`; `"unavailable": true` makes every call return
// `unavailable`, like a game without Logic. The fake applies the same request checks as online (seated Player
// targets, key format, payload and deadline limits, in-flight bound, idempotent replay and mismatch). It runs no
// Logic code and stores nothing outside the process.

const MAX_ARGS_BYTES = 64 * 1024;
const MAX_DEADLINE_MS = 60_000;
const MAX_IN_FLIGHT = 16;
const ERROR_CODES = new Set([
  "forbidden_target",
  "game_blocked",
  "logic_not_published",
  "idempotency_mismatch",
  "rate_limited",
  "unavailable",
  "expired",
  "failed",
  "rejected",
  "unknown_command",
  "invalid_request",
]);
const CONFIG_KEYS = new Set(["delay_ticks", "unavailable", "commands"]);
const REPLY_KEYS = new Set(["result", "error", "author_code"]);
const encoder = new TextEncoder();

/** Normalize and check the Scenario `logic` section; unknown keys and error codes are rejected. */
export function parseLogicConfig(value) {
  const section = value ?? {};
  if (typeof section !== "object" || Array.isArray(section)) throw new Error("Scenario logic must be an object");
  for (const key of Object.keys(section)) {
    if (!CONFIG_KEYS.has(key)) throw new Error(`Scenario logic: unknown key ${key}`);
  }
  const delayTicks = section.delay_ticks ?? 0;
  if (!Number.isInteger(delayTicks) || delayTicks < 0) throw new Error("Scenario logic delay_ticks must be a non-negative integer");
  const commands = new Map();
  for (const [command, reply] of Object.entries(section.commands ?? {})) {
    if (!reply || typeof reply !== "object" || Array.isArray(reply)) throw new Error(`Scenario logic command ${command} must be an object`);
    for (const key of Object.keys(reply)) {
      if (!REPLY_KEYS.has(key)) throw new Error(`Scenario logic command ${command}: unknown key ${key}`);
    }
    if (reply.error !== undefined && !ERROR_CODES.has(reply.error)) {
      throw new Error(`Scenario logic command ${command}: unknown error code ${reply.error}`);
    }
    commands.set(command, reply);
  }
  return { delayTicks, unavailable: section.unavailable === true, commands };
}

function isValidKey(key) {
  if (typeof key !== "string" || key.length === 0 || key.length > 64) return false;
  for (let index = 0; index < key.length; index += 1) {
    const code = key.charCodeAt(index);
    if (code < 0x21 || code > 0x7e || code === 0x7c) return false;
  }
  return true;
}

function targetKey(target) {
  return JSON.stringify(target.kind === "player" ? ["player", target.roleId] : ["entity", target.actorType, target.actorId]);
}

function sameBytes(left, right) {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) if (left[index] !== right[index]) return false;
  return true;
}

function scriptedError(reply) {
  return reply.error === "rejected"
    ? { code: "rejected", authorCode: reply.author_code ?? "rejected" }
    : { code: reply.error };
}

/**
 * Fake Logic owned by one local Room. `isSeated(roleId)` reports whether a role may be targeted as a Player actor;
 * `write` receives one structured line per call without payloads.
 */
export function createMockLogic(config, isSeated, write = (line) => process.stdout.write(line)) {
  let nextHandle = 0n;
  const pending = new Map();
  const outcomes = new Map();

  function log(kind, request, outcome) {
    write(`${JSON.stringify({
      level: "info",
      operation: "room_mock_logic",
      kind,
      command: request.command,
      target_kind: request.target.kind,
      result: outcome.ok ? "ok" : outcome.error.code,
    })}\n`);
  }

  /** Admission checks, run before anything is recorded; a failure is synchronous and never stored. */
  function admit(request) {
    if (config.unavailable) return { code: "unavailable" };
    if (!isValidKey(request.idempotencyKey) || request.args.length > MAX_ARGS_BYTES || request.deadlineMs > MAX_DEADLINE_MS) {
      return { code: "invalid_request" };
    }
    if (request.target.kind === "player" && !isSeated(request.target.roleId)) return { code: "forbidden_target" };
    return undefined;
  }

  /** Run one scripted Turn with idempotent replay; every scripted outcome is stored under the key. */
  function run(request) {
    const stored = outcomes.get(request.idempotencyKey);
    const signature = { target: targetKey(request.target), command: request.command, args: request.args };
    if (stored) {
      const same = stored.signature.target === signature.target
        && stored.signature.command === signature.command
        && sameBytes(stored.signature.args, signature.args);
      return same ? stored.outcome : { ok: false, error: { code: "idempotency_mismatch" } };
    }
    const reply = config.commands.get(request.command);
    let outcome;
    if (!reply) outcome = { ok: false, error: { code: "unknown_command" } };
    else if (reply.error !== undefined) outcome = { ok: false, error: scriptedError(reply) };
    else outcome = { ok: true, value: encoder.encode(JSON.stringify(reply.result ?? null)) };
    outcomes.set(request.idempotencyKey, { signature: { ...signature, args: new Uint8Array(request.args) }, outcome });
    return outcome;
  }

  return {
    logicCallStart(request) {
      if (pending.size >= MAX_IN_FLIGHT) {
        log("call", request, { ok: false, error: { code: "rate_limited" } });
        return { ok: false, error: { code: "rate_limited" } };
      }
      const rejected = admit(request);
      if (rejected) {
        log("call", request, { ok: false, error: rejected });
        return { ok: false, error: rejected };
      }
      const outcome = run(request);
      log("call", request, outcome);
      nextHandle += 1n;
      pending.set(nextHandle, { ticksLeft: config.delayTicks, outcome });
      return { ok: true, handle: nextHandle };
    },
    logicCallPoll(handle) {
      const call = pending.get(handle);
      if (!call) return { tag: "completed", outcome: { ok: false, error: { code: "invalid_request" } } };
      if (call.ticksLeft > 0) {
        call.ticksLeft -= 1;
        return { tag: "pending" };
      }
      pending.delete(handle);
      return { tag: "completed", outcome: call.outcome };
    },
    logicSend(request) {
      if (pending.size >= MAX_IN_FLIGHT) {
        log("send", request, { ok: false, error: { code: "rate_limited" } });
        return { ok: false, error: { code: "rate_limited" } };
      }
      const rejected = admit(request);
      if (rejected) {
        log("send", request, { ok: false, error: rejected });
        return { ok: false, error: rejected };
      }
      log("send", request, run(request));
      return { ok: true };
    },
  };
}
