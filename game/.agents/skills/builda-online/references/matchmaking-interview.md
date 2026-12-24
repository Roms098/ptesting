# Matchmaking: Requirements Interview, Examples, and Checklist

Back to [Matchmaking core guide](matchmaking-guide.md).

## 3. Multiplayer Requirements Interview and Plan Confirmation

Before adding or substantively changing a multiplayer entry point, first finish the public capability boundary survey, then do a read-only project survey of the user's words, the UI, `builda.online.json`, the client, and
the Room code. Never start writing code or configuration before the plan is confirmed. First confirm, in plain player language, how players actually enter and
leave the game:

| Player experience | Corresponding mode | Server behavior that must be spelled out |
| --- | --- | --- |
| Stay in the original room after a match and continue with the next one, e.g. a CF looping room | Room looping room | While waiting, the system may fill in newcomers; after the match starts, newcomers cannot join the current match; after settlement and reset, the original room opens again |
| New players go straight into a world that is already running, e.g. MMORPG server lines | Room long-running room | The world does not wait for a full group to start and is not destroyed by one match's win or loss; when a slot is free, newcomers enter the current progress directly |
| Gather a fixed number of players for one match, then return to the lobby to find new players, e.g. ordinary 1v1 or MOBA 5v5 | Pool | No strangers are added after the fight starts; one room per match; the room ends after settlement, and the next match may have different opponents |

Do not just ask "Room or Pool?", and do not ask "drop in and out, or match one round?". The latter sounds colloquial but still does not say what happens mid-fight,
at settlement, and in the next match. First have the user confirm the concrete player scenario, then the AI maps it to a mode. A game can have several gameplay entry points at once,
but each `matchKey` must be named and confirmed separately; never apply one policy to everything under a vague "multiplayer mode".

Prefer offering the author the following comparison of common game modes. You must describe the behavior as well; never just ask "is it like Honor of Kings or like CF?", because the same game can have
several entry points, such as rooms and matchmaking:

```text
Which of these is your gameplay closest to?
1. Honor of Kings/LOL normal matchmaking: wait until a fixed number of players arrive; once the fight starts, strangers cannot join; when it ends everyone returns to the lobby and the next match is matched again.
2. CF/CS looping room: the system fills players into joinable rooms; after the match starts, newcomers wait for the next one; when it ends the original players stay in the room and can start again and again.
3. Legend of Mir/World of Warcraft server lines or a Minecraft server: the world keeps running; players go straight into the current progress when a slot is free, and there is no
   "everyone in this match settles and returns to the lobby".
```

Once the author picks one, restate it in terms of the current game, replacing the example's buttons, player counts, start conditions, and settlement. When the author is unfamiliar with these games, thinks none of them
fit, or the answer is still ambiguous, ask the two questions below around the same set of players; ask the third only if the answers are still incomplete:

```text
1. Suppose A and B are already fighting, and C taps "Start" now: does C immediately enter what A and B are playing, stay in the original room and wait for the next match, or does the system
   find other players for C and open a new room?
2. After A and B finish: do they stay in the original room and tap "Play again", or do they both return to the lobby to rematch, possibly meeting different people next time?
3. B disconnects or quits mid-match: is the seat held only for B to reconnect, may a stranger fill in, or is the current match treated as lost/ended right away?
```

Replace the button names, player counts, and gameplay in the questions with the current project's real content. For example, for a 1v1 project ask "will C wait for another opponent to start a second
1v1?" instead of copying the abstract template. After asking, first restate the player flow the user's choice implies and confirm it is correct; only then write implementation terms such as Room, Pool,
locking, releasing, or Confirm into the plan.

Also confirm the project's technical choices: the client must choose exactly one of Godot, H5, Cocos, or Unity; the Room source must choose exactly one of TypeScript or
Rust. When existing source proves the choice unambiguously, reuse it and state the evidence in the plan; for a new project or conflicting evidence, ask the user. Never default to
whichever language the AI is more familiar with.

Then fill in the following product decisions:

