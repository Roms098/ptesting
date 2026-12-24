# Player Data and Payment Fulfillment

**Player data (Player Data)** is stored per game + player (`roleId`) and persists across rooms. Function names are unchanged:
`cloudEnqueue` / `cloudRead*` / `cloudFlush` / `cloudLoadSnapshot` / `doOrderV2` / `doOrder` / `fulfill`.
Report integration or semantics issues to the **player data maintainer**; do not treat them as client SDK / privateKV defects.

A Room may write keys for multiple roles, one copy per role; multiple roles being present does not mean they share one copy of player data. Read and write only inside the **Room WASM**; the four client SDKs provide no player data API, and it is not the same entry point as the client `privateKV`. The TypeScript and Rust Room APIs have different shapes;
once the Room language is chosen, implement only the corresponding column and do not mix the two SDKs.

For authoritative async single-key access to a target player in the same Room, another Room or offline, use the newer [target Player Data API](room-player-data.md).
The older cached and payment APIs remain; the new entry point does not flush implicitly and does not replace payment delivery.

## Capability boundaries

| Layer | Player data | Payment |
| --- | --- | --- |
| Client SDK | None | Builda ext-pay produces an `orderId`, which is handed to the Room via a Match message |
| TypeScript Room | `cloudEnqueue` / `cloudRead*` / `cloudFlush` / `cloudLoadSnapshot` | `doOrderV2` (recommended) / `doOrder` (fallback) / `fulfill` |
| Rust Room | `cloud_state_api` in `cloud_data_bindings` | `do_order_v2` (recommended) / `do_order` (fallback) / `fulfill` |
| Local Mock | TS: local simulation; Rust: mainly `fulfill` | Fake orders + `doOrderV2`/`doOrder`/`fulfill`; a Builda local mock payment (`grantBy: "room"`) arrives as `allowed` with `payId` = the paid `saleId` |

The local Mock can falsify the closed loop, but does **not** stand in for production storage, ext-pay, slot reservation or isolation; full acceptance still has to happen online.
When started through the local Mock command, completed player data and mock orders are saved for the next restart. Pending writes and live handles are not restored; see the selected Mock README for the local path and reset instructions.

### Platform Reserved Keys (Do Not Touch)

The cross-room record of "has this order been fulfilled" is written by the platform into that player's player data, under the key `builda.order.<order number>`.
Game Rooms must **not read, write, delete or increment** any cloud variable starting with `builda.`;
such writes will fail. Do not `set` your own order key for "deduplication". In the `allowed` callback, write only your own business keys (e.g. `coins`).

## Client–Room Message Contract (Required for the Demo)

The client is responsible for ext-pay and Match communication; the Room only trusts messages on authenticated connections and does not call payment APIs directly.

1. The player initiates a Builda payment on the client and on success obtains an opaque **`orderId`** (`success` only means the payment went through). Only when that `payId`'s `grantBy` is `"room"` does the client hand the `orderId` to the Room; when `grantBy` is `"client"` (also when omitted / `""`), the client fulfills it itself, and **the Room must not grant**. See the Builda Skill for the specific API.
2. The client sends the `orderId` to the Room via `send_match_state_async` (or an equivalent method), for example:

| Message code | Direction | JSON example | Meaning |
| --- | --- | --- | --- |
| `201` | Client → Room | `{ "orderId": "<ext-pay-order-id>" }` | Request fulfillment |
| `202` | Room → Client | `{ "ok": true }` or `{ "ok": false, "reason": "rejected" }` | Fulfillment result (business-defined) |

3. The Room calls `doOrderV2` / `do_order_v2` in `onMessage("201", …)`; **do not** use the player ID in the payload — the fulfillment target is always `client.userId` / `client.user_id`.
4. The **`payId` / `pay_id`** on the `allowed` / `Allowed` result is the platform-trusted product/payment identifier; the Room uses it to decide which player data to write (e.g. how many coins to add); do not trust a product ID uploaded by the client.

Message codes `201`/`202` are only examples; the project should register them consistently across `builda.online.json`, the client and the Room.

## Payment Fulfillment Flow (Room Side)

Use **`doOrderV2` / `do_order_v2`** by default. The order is completed only after your callback reports that the goods were granted.
Exception: a Room that calls Builda Logic cannot use `doOrderV2` yet (the deploy fails with `doOrderV2 cannot be combined with Room logic calls yet`). Deliver those purchases in Logic (`md_agent_logic.md`, Payments), or use `doOrder` in that Room; never both for one pay point.

