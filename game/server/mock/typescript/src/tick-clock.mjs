// Local tick schedule matching online `onTick(deltaMs)` timing.
// Tick n is due at `anchor + n * 1000 / tickRate` ms; its delta is the difference of whole cumulative milliseconds,
// so 60 Hz passes 16, 17, 17 and adds up to exactly 1000 per second.

/** Lag older than this is skipped instead of being made up. */
export const MAX_TICK_LAG_MS = 1000;
/** At most this many ticks run for one Room in one scheduler pass (one due tick plus catch-up). */
export const MAX_TICKS_PER_PASS = 5;

/** Whole milliseconds elapsed after `index` ticks at `tickRate`. */
function cumulativeMs(tickRate, index) {
  return Math.floor((index * 1000) / tickRate);
}

/** Delta in milliseconds passed to tick number `index` (1-based) at `tickRate`. */
export function tickDeltaMs(tickRate, index) {
  return Math.max(1, cumulativeMs(tickRate, index) - cumulativeMs(tickRate, index - 1));
}

/** Run the ticks `clock` has due at `nowMs`, stopping as soon as `isClosed()` reports the Room closed. Returns the ticks run. */
export function runDueTicks(clock, nowMs, isClosed, runTick) {
  let ran = 0;
  for (const deltaMs of clock.due(nowMs)) {
    if (isClosed()) break;
    runTick(deltaMs);
    ran += 1;
  }
  return ran;
}

/** Create a per-Room clock whose first tick is due one interval after `startMs`. */
export function createTickClock(tickRate, startMs) {
  const rate = Math.min(1000, Math.max(1, Math.floor(tickRate)));
  const anchor = startMs;
  let index = 1;
  const deadline = (n) => anchor + (n * 1000) / rate;
  return {
    /** Return the deltas of the ticks due at `nowMs`, skipping lag beyond the cap. */
    due(nowMs) {
      // First tick whose deadline is not older than the kept lag window.
      const oldestKept = Math.ceil(((nowMs - MAX_TICK_LAG_MS - anchor) * rate) / 1000);
      if (oldestKept > index) index = oldestKept;
      const deltas = [];
      while (deltas.length < MAX_TICKS_PER_PASS && deadline(index) <= nowMs) {
        deltas.push(tickDeltaMs(rate, index));
        index += 1;
      }
      return deltas;
    },
  };
}
