# Client Lifecycle: Recovery and Exit

Back to [Client Lifecycle core](client-lifecycle.md).

## Interruption and Recovery Decision Table

First decide the recovery action by the authoritative stage at the time of the interruption; never look only at whether the page became visible again or whether the Socket just reconnected:

| Stage at interruption | Authoritative object | Recovery action | Forbidden action | When it ends |
| --- | --- | --- | --- | --- |
| Admission request has not returned yet | A Ticket may already exist | Keep the original idempotency key and wait for the original call to settle; save the Ticket once obtained | Call any `join_*` with a new idempotency key | It is confirmed the request created no Ticket, or the Ticket is obtained and the flow continues below |
| `waiting/matched` | Ticket | Let the SDK recover the Gateway, query and keep waiting on the original `ticket_id/ticket_version` | Create a new Ticket; treat a network error as a Ticket terminal state | The Ticket reaches `room_ready/confirmed` or an authoritative terminal state |
| `room_ready/confirmed`, first Room not yet connected | Ticket + Assignment + Seat | Query the original Ticket's latest snapshot, then call `connect_matched_room*` to continue the original Assignment; if the snapshot has been requeued back to waiting, go back to `wait*` (`wait_and_connect_matched_room*` does this automatically) | `join_*` again, manually reuse old Room credentials, treat `MATCH_ROOM_NOT_READY` as terminal | First connection succeeds, or the Ticket/Room reaches an authoritative terminal state |
| `room_joined` already received | Room + Seat | Hand over to the SDK's automatic Room reconnect; the business layer pauses input and waits for events | Create a new Admission; manually create a second Peer | `room_reconnected`, or `roomClosed/match_closed` |
| Active exit is settling | Ticket or Room | Wait for the cancel/active-leave confirmation | Close the Socket, switch scenes, matchmake again | Ticket terminal state or active leave succeeded |
| Room is already terminal | No recoverable old Room | Clean up the old match's local state; return to the lobby or start a new Admission according to the gameplay | Keep using the old Assignment, Seat, credentials | Local state has been atomically cleared |

`room_reconnecting` only applies to a Room for which `room_joined` was successfully received. When the Assignment has been committed but the first Room entry has not yet succeeded,
there is no local Room handle that can auto-reconnect; recovery must run `connect_matched_room*` again along the original Ticket/Assignment.

## Settling After Requeue and Connection Failure

When any peer in a Pool fails to Confirm, the server sends the other still-alive Tickets back to the waiting state and raises `ticket_version` (requeue).
Such a Ticket is not terminal and still occupies the role; with split calls, `connect_matched_room*` returns `MATCH_ROOM_NOT_READY`, which is a
recoverable error, not a terminal state. All four client SDKs provide combined entry points that internalize this recovery path:

| Capability | Godot | H5 / Cocos | Unity |
| --- | --- | --- | --- |
| Wait + connect + automatically return to waiting on requeue | `wait_and_connect_matched_room_async(ticket, key)` | `waitAndConnectMatchedRoom(ticket, { signal, idempotencyKey })` | `WaitAndConnectMatchedRoomAsync(ticket, null, key, token)` |
| Settle a still-alive Ticket to an authoritative terminal state | `settle_match_ticket_async(ticket, key)` | `settleMatchTicket(ticket, { signal, idempotencyKey })` | `SettleMatchTicketAsync(ticket, key, token)` |

Rules:

1. Prefer the combined entry point on the main matchmaking path. It loops on the same Ticket, using the `<key>-round-<n>` idempotency sub-key for each connection round, until it obtains
   a Room handle or the Ticket enters an authoritative terminal state (H5/Cocos/Unity throw `MATCH_TICKET_TERMINAL`; Godot returns `null` and raises it through
   `request_failed`). It does not extend the original Ticket's Match deadline.
2. When the combined entry point fails for other reasons (such as `ROOM_WEBSOCKET_CONNECT_TIMEOUT`, `ROOM_JOIN_TIMEOUT`), the Ticket is often still
   `room_ready` or has been requeued; you must call the settle entry point first, then show the error and reopen the next matchmaking.
