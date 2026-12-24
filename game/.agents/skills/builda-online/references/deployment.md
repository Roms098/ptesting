# Online Room Build and Deployment

Deployment validates `onlineCompatibilityRevision` against the Builda client draft, builds an immutable Artifact from source, and activates the new Server Release for that revision. Client Bundles and Server Releases evolve independently, with no one-to-one binding. Users have only two environments: "local source Mock" and "online" (no user-facing test/staging/sandbox server). Run deployment only when the user explicitly asks to deploy or go live.

## Read by topic

| Read when | Guide |
| --- | --- |
| Editing `builda.online.json` v3/v4 matchKeys, teams, factions, or Admission mappings | [builda.online.json v3 and v4 Schema](deployment-config-v3.md) |
| Structuring shared TypeScript code, Rust workspace `Cargo.toml`/pins, or local verification | [Source Layout and Local Verification](deployment-source-layout.md) |
| Running `builda-online verify` or fixing SDK mismatch, proxy/network drops, or HTTP 401 | [Verification and Troubleshooting](deployment-troubleshooting.md) |

## General Deployment Rules

- Check [Room resource limits](resource-limits.md) (file count, unpacked/archive size). Before uploading, Room source must also pass `.builda-online/bin/builda-online check` (`onlineRelease` must equal the effective Online version lock `.builda-online/release-version` or legacy `.builda-agent/sdk-version`; on `ONLINE_RELEASE_DRIFT`, run `.builda-online/bin/builda-online upgrade` first; `deploy` also rejects drift).
- Room placement and checkpoints are platform-managed; Room code only implements checkpoint/restore callbacks.
- For client draft work, run Builda `check` and `auth` in `game/`, then follow the Builda Skill (`bundle-check`, upload, draft).
- Online source builds and local toolchains are independent: local Mock and the online build run the same Room business source; when `deployment.source_languages` includes `typescript`, online builds compile TypeScript source to WASM; local Mock never builds WASM and local build outputs are never uploaded.
- `deployment.client` must be `builda-online` and `source_languages` must include the current Room language; if missing, stop and report (never fall back to legacy Builda CLI Online deploy or hand-call unpublished endpoints / upload `.wasm`).
- Keep the Builda draft unpublished while continuing the already-authorized Room deployment and verification steps below. Only after the matching revision has an active Server Release and real-player verification passes, hand off to the user for final review and publication in the Builda App.

## Shared TypeScript Code and Upload Boundaries

Deploy the `room-source` directory, not `room-source/room.ts`, and verify imports build from a clean temporary directory without files outside the upload root. Full TypeScript upload boundaries, Rust workspace layout, and local verification: see [Source Layout and Local Verification](deployment-source-layout.md#shared-typescript-code-and-upload-boundaries).

## 1. Pre-deployment Checks and Product Plan Gate

Run `./.builda-online/bin/builda-online check` (Windows: `builda-online.cmd check`). It verifies game binding, install/SDK/Contract locks, TS Room `@cysj/room` drift + online build compatibility + `tsc --noEmit` (with `--room-source`), unique `onlineCompatibilityRevision` (`DUPLICATE_ONLINE_COMPATIBILITY_REVISION`), H5/Cocos Chrome 80+ compatibility (`minChromeMajor`, emitting `tsconfig.json`, heuristic JS warnings), and no `location.hostname`/loopback Mock detection (`builda_mock_shell=1` only). Local checks do not query or prove the existence of an online client draft.

Deployment is not the time to decide gameplay for the first time (CF-style looping room, MMORPG/shadow room, or Honor of Kings-style single-match Pool). Before generating or modifying `builda.online.json`, you must first complete the multiplayer plan confirmation in `matchmaking-guide.md`; without a confirmation sheet, stop deployment preparation and only do a read-only survey. After confirmation, AI must directly maintain the project's `builda.online.json` and the Room source directory for the current language (never leave only a sample JSON or half-wired `matchKey`, and `source` must point to the Room source actually verified—no second deployment-only copy). Before uploading, pass the [required local Mock acceptance gate](local-testing.md)—stop before upload; do not use deployment to replace local testing.

## 3. `builda.online.json` v3

Full `builda.online.json` v3/v4 schema (`schemaVersion` 3 vs 4, `teamCount × teamSize` `1..50`, factions, Admission API mapping): see [builda.online.json v3 and v4 Schema](deployment-config-v3.md#3-buildaonlinejson-v3).

### Rust Room project layout

Full Rust workspace `Cargo.toml`, pinned dependencies, TS-to-Rust migration, and local verification: see [Source Layout and Local Verification](deployment-source-layout.md#rust-room-project-layout).

## 5. Run the Deployment

Classify the change per `SKILL.md` "Release decision and fixed order": for a client-only change when the current revision already has an active Server Release, do not run Room deployment. For a first release or an incompatible upgrade, you must first sync the client draft, then deploy the Server Release for the same revision, and only then let the user publish the client in the Builda App; after a revision bump, tell the user which old client versions are affected. A backward-compatible server-only update keeps the revision, uploads no Bundle, and does not require republishing the client.

```bash
# TypeScript
./.builda-online/bin/builda-online deploy <Room source entry .ts or TypeScript source directory containing room.ts> builda.online.json
# Rust
./.builda-online/bin/builda-online deploy <Rust Workspace dir> builda.online.json
```

The deploy client executes 6 steps: (1) Run Builda `check/auth`; (2) validate draft `onlineCompatibilityRevision`; (3) upload source and build immutable `prepared` Server Release; (4) write Match Activity snapshots; (5) activate the Server Release; (6) write local `.builda-online/last-deployment.json` (gitignored). Report only public receipt fields (`gameId`, `buildId`, `artifactId`, `onlineCompatibilityRevision`, `serverReleaseId`, `releaseStatus`, `matchKeys`, `partyKeys`, public Admission, `sourceSha256`); never print credentials, raw source, or internal routes.

### When a New Version Takes Effect

Protocol compatibility uses only the integer `onlineCompatibilityRevision` (not Bundle ID); never hash source or Bundles to decide whether to bump it. The version boundary is fixed when the Ticket is created; running authoritative objects are never hot-swapped:

- Existing waiting Tickets, Assignments, running Pool Rooms, and long-running Rooms keep their original Artifact;
- After another deployment on the same revision, new Tickets use the latest active Release; existing objects keep using the original Artifact;
- Even when a Room looping room calls `releaseRoom` and starts the next match in the same Room, it still runs the original Artifact until closed and recreated; platform recovery preserves the same Artifact.

Verify with a new Ticket and the receipt's `artifactId`; never silently kick players in a long-running Room without user-confirmed maintenance. To inspect or roll over old Rooms (`rooms`, `rooms drain`, confirmed `rooms graceful-close`), see [Running Rooms](deployment-troubleshooting.md#inspecting-and-rolling-over-running-rooms). A client draft can be published only after the same revision has an active Server Release (`releaseStatus=active`); a client-only change can reuse the revision's existing active Release and does not require redeploying the Room this time. Publishing first without an active Release causes `CLIENT_SERVER_VERSION_UNSUPPORTED` (never retry by entering another version).

## 6. Post-deployment Verification

Verify the selected client SDK in this game using `builda-online verify` and troubleshoot incompatible SDK, network/proxy interruption, or project-scoped HTTP 401 errors in [Verification and Troubleshooting](deployment-troubleshooting.md#6-post-deployment-verification).
