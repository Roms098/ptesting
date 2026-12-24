# Game Data: Bounded Indexes and Leaderboards

Back to [Game Data core rules](room-game-data.md).

## Bounded indexes and leaderboards

An ordered index cannot grow without limit: the platform caps the members of one index. Never hard-code the cap: read the value in
effect from `capabilities().boundedIndex.maxEntriesLimit` in TypeScript or `bounded_index_limits(CallOptions::default())` in Rust. Open every new index with
`boundedIndex(ns, policy)` / `bounded_index(ns, policy)` and declare what it keeps:

| Policy field | Values | Meaning |
| --- | --- | --- |
| `keep` | `highest` / `lowest` | The end that stays when the index is full: `highest` for high scores and recent timestamps, `lowest` for speed runs and fewest moves. |
| `maxEntries` (`max_entries`) | 1 up to the platform limit | Most members kept. A write that would exceed it trims the other end. |
| `period` | `forever` / `day` / `week` / `month` | The index starts empty at each period boundary. |

| What the game needs | Use | Policy |
| --- | --- | --- |
| All-time high-score board | `boundedIndex` + `submit` | `keep: highest`, `period: forever` |
| Daily / weekly / monthly board | `boundedIndex` + `submit` | `keep: highest`, `period: day` / `week` / `month` |
| Speed-run or fewest-moves board | `boundedIndex` + `submit` | `keep: lowest` |
| Open rooms, recently active players or recent events (dropping the oldest is acceptable) | `boundedIndex` + `setScore` with a timestamp score, plus `remove` when an entry ends | `keep: highest`, `period: forever` |
| Waiting list or queue that must not lose anyone | Not a bounded index: a full one silently pushes the oldest out. Use objects with a count the game rule caps | Never plan for "unlimited" |
| Every member must stay and a game rule caps the count | Objects, or `boundedIndex` with `maxEntries` above that cap | Never plan for "unlimited" |
| A different `keep` or `period` | A new namespace, or `clear` and then declare again | - |
| Existing `sortedIndex().setScore` fails with `capacity_exceeded` / `index_members` | Remove members that no longer apply. If the index may lose members at one end (the oldest or the worst scores), see [moving an existing index](#moving-an-existing-index) | Choose by use |

`submit` stores a score only when it is strictly better than the member's current one, so a delayed older submission cannot
lower a result. `setScore` always updates an existing member. Once the index is full, a new member gets in only if its score
beats the last kept one, with either call; otherwise the write returns `retained: false`. Give a list an increasing score such as
a timestamp so new entries always get in. Both return `changed`, `replayed`, `retained`, `score`, `rank` (1-based from the kept
end, 0 when not retained), `count`, `maxEntries`, `trimmed`, `periodReset`, `evicted` and `cutoff`. `getScore`, `remove`,
`range`, `rank` and `count` work as on the legacy handle.

### What a bounded index drops

A full index pushes members out of the other end without any error. Tell the author what each use loses:

| Use | What is lost |
| --- | --- |
| Leaderboard | Players whose score is worse than `cutoff` are not on the board at all; they have no rank. |
| Timestamp list (recent activity) | Only the newest `maxEntries` stay; older entries are pushed out silently. The list covers `now - cutoff` ms. |
| `day` / `week` / `month` board | The previous period is gone at the boundary; keep its results elsewhere before it ends if they matter. |

- `evicted` lists the member ids this write pushed out, worst first, at most 100 (`trimmed` is the full count; a period
  reset is not listed). Use it to remove objects linked to those members or to notify them.
- `cutoff` is the worst score still kept (for a timestamp list, the oldest entry still listed); absent when the index is
  empty. Show it as the score needed to enter, or as the list horizon.
- Online, a write that pushes members out, or a list write whose new member does not get in, is recorded as a warn-level
  platform event. Check how often it happens with
  `builda diagnostics game-events logs --category platform --service gamedata --event-name gamedata.index_put --level warn --from <UTC> --to <UTC> --json`
  (attributes: `diagnostic`, `index_trimmed`, `index_evicted`, `index_cutoff`). `diagnostic` is `index_members_evicted` or
  `index_member_not_retained` for a list and `leaderboard_members_evicted` for a leaderboard. Frequent list ones on a list
  that must keep everyone mean the wrong structure; leaderboard ones are expected. For lists, the author also gets a weekly App message.
- Do not mix `sortedIndex().setScore` and `boundedIndex` writes on one namespace unless the author decides to: legacy
  writes ignore `maxEntries` and `period`, and a period reset drops them. The local Mock warns once when this happens, and
  `builda-online check --room-source` warns when one namespace (a string literal or a string constant) is opened with both handles.

TypeScript:

```ts
const board = this.gameData.boundedIndex("weekly-score", { keep: "highest", maxEntries: 100, period: "week" });
const recent = this.gameData.boundedIndex("recent-players", { keep: "highest", maxEntries: 200, period: "forever" });
this.runAsync(async () => {
  const result = await board.submitAsync(roleId, score);     // Keeps the better score only.
  if (!result.retained) return;                              // Not an error: the score did not make the board.
  for (const lost of result.evicted) this.log("info", `left the board: ${lost}`); // Clean up or notify them.
  const top = await board.rangeAsync({ limit: 10 });         // Best first.
  const mine = await board.rankAsync(roleId);                // Rank 1 is the best kept member.
  const seen = await recent.setScoreAsync(roleId, Number(this.unixTimeMillis())); // A newer timestamp always gets in.
  // seen.cutoff is the oldest timestamp still listed: the list covers now - seen.cutoff ms.
  await recent.removeAsync(roleId);                          // When the entry no longer applies.
});
```

Rust (inside a managed task, with `let data = context.game_data();` and `now` read from `context.unix_time_millis()`
before the task starts):

```rust
use cysj_room_sdk::{IndexKeep, IndexPeriod, IndexPolicy, WriteOptions};

let board = data.bounded_index("weekly-score", IndexPolicy { keep: IndexKeep::Highest, max_entries: 100, period: IndexPeriod::Week });
let recent = data.bounded_index("recent-players", IndexPolicy { keep: IndexKeep::Highest, max_entries: 200, period: IndexPeriod::Forever });
match board.submit_async(&role_id, score, WriteOptions::default()).await {
    Ok(result) if result.retained => {
        // result.rank is 1-based from the best; result.evicted lists members pushed out, result.cutoff the last kept score.
        for lost in &result.evicted { /* remove objects linked to `lost`, or notify it */ }
    }
    Ok(_) => { /* Not an error: the score did not make the board. */ }
    Err(error) => { /* Branch on error.code / error.reason. */ }
}
let top = board.range_async(None, None, None, Some(10), None, Default::default()).await; // None: best first.
let mine = board.rank_async(&role_id, None, Default::default()).await;                   // None: rank 1 is the best.
let seen = recent.set_score_async(&role_id, now, WriteOptions::default()).await;         // A newer timestamp always gets in.
let gone = recent.remove_async(&role_id, WriteOptions::default()).await;                 // When the entry no longer applies.
```

Rules that are easy to get wrong:

- `retained: false` is a normal result, not an error: the score did not beat the last kept one (a tie does not either). With
  `setScore` this means a new list entry was dropped; check it when list scores are not increasing. `trimmed > 0` means other
  members were pushed out (`evicted` names them).
- A list still needs `remove`. Trimming only stops the index from filling up; an entry that no longer applies but is still
  in the top N stays listed until it is removed, so check the object behind each entry before using it. Do not put a list on a
  `day` / `week` / `month` period: the boundary clears entries that are still valid.
- Periods use a fixed UTC+8 calendar: `day` starts at 00:00, `week` on Monday 00:00 and `month` on the 1st at 00:00.
  There is no per-member expiry and no custom duration.
- The two handles count from different ends by default. `boundedIndex` `rank()` / `range()` start from the kept end
  (`highest`: descending, `lowest`: ascending); the legacy `sortedIndex` is ascending. Pass `order` explicitly when code
  mixes both handles.
- `keep` and `period` are fixed for a namespace. A write that declares different values fails with `conflict` /
  `index_declaration_mismatch` and changes nothing; use a new namespace or `clear` first. `maxEntries` may change: lowering it
  trims on the next write. When moving an existing board to a period, prefer a new namespace.
- `sortedIndex(ns)` / `sorted_index(ns)` is for existing code only. It refuses new members once the index is full
  (`capacity_exceeded` / `index_members`), and the author gets a daily App message; see the decision table above.
- `invalid_argument` / `index_max_entries_exceeds_limit` means `maxEntries` is above the platform limit; lower it. `invalid_argument` /
  `invalid_index_policy` means the declaration itself is invalid.
- `unsupported_capability` on a bounded write means the platform does not provide bounded indexes yet. Do not fall back to
  the legacy write or retry; report it.

### Moving an existing index

Opening a legacy namespace with `boundedIndex` keeps its data, but **the first bounded write permanently deletes every member
beyond `maxEntries`**, from the end `keep` does not keep. Before changing code:

- Only for an index that may lose members at one end (the oldest or the worst scores). A waiting list stays on objects or a cleaned-up legacy index.
- Confirm the platform supports it: `capabilities().boundedIndex` exists (Rust: `bounded_index_limits` succeeds); otherwise bounded
  writes fail with `unsupported_capability`.
- Check what the score means and choose `keep` to match. Choose `maxEntries` above what the game really needs; read the
  current size with `count` and export with `range` first if the members beyond it matter.
- Change every write to the namespace in the same release and keep the `remove` calls.
- `rank` / `range` now count from the kept end; pass `order` where code relied on ascending.
