# Game Data: Market Recipe

Back to [Game Data core rules](room-game-data.md).

## Market recipe

A complete player market built from the size rules above. Every listing is its own object in
`market-listings`, found through the `market-by-price` sorted index. The trade intent (`trade`) is stored
on the listing itself and advances `reserved -> debited -> credited`, so a crash between steps can be
repaired from that one object; there is no shared `pending`, `intents` or `settlements` object. A seller
cannot buy their own listing. Coins move in each player's own Player Data with direction-specific guards
(`<listing>:debit`, `<listing>:credit`). Each wallet keeps only its last 32 guards, so a retried step does not
apply twice while the wallet never grows with trade volume; that window is bounded, so repair a stuck trade
from `trade.phase`, not from the window alone. Sold and cancelled listings leave the index immediately and
`cleanupClosed` deletes them after a day (index member first, then the object). It also re-indexes open
listings whose index write was lost; readers such as `readMarketPage` already skip index members whose object
is missing or not open. Call it from a `latest` refresh timer, one page per run.

Run these functions inside the Room's `runAsync` task (TypeScript) or `spawn_local` (Rust). They show the
data layout and step order; add your own item delivery, `outcome_unknown` recovery with the original
handle, and a repair pass for listings left in `trade.phase` `reserved` or `debited`. Use your existing
Player Data wallet schema instead of the illustrative `wallet` string.