3. The settle entry point cancels `waiting` directly and handles the `MATCH_TICKET_STALE/MATCH_ASSIGNMENT_STALE/MATCH_TICKET_MOVING` races;
   for `matched/room_ready` it waits for an authoritative terminal state or a requeue. Room mode can return `confirmed` before entry; only the Room handle proves entry, so if `settle*` returns `confirmed` with no Room handle held, connect to that settled Ticket and actively leave through the Room handle before clearing state and reopening matchmaking. If connecting or settling returns `MATCH_TICKET_TERMINAL` (or a terminal settle completes), discard both the Ticket and its admission key. Never loop on a cached assignment. The wait budget is no less than 90 seconds and no more than the authoritative deadline plus 30 seconds; beyond that it returns
   `MATCH_RECOVERY_TIMEOUT`, and if cancel races fail to settle 5 times in a row it returns `MATCH_CANCEL_NOT_SETTLED`; neither is a terminal state,
   and the UI must keep the error code and block immediate re-matchmaking.
   Also register Room message/state listeners before calling `wait_and_connect_matched_room*`: messages broadcast inside `onJoin` can arrive right before the connect call resolves, so buffer or process them during `connecting_room` instead of dropping them while the Room handle is still `null`.
4. When the player actively cancels matchmaking while waiting: H5/Cocos/Unity abort the combined entry point with `AbortSignal`/`CancellationToken`, then call the settle
   entry point; Godot calls `settle_match_ticket_async` directly and concurrently, and the combined entry point returns `null` once the same Ticket reaches a terminal state.
   When the player asks to exit in the `room_ready` stage, you may still follow the [Unified Exit Algorithm](#unified-exit-algorithm) to connect and then immediately actively leave, so as to release the
   Seat as soon as possible; the settle entry point only waits for a terminal state and does not replace that path.
5. The local Mock does not simulate a peer's Confirm failure, and requeue is hard to trigger manually on real devices; do not write your own state machine for this path, and do not
   treat `MATCH_ROOM_NOT_READY` as terminal and clear the Ticket, otherwise the next matchmaking will directly hit `MATCH_ROLE_BUSY`.

## Screen Off, Backgrounding, and Network Blips

Screen off, backgrounding, incoming calls, Wi-Fi/cellular switching, and brief loss of network are all normal mobile interruptions and do not mean the player actively exited:

1. Keep the long-lived object that holds the Socket and the multiplayer state machine alive; do not call `close()` or clear the Ticket because the scene is paused, loses focus, or the page is hidden,
   and do not generate a new Admission idempotency key.
2. While the engine is paused, the SDK may be unable to poll or send heartbeats. After returning to the foreground, continue the original async flow; do not call
   `join_room/join_pool` directly in the foreground callback.
3. Gateway short disconnects are recovered by the SDK, bounded, using the in-memory Session. In the Ticket stage, query the original Ticket after recovery; in the first Room connection stage, continue the original
   Assignment; in the connected Room stage, the SDK re-issues credentials with a higher Presence epoch and rebuilds the Peer.
4. `gateway_reconnecting` only means the control connection is recovering, not that the Ticket or Room is terminal. `room_reconnecting` means an existing
   Room is within its reconnect grace period; in both states, disable the matchmaking, room-creation, and repeated-exit buttons.
5. After `gateway_reconnected`, continue the current authoritative stage; after `room_reconnected`, resume input and refresh the authoritative Room state. Do not write authoritative results directly based on
   frames, timers, or predicted state accumulated locally during the disconnect.

A connected Room starts disconnect detection after 10 consecutive seconds without valid data, followed by a 30-second reconnect grace period. During the grace period the Seat is in
`offline_grace` and still occupies the role and capacity; this exists to allow returning to the original match after a normal screen off or network switch. User code must not shorten this period,
and must not bypass it with a new Admission.

The first Room connection has no `room_reconnecting` event. It is bounded by the original Ticket, the Assignment, and the Room first-connection deadline; the caller
must keep the original Ticket and let `connect_matched_room*` settle within its bounds. An empty result, a timeout, or a single connection failure cannot prove
the Seat occupancy has been released.

## Process Kill and Cold Start

When the process is killed by the system, the browser is closed, or the device loses power, the client cannot send a reliable active leave, nor continue in-memory recovery tasks:

- Do not fake a successful leave in exit callbacks; Godot `_exit_tree`, H5 `beforeunload`, Cocos Component `onDestroy`, and Unity
  `OnDestroy` cannot carry network settling.
- Do not write the runtime token, Room credentials or the full Assignment into local saves for recovery; this data is short-lived, sensitive, and constrained by
  generation/presence epoch.
- The current public client API provides no entry point to enumerate by role or recover unknown pending Tickets/Rooms after a process restart. If the business did not keep the same long-lived multiplayer object while the host
  was still alive, after a cold start you can only wait for the platform to reclaim it per the Ticket deadline, the first-connection deadline, or the Room offline grace period.
- Receiving `MATCH_ROLE_BUSY` immediately after a cold start means the old authoritative object has not been reclaimed yet. Show "The previous match is ending, please try again later" and disable
  automatic fast retries; do not loop `join_*`. With current capabilities, the player can only retry after a bounded backoff, or wait for the platform to add role-based recovery.

Therefore, on mobile, keep the multiplayer controller alive across scenes as much as possible, and treat "screen-off recovery while the host process is still alive" as the main path; immediately resuming a match after the process is killed
is currently not a public capability, and neither the Skill nor the game UI may promise it can be recovered.

## When a New Admission Is Allowed

Only after any one of the following authoritative conditions is met may you clear the old state and reopen new matchmaking/room-creation entry points:

- The saved Ticket explicitly enters `cancelled`, `timeout`, `confirm_timeout`, or `failed`;
- The active-leave call succeeded, and the platform has confirmed the Seat is in the final `Left` state with its occupancy released;
- A connected Room received `match_closed/roomClosed/RoomClosed`. `reconnect_timeout` means the reconnect grace period was exhausted; other reasons such as a normal business close,
  `runtime_error`, or a resource-budget close likewise mean the old Room is terminal, and should be shown by reason and then cleaned up;
- In the first connection stage, re-querying the original Ticket/Room explicitly yields an authoritative terminal state.

None of the following signals is sufficient to reopen a new Admission: a local timeout, a control or Room WebSocket close, the App returning to the foreground, a single Credential or
Room connection failure, `MATCH_ROLE_BUSY`, a failed cancel request, or an active-leave commit timeout. In these cases you must keep the stage and the stable error code.

When you receive `MATCH_ROLE_BUSY`, do not retry Admission again. If there is a Ticket/Assignment/Room in memory, recover that object; if the local
state has been lost, enter a controlled wait, and never guess the occupying object or loop creating new Tickets.

## Unified Exit Algorithm

Active leave is a retryable operation. `leave_match_async`, `leaveRoom` / `room.leave()`, and `LeaveRoomAsync` / `LeaveAsync`
keep the original handle when sending fails or confirmation is unavailable. Concurrent calls share the same attempt and retries
reuse the same operation. The SDK waits at most ten seconds per call, with at most two automatic retries and bounded backoff.
`ROOM_LEAVE_PENDING` means retain the Room handle and call leave again. Keep the control connection available. Gameplay sends,
automatic Room reconnect, and new Room admissions are blocked until the pending leave is confirmed. A physical disconnect does
not mean the user has safely exited. Only confirmed release emits the `client_leave` close notification and releases Room resources.

Services advertising retryable leave support can confirm through the control connection even when the Room data connection is
lost. Older services use the existing data-channel handshake; they retain the handle on failure but require a working data channel
to confirm. Do not promise the stronger recovery guarantee for that fallback. Completed calls can be repeated using the same
handle; receipts expire after five minutes. `ROOM_LEAVE_UNKNOWN`, `ROOM_LEAVE_STALE`, `ROOM_LEAVE_PROOF_INVALID`, and
`ROOM_LEAVE_IDEMPOTENCY_CONFLICT` require showing the error and preserving recovery state, not creating another admission.
The SDK stores recovery state in memory; process termination and explicit Socket disposal end this in-memory recovery lifetime.


The normal "return to lobby", "exit Room", and "switch scene" entry points must be awaitable async flows:

1. Record `exit_requested=true`, and disable repeated buttons and all new Admissions.
2. If the Admission is still in flight, wait for it to settle; if it yields a Ticket, save it immediately and go to the next step. If the outcome is unclear, enter
   `cleanup_failed`; do not assume no Ticket exists.
3. If the Room connection is still in flight, wait for it to settle; if it yields a Room handle, actively leave immediately.
4. For a connected Room, call active leave and wait for confirmation: Godot only accepts `OK`; H5/Cocos/Unity only accept normal completion of the Promise/Task.
5. When there is only a Ticket, cancel with the latest `ticket_id/ticket_version`. If the cancel fails or returns a non-terminal state, actively query the latest Ticket:
   - `cancelled`, `timeout`, `confirm_timeout`, `failed`: already settled;
   - Still cancellable: retry once more, bounded, with the latest version from the query;
   - `room_ready` or `confirmed`: the cancel has raced with RoomReady; connect to that Room and then immediately actively leave. This applies only to a Ticket whose
     Room this client never entered; a consumed Ticket (step 7 of the table above) is never connected again.
   When the connection has already failed, the combined entry point has been aborted, or the Seat does not need to be released immediately, you may call the settle entry point directly instead of a manual cancel loop; when it returns
   `confirmed`, actively leave per step 4.
6. Only after the cleanup above succeeds may you close the Socket, switch scenes, or reopen the next matchmaking.

Godot `_exit_tree`, H5 `beforeunload`, Cocos Component `onDestroy`, and Unity `OnDestroy` cannot reliably wait for network confirmation,
and must not be used as the normal exit entry point.
The process being force-killed by the system, the browser being closed directly, or the device losing power are abnormal disconnects, which can only rely on the reconnect grace period and platform reclamation; the client must not claim they have
performed an active leave.

## Terminal Recovery After Abnormal Disconnect

After the automatic reconnect grace period is exhausted, all four client SDKs dispatch the Room close event only once, with `reason` fixed to `reconnect_timeout` and stable error code `ROOM_RECONNECT_TIMEOUT` (retaining the last reconnect failure code in structured close details / `lastRoomFailure` / `last_room_failure` / `LastRoomFailure`). This event means the old
Room has entered a terminal state on the client; it is not a network error the business layer needs to wait on again. Event handling must atomically complete the following actions:

1. Verify the event's `room_id` is still the current Room, and ignore late events from old Rooms.
2. Clear the Room handle, the current Ticket, the Admission idempotency key, the Seat/pending-connection state, and the reconnect/cleanup/return flags.
3. A Pool switches back to the game lobby UI and reopens new matchmaking; a long-lived Room starts a new Admission through its existing entry point.
4. Do not enter a permanent `ERROR`, and do not wait for another global error event. An active-leave `ROOM_LEAVE_PENDING` (older SDKs: `ROOM_LEAVE_COMMIT_TIMEOUT`) is still an
   uncertain outcome, must stay in `cleanup_failed`, and must not apply the recovery rules here.

Godot may branch on `reason` in `match_closed` (and inspect `room_closed_detail` or `last_room_failure()`); H5/Cocos listen to `roomClosed` (with `errorCode: 'ROOM_RECONNECT_TIMEOUT'` and optional `lastErrorCode`); Unity listens to `RoomClosed` (and optional `RoomClosedDetail` or `LastRoomFailure()`). The recovery entry point should use
`call_deferred`, an event-loop task, or the project's existing async scheduling, to avoid synchronously re-entering Admission inside the close event callback stack.
