# Client Lifecycle: Error Display, Acceptance, and Common Stable Error Codes

Back to [Client Lifecycle core](client-lifecycle.md).

## Error Display and Acceptance

The error state must keep at least `stage`, `error_code`, any optional server diagnostic sub-fields (`auth_reason`, `busy_kind`, `retry_after_millis`, `trace_id`), and a short message without credentials. `MATCH_ROLE_BUSY` means the role is still bound to an unsettled
Ticket or Admission (inspect `busy_kind` and `retry_after_millis` when present), not "random room search failed"; the UI should block immediate repeated Admission and show a diagnosable error code. Logs must not record the
runtime token, the full Ticket payload, or Room credentials.

All four client SDKs provide an allowlisted, redacted diagnostic export API (`exportDiagnostics` / `exportDiagnosticsJson` in H5/Cocos, `export_diagnostics` / `export_diagnostics_json` in Godot, `ExportDiagnostics` / `ExportDiagnosticsJson` in Unity) containing `sdkVersion`, `clientSessionId`, `serverConnectionId`, `authTraceId`, `lastTraceId`, `lastRoomFailure`, and up to 64 recent stage/error records with tokens, URLs, and SDP redacted. Expose a debug/feedback copy entry point that exports this bundle rather than logging raw payloads.

When `ROOM_BANDWIDTH_LIMIT_EXCEEDED` is received, the user-facing hint should state clearly that Room gameplay message traffic has hit the upstream or downstream limit, show the
direction, scope, and `limit_bytes_per_second`, and guide toward reducing sync frequency, visible range, or payload size; do not just show "network error", and do not suggest
the user reconnect to get around the limit.

## Common Stable Error Codes

The client UI does not need a separate branch for every error code, but must save the original `error_code` together with the stage where it happened and show it in a debug entry point. Below are the stable codes users and user AI most often encounter, from which the next step can be decided; unknown codes must also be shown as-is and must never be overwritten with "room search failed".