1. Receive the `orderId` in a Match message from the client.
2. Call `doOrderV2(orderId, callback)` / `do_order_v2(order_id, callback)` **directly inside that `onMessage` handler**, before any `await`, never from `onTick`, a timer or a later callback: the platform binds the order to the player whose message is being handled. Called anywhere else, the start fails (TypeScript throws, Rust returns `Err(DoOrderError::NoAuthenticatedPlayer)`) and nothing is granted. The result enters the callback on a **later tick** (driven automatically by the platform; game code must not block waiting for it).
3. Grant goods only when `result.status === "allowed"` / `OrderDeliveryResult::Allowed`. Order information is on `result.order` / `Allowed(order)`; map the product only from the trusted `payId` / `pay_id`.
4. **Within the same `allowed` callback**, `fulfill` for that player to write player data (e.g. increment coins), then **return `GrantResult.Granted` / `GrantResult::Granted`**. Return `GrantResult.NotGranted` / `GrantResult::NotGranted` when you did not grant (unknown product, `fulfill` failed, any doubt).
5. The order is completed only when the callback returns `GrantResult.Granted` **and** made at least one `fulfill` write. In every other case (`NotGranted`, no `fulfill` write, the callback throws or panics, an invalid return value) nothing is recorded: the `fulfill` writes of that callback are discarded and the same `orderId` gets `allowed` again on a later `doOrderV2`. After fixing a bug in your grant code, do not grant manually: let the player (or your client) send the `orderId` again.
   The platform never pushes a not-granted order back to the Room; redelivery always starts from the client. Recover such orders the way the Builda game SDK payment guide describes: keep the `orderId` → `grantBy` from `Builda.iap.showPayPanel`, and once the player is in a Room, send the `room` orders returned by `Builda.iap.getPendingOrderIds()` with the same message as a new purchase (do not poll it, and do not call it right when the game starts). If the player buys the same item again, the platform returns the same unfinished order without charging again, and it is delivered then.
6. A completed order yields `already_delivered`. For any status other than `allowed`, the return value is ignored; return `GrantResult.NotGranted`.

Rules for the `allowed` callback:

- Grant **only** with `fulfill`. Do not use `cloudEnqueue` / `cloudFlush` / `cloud_enqueue_state`, and do not change other state there (Room state, Game Data, counters, rewards outside `fulfill`): **the callback can run more than once** for the same order, and only `fulfill` writes are discarded when the order is not completed. Sending a status message to the player is fine, but it may be sent more than once.
- Grant with **increments** where you can (e.g. `+100` coins). The grant is written only after the platform accepts the order, a moment after the callback returns; if a key you `Set` / `Delete` in the callback changes before then (for example the player spends), the platform does not overwrite it and holds the order for manual review, and you get a stuck-order notice.
- Return the result **synchronously**. In TypeScript only the exact value `GrantResult.Granted` counts; `"Granted"`, `true`, `undefined` or a Promise count as not granted and are logged as `invalid_grant_result`.
- If `fulfill` throws, return `GrantResult.NotGranted` (or let the error propagate); never return `Granted` after a failed `fulfill`.
- Reads inside the callback (`cloudReadCurrent`) already see this callback's `fulfill` writes.
- A reply sent from the callback (for example `granted`) goes out before the platform completes the order and may be sent more than once; the client can show success on it and treat a later `already_delivered` for the same `orderId` as success too.
- In Rust a panic in the callback is not caught: the order stays undelivered, but the whole Room closes with `ROOM_RUNTIME_ERROR` and messages sent in that call are lost. Handle errors and return `GrantResult::NotGranted` instead of panicking.
- The goods and the order completion are not one atomic transaction across Rooms; do not rely on exactly-once beyond what `already_delivered` reports.

TypeScript / Rust both only look at `OrderDeliveryResult`:
`allowed | rejected | already_delivered | manual_review | unavailable | expired`. `manual_review` means the platform could not confirm an earlier delivery of this order; do not grant again yourself.

### Fallback: `doOrder` / `do_order`

The older `doOrder(orderId, callback)` / `do_order(order_id, callback)` remains unchanged. Use it only when your grant cannot be repeated safely (for example it has effects outside `fulfill`). Differences from `doOrderV2`:

- The callback returns nothing. After an `allowed` callback the platform completes the order once all writes fulfilled in that callback are `APPLIED`, whether or not your code granted anything. A forgotten `fulfill` or an early return therefore completes the order with nothing granted, and it cannot be delivered again; the local Mock warns `room_mock_order_completed_without_fulfill` in that case.
- **On the payment path, do not call `cloudFlush` again inside the callback.** An already Completed order yields `already_delivered`; do not treat every non-`allowed` result as an order rejection.

Non-payment writes: a successful `cloudEnqueue` means the writes are queued; when you need to confirm this batch of writes has taken effect, call `cloudFlush` / `cloud_flush_barrier` and wait for `applied`. Existing snapshots are not refreshed automatically.

## Error Code Ownership (Read This Before Writing verify)

| Code | Responsible party | Typical scenario | How to write acceptance |
| --- | --- | --- | --- |
| `schema-error` | **Host business rules** | `increment` on an existing non-int64 value, invalid op, objectCbor and other types the Host rejects | The Room must **catch** `CloudStateError`, record the result, and **must not** let the exception bubble up to the tick |
| `guest-abi` | **WIT/ABI encoding** | Invalid variant tag, unrecognized wire form | **Usually cannot be deliberately injected online**; verify with the local Mock or fixtures, and mark the doc "N/A online" |
| `guest-abi` (historical pitfall) | **SDK mapping** (0.14.2 and earlier) | jco throws `ComponentError` with the real code in `payload.tag`; old SDKs read only `message` and misclassified type conflicts as `guest-abi` | Fixed in Room SDK **≥ 0.14.3**; not a Host issue |

Since TypeScript Room SDK 0.14.3: `mapCloudError` reads the jco `ComponentError.payload.tag` (e.g. `{ tag: "schema-error" }`),
and no longer misreports Host type conflicts as `guest-abi`. The Host's rules for increment type conflicts need no change.

## Common Mistakes

- Writing a non-int64 value first and then `increment`ing the same key fails with `schema-error`, not `unknown_error` or `guest-abi`.
- **`schema-error` does not kill the Room**; only a `CloudStateError` that the Guest leaves **uncaught** in a tick/flush callback triggers
  `ROOM_RUNTIME_ERROR` and closes the room.
- ABI/encoding exceptions (e.g. a wrong WIT value tag) are `guest-abi`. Decide by `CloudStateError.code`; do not catch broadly and then report everything as an unknown error.
- Online, when jco fails on a WIT enum it throws `ComponentError` with the real code in `error.payload.tag`; do not look only at `error.message`.
- Passing an int64 as `number` in the public API (the SDK tolerates it) is **not** a guest-abi probe; do not use "number posing as bigint" to verify guest-abi online.
- Ordinary writes: a successful `cloudEnqueue` means the writes are queued; when you need to confirm this batch of writes has taken effect, call `cloudFlush` and wait for `applied`. Existing snapshots are not refreshed automatically. Inside a payment callback, `cloudEnqueue` / `cloudFlush` are forbidden; use only `fulfill`.
- `already_delivered` means "already granted"; do not reply with an order rejection. Once an order is completed the Host will not enter the
  `allowed` callback again; do not `increment` yourself again to "make up for it".
- With `doOrderV2`, forgetting `return GrantResult.Granted` after `fulfill` leaves the order undelivered (it is retried, and nothing is granted). Always return it from the `allowed` branch.
- Do not read or write cloud variables starting with `builda.`; those are platform reserved keys.
- Authoritative gameplay state lives only in the Room. After `applied`, **re**-running `cloudLoadSnapshot` or loading the player on a new room entry reads the new value; sessions already holding an old snapshot are not refreshed automatically.
- The delete, broad catch, chained tests in flush callbacks and per-tick enqueue flooding in Demo/verify are **not** production templates.

## Pure Player Data Writes (No Payment)

When entering a room or when gameplay needs to persist progress:

1. `cloudLoadSnapshot(roleId, cb)` / `cloud_get_snapshot` + poll, to load the player's current cut.
2. During gameplay, modify with `cloudEnqueue` (handed to the Host to save in the background).
3. Only when you need to confirm this batch of writes has taken effect, `cloudFlush` and wait for `applied`; otherwise there is no need to flush "so that it gets saved". Existing snapshots are not refreshed automatically.
4. Verify with `cloudReadCurrent` or another `cloudLoadSnapshot`.

