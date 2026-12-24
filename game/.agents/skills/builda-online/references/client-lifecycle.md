# Builda Online End-to-End Lifecycle and Room Protocol

Single authoritative entry point for Godot, H5, Cocos, and Unity client lifecycle, first Room-entry flow, control frames, and recovery. Core principle: a paused screen, timeout, or disconnect never proves the authoritative Ticket, Seat, or Room was released; never create a new Admission until the old object's terminal state is confirmed (`MATCH_ROLE_BUSY`).

## Read by topic

| Read when | Guide |
| --- | --- |
| Mandatory for all client work and any Room lifecycle/matchmaking change | [Recovery and Exit](client-lifecycle-recovery.md) |
| Designing message framing (`CYR1` / 65535 B) or first-entry/SDK timeouts | [Room Frame Protocol and Time Boundaries](client-lifecycle-protocol.md) |
| Implementing error display, troubleshooting codes, or post-implementation checks | [Error Display, Acceptance, and Common Stable Error Codes](client-lifecycle-errors.md) |

## From Matchmaking to the First Gameplay Message

All four engines follow one order; the public SDK encapsulates credentials, Room WSS, and platform control frames:

| Step | Action / event | Authoritative meaning | Game code responsibility |
| --- | --- | --- | --- |
| 1 | `connect` / `auth` | Single Gateway control connection for this process | Keep and recover the Socket; never open a second identity |
| 2 | `joinRoom` / `joinPool` | Creates one Admission Ticket by `matchKey` | Immediately persist `ticket_id/ticket_version/status` and the per-call idempotency key |
| 3 | Heartbeat, `match_ticket_updated`, get | Advances `waiting -> matched -> room_ready/confirmed` | Apply pushes only to the still-pending Ticket (same `ticket_id`, newer `ticket_version`); drop pushes for consumed Tickets (step 7) |
| 4 | `wait_and_connect_matched_room*` (or `wait_match_ticket_ready*` + `connect_matched_room*`) | Fetches connection material and opens separate Room WSS; Confirm requeue returns to waiting on the same Ticket | Keep the original Ticket; never call `room_credential/room_connect` manually or `join_*` again on requeue |
| 5 | Separate Room WSS opens | Carries `control_reliable`, `game_reliable`, `state_unreliable` | Do not pick transport or assemble endpoints; keep waiting for `room_joined` |
| 6 | `match_connection_pending` | Pool reached data plane and waits for all human players | Consumed internally by SDK; keep waiting for connect to return |
| 7 | `room_joined` | Seat committed and Room join completed | SDK returns Room handle; gameplay messages are allowed only from now. Ticket is consumed: clear it locally, remember `ticket_id`, and use only the Room handle for cleanup |
| 8 | Numeric gameplay frames, `state/state_patch` | Opaque binary gameplay traffic | Decode per project protocol; do not assume JSON |
| 9 | Active leave / `room_closed` | Seat released or Room entered terminal state | Wait for SDK leave confirmation; on close, save reason/code and clean up atomically (Room chat group is left automatically) |

