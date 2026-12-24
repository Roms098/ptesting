# Matchmaking: Named Factions and Asymmetric Matches

Back to [Matchmaking core guide](matchmaking-guide.md).

### Named factions and asymmetric matches

Use `schemaVersion: 4` when a Pool or RankPool needs named capacities, such as one hunter against four survivors.
Replace `teamCount` and `teamSize` for that matchKey with `factions`; other matchKeys in the same file may keep the
equal-team form. Projects without `factions` keep `schemaVersion: 3`.

```json
{
  "schemaVersion": 4,
  "partyKeys": {
    "squad": { "maxMembers": 5 }
  },
  "matchKeys": {
    "hunt": {
      "mode": "pool",
      "publicMatchmaking": true,
      "partyKeys": ["squad"],
      "partyFactionPolicy": "mixed",
      "factions": [{ "id": "killer", "size": 1 }, { "id": "survivor", "size": 4 }]
    }
  }
}
```

This is a fragment: retain the project's other required fields. Each faction contains only `id` and `size`. IDs use
1–64 ASCII letters, digits, `_` or `-` and must be unique; sizes are positive integers and their total is at most 50.

Solo players choose exactly one declared faction with `factionId`. The service rejects a missing or unknown faction
and never assigns or switches one automatically. Ask the creator how players pick a faction in the UI. Omit the
faction argument for equal-team matchKeys; cancel the current Ticket before changing faction.

When the `matchKey` lists a non-empty `partyKeys`, it must explicitly set `partyFactionPolicy` to `same_faction`
(all Party members use one faction) or `mixed` (members may choose different factions). `partyKeys` at the document
root declares each Party key's `maxMembers`; the example above permits a Party of up to five members. A whole Party
enters as one Ticket and is assigned to the same Room. Only the Party leader submits `partyId`, the current
`partyRevision`, and `memberFactions`, a map covering every role ID in the authoritative Party exactly once. Omit
solo `factionId`. For RankPool, also submit `memberRankScores` with every member's score; do not submit solo
`rankScore`.

Godot:

```gdscript
var ticket := await socket.join_pool_async("hunt", {}, party_id, party_revision, key, null, member_factions)
var ranked_ticket := await socket.join_rank_pool_async("hunt-ranked", {}, party_id, party_revision, key, null, member_rank_scores, null, member_factions)
```

H5:

```ts
const ticket = await socket.joinPool("hunt", { partyId, partyRevision, memberFactions, idempotencyKey: key })
const rankedTicket = await socket.joinRankPool("hunt-ranked", { partyId, partyRevision, memberFactions, memberRankScores, idempotencyKey: key })
```

Cocos uses the same options:

```ts
const ticket = await socket.joinPool("hunt", { partyId, partyRevision, memberFactions, idempotencyKey: key })
```

Unity:

```csharp
var ticket = await socket.JoinPoolAsync("hunt", new MatchJoinOptions {
    PartyId = partyId, PartyRevision = partyRevision, MemberFactions = memberFactions, IdempotencyKey = key
});
var rankedTicket = await socket.JoinRankPoolAsync("hunt-ranked", new MatchJoinOptions {
    PartyId = partyId, PartyRevision = partyRevision, MemberFactions = memberFactions,
    MemberRankScores = memberRankScores, IdempotencyKey = key
});
```

The `hunt-ranked` examples require a separately declared `rank_pool` matchKey with the same factions, `partyKeys`,
and `partyFactionPolicy` as `hunt`.

The server rejects stale membership, a non-leader caller, missing or extra member-map entries, capacity overflow,
and a map that conflicts with `same_faction`. Keep the Party snapshot, complete maps, and idempotency key unchanged
for retries. Cancel the current Ticket before changing the Party selection. Do not downgrade by removing Party or faction fields after an error. Reusing the same idempotency key
with a different faction fails with `MATCH_IDEMPOTENCY_CONFLICT`; a new key while a Ticket is active fails with
`MATCH_ROLE_BUSY`.

| Need | Godot | H5 / Cocos | Unity |
| --- | --- | --- | --- |
| Faction Pool | `join_pool_async(match_key, {}, "", -1, key, faction_id)` | `joinPool(matchKey, {idempotencyKey: key, factionId})` | `JoinPoolAsync(matchKey, new MatchJoinOptions { IdempotencyKey = key, FactionId = factionId })` |
| Faction RankPool | `join_rank_pool_async(match_key, {}, "", -1, key, rank_score, null, faction_id)` | `joinRankPool(matchKey, {idempotencyKey: key, rankScore: score, factionId})` | `JoinRankPoolAsync(matchKey, new MatchJoinOptions { IdempotencyKey = key, RankScore = score, FactionId = factionId })` |

Pass the faction only for a matchKey configured with `factions`; omit it (or pass `null`) for equal-team matchKeys, whose
calls are unchanged. The SDK uses a separate faction admission contract and fails on a service that does not support it;
never retry by dropping the faction.

RankPool keeps the same score input and expanding-window rules but never moves a player into another faction. Enabled
Bots fill only the remaining seats of each faction, subject to the existing delay, minimum-human and ratio constraints.

Room code reads the faction from the authoritative roster: the faction ID is the Seat's Team ID. TypeScript: entries of
`context.roster` in `onCreate(context)` expose `teamId`; Rust: `context.roster` entries expose `team_id`. Do not trust a
client message claiming a different faction. Equal-team matchKeys omit faction selection; the platform never assigns
or switches a faction automatically. The creator implements alliances, enemy rules, abilities and victory.
A faction is one Team, not a role quota inside a Team.

Faction layouts support public Pool/RankPool only. Do not combine them with Room mode, private Rooms or a
Room-transfer target. Existing equal-team games retain those capabilities. Local TypeScript and Rust Mocks simulate
solo faction selection, exact capacities, Bots and Confirm, but do not simulate Party and return
`LOCAL_PLATFORM_API_NOT_SIMULATED` for Party admission. Use online validation for Party behavior; local Mock success
does not prove online capacity, recovery or matching fairness.