When no schema is registered, `schemaId` / `schemaVersion` may be passed as an empty string and `0` (same as online); when there are schema constraints, they must match what is agreed on the Builda side.
`increment` on a key that does not yet exist or has been deleted starts from 0; on an existing non-int64 value it fails.

## Concurrency, Consistency, Multi-Player Trades, and Recovery

- **Single-key CAS (`set` / `delete`) vs `increment`**: Every ordinary `cloudEnqueue` `set` or `delete` captures the Room's current `valueRevision` for that `(roleId, key)` at enqueue time: the snapshot loaded automatically when the player joined, or a later read or applied write of this Room (deleted keys keep their tombstone revision). **In `onJoin` the player's snapshot may not be ready.** Players matched into the Room when it starts usually have it before `onJoin`, but that is not guaranteed; a player who joins an already running Room does not. While it is not ready, reads and `increment` return `not-ready`, and a `set`/`delete` queued then has no base, so overwriting an existing key fails with `version-conflict` online and is not applied (creating a new key works). The snapshot arrives asynchronously and no callback waits for it, so overwrite existing keys only after `cloudLoadSnapshot` completes for that player, or once `cloudReadCurrent` for that player no longer returns `not-ready`; `cloudFlush` also returns `not-ready` while any member of the Room has no ready snapshot. `Room.playerData` (`openAsync` + `getAsync`/`updateAsync`) reads authoritatively and does not depend on this snapshot. A second `set`/`delete` on the same key while an earlier one is still queued merges with it and keeps the earlier base, so the two conflict or apply together. Calling `cloudLoadSnapshot` refreshes the confirmed view for **later** writes and never rebases already-queued `set`/`delete` mutations. If another writer modified the key first, the stale write fails with `version-conflict` (surfaced in `cloudFlush` `failed` result and item terminal status); the Room must re-read (`cloudLoadSnapshot` / `cloudReadCurrent`) and re-decide before writing again. `increment` is an atomic int64 delta add with no read-revision check—do **not** use `increment(-price)` as a conditional balance deduction. For cross-Room or concurrent conditional updates on a single key, prefer [target Player Data](room-player-data.md) (`openAsync` + `updateAsync` pure callback with automatic conflict retries).
- **Cross-Room handoff and leave/rejoin**: When a player actively leaves a Room that stays alive, pending writes continue to commit under the normal coalescing window; disconnect grace does not retire the player until the grace window ends. When the last human player leaves and triggers normal empty-room closure, the platform makes a best-effort bounded background drain after `onDispose` (up to ~5 seconds) to submit unsent ordinary writes; this does not cover explicit Room-initiated closes (`disconnect("game_completed")`), in-progress payment fulfillment (`doOrder`/`fulfill`), players whose snapshot is not ready or refreshing, writes that do not settle before the ~5-second drain limit, process crashes, runtime-error closes, forced room stops, or migrations. For critical saves that must be confirmed before closing or leaving, still call `cloudFlush` and wait for `applied` first. If a player leaves and later rejoins a Room that is still running, the Room either reloads a fresh snapshot if the previous session's cache was already reaped (same as an initial join above: reads and `increment` return `not-ready`, while `set`/`delete` queued before ready has no base and can fail with `version-conflict` on existing keys) or invalidates any retained cache and refreshes an authoritative snapshot (reads and writes return `not-ready` until the refresh completes); in both cases, wait for `cloudLoadSnapshot` or for `cloudReadCurrent` to stop returning `not-ready` before overwriting existing keys rather than relying on stale cache. Across concurrent Rooms or instances there is no global distributed single-writer lock: concurrent writes to the same key are arbitrated by `valueRevision` CAS (`version-conflict`), and late retries of an in-flight batch cannot overwrite a newer revision.
- **No cross-`roleId` atomic transactions (player-to-player trades)**: `cloudFlush` is **not** atomic across multiple `roleId`s—each player's data commits independently. Putting buyer debit (`roleA`), seller credit (`roleB`), and item ownership transfer into one `cloudFlush` can partially apply (`roleA` `applied` while `roleB` fails with `version-conflict`, `rejected`, or timeout). **Never** use `doOrder` / `fulfill` (Builda `ext-pay`) for player-to-player virtual currency or item trades; `doOrder`/`fulfill` is strictly for real-money Builda purchase orders for the paying player. For player-to-player trades or consignment, store an authoritative trade/escrow object in [Game Data](room-game-data.md) (using CAS `compareExchange` / `create` and per-player pending-settlement indexes) to drive an explicit state machine (`pending` -> `buyer_debited` -> `settled` / `refunded`), embed a unique business `tradeId` in each player's settlement write, and let any new Room idempotently complete or refund unfinished trades.
- **Timeouts, crashes, and idempotent re-read**: A `cloudFlush` `deadline-exceeded` or `expired` result never proves the write did not apply. After a timeout or Room crash, do not blindly repeat a non-idempotent debit or grant. Persist a unique business `txId` / `actionId` inside the authoritative player document (or Game Data trade object), re-read authoritative state (`cloudLoadSnapshot` or `Room.playerData.getAsync`), and retry or compensate only after confirming whether that `txId` was applied.
- **`cloudLoadSnapshot` access scope vs offline/other-Room players**: Legacy `cloudLoadSnapshot`, `cloudReadCurrent`, and `cloudEnqueue` only accept players currently belonging to this Room; requesting a non-member or offline player fails with `role-forbidden`. `cloudLoadSnapshot` fetches a fresh remote authoritative cut (not stale local cache), though it cannot observe another Room's uncommitted local buffer and does not auto-refresh other sessions. To read or conditionally update an offline player or a player in another Room of the same game (for example, settling a trade after the original Room closed), use [target Player Data](room-player-data.md) (`openAsync(roleId)` + `getAsync`/`updateAsync`) after validating the business relationship in trusted Room logic.
- **Legacy `privateKV` freeze and one-time migration**: Client `privateKV` is a separate client-side store; Rooms have no direct access to `privateKV`, and the platform never auto-migrates `privateKV` into Player Data. To migrate existing players: freeze new `privateKV` writes for migrated fields in the new client version, upload the legacy snapshot to the Room once, validate bounds and integrity server-side, write into Player Data with an explicit one-time migration marker key using CAS (`updateAsync` or `set` after snapshot) so retries are idempotent, and once confirmed `applied`, permanently stop reading or writing `privateKV` for those fields.

