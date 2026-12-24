/**
 * Local Host for `builda:game-lifecycle/game-lifecycle-api@1.0.0`.
 *
 * One scheduler per Mock process keeps the round ledger of each `(period, key)` for the local game, shared by every
 * Room like online. Rounds are UTC boundaries of the period; each due round is handed to exactly one active Room
 * that registered it. `refresh` + `latest` merges a backlog into the latest due round; `settlement` + `each` keeps
 * rounds in order, one round per identity in flight. A failed, released or expired dispatch is offered again with the
 * same eventId and original scheduledAtMillis using the online 5-attempt limit and 1s/2s/4s/8s backoff; after 5
 * failed or expired attempts the schedule enters `blocked` and stops dispatching until restart. A completed round is
 * never dispatched again. The ledger is kept only in memory and starts again when the Mock restarts. This is a local
 * stand-in, not the online scheduler.
 */
import { createHash } from "node:crypto";

const PERIOD_MS = new Map([["minute-1", 60_000n], ["minute-2", 120_000n], ["minute-5", 300_000n], ["minute-10", 600_000n]]);
const MAX_REGISTRATIONS = 32;
const MAX_CLAIM = 16;
const HANDLE_HISTORY_LIMIT = 1024;
/** A dispatch neither completed nor released within this time is offered again; a late report gets handle-expired. */
export const GAME_LIFECYCLE_DISPATCH_LEASE_MS = 60_000n;
/** Maximum attempts for one round before the schedule enters `blocked`, matching online defaults. */
export const GAME_LIFECYCLE_MAX_ATTEMPTS = 5;
/** Exponential retry backoff delays after attempts 1..4 fail or expire, matching online defaults. */
export const GAME_LIFECYCLE_RETRY_BACKOFFS_MS = Object.freeze([1_000n, 2_000n, 4_000n, 8_000n]);
/** Initial retry delay after the first failed attempt; retained for callers importing the legacy constant. */
export const GAME_LIFECYCLE_RETRY_DELAY_MS = GAME_LIFECYCLE_RETRY_BACKOFFS_MS[0];
const encoder = new TextEncoder();

function registrationIdentity(entry) {
  return `${entry.period}:${entry.key}`;
}

function eventIdFor(ledger, round) {
  return `lc1.${ledger.period}.${round}.${ledger.keyHash}`;
}

function retryBackoffMs(attempts) {
  const index = Math.min(Math.max(1, attempts) - 1, GAME_LIFECYCLE_RETRY_BACKOFFS_MS.length - 1);
  return GAME_LIFECYCLE_RETRY_BACKOFFS_MS[index];
}

/** Local mirror of the online blocked-schedule error so permanent handler faults surface during local testing. */
export function lifecycleBlockedWarning(period, key, eventId, attempts, reason) {
  return `builda-room-mock WARN game_lifecycle_event_blocked period=${period} key=${key} event_id=${eventId} attempts=${attempts} reason=${reason} ` +
    `This periodic handler failed or expired ${attempts} times in a row (limit ${GAME_LIFECYCLE_MAX_ATTEMPTS}) and is now blocked; ` +
    "further rounds will not be dispatched. Online, deploying a new Room build does not automatically unblock a blocked schedule. " +
    "Only fail for transient errors; catch permanent business errors and invalid_cursor (see game-lifecycle-periodic.md).";
}

/** Validate one full registration snapshot with the public sync errors. */
function syncError(entries) {
  if (!Array.isArray(entries)) return "invalid-key";
  const ids = new Set();
  for (const entry of entries) {
    const keyBytes = encoder.encode(String(entry?.key ?? "")).length;
    if (keyBytes === 0 || keyBytes > 128) return "invalid-key";
    if (!PERIOD_MS.has(entry.period)) return "unsupported-period";
    const id = registrationIdentity(entry);
    if (ids.has(id)) return "duplicate-registration";
    ids.add(id);
    if (entry.kind === "refresh" && entry.catchUp !== "latest") return "catch-up-kind-mismatch";
    if (entry.kind === "settlement" && entry.catchUp !== "each") return "catch-up-kind-mismatch";
    if (entry.kind !== "refresh" && entry.kind !== "settlement") return "catch-up-kind-mismatch";
  }
  if (entries.length > MAX_REGISTRATIONS) return "too-many-registrations";
  return undefined;
}

/**
 * @param {() => bigint | number} nowMillis UTC Unix milliseconds; the server passes its callback clock.
 * @param {{ warn?: (message: string) => void }} [options]
 */