| Error code | Common stage | Meaning and handling |
| --- | --- | --- |
| `AUTH_REQUIRED`, `AUTH_FAILED` | `gateway_connect`/`admission` | The runtime token is invalid, expired, mismatched, or the session was superseded. Inspect optional `auth_reason` (`token_expired`, `token_invalid`, `game_mismatch`, `session_superseded`, `not_authenticated`): request a fresh runtime token, then connect the same socket again with a new Session; do not reuse the old token. After a refused reconnect the SDK repeats this error locally and does not reconnect by itself, so timers that keep calling the SDK cannot recover the session. If the message says the credential is a mock from the local development SDK, the page is running outside the Builda App: a new token will not help, so open the game in the Builda App or connect to the local Mock with `local:<player-id>`. |
| `AUTH_COMPATIBILITY_REVISION_MISSING`, `AUTH_COMPATIBILITY_REVISION_INVALID`, `AUTH_COMPATIBILITY_REVISION_CONFLICT` | `gateway_connect` | The game's client/server compatibility revision is missing, invalid, or conflicting. Check the deployed configuration and release pairing; do not retry in a tight loop. |
| `AUTH_SERVICE_UNAVAILABLE`, `AUTH_SERVICE_INVALID_RESPONSE`, `AUTH_SERVICE_MISCONFIGURED` | `gateway_connect` | Platform authentication dependency is temporarily unavailable or misconfigured. Keep `trace_id`, back off, or report with the diagnostic bundle. |
| `CLIENT_SERVER_VERSION_UNSUPPORTED` | `gateway_connect`/`room_connect` | The current client Bundle has no active Server Release yet (normalized from wire code `2003`; always match the string code constant rather than numeric `2003`). Update to the published client, or wait for the server release for the current Bundle to finish; do not bypass the version gate with repeated Admissions. |
| `UPSTREAM_UNAVAILABLE` | `admission`/`ticket_wait`/`room_connect` | Temporary backend dependency error (normalized from wire code `2002` when no specific business `error_code` is attached). Keep the existing Ticket/Room state and recover with bounded backoff. |
| `GATEWAY_TIMEOUT`, `GATEWAY_CONNECT_FAILED`, `GATEWAY_CLOSED` | `gateway_connect`/`ticket_wait` | The Gateway connection timed out, failed, or has been closed. If it is not an active user exit, you may reconnect per the SDK recovery flow; do not create a second unsettled Admission. |
| `REQUEST_TIMEOUT`, `CONTROL_TIMEOUT`, `CONTROL_DISCONNECTED`, `CONTROL_NOT_CONNECTED` | `admission`/`ticket_wait`/`cleanup` | The control request did not get a definite result. First query or wait for the saved Ticket/Room state; do not assume the server did not create a Ticket. |
| `MATCH_INVALID_REQUEST`, `MATCH_INVALID_ACTIVITY`, `MATCH_PUBLIC_MATCHMAKING_DISABLED` | `admission` | The `matchKey`, mode, or public matchmaking switch passed by the client is inconsistent with `builda.online.json`. Fix the configuration and the client entry point; do not pass player counts or strategies ad hoc from the client. |
| `MATCH_ROLE_BUSY` | `admission` | The current role already has another Ticket or an unfinished Admission (`busy_kind`: `ticket` or `admission`, plus optional `retry_after_millis`). A role inside a Room is allowed to create one Ticket; do not interpret this code as "cannot matchmake while in a Room". Recover or settle the existing object, or wait `retry_after_millis` before retrying. |
| `MATCH_IDEMPOTENCY_CONFLICT` | `admission`/`ticket_cancel` | The same idempotency key was used for different requests. Fix one idempotency key per user action; generate a new key for a new action. |
| `MATCH_TICKET_NOT_FOUND`, `MATCH_ADMISSION_PENDING` | `ticket_get`/`ticket_wait` | The Ticket is not yet readable, has expired, or the admission is still being compensated. Keep querying the saved ticket/idempotency state; do not lose this operation. |
| `MATCH_TICKET_STALE`, `MATCH_ASSIGNMENT_STALE`, `MATCH_TICKET_MOVING` | `ticket_wait`/`ticket_cancel` | The Ticket version or Assignment has been updated. Immediately re-fetch the latest Ticket snapshot, then continue waiting or cancelling with the latest `ticket_version`. |
| `MATCH_TICKET_TERMINAL`, `ASSIGNMENT_MISSING` | `room_connect` | The Ticket is terminal or the Assignment is missing. Branch on the Ticket `status`; do not assemble Room info manually. |
| `MATCH_ROOM_NOT_READY` | `room_connect` | With a split call to `connect_matched_room*`, the Ticket has been requeued back to waiting. It is a recoverable error: re-query the snapshot and go back to waiting on the same Ticket; `wait_and_connect_matched_room*` handles it automatically; do not treat it as terminal and clear the Ticket. |
| `MATCH_RECOVERY_TIMEOUT` | `ticket_wait`/`ticket_settle` | No authoritative terminal state could be obtained even after the Ticket deadline. Keep the error code and block immediate retries; tell the user to re-enter later or wait for platform reclamation. |
| `MATCH_CANCEL_NOT_SETTLED` | `ticket_settle` | Repeated cancels by the settle entry point all raced with server updates. Keep the Ticket and the error code, back off and call the settle entry point again; do not start a new Admission. |
| `ROOM_FULL` | `room_connect` | Seats were full under concurrent admission. Keep the original Ticket/Assignment and query its authoritative terminal state; if still waiting, continue the original flow; only after it enters a terminal state may a new round of matchmaking start. |
| `ROOM_CREDENTIAL_MISSING`, `ROOM_CREDENTIAL_INVALID`, `ROOM_SEAT_NOT_COMMITTED`, `ROOM_PRESENCE_STALE` | `room_connect` | The Room connection credentials, Seat, or Presence are no longer valid. Keep the original Ticket and re-obtain the authoritative Assignment and credentials per the SDK matchmaking recovery flow. If this Ticket's Room handle was already obtained, the Ticket is consumed: do not recover it; only handle the Room. |
| `ROOM_ROLE_BINDING_BUSY` | `room_connect` | The role still occupies another Room Seat (`busy_kind: "room"`, with optional `retry_after_millis` when the conflicting Seat is in `offline_grace`). Keep the new Ticket/Assignment, first actively leave the old Room and wait for success (or wait out `retry_after_millis` after a crash), then connect to the new Room; never just drop the network or let the new connection override the old Seat. |
| `ROOM_CONNECT_FAILED` | `room_connect` | Connection setup failed. Show the error code and retain the original Ticket or Assignment for recovery. |
| `ROOM_WEBSOCKET_CONNECT_TIMEOUT`, `ROOM_WEBSOCKET_CONNECT_FAILED`, `ROOM_WEBSOCKET_CLOSED` | `room_connect`/`room_connected` | The independent Room connection failed to open or closed. Follow SDK recovery for the original Ticket or Room. |
| `ROOM_JOIN_TIMEOUT` | `room_connect` | The Room WebSocket opened and authoritative entry did not complete before its deadline. Check Pool activation and the Room join flow. |
| `ROOM_RECONNECT_TIMEOUT` | `room_closed` | Automatic Room reconnect exhausted its grace window. Inspect `lastErrorCode` / `lastRoomFailure` for the underlying cause, clean up the old match state, and return to the lobby or re-enter Admission. |
| `ROOM_TRANSPORT_UNSUPPORTED`, legacy WebRTC connection errors | `room_connect` | Check whether the project is pinned to a client SDK that tries WebRTC against the current service. Use a client SDK with direct Room WSS support. |
| `ROOM_BANDWIDTH_LIMIT_EXCEEDED` | `room_connected` | The user's or Room's gameplay message traffic hit the upstream/downstream limit; record the error code and the error message containing scope, direction, and quota, reduce frequency, range, or payload size, and do not reconnect immediately to get around it. |
| `ROOM_NOT_CONNECTED`, `ROOM_ALREADY_CONNECTED`, `ROOM_CHANNEL_CLOSED`, `ROOM_CHANNEL_BUSY` | `room_connected` | The local Room handle state does not match or the logical Room channel is unavailable. Check the client state machine; do not bypass the SDK to send packets directly. |
| `ROOM_CLOSED` | `room_closed` | The user Room ended normally on its own; the public `reason` is always normalized to `game_completed`. Clean up the old Room and silently return to the corresponding entry point; do not wait for or produce a global error. |
| `ROOM_RESOURCE_BUDGET_EXCEEDED`, `ROOM_RUNTIME_ERROR`, `ROOM_COMMAND_LIMIT_EXCEEDED`, `ROOM_STATE_INVALID` | `room_closed` | The Room was closed by the platform sandbox protection. Routine CPU, fuel, and outbound budgets only warn and do not close the Room; when this error appears, first check for unbounded loops, abnormally concentrated Host calls, memory/output bounds, and message storms. |
| `ROOM_TERMINATED` | `room_closed` | The Room was terminated by the platform for an unspecified reason; this does not mean the user Room ended normally on its own. Keep the error code and Room ID, clean up the old Room, then show a hint and enter the diagnosis flow. |
| `ROOM_LEAVE_PENDING` (older SDKs: `ROOM_LEAVE_COMMIT_TIMEOUT`) | `room_leave`/`cleanup` | The active-leave commit was not confirmed. Keep the error state and the Gateway; do not close the connection or reopen matchmaking, to avoid a subsequent `MATCH_ROLE_BUSY`. |