## TypeScript Room Example

### Payment Fulfillment (recommended: doOrderV2)

```typescript
import { GrantResult, decodeJson } from "@cysj/room";

const OP_REQUEST_DELIVERY = "201";
const OP_DELIVERY_RESULT = "202";
const COINS_BY_PAY_ID: Record<string, bigint> = { coins_100: 100n };

this.onMessage(OP_REQUEST_DELIVERY, (client, payload) => {
  const body = decodeJson<{ orderId?: string }>(payload);
  if (!body.orderId) return;
  this.doOrderV2(body.orderId, (result) => {
    if (result.status !== "allowed") {
      this.sendToUserJson(client.userId, OP_DELIVERY_RESULT, {
        ok: result.status === "already_delivered",
        reason: result.status,
      });
      return GrantResult.NotGranted;
    }
    // Map only confirmed products from the trusted payId.
    const coins = COINS_BY_PAY_ID[result.order.payId];
    if (coins === undefined) return GrantResult.NotGranted;
    this.fulfill([{ roleId: client.userId, key: "coins", operation: "increment", delta: coins }]);
    this.sendToUserJson(client.userId, OP_DELIVERY_RESULT, { ok: true, reason: "granted" });
    // Granted completes the order; if fulfill threw above, the order stays retryable.
    return GrantResult.Granted;
  });
});
```

### Payment Fulfillment (fallback: doOrder)

```typescript
this.onMessage(OP_REQUEST_DELIVERY, (client, payload) => {
  const body = decodeJson<{ orderId?: string }>(payload);
  if (!body.orderId) return;
  this.doOrder(body.orderId, (result) => {
    if (result.status === "already_delivered") {
      this.sendToUserJson(client.userId, OP_DELIVERY_RESULT, { ok: true, already: true });
      return;
    }
    if (result.status !== "allowed") {
      this.sendToUserJson(client.userId, OP_DELIVERY_RESULT, {
        ok: false,
        reason: result.status,
      });
      return;
    }
    // Map only confirmed products from the trusted payId.
    if (result.order.payId !== "coins_100") return;
    try {
    this.fulfill([
      {
        roleId: client.userId,
        key: "coins",
        operation: "increment",
        delta: 100n,
      },
    ]);
    } catch (error) {
      this.sendToUserJson(client.userId, OP_DELIVERY_RESULT, { ok: false, reason: "fulfill_failed" });
      return;
    }
    // Queueing is not completion. Confirm with a later already_delivered result.
    this.sendToUserJson(client.userId, OP_DELIVERY_RESULT, { status: "queued", payId: result.order.payId });
  });
});
```