`room_ready/confirmed`, Assignment, or Room WSS open do not mean the Room is entered; First `room_joined` is **Bounded separately from the WSS open** (`ROOM_WEBSOCKET_CONNECT_TIMEOUT` vs `ROOM_JOIN_TIMEOUT`; see [Protocol and Time Boundaries](client-lifecycle-protocol.md#first-room-entry-timeout-boundaries)). Never re-store, cancel, or reconnect a consumed `confirmed` Ticket after leaving. Use an SDK version that connects directly to Room WSS (not WebRTC fallback).

## State You Must Persist

Maintain at least these semantics on a long-lived controller (never only as local async variables):

```text
idle -> admitting -> ticket_active -> connecting_room -> room_connected -> cleaning
  ^                                                        |          \-> cleanup_failed
  |                                                        \-> reconnect_timeout
  +-------------------------------------------------------------------+
```

- `admitting`: Admission sent; server may already have created a Ticket.
- `ticket_active`: persist latest `ticket_id`, `ticket_version`, `status`; newer snapshots overwrite older ones.
- `connecting_room`: RoomReady Ticket establishing data plane; exit must let the attempt settle and immediately actively leave if it succeeds.
- `room_connected`: keep Room handle / `room_id`; exit must wait for active-leave confirmation.
- `cleaning`: disable matchmaking, back, and retry-cleanup buttons; never start a new Admission.
- `cleanup_failed`: keep stable error code and stage; do not close Gateway, reopen matchmaking, or claim "exited safely".
- `reconnect_timeout`: after an abnormal disconnect exceeds the grace period, the old Room is terminal. Clear this match's state and return to `idle`; a Pool reopens new matchmaking, and a long-lived Room re-runs its existing Admission. This is not an uncertain active-leave commit, and must not stay in a permanent error state.

Persist a per-call idempotency key for every Admission until the Ticket is obtained or non-creation is certain. A network timeout, disconnect, or upstream failure cannot prove no Ticket was created; you must not retry immediately with a new idempotency key or create a new Admission.

## Core Recovery and Exit Invariants

Full decision table, requeue/background/cold-start handling, and the unified exit algorithm live in [Recovery and Exit](client-lifecycle-recovery.md#unified-exit-algorithm). Non-negotiable rules:

- Never put normal exit cleanup in non-awaitable destruction callbacks (Godot `_exit_tree`, H5 `beforeunload`, Cocos Component `onDestroy`, and Unity `OnDestroy`).
- Handle the race when cancel and `room_ready` happen at the same time: never drop the ready Room—connect and actively leave, or follow the unified exit algorithm.
- Wait for active-leave confirmation before returning to `idle`; `ROOM_LEAVE_PENDING` (keep the Room handle and retry leave) or `ROOM_LEAVE_COMMIT_TIMEOUT` enters `cleanup_failed` (never claim exit succeeded and never start a new Admission while uncertain).

## Engine Examples

Read only the example for the chosen engine; when an example conflicts with this lifecycle authority, this page wins.

| Engine | Complete example | Cancel Ticket | Active leave | Callbacks that cannot carry a normal exit |
| --- | --- | --- | --- | --- |
| Godot | [Godot Lifecycle and Integration Example](client-lifecycle-godot.md) | `cancel_match_ticket_async` | `leave_match_async` | `_exit_tree` |
| H5 / Cocos | [H5 and Cocos Lifecycle Examples](client-lifecycle-h5-cocos.md) | `cancelMatchTicket` | `leaveRoom` | `beforeunload`, Component `onDestroy` |
| Unity | [Unity Lifecycle Example](client-lifecycle-unity.md) | `CancelMatchTicketAsync` | `LeaveRoomAsync` | `OnDestroy` |

## Common Stable Error Codes

Key lifecycle codes (see the full 30-code table, display copy, and acceptance checklist in [Error Display, Acceptance, and Common Stable Error Codes](client-lifecycle-errors.md#common-stable-error-codes)):

- `MATCH_ROLE_BUSY`: an unfinished Admission/Ticket or active Room Seat still exists; do not interpret this code as "cannot matchmake while in a Room"—query/recover or finish exit before starting a new Admission.
- `ROOM_ROLE_BINDING_BUSY`: switching to a new Room while the old Seat is still held; first actively leave the old Room, then connect to the new Room (keep the new Assignment).
- `ROOM_LEAVE_PENDING` / `ROOM_LEAVE_COMMIT_TIMEOUT`: active leave did not confirm in time; keep the Room handle, enter `cleanup_failed`, and let the player retry leave/cleanup rather than claiming exit succeeded.
- `ROOM_WEBSOCKET_CONNECT_TIMEOUT` / `ROOM_JOIN_TIMEOUT`: separate WSS-open vs first `room_joined` timeouts; see [Protocol and Time Boundaries](client-lifecycle-protocol.md#first-room-entry-timeout-boundaries).