```typescript
// Market recipe (TypeScript)
import type { GameData, GameDataError, JSONObject, PlayerData, PlayerDataDecision, PlayerDataRead, ReadResult } from "@cysj/room";

const LISTINGS = "market-listings"; // One object per listing; the key is the listing ID.
const BY_PRICE = "market-by-price"; // Sorted index: member = listing ID, score = price.
const CLEANUP_AFTER_MS = 24 * 60 * 60 * 1000;
// Each wallet remembers its last 32 applied guards so a retried step does not apply twice. The window is
// bounded on purpose; trade.phase on the listing is the durable record of how far a trade got.
const RECENT_GUARDS_MAX = 32;

export async function listItem(data: GameData, id: string, seller: string, item: string, price: number): Promise<void> {
  await data.objects(LISTINGS).createAsync(id, { seller, item, price, status: "open" });
  await data.sortedIndex(BY_PRICE).setScoreAsync(id, price);
}

/** Pure reservation transform: only an open, untraded listing of another player can be reserved. */
export function reserveListing(current: ReadResult<JSONObject>, buyer: string): JSONObject {
  if (!current.found || current.value.status !== "open" || current.value.trade !== undefined ||
      current.value.seller === buyer) {
    // Only abort a real conditional write when the precondition fails; never use updateAsync throw as a strong read.
    throw new Error("listing_unavailable");
  }
  return { ...current.value, trade: { buyer, phase: "reserved" } };
}

function setPhase(current: ReadResult<JSONObject>, from: string, next: JSONObject): JSONObject {
  const trade = current.found ? current.value.trade : undefined;
  if (!current.found || typeof trade !== "object" || trade === null || Array.isArray(trade) || trade.phase !== from) {
    throw new Error("trade_phase_mismatch");
  }
  return { ...current.value, ...next };
}

export async function buy(data: GameData, players: PlayerData, id: string, buyer: string, nowMs: number): Promise<boolean> {
  const listings = data.objects(LISTINGS);
  // 1. Reserve. The trade intent lives on the listing itself, never in a shared intents object.
  const reserved: { seller?: string; price?: number } = {};
  try {
    await listings.updateAsync(id, (current) => {
      const next = reserveListing(current, buyer);
      reserved.seller = String(next.seller);
      reserved.price = Number(next.price);
      return next;
    });
  } catch (cause) {
    // Treat only callback rejection as unavailable; rethrow outcome_unknown/rate_limited/unavailable so recovery runs.
    if ((cause as GameDataError<unknown>)?.code === "callback_failed") return false;
    throw cause;
  }
  if (reserved.seller === undefined || reserved.price === undefined) return false;
  // 2. Debit the buyer, then record the phase on the listing.
  if (!(await adjustWallet(players, buyer, `${id}:debit`, -reserved.price))) {
    await listings.updateAsync(id, (current) => {
      if (!current.found) throw new Error("listing_missing");
      const { trade: _released, ...rest } = current.value;
      return rest;
    });
    return false;
  }
  await listings.updateAsync(id, (current) => setPhase(current, "reserved", { trade: { buyer, phase: "debited" } }));
  // 3. Credit the seller, then close the listing and drop it from the index; cleanup deletes the object later.
  await adjustWallet(players, reserved.seller, `${id}:credit`, reserved.price);
  await listings.updateAsync(id, (current) =>
    setPhase(current, "debited", { trade: { buyer, phase: "credited" }, status: "sold", closedAt: nowMs }));
  await data.sortedIndex(BY_PRICE).removeAsync(id);
  return true;
}

export async function cancel(data: GameData, id: string, seller: string, nowMs: number): Promise<void> {
  await data.objects(LISTINGS).updateAsync(id, (current) => {
    if (!current.found || current.value.seller !== seller || current.value.status !== "open" ||
        current.value.trade !== undefined) {
      throw new Error("listing_not_cancellable");
    }
    return { ...current.value, status: "cancelled", closedAt: nowMs };
  });
  await data.sortedIndex(BY_PRICE).removeAsync(id);
}

/**
 * One bounded maintenance page: deletes closed listings older than CLEANUP_AFTER_MS (index member first, so no
 * dangling member is left) and re-indexes open listings whose index write was lost. Returns the next cursor.
 */
export async function cleanupClosed(data: GameData, nowMs: number, cursor?: string): Promise<string | null> {
  const listings = data.objects(LISTINGS);
  const index = data.sortedIndex(BY_PRICE);
  const page = await listings.listKeysAsync({ limit: 20, ...(cursor ? { cursor } : {}) });
  if (page.keys.length === 0) return page.nextCursor;
  for (const item of await listings.getManyAsync(page.keys)) {
    if ("error" in item || !item.result.found) continue;
    const { value, revision } = item.result;
    if (value.status === "open") {
      if (!(await index.getScoreAsync(item.key)).found) await index.setScoreAsync(item.key, Number(value.price));
      continue;
    }
    if (nowMs - Number(value.closedAt ?? nowMs) >= CLEANUP_AFTER_MS) {
      await index.removeAsync(item.key);
      await listings.removeAsync(item.key, { expectedRevision: revision });
    }
  }
  return page.nextCursor;
}

/** Pure wallet transform: applies `delta` once per guard. `applied` is false only when funds are missing. */
export function walletDecision(current: Readonly<PlayerDataRead>, guard: string, delta: number):
    { decision: PlayerDataDecision; applied: boolean } {
  const wallet = readWallet(current);
  if (wallet.recent.includes(guard)) return { decision: { kind: "keep" }, applied: true }; // Retry of an applied step.
  const balance = wallet.balance + delta;
  if (balance < 0) return { decision: { kind: "keep" }, applied: false };
  const recent = [...wallet.recent, guard].slice(-RECENT_GUARDS_MAX);
  return {
    decision: { kind: "set", value: { kind: "string", value: JSON.stringify({ balance, recent }) },
      schemaId: "wallet", schemaVersion: 1 },
    applied: true,
  };
}

async function adjustWallet(players: PlayerData, roleId: string, guard: string, delta: number): Promise<boolean> {
  const target = await players.openAsync(roleId);
  const state = { applied: false };
  try {
    await target.updateAsync("wallet", (current) => {
      const { decision, applied } = walletDecision(current, guard, delta);
      state.applied = applied;
      return decision;
    });
  } finally {
    await target.closeAsync();
  }
  return state.applied;
}

function readWallet(current: Readonly<PlayerDataRead>): { balance: number; recent: string[] } {
  if (!current.found || current.value.kind !== "string") return { balance: 0, recent: [] };
  try {
    const parsed = JSON.parse(current.value.value) as { balance?: unknown; recent?: unknown };
    return { balance: Number(parsed.balance) || 0, recent: Array.isArray(parsed.recent) ? parsed.recent.map(String) : [] };
  } catch {
    return { balance: 0, recent: [] };
  }
}
```

Rust uses the same layout. An `update_async` callback that returns a non-object value (here
`Value::Null`) commits nothing.

