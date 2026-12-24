# Game Data: Time-Based Game Rules and Lazy Refresh

Back to [Game Data core rules](room-game-data.md). This guide covers Game Data lazy/timer-triggered refresh patterns; for platform-scheduled minute/periodic handlers, see [Game Lifecycle Periodic Handlers](game-lifecycle-periodic.md).

## Timers are refresh triggers

Prefer `latest` with `kind: "refresh"`; this is the default recommendation (registration fields remain
explicit). Use `each` with `kind: "settlement"` only if every round must be visited and the backlog
stays small. A long `each` backlog currently advances about 100 events per ten minutes, with some
requests rejected. The lifecycle scheduler does not double-run completed rounds, but handler retry
and business idempotency still matter. Do not use an `each` timer to pay players.

```typescript
reg.register({ period: "minute-1", key: "season-check", catchUp: "latest", kind: "refresh" },
  async () => { await checkSeason(); }); // Game-owned bounded check; await all its work.
```

`checkSeason` is game code implementing the recipe below, not an SDK method. Rust registers
`GameLifecycleCatchUp::Latest` with `GameLifecycleKind::Refresh`. Keep synchronous Room hooks synchronous;
wait for the entire handler Future/Promise. A pending unknown write is not a successful handler.

The following short examples are **business algorithms**, not new SDK APIs. Implement each pure
single-key transform using TS `playerData.openAsync(roleId)` then `target.updateAsync(key, transform)`,
or Rust `open_async` then `update_async`. Decode/encode your existing CloudValue schema, preserve other
fields, use authoritative time captured before the transform, and close the target when done.

### 1. Daily tasks / reset

Store the day and task state in one Player Data key. On login or opening the task view:

```text
today = UTC day(authoritativeNow)
update dailyState: if lastResetDay >= today -> Keep
                   else -> Set({ ...state, lastResetDay: today, tasks: freshTasks })
```

Several offline days cause one reset, not one payout per missed day. Clock regression must not reset backwards.

### 2. Accumulating rewards

Store the balance and settlement timestamp together; settle on claim or view instead of emitting timer payments:

```text
update incomeState:
  elapsed = max(0, authoritativeNow - lastSettledAt)
  wholeUnits = floor(elapsed / unitDuration)
  Set({ ...state, balance: balance + wholeUnits * rate,
        lastSettledAt: lastSettledAt + wholeUnits * unitDuration })
```

Preserve fractional time, apply game caps and integer overflow checks, and initialize missing state at the
current time rather than granting income since epoch. Compute rates from authoritative game rules.

### 3. Seasons and rotations

```text
season = floor((authoritativeNow - seasonEpoch) / seasonDuration)
board = gameData.sortedIndex("season-" + season)
resultKey = "season-" + season + "-result"
```

Rust uses `sorted_index`. New seasons use new namespaces/keys; never mass-reset player data or the old board.
For calendar days, weeks or months in UTC+8, a [bounded index](room-game-data-indexes.md#bounded-indexes-and-leaderboards) `period` resets the board without a new namespace.

### 4. Global rounds that need one durable result

A `latest` timer checks time-derived missing rounds in bounded batches, continuing until all missing rounds
are covered. For each round, compute the deterministic result and use
TS `objects("rounds").createAsync("round-" + round + "-result", result)` or Rust `create_async`.
An existing object is reported by the SDK as `conflict` with `reason=already_exists`; this means that
result already exists, not that an arbitrary conflict is success. Resume unknown writes with the original handle.

```text
for each missing round in this bounded batch:
  create round-<id>-result with the entire authoritative round result
  already_exists -> result already recorded; verify/read it as needed
  unknown -> recover original write; stop batch if unresolved
  only after confirmation, advance lastDoneRound as a progress hint
```

The create of this one immutable result is the only atomic once-only effect. `lastDoneRound` cannot make
other writes atomic or guarantee exactly-once execution. Never send rewards or external fulfillment in the
timer. Players claim their effects using the next recipe. Retain result records for the full claim lifetime.

### 5. Season settlement and claims

Persist each player's authoritative best season score in Player Data, and submit the leaderboard score
from that stored best. A bounded index `submit` keeps only the better score. The legacy `sortedIndex().setScore` and the bounded `setScore` replace the value: a delayed older write can overwrite a higher score.
Serialize score submissions per player/season and reconcile from the authoritative best; reading the best
alone does not make racing requests safe. Do not accept client-reported scores as authoritative.

Freeze the old season: route new scores to the new season and drain/reconcile all old-season submissions.
A one-minute delay alone does not prove no old write is in flight. Once frozen and at least one minute
past the end, a `latest` handler calculates cutoffs and creates `season-<id>-result`:

```text
count = oldBoard.countAsync()                   // Rust count_async
for each tier with inclusive target rank r:
  read descending pages via rangeAsync / range_async until rank r
  cutoff[tier] = score at r                    // define empty-board rules explicitly
create season-<id>-result = { count, cutoffs, topDisplay, finalized: true }
```

Use the actual `count`/`range` APIs, not invented `IndexCount`/`IndexRange` SDK methods. Observe pagination
and game capacity limits. The immutable result must contain everything needed for claims after the board
is unavailable. Existing result (`conflict` / `already_exists`) means finalized; do not overwrite it.
A player qualifies for a tier when their persisted season score is **greater than or equal to** its cutoff;
ties can increase the tier population beyond the nominal rank.

At the player's next session, read the immutable result and conditionally update **one Player Data key**
containing the score, reward balance and claim marker. Example pure transform:

```text
if season <= state.lastClaimedSeason: Keep
else:
  reward = tierReward(state.bestScoreBySeason[season], finalizedResult.cutoffs)
  Set({ ...state, coins: state.coins + reward, lastClaimedSeason: season })
```

For out-of-order claims use a claimed-season set in that same key instead of a monotonic marker. The
transform does no messages, external fulfillment, or other writes. On unknown, use Player Data's original
`resumeAsync(recoveryHandle)` / `resume_async`, never a second grant. All other writers must preserve the
marker. Atomicity covers only this key, not multiple keys, players, or external payments. Never write rewards
to every player at season end. Player Data deployment acceptance is still required; local examples do not
claim production availability.