| Decision | What must be confirmed |
| --- | --- |
| Match Key | Which gameplay entry points are needed, their stable Keys and corresponding client buttons; whether each entry point is Room or Pool |
| Room mode | Whether it is a CF-style looping room or an MMORPG shadow room; how public automatic room finding works; when it is locked and when it is released |
| Pool | Team capacity; whether to show an "Accept match" UI first; Confirm timeout, default 30 seconds, at most 60 seconds |
| Bot | Whether to enable it, how long to wait, the minimum human players, and the maximum Bot ratio; the Bot's gameplay AI is implemented in the Room source |
| Lifecycle | Whether the Room is destroyed after one match, or locked for settlement and then released to start the next match |
| Trust model | Which data is only synced for presentation and which affects other players or settlement; whether client tampering risk is acceptable; whether the Room validates, arbitrates, recomputes, forwards with rate limiting, forwards directly, or saves a snapshot for each message type |

When the user's explicit requirements or project evidence determine a decision unambiguously, state the evidence and continue; otherwise ask only 1–3 questions per round that most affect the state machine, then wait.
Never enable all capabilities by default, and never make the user understand internal platform terms first.

### Breakdown Examples for Common Vague Requests

This section shows user AI behavior examples; it is not a config template to copy directly. A real project must still read the existing UI, configuration, and Room code first,
then implement according to the user's confirmation.

**Example 1: The user says "Make it multiplayer for me."**

Do not create a `default` Match directly, and do not turn on Room, Pool, and Bot all at once. First narrow down the biggest difference in player language:

```text
Let me confirm the multiplayer style first so I don't build the wrong entry point:
1. Is your gameplay more like Honor of Kings/LOL normal matchmaking: gather a group for one match, then return to the lobby and rematch; or like a CF/CS looping room:
   the system fills you into a joinable room, and you stay in the room after a match to keep starting new ones; or like an MMO/Minecraft: go straight into a world that keeps running?
```

If the user answers "rematch every match, 2v2", the plan usually maps to: `matchKey=casual-2v2`, mode Pool, Team
`[2,2]`, public matchmaking, and whether to add Confirm/Bot still needs confirming.

**Example 2: The user says "I want a three-player room."**

"Three-player room" only states capacity; the lifecycle still needs confirming:

```text
Three-player gameplay can mean two different experiences; please pick one:
1. The system automatically fills players into a looping room of up to 3 players, and after settlement they stay in the original room for the next match;
2. The system gathers 3 players for a one-off single match, and after settlement everyone returns to the lobby to rematch.
```

The first usually maps to Room mode and needs confirmation of when to `lockRoom/releaseRoom`; the second maps to Pool mode and needs confirmation of the
Confirm and Bot policy. Both use public auto-matchmaking through `matchKey`.

**Example 3: The user says "A looping room like CF, where we can keep going to the next match after finishing."**

This is usually Room mode, but you still must not skip confirming locking/releasing:

```text
I'll treat this as a looping room: the room is joinable while waiting, stops admitting newcomers once the match starts, and reopens after settlement and reset.
I still need to confirm:
1. When there is no joinable room, may the system create a new room automatically?
2. Should a player who disconnects mid-match keep their seat and wait for reconnection?
```

After confirmation the plan usually maps to: one Room-mode `matchKey`, with the Room source calling `releaseRoom()` while waiting/after settlement and
`lockRoom()` after the match starts; the client provides only a public auto-matchmaking entry point and invents no extra admission method.

**Example 4: The user says "First make a fixed 1v1 multiplayer test."**

"Fixed 1v1" only says a match has at most two players; it does not say whether the room is reused. First give the author the two closest modes:

```text
Which is this 1v1 more like?
1. Honor of Kings/LOL matchmaking: the system opens a match for two players; after a winner is decided both return to the lobby; to play again they rematch and may get a different opponent.
2. A CF/CS room: two players enter a fixed room and fight repeatedly; after a winner is decided they stay in the original room and can start the next round directly.
```

If the author is still unsure, follow up with the full timeline:

