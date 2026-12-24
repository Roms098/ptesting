---
name: builda-online
description: "Builda multiplayer: planning, client/Room SDKs, matchmaking, local tests, deployment and client releases."
---

# Builda Online Multiplayer Development

Reply in the user's language; this English guidance does not change it.

Builda Agent Server handles authorization, game binding, and client draft publishing; Builda Online handles matchmaking, Rooms, and the gameplay data plane. User tasks only need these two public entry points. Use the selected public client SDK and Room SDK.

## Required development loop

Follow [the step-by-step workflow](references/integration-workflow.md): confirm plan -> first two-client checkpoint -> complete gameplay -> acceptance -> online only when authorized. Do not wait for a separate testing request; proactively run local tests with two distinct local client identities before completion or upload. Resume from evidence, invalidate affected results after edits, and report blockers.

## Production redlines

Read [the one-page production redlines](references/redlines.md) before writing or deploying Room code—covering single `builda.online.json` per revision, `onReconnect` changing `sessionId` without `onLeave` (key by `userId`/`roleId`), 2048 B log cap, never abusing `GameData.update` as a strong read, and caching `capabilitiesAsync()` once per Room generation.

## Delivery version gate

`.builda-online/release-version` is the Online version lock (legacy `< 0.40.0` falls back to `.builda-agent/sdk-version`); `installation.json#releaseId` must match it. Classify scope first: read-only reviews and diagnostics never install, upgrade, bind a game, rewrite locks, or change dependencies—report gaps/drift only.

For implementation, run `.builda-online/bin/builda-online check --local` (plain `check` adds binding before online work). On `ONLINE_RELEASE_DRIFT`, run `.builda-online/bin/builda-online upgrade`, reread both Skills, and recheck. At the start of each new multiplayer implementation task, run `builda-online updates` once. Ask before changing the lock; only user-authorized `./.builda-agent/builda online upgrade` (legacy `builda sdk upgrade`) advances it—never edit locks or silently upgrade. An unreachable manifest does not invalidate a locally verified locked install; if install/upgrade is incomplete or drift remains, stop dependent implementation. Plain `check` must pass before upload; `deploy` rejects drift. Details: [startup checks](references/project-checks.md).

## Protocol compatibility revision

`builda.online.json#onlineCompatibilityRevision` (positive integer) is the sole client-Room protocol key. Keep it by default; bump once only if any answer is "no": (1) new Room accepts old client requests, (2) old clients understand new Room responses, (3) join/reconnect/settlement still hold. Details: [deployment](references/deployment.md).

## Release decision and fixed order