export function createGameLifecycleScheduler(nowMillis, options = {}) {
  const ledgers = new Map();
  const handles = new Map();
  let nextHandle = 1n;
  const now = () => BigInt(nowMillis());
  const warn = options.warn ?? ((message) => { process.stderr.write(`${message}\n`); });

  function ledgerFor(entry, current) {
    const id = registrationIdentity(entry);
    let ledger = ledgers.get(id);
    if (!ledger) {
      const periodMs = PERIOD_MS.get(entry.period);
      // The first round is the first UTC boundary after the identity was first registered.
      ledger = {
        id,
        period: entry.period,
        key: entry.key,
        periodMs,
        nextRound: (current / periodMs + 1n) * periodMs,
        pendingRound: undefined,
        attempts: 0,
        retryAt: 0n,
        blocked: false,
        blockedReason: undefined,
        inflight: undefined,
        keyHash: createHash("sha256").update(entry.key).digest("hex").slice(0, 16),
      };
      ledgers.set(id, ledger);
    }
    ledger.kind = entry.kind;
    ledger.catchUp = entry.catchUp;
    return ledger;
  }

  function finish(handle, state) {
    handle.state = state;
    if (handle.ledger.inflight === handle) handle.ledger.inflight = undefined;
    if (handles.size <= HANDLE_HISTORY_LIMIT) return;
    for (const [id, old] of handles) {
      if (handles.size <= HANDLE_HISTORY_LIMIT) break;
      if (old.state !== "active") handles.delete(id);
    }
  }

  function failAttempt(ledger, round, referenceTime, reason, applyBackoff) {
    if (ledger.attempts >= GAME_LIFECYCLE_MAX_ATTEMPTS) {
      if (!ledger.blocked) {
        ledger.blocked = true;
        ledger.blockedReason = reason;
        ledger.retryAt = 0n;
        warn(lifecycleBlockedWarning(ledger.period, ledger.key, eventIdFor(ledger, round), ledger.attempts, reason));
      }
      return;
    }
    ledger.retryAt = applyBackoff ? referenceTime + retryBackoffMs(ledger.attempts) : 0n;
  }

  function expireStale(current) {
    for (const ledger of ledgers.values()) {
      if (ledger.inflight && ledger.inflight.expiresAt <= current) {
        const expired = ledger.inflight;
        finish(expired, "expired");
        failAttempt(ledger, expired.round, expired.expiresAt, "receipt_expired", true);
      }
    }
  }

  function dueRound(ledger, current) {
    if (ledger.blocked || ledger.inflight || current < ledger.retryAt) return undefined;
    if (ledger.pendingRound !== undefined) return ledger.pendingRound;
    if (current < ledger.nextRound) return undefined;
    return ledger.catchUp === "latest" ? (current / ledger.periodMs) * ledger.periodMs : ledger.nextRound;
  }

  function claim(owner, limit) {
    const cap = Math.min(Math.max(0, Number(limit) || 0), MAX_CLAIM);
    const events = [];
    if (cap === 0) return { events };
    const current = now();
    expireStale(current);
    for (const ledger of owner.ledgers) {
      if (events.length >= cap) break;
      const round = dueRound(ledger, current);
      if (round === undefined) continue;
      const id = nextHandle++;
      ledger.pendingRound = round;
      ledger.attempts += 1;
      const handle = { id, ledger, round, owner, state: "active", expiresAt: current + GAME_LIFECYCLE_DISPATCH_LEASE_MS };
      ledger.inflight = handle;
      handles.set(id, handle);
      events.push({
        handle: { id },
        period: ledger.period,
        key: ledger.key,
        kind: ledger.kind,
        eventId: eventIdFor(ledger, round),
        scheduledAtMillis: round,
      });
    }
    return { events };
  }

  function complete(owner, handleRef, report) {
    const handle = handles.get(handleRef?.id);
    if (!handle || handle.owner !== owner) return { ok: false, error: "handle-unknown" };
    if (handle.state === "done") return { ok: false, error: "already-completed" };
    const current = now();
    if (handle.state === "expired" || handle.expiresAt <= current) {
      if (handle.state === "active") {
        finish(handle, "expired");
        failAttempt(handle.ledger, handle.round, handle.expiresAt, "receipt_expired", true);
      }
      return { ok: false, error: "handle-expired" };
    }
    const { ledger } = handle;
    finish(handle, "done");
    if (report?.tag === "success") {
      ledger.nextRound = handle.round + ledger.periodMs;
      ledger.pendingRound = undefined;
      ledger.attempts = 0;
      ledger.retryAt = 0n;
      ledger.blocked = false;
      ledger.blockedReason = undefined;
    } else {
      const reason = typeof report?.val?.code === "string" && report.val.code ? report.val.code : "handler_failed";
      failAttempt(ledger, handle.round, current, reason, true);
    }
    return { ok: true };
  }

  function release(owner, handleRef) {
    const handle = handles.get(handleRef?.id);
    if (!handle || handle.owner !== owner || handle.state !== "active") return;
    const current = now();
    const { ledger } = handle;
    finish(handle, "expired");
    if (handle.expiresAt <= current) {
      failAttempt(ledger, handle.round, handle.expiresAt, "receipt_expired", true);
      return;
    }
    ledger.attempts = Math.max(0, ledger.attempts - 1);
    if (ledger.attempts === 0) ledger.pendingRound = undefined;
  }

  return {
    /** Read-only snapshot of all registered ledgers for diagnostics and tests. */
    snapshot() {
      expireStale(now());
      return [...ledgers.values()].map((ledger) => ({
        id: ledger.id,
        period: ledger.period,
        key: ledger.key,
        attempts: ledger.attempts,
        blocked: ledger.blocked,
        blockedReason: ledger.blockedReason,
        pendingRound: ledger.pendingRound,
        nextRound: ledger.nextRound,
      }));
    },
    /** Bindings for one Room; call `close()` when the Room ends so its unfinished dispatches are offered again. */
    forRoom() {
      const owner = { ledgers: [] };
      return {
        hostBindings: {
          gameLifecycleSyncRegistrations(entries) {
            const error = syncError(entries);
            if (error) return { ok: false, error };
            const current = now();
            owner.ledgers = entries.map((entry) => ledgerFor(entry, current));
            return { ok: true };
          },
          gameLifecycleClaim: (limit) => claim(owner, limit),
          gameLifecycleComplete: (handle, report) => complete(owner, handle, report),
          gameLifecycleReleaseDispatch: (handle) => release(owner, handle),
        },
        close() {
          const current = now();
          for (const handle of handles.values()) {
            if (handle.owner === owner && handle.state === "active") {
              finish(handle, "expired");
              if (handle.expiresAt <= current) {
                failAttempt(handle.ledger, handle.round, handle.expiresAt, "receipt_expired", true);
              } else {
                failAttempt(handle.ledger, handle.round, current, "room_closed", false);
              }
            }
          }
          owner.ledgers = [];
        },
      };
    },
  };
}