### Non-payment Write + flush

```typescript
this.cloudEnqueue({
  roleId: client.userId,
  key: "score",
  operation: "set",
  value: { kind: "int64", value: 42n },
});
this.cloudFlush(10_000, (result) => {
  if (result.status === "applied") {
    this.log("info", "cloud score saved");
  }
});
```

## Rust Room Example

### Payment Fulfillment (recommended: do_order_v2)

Pass the authenticated `message.client.user_id` as owned data. Wire `report` to bounded owned result storage and consume it on a later tick. Never capture a borrowed `RoomContext` in a `'static` callback. Validate request size and bound in-flight requests before calling it. Replace the example product mapping with the confirmed catalog.

```rust
use cysj_room_sdk::{do_order_v2, fulfill, DoOrderError, GrantResult, OrderDeliveryResult};
use cysj_room_sdk::cloud_data_bindings::builda::cloud::types::{
    CloudOperation, CloudWriteRequestV1,
};

pub fn request_delivery(
    order_id: &str,
    role_id: String,
    report: impl FnOnce(&'static str) + 'static,
) -> Result<(), DoOrderError> {
    do_order_v2(order_id, move |result| {
        let order = match result {
            OrderDeliveryResult::Allowed(order) => order,
            other => {
                report(other.as_str());
                return GrantResult::NotGranted;
            }
        };
        let coins = match order.pay_id.as_str() {
            "coins_100" => 100,
            _ => {
                report("unsupported_product");
                return GrantResult::NotGranted;
            }
        };
        let written = fulfill(&[CloudWriteRequestV1 {
            role_id,
            key: "coins".to_string(),
            operation: CloudOperation::Increment,
            value: None,
            delta: Some(coins),
            schema_id: String::new(),
            schema_version: 0,
        }]);
        if written.is_err() {
            report("fulfill_failed");
            return GrantResult::NotGranted;
        }
        report("granted");
        GrantResult::Granted
    })
}
```

`GrantResult` is `#[must_use]`; the callback must return it on every path. `granted` is reported before the platform completes the order; use a subsequent `already_delivered` result to confirm completion.

### Payment Fulfillment (fallback: do_order)

```rust
use cysj_room_sdk::{do_order, fulfill, DoOrderError, OrderDeliveryResult};
use cysj_room_sdk::cloud_data_bindings::builda::cloud::types::{
    CloudOperation, CloudWriteRequestV1,
};

pub fn request_delivery(
    order_id: &str,
    role_id: String,
    report: impl FnOnce(&'static str) + 'static,
) -> Result<(), DoOrderError> {
    do_order(order_id, move |result| {
        let order = match result {
            OrderDeliveryResult::Allowed(order) => order,
            OrderDeliveryResult::AlreadyDelivered => { report("already_delivered"); return; }
            OrderDeliveryResult::Rejected => { report("rejected"); return; }
            OrderDeliveryResult::ManualReview => { report("manual_review"); return; }
            OrderDeliveryResult::Expired => { report("expired"); return; }
            OrderDeliveryResult::Unavailable => { report("unavailable"); return; }
        };
        let coins = match order.pay_id.as_str() {
            "coins_100" => 100,
            _ => { report("unsupported_product"); return; }
        };
        let result = fulfill(&[CloudWriteRequestV1 {
            role_id,
            key: "coins".to_string(),
            operation: CloudOperation::Increment,
            value: None,
            delta: Some(coins),
            schema_id: String::new(),
            schema_version: 0,
        }]);
        report(if result.is_ok() { "queued" } else { "fulfill_failed" });
    })
}
```

Handle the helper's immediate `Err` too. A `queued` result does not prove durable delivery; do not display payment completion based on it. Use a subsequent `already_delivered` result to confirm completion, with bounded retry/backoff and no per-tick polling.