```rust
use std::cell::{Cell, RefCell};
use std::rc::Rc;

use cysj_room_sdk::{
    BatchItem, CallOptions, GameData, ObjectRead, PlayerData, PlayerDataCallOptions, PlayerDataDecision,
    PlayerDataRead, PlayerDataValue, RemoveOptions, WriteOptions,
};
use serde_json::{json, Value};

const LISTINGS: &str = "market-listings"; // One object per listing; the key is the listing ID.
const BY_PRICE: &str = "market-by-price"; // Sorted index: member = listing ID, score = price.
const CLEANUP_AFTER_MS: i64 = 24 * 60 * 60 * 1000;
// Each wallet remembers its last 32 applied guards so a retried step does not apply twice. The window is
// bounded on purpose; trade.phase on the listing is the durable record of how far a trade got.
const RECENT_GUARDS_MAX: usize = 32;

pub async fn list_item(data: &GameData, id: &str, seller: &str, item: &str, price: i64) -> Result<(), String> {
    let listing = json!({ "seller": seller, "item": item, "price": price, "status": "open" });
    data.objects(LISTINGS).create_async(id, &listing, WriteOptions::default()).await.map_err(|e| e.code)?;
    data.sorted_index(BY_PRICE).set_score_async(id, price, WriteOptions::default()).await.map_err(|e| e.code)?;
    Ok(())
}

/// Pure reservation transform: only an open, untraded listing of another player can be reserved.
pub fn reserve_listing(current: &ObjectRead, buyer: &str) -> Option<Value> {
    match current {
        ObjectRead::Found { value, .. }
            if value["status"] == "open" && value.get("trade").is_none() && value["seller"] != buyer =>
        {
            let mut next = value.clone();
            next["trade"] = json!({ "buyer": buyer, "phase": "reserved" });
            Some(next)
        }
        _ => None,
    }
}

/// Moves the trade from phase `from` to `phase`, merging `extra` fields; a non-object result commits nothing.
fn advance(current: &ObjectRead, from: &str, buyer: &str, phase: &str, extra: &Value) -> Value {
    match current {
        ObjectRead::Found { value, .. } if value["trade"]["phase"] == from => {
            let mut next = value.clone();
            next["trade"] = json!({ "buyer": buyer, "phase": phase });
            if let (Some(fields), Some(more)) = (next.as_object_mut(), extra.as_object()) {
                fields.extend(more.clone());
            }
            next
        }
        _ => Value::Null,
    }
}

pub async fn buy(data: &GameData, players: &PlayerData, id: &str, buyer: &str, now_ms: i64) -> Result<bool, String> {
    let listings = data.objects(LISTINGS);
    // 1. Reserve. The trade intent lives on the listing itself, never in a shared intents object.
    let reserved = Rc::new(RefCell::new(None::<(String, i64)>));
    let (seen, who) = (reserved.clone(), buyer.to_string());
    let reserve = listings.update_async(id, 8, CallOptions::default(), move |current| {
        let next = reserve_listing(current, &who);
        *seen.borrow_mut() = next.as_ref().map(|listing| {
            (listing["seller"].as_str().unwrap_or_default().to_string(), listing["price"].as_i64().unwrap_or(0))
        });
        // Only abort a conditional write when the precondition fails; never use update_async as a strong read.
        next.unwrap_or(Value::Null)
    });
    if let Err(error) = reserve.await {
        if error.code == "invalid_argument" && error.reason.as_deref() == Some("invalid_callback_result") {
            return Ok(false);
        }
        return Err(error.code);
    }
    let Some((seller, price)) = reserved.borrow_mut().take() else { return Ok(false) };
    // 2. Debit the buyer, then record the phase on the listing.
    if !adjust_wallet(players, buyer, &format!("{id}:debit"), -price).await? {
        let release = listings.update_async(id, 8, CallOptions::default(), |current| match current {
            ObjectRead::Found { value, .. } => {
                let mut next = value.clone();
                next.as_object_mut().map(|fields| fields.remove("trade"));
                next
            }
            ObjectRead::Missing { .. } => Value::Null,
        });
        release.await.map_err(|e| e.code)?;
        return Ok(false);
    }
    let who = buyer.to_string();
    let debited = listings.update_async(id, 8, CallOptions::default(), move |current| {
        advance(current, "reserved", &who, "debited", &json!({}))
    });
    debited.await.map_err(|e| e.code)?;
    // 3. Credit the seller, then close the listing and drop it from the index; cleanup deletes the object later.
    adjust_wallet(players, &seller, &format!("{id}:credit"), price).await?;
    let who = buyer.to_string();
    let sold = listings.update_async(id, 8, CallOptions::default(), move |current| {
        advance(current, "debited", &who, "credited", &json!({ "status": "sold", "closedAt": now_ms }))
    });
    sold.await.map_err(|e| e.code)?;
    data.sorted_index(BY_PRICE).remove_async(id, WriteOptions::default()).await.map_err(|e| e.code)?;
    Ok(true)
}

pub async fn cancel(data: &GameData, id: &str, seller: &str, now_ms: i64) -> Result<(), String> {
    let owner = seller.to_string();
    let update = data.objects(LISTINGS).update_async(id, 8, CallOptions::default(), move |current| match current {
        ObjectRead::Found { value, .. }
            if value["seller"] == owner.as_str() && value["status"] == "open" && value.get("trade").is_none() =>
        {
            let mut next = value.clone();
            next["status"] = json!("cancelled");
            next["closedAt"] = json!(now_ms);
            next
        }
        _ => Value::Null,
    });
    update.await.map_err(|e| e.code)?;
    data.sorted_index(BY_PRICE).remove_async(id, WriteOptions::default()).await.map_err(|e| e.code)?;
    Ok(())
}

/// One bounded maintenance page: deletes closed listings older than CLEANUP_AFTER_MS (index member first, so no
/// dangling member is left) and re-indexes open listings whose index write was lost. Returns the next cursor.
pub async fn cleanup_closed(data: &GameData, now_ms: i64, cursor: Option<String>) -> Result<Option<String>, String> {
    let (listings, index) = (data.objects(LISTINGS), data.sorted_index(BY_PRICE));
    let page = listings.list_keys_async(None, Some(20), cursor.as_deref(), CallOptions::default());
    let (keys, next_cursor) = page.await.map_err(|e| e.code)?;
    if keys.is_empty() {
        return Ok(next_cursor);
    }
    for item in listings.get_many_async(&keys, CallOptions::default()).await.map_err(|e| e.code)? {
        let BatchItem::Ok { key, result: ObjectRead::Found { value, revision, .. } } = item else { continue };
        if value["status"] == "open" {
            if index.get_score_async(&key, CallOptions::default()).await.map_err(|e| e.code)?.is_none() {
                let price = value["price"].as_i64().unwrap_or(0);
                index.set_score_async(&key, price, WriteOptions::default()).await.map_err(|e| e.code)?;
            }
            continue;
        }
        if now_ms - value["closedAt"].as_i64().unwrap_or(now_ms) >= CLEANUP_AFTER_MS {
            index.remove_async(&key, WriteOptions::default()).await.map_err(|e| e.code)?;
            let expected = RemoveOptions { expected_revision: Some(revision), ..RemoveOptions::default() };
            listings.remove_async(&key, expected).await.map_err(|e| e.code)?;
        }
    }
    Ok(next_cursor)
}

/// Pure wallet transform: applies `delta` once per guard. The flag is false only when funds are missing.
pub fn wallet_decision(current: &PlayerDataRead, guard: &str, delta: i64) -> (PlayerDataDecision, bool) {
    let mut wallet = match current {
        PlayerDataRead::Found { value: PlayerDataValue::StringValue(text), .. } => {
            serde_json::from_str::<Value>(text).unwrap_or_else(|_| json!({ "balance": 0, "recent": [] }))
        }
        _ => json!({ "balance": 0, "recent": [] }),
    };
    let mut recent: Vec<String> = serde_json::from_value(wallet["recent"].clone()).unwrap_or_default();
    if recent.iter().any(|seen| seen == guard) {
        return (PlayerDataDecision::Keep, true); // A retry of a step that already applied.
    }
    let balance = wallet["balance"].as_i64().unwrap_or(0) + delta;
    if balance < 0 {
        return (PlayerDataDecision::Keep, false);
    }
    recent.push(guard.to_string());
    if recent.len() > RECENT_GUARDS_MAX {
        recent.remove(0);
    }
    wallet["balance"] = json!(balance);
    wallet["recent"] = json!(recent);
    let value = PlayerDataValue::StringValue(wallet.to_string());
    (PlayerDataDecision::Set { value, schema_id: "wallet".into(), schema_version: 1 }, true)
}

async fn adjust_wallet(players: &PlayerData, role_id: &str, guard: &str, delta: i64) -> Result<bool, String> {
    let target = players.open_async(role_id, PlayerDataCallOptions::default()).await.map_err(|e| e.code)?;
    let applied = Rc::new(Cell::new(false));
    let (flag, guard) = (applied.clone(), guard.to_string());
    let update = target.update_async("wallet", PlayerDataCallOptions::default(), move |current| {
        let (decision, ok) = wallet_decision(current, &guard, delta);
        flag.set(ok);
        decision
    });
    let result = update.await;
    let _ = target.close_async(PlayerDataCallOptions::default()).await;
    result.map_err(|e| e.code)?;
    Ok(applied.get())
}
```