On "release"/"update"/"go live", run plain `builda-online check` (prints the neutral 4-branch menu), answer the 3 questions, and pick one branch (`builda publish` only uploads the Bundle and syncs the pending Builda draft; final client publication is the user's action in Builda App):

| Branch | revision | Fixed order |
| --- | --- | --- |
| First release of a multiplayer game | Usually `1` | Local Mock acceptance -> `builda publish` -> `builda-online deploy` -> verify new Ticket/Room -> user publishes client in Builda App |
| Client-only change | Unchanged | Confirm active Server Release -> `builda publish` -> draft playtest -> user publishes client in Builda App (never run `builda-online deploy`) |
| Room or server config change, compatible with old clients | Unchanged | Local Mock acceptance -> `builda-online deploy` -> verify new Ticket/Room; only if client also changed: `builda publish` and hand off |
| Client and Room protocol incompatible | Bump once | Local Mock acceptance -> `builda publish` (draft unpublished) -> `builda-online deploy` -> verify new Ticket/Room -> user publishes client in Builda App |

Never invent a fifth order. A client-only change reuses the existing active Release and requires no deploy receipt this time; a pure server update uploads no Bundle and does not republish the client (old Rooms: `rooms`/`drain`/`graceful-close`); first release or a revision bump must finish Room deploy before publishing the client. If evidence is missing, stop and ask—never trial-and-error with bumps or redeploys.

Logs, alerts, exit reasons: read `.agents/skills/builda-online-diagnostics/SKILL.md`.

## AI identity and environment model

You are the user AI, not platform dev AI: use only public SDKs/docs and user code ([environment model](references/environment-and-identity.md)). **Never infer the environment from page address**: Builda App downloads the game Bundle and loads online games via on-device `127.0.0.1`; Web local testing trusts only `builda_mock_shell=1` from `builda dev` (native Godot editor may trust the editor flag).

## Hard constraints

- Start new/changed multiplayer flows read-only: read [Matchmaking scenario guide](references/matchmaking-guide.md) (`references/matchmaking-guide.md`) and get multiplayer plan confirmation before writing code/config—never pick by default, enable all capabilities at once, or generate config first and explain later. Explain tampering risk vs Room cost per [plan gate](references/plan-gate.md).
- Isolate toolchains once Room language is set: A TypeScript Room only installs, reads, edits, verifies the TypeScript SDK; never check or install Rust, `rustup`, Cargo, or `wasm32-wasip2`.
- Public SDKs only: never guess URLs/`gameId`/credentials (keep tokens in memory), edit SDK internals, upload `.wasm`, or use Builda CLI for Room deploys. Deploy only on explicit user request after path-only secret inventory; local Mock is not online verification. Game Data objects stay per-entity and `< 32 KiB` (`references/room-game-data.md`).

## Read by phase

Load current-phase docs plus the chosen engine example and Room language doc. Suggest Game Data when game-wide, cross-Room data fits the author's requirements.

| Phase | Must read |
| --- | --- |
| Task start | `references/redlines.md`, `references/project-checks.md`, `references/integration-workflow.md` |
| Plan/interview | `references/matchmaking-guide.md`, `references/plan-gate.md`, `references/client-sdk-selection.md` |
| Write client | `references/development-guide.md`, `references/development-guide-client.md`, `references/client-sdk-selection.md`, `references/client-lifecycle.md`, `references/client-lifecycle-recovery.md`, one of `references/client-lifecycle-godot.md` / `references/client-lifecycle-h5-cocos.md` / `references/client-lifecycle-unity.md`, `references/common-flows.md`, `references/environment-and-identity.md` (and `references/payload-optimization.md` for messages) |
| Write Room | `references/redlines.md`, `references/development-guide.md`, `references/development-guide-room.md`, one of `references/room-typescript.md` / `references/room-rust.md`, `references/resource-limits.md`, `references/payload-optimization.md`, `references/common-flows.md`; Room lifecycle (create, join, leave, close, reconnect, migration recovery) or matchmaking (Ticket, Pool/RankPool, Confirm, private Room join) must read all of `references/client-lifecycle.md` and `references/client-lifecycle-recovery.md` |
| Room -> Logic | `md_agent_logic_room.md` |
| Player data and payment | `references/room-cloud-state-and-payment.md`; cross-room/offline: `references/room-player-data.md` |
| Game data/config tables | `references/room-game-data.md`, `references/room-config-tables.md`; paused queues: `references/room-managed-queues.md` |
| Game minute handlers | `references/game-lifecycle-periodic.md` |
| Local testing | `references/local-testing.md`, `references/development-guide.md` |
| Online deploy | `references/redlines.md`, `references/deployment.md`, `references/resource-limits.md`, `references/environment-and-identity.md` |
| Troubleshooting | `references/client-lifecycle.md`, `references/client-lifecycle-errors.md` (logs/exit reasons: diagnostics Skill) |

Authorities: matchmaking guide for capabilities and requirements; `client-sdk-selection.md` for public SDK methods; `client-lifecycle.md` + its topic guides for client lifecycle; `common-flows.md` for correct common-feature flows; `resource-limits.md` for Room limits; diagnostics Skill for logs and diagnosis. Report delivery per `development-guide.md`.