### Non-payment: enqueue + poll flush in on_tick

```rust
// Room state must hold pending_flush: Option<u64>
fn start_flush_after_enqueue(&mut self) {
    if let Ok(handle) = cloud_state_api::cloud_flush_barrier(10_000) {
        self.pending_flush = Some(handle.id);
    }
}

fn on_tick(&mut self, context: &mut RoomContext, _delta_ms: u32) {
    let Some(handle_id) = self.pending_flush else { return };
    match cloud_state_api::cloud_poll_flush(cloud_state_api::FlushHandleV1 { id: handle_id }) {
        cloud_state_api::FlushPollResultV1::Applied(_) => {
            self.pending_flush = None;
            let _ = context.set_state(&CloudResult { saved: true });
        }
        cloud_state_api::FlushPollResultV1::Pending => {}
        _ => self.pending_flush = None,
    }
}
```

Flow: after `cloud_enqueue_state` succeeds, call `start_flush_after_enqueue`, then poll in subsequent `on_tick` calls until `Applied`.

## Writing verify / Probes (Lessons Learned)

### schema-error Matrix (increment Type Conflicts)

- **What to test**: for bool / string / float64 / bytes, `set` first and then `increment` → `CloudStateError.code === "schema-error"`.
- **objectCbor**: the Host may return `schema-error` already at the **`set` stage** (never reaching increment); the verify step expectation must state clearly whether it is
  `set` or `increment`; do not write increment for all of them.
- **How to test**:
  - Inside the Room, handle only **one** kind at a time; an `increment` failure must be **try/catch**ed, and the code written into `results[]`.
  - **Never** chain the next item from inside a `cloudFlush` callback (set → flush → increment × N). The old pattern triggers
    `ROOM_RUNTIME_ERROR` (uncaught Guest exception) within ~1s, unrelated to schema-error.
  - Recommended: **the client sends one Match message per kind**, and the Room runs only one probe; or run them serially inside the Room but **do not start the next item inside the flush callback**.
- **SDK version**: Room SDK **≥ 0.14.3** (Skill **≥ 0.30.3**); otherwise type conflicts may be misreported as `guest-abi`.

### guest-abi (WIT/ABI)

- **N/A online**: the public TS/Rust APIs cannot inject an invalid WIT wire; SDK-tolerated paths such as `number`→int64 **should not** be expected to produce guest-abi.
- **Where to verify**: in the local Mock / unit tests, simulate `invalid variant tag for cloud-value-v1: …` or invalid tag injection;
  expect `CloudStateError.code === "guest-abi"`.
- Skill and verify must be marked "guest-abi not verified online / covered by Mock", to avoid rework.

### flush / Payment Probes

- Non-payment: when confirmation is needed, `cloudFlush` until `applied`; in a payment callback **only `fulfill`; do not enqueue / flush**. The payment order is fixed: `doOrderV2` → `allowed` → `fulfill` → return `GrantResult.Granted`.
- Demo-only probes such as broad catch, tick-burst and delete coins are not production templates.

### Experience and Observability (Not Online Defects)

- Use a select-all-and-copy UI for long logs; when investigating online issues, prefer the **roomId**. Storage implementation details do not belong in game code.
- Client `builda publish` and Room deploy are two separate pipelines; after changing Room logic, the App must be fully exited and re-entered to avoid caching the old WASM.

## Online Acceptance Checklist

- The Room is deployed (including cloud / payment logic); Room SDK ≥ 0.14.3, Skill ≥ 0.30.3.
- Client ext-pay succeeds and the Match message reaches the Room.
- Payment: retrying `doOrderV2` after Complete should yield `already_delivered` (already granted); a callback that returned `GrantResult.NotGranted` gets `allowed` again on retry and nothing was granted.
- **schema-error**: for bool/string/float64/bytes, set then increment → `schema-error`; the Guest must catch it, and the Room must not close because of this code.
- **objectCbor**: accept the code at the step (set or increment) agreed in the docs; do not judge failure solely on "never reached increment".
- **guest-abi**: mark N/A online; Mock coverage of the invalid-tag path is enough.
- Player data: when confirmation is needed, after flushing to `applied`, **re-entering the room or re-snapshotting** reads the new value; sessions already holding an old snapshot are not refreshed automatically.
- The local Mock cannot replace final verification of cloud/payment.
