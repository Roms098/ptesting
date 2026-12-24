# Client Lifecycle: Room Frame Protocol and Time Boundaries

Back to [Client Lifecycle core](client-lifecycle.md).

## Room Frame Classification

Online, one Room WSS multiplexes the three logical channels, each carrying `CYR1` binary frames. `state_unreliable` may coalesce or drop stale updates in bounded application queues. Bytes sent over the connection remain reliable and ordered. Frame types and SDK behavior are fixed as follows; platform-reserved frames never enter the business message callback:

| Frame type | SDK behavior | Payload semantics |
| --- | --- | --- |
| `room_joined` | Completes the first Room entry internally | JSON: generation, session_id, presences |
| `match_connection_pending` | Internally keeps the Pool first-entry wait | Platform activation progress; business code must not depend on its fields |
| `match_presence` / `room_presence` | Dispatches typed Presence events | JSON |
| `room_migrate` | Dispatches migration start/complete and recovers automatically | JSON generation fence |
| `room_closed` | Dispatches the Room terminal state and cleans up the SDK handle | JSON reason, error code, message |
| `room_traffic_limited` | Raised through the generic error event, keeping the original error code | JSON scope, direction, limit, and observed |
| `state` / `state_patch` | Dispatches business messages with opCode `-1/-2` respectively | Opaque bytes |
| Pure decimal digit string | Dispatches a business message; the number is the opCode | Opaque bytes |
| `__cysj_transport_*`, `__cysj_room_*` | Consumed internally for SDK heartbeat and the active-leave handshake | Platform-reserved |
| Other non-numeric types | Treated as unknown platform frames and dropped; never mapped to `0` or `NaN` | Not exposed to the gameplay layer |

The public byte layout of `CYR1` is for interpreting packet captures and cross-client message limits, not for letting the game bypass the SDK and send frames itself:

| Byte offset | Length | Encoding | Meaning |
| --- | --- | --- | --- |
| `0..3` | 4 | ASCII | Fixed magic `CYR1` |
| `4..5` | 2 | `u16` big-endian | Byte length of the following UTF-8 type |
| `6..13` | 8 | `u64` big-endian | Non-negative message sequence |
| `14..(14+type_length-1)` | Variable | UTF-8 | Platform control type or decimal gameplay opCode |
| Remaining bytes | Variable | opaque bytes | Gameplay payload; do not assume JSON |

A complete frame is at most `65535` bytes; the 14-byte fixed header, the type, and the payload all count toward the limit. The Godot/H5/Cocos/Unity SDKs and the local Mock already handle
encoding, decoding, unknown platform frame filtering, and size checks; the game only uses the public Room send methods and typed message callbacks.

The local Mock synthesizes `room_joined` and goes directly to the assigned local Room over a loopback WebSocket; it does not simulate the real matchmaking algorithm, Confirm, public Room WSS,
the `match_connection_pending` activation window, network latency, or sandboxing. Therefore passing locally cannot replace online acceptance of the first Room entry and Pool activation.

## First Room-Entry Timeout Boundaries

Record the last successful stage and the exact error reported by the SDK. The following codes are examples. Engines may report the same failure differently.

| Example error code | Where it stopped | What to investigate |
| --- | --- | --- |
| `ROOM_WEBSOCKET_CONNECT_TIMEOUT`, `ROOM_WEBSOCKET_CONNECT_FAILED` | The Room WSS did not open | The game device's network and access to the service-issued Room endpoint |
| `ROOM_JOIN_TIMEOUT` | The Room connection opened and the SDK did not receive `room_joined` before the entry deadline | Pool activation, the Room join flow, or runtime placement |

The SDK's first connection performs bounded retries. Each retry round must read the latest snapshot of the original Ticket without a version, to accommodate the server raising
`ticket_version` on requeue; when exhausted, the stable error code of each round is kept. The caller can still only resume the original Ticket/Assignment and must not start a new Admission.

## SDK Time Boundaries

The following is the current public behavior, consistent across all four clients. It is for UI stage hints and troubleshooting, and is never a reason for the game layer to replicate the heartbeat, admission, or retry state machine:

| Stage | Default boundary | Behavior on expiry |
| --- | --- | --- |
| Gateway cold connect | 30 seconds | Returns `GATEWAY_TIMEOUT` or the engine's corresponding connect timeout; may be overridden via public configuration |
| Ticket heartbeat | 5 seconds | Only renews the lease and backs up lost pushes; a `room_ready` push wakes up immediately |
| Gateway short-disconnect recovery | At most 3 attempts, 5 seconds per connect | Recovers the in-memory Session and the original Ticket; when exhausted, keeps the last stable error and does not create a new Admission |
| Room WSS open | Bounded by the client SDK | Reports a Room WebSocket connection error |
| First `room_joined` | Bounded separately from the WSS open | When Pool activation is pending, the SDK waits within the activation budget and keeps the original Ticket alive |
| Active leave | At most 10 seconds per call, at most two automatic retries | `ROOM_LEAVE_PENDING`; retain the handle and retry the same leave |

A connected Room enters disconnect detection after 10 consecutive seconds without valid data, and then uses a 30-second reconnect grace period; this runs independently of the first-entry deadlines. Business UI should show the current stage and the stable error code, not a single unlocatable overall "network timeout".