```text
Let me confirm with a three-player example:
1. After A and B have started their 1v1, C taps "Start": does the system have C wait for another opponent and start a second 1v1, or have C stay in A and B's
   room and wait for the next round?
2. After A and B have a winner: do both return to the lobby to rematch, or stay in the original room and tap "Play again" directly?
3. If B disconnects halfway through: is B's seat held while waiting for reconnection, or is B ruled the loser immediately and the match ended?
```

If the answer is "C finds another opponent; A and B return to the lobby after finishing; B's seat is held for a reconnect period, and B loses on timeout", this is an ordinary single-match 1v1, usually
mapped to Pool, Team `[1,1]`, one Room per match. If the answer is "C waits for the next round in the original room; A and B stay in the room and play again", it is a looping room,
usually mapped to Room, and you continue to confirm how newcomers wait and when the room reopens for joining. The AI must choose one based on the answers; never decide for the author just because both are
"1v1".

The plan confirmation must list at least the client engine, the Room language, the trust model, and the complete Key matrix. A game can configure multiple `matchKey`s; each
`matchKey` must separately freeze its mode, teams, public auto-matchmaking, and gameplay policy. For example:

```text
Client: Godot; Room: TypeScript (evidence: existing project.godot and rooms/online/room.ts).
Trust model: the client reports candidate movement positions; the Room validates Seat, frequency, and speed cap, then forwards them; skill hits, damage, and win/loss are
arbitrated by the Room, which saves round state. The author has confirmed this resource cost is acceptable.
normal-5v5: Pool, [5,5], public auto-matchmaking, Confirm 30 seconds.
cf-room: Room, up to 10 players, public automatic room finding; released while waiting, locked at match start, released after settlement.
```

Once the user confirms or project evidence determines it unambiguously, the AI must proactively create or update the project-root `builda.online.json`, the Room
source directory for the current language, the selected client code, the shared message protocol, and `builda.room.local.json`. `server/` is only the recommended directory name for new projects;
existing projects that use another conventional directory should keep it. Never generate only the client calls, only paste a config example,
or leave the user to add the server themselves. When configuration, Room, and client conflict, update them together according to the confirmed plan; never keep two parallel logic paths.

Key wiring must be one-to-one: when a gameplay entry point is tapped, pass that entry point's `matchKey`; the Room uses `match_key` from the launch context
to route to the room logic inside the same Artifact. Do not let several different gameplay buttons secretly share one vague `default` Match Key.


## 9. External AI Completion Checklist

- Confirmed the client engine, Room language, the choice among the three player experiences, all `matchKey`s, modes, player counts, Team, Bot, public auto-matchmaking, and end-of-match lifecycle.
- Actually created or updated `builda.online.json`, the current-language Room source, the selected client, the shared message protocol, and the local Scenario; there is no half implementation that only wires up the client or only pastes examples.
- The Room implements the message handling the author confirmed, match start/settlement, Team/Bot usage, disconnects, snapshots, and the chosen lifecycle; if client authority, weak validation, or pure forwarding affects outcomes such as win/loss, rewards, or scores, the tampering risk is flagged in the plan and the delivery notes.
- Room mode verifies automatic room finding, room creation per config, concurrent races for the last Seat, and the lock/release cycle.
- Room mode has no Confirm; a single player's connection failure does not affect other Room members.
- Pool verifies the platform's automatic all-member Confirm, client auto-enter/enter-after-tap, and the 1–60 second timeout.
- A Pool Room is always locked and is destroyed after one match ends.
- Verify the disconnect grace period, reconnection to the original Seat, old-epoch fencing, and final room leave.
- Verify the Bot threshold, minimum human players, maximum Bot ratio, and an explicit Bot Roster.
- Local Mock is used only for integration testing of user Room source with public APIs; it does not pass itself off as real Match, public Room WSS, platform storage, or recovery verification.

`matchKey` maps to a gameplay; `mode` determines the public matchmaking method, and the private room switch independently determines whether that gameplay can create rooms directly.
Private Rooms are not created by Match and do not take part in public matchmaking, rank filtering, automatic Bot fill, or Confirm; they keep the gameplay's player count and team capacity.
Public matchmaking and private rooms can be enabled independently or both disabled; when both are disabled, hide the new-match and new-room entry points.