The Ticket terminal states `cancelled`, `timeout`, `confirm_timeout`, `failed` are status values, not exception codes. When the wait or cancel flow gets these statuses, the Ticket has settled and you may clear the local Ticket and let subsequent flows continue. The only other moment to clear the local Ticket is when the connect method returns the Room handle: the Ticket is consumed, and the Room handle owns all further cleanup.

After implementation, verify at least:

1. Exiting immediately after the Admission request is sent cancels the Ticket once the request returns it, instead of closing the Socket directly.
2. Exiting in the `waiting/matched` stage obtains a terminal state such as `cancelled` before switching scenes.
3. When cancel and `room_ready` happen at the same time, the client connects and actively leaves, leaving no Seat occupied.
4. With a connected Room, the Socket is closed only after the active leave succeeds; a timeout stays in the error state and cannot immediately matchmake again.
5. Completing "matchmake → enter Room → leave Room → matchmake again" consecutively does not produce `MATCH_ROLE_BUSY` the second time.
6. Stable error codes such as `MATCH_ROLE_BUSY` and `ROOM_LEAVE_COMMIT_TIMEOUT` are not overwritten by "room search failed".
7. Simulate screen off or network interruption separately in the four stages `admitting`, `ticket_active`, first `connecting_room`, and connected `room_reconnecting`; there is no second `join_*` during recovery.
8. An interrupted first Room connection queries and continues the original Ticket/Assignment, does not wait for a `room_reconnecting` event, and does not reopen the matchmaking button.
9. An interrupted connected Room first enters reconnecting; after reconnected it refreshes the authoritative state, and only after `reconnect_timeout` or another Room terminal state does it reopen new Admission.
10. Simulate a process kill and then a cold start that receives `MATCH_ROLE_BUSY`; the client does not loop Admission, does not read local credentials, only shows the old-match reclamation status, and backs off with bounds.
