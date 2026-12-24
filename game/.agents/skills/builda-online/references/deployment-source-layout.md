# Deployment: Source Layout and Local Verification

Back to [Deployment core guide](deployment.md).

## Shared TypeScript Code and Upload Boundaries

The upload boundary is the source argument, not the whole game project. A single `.ts` upload contains only that file. A directory upload includes eligible files beneath that directory and requires `room.ts` at its root; it does not collect external imports, parent directories, path aliases, workspace packages, or `node_modules`. Symlinks and hard links are rejected.

For an H5 project sharing pure logic, prefer this layout (paths are illustrative):

```text
project/
  game/src/                  # H5 client
  room-source/
    room.ts                  # Room entry
    shared/
      protocol.ts            # Public message definitions
      rules.ts               # Portable pure gameplay functions
```

The Room imports `./shared/rules.ts`. The client imports only the public shared modules through its supported build configuration; never import `room.ts` into the client. When an H5 client bundler (`esbuild`, Vite, etc.) imports shared `.ts` files using explicit `.ts` extensions (such as `../room-source/shared/protocol.ts`), set `"allowImportingTsExtensions": true` (together with `"noEmit": true`) in the client `tsconfig.json` so `tsc --noEmit` matches bundler resolution. Use the same shared files for local Mock testing and deployment. Deploy the `room-source` directory, not `room-source/room.ts`, when these imports exist. This layout does not require moving an existing Room; apply the same containment rule to its current source root.

If the client build cannot import outside its own root, use a deterministic generation/copy step from one canonical shared source into the Room upload root and the client build inputs. Never maintain two hand-edited copies. Run that step before both checks, verify generated files match, and rerun affected tests after regeneration. Do not solve missing imports by uploading the whole project or adding symlinks.

Before requesting deployment authorization:

1. Trace all relative/transitive imports from `room.ts`; every business dependency must resolve inside the chosen upload root. Only documented public Room SDK imports may rely on the provided SDK. Do not assume npm packages, Node/browser APIs, client aliases, or external `file:` packages are available online.
2. Inspect the proposed file list and sizes, then the local archive contents when available. Confirm shared files are present and excluded directories contain no required dependency. Compilation in the original monorepo alone does not prove this.
3. Verify the source tree in a clean temporary directory, using only the public Room SDK plus an external verification toolchain, with no parent workspace dependencies or client aliases. Run type checks and the same-language Mock cases there. Keep tool dependencies outside the upload tree. Record the tested source identity and archive file list in the integration record.
4. Keep local acceptance and the authorized online source build separate: the isolated check catches missing local dependencies but does not certify WASM compatibility or authorize uploading.


### Rust Room project layout

The upload is the `source` directory only. Inside it:

- `manifestPath` is relative to `source` and names the `[workspace]` root `Cargo.toml` (a single crate adds an empty `[workspace]` table);
  `Cargo.lock` sits next to it and is uploaded. `package` is the `[package] name` of the Room crate, which outputs a `cdylib`.
- `cysj-room-sdk` may point anywhere locally, typically the installed `server/rust` (for `rooms/my-room` that is `../../server/rust`).
  The online build always replaces it with the platform SDK of the same version, so the SDK is never uploaded.
- `cysj-room-mock` stays an optional path dependency (usually `../../server/mock/rust`) enabled only by the non-default `local-mock`
  feature; the online build drops it. Never enable `local-mock` directly or indirectly in `default`, or it is validated as a runtime
  dependency and rejected for reaching outside the source package.
- Every other path dependency must be inside `source`; the only registry dependencies are `serde` and `serde_json`
  (declare SemVer-compatible versions in `Cargo.toml`, such as `serde = "1.0.230"` and `serde_json = "1.0.151"`, or
  existing `1.0.228` / `1.0.149`; features are not restricted). The uploaded `Cargo.lock` must lock them to the online
  build's offline set, `serde 1.0.230` and `serde_json 1.0.151`:
  `cargo update -p serde --precise 1.0.230 && cargo update -p serde_json --precise 1.0.151`.
  Git, custom registries, `[patch]`, `[replace]` and build scripts are rejected.

```toml
[package]
name = "my-game-room"
edition = "2024"
version = "0.1.0"

[lib]
crate-type = ["cdylib", "rlib"]

[workspace]

[features]
local-mock = ["dep:cysj-room-mock"]

[dependencies]
cysj-room-sdk = { path = "../../server/rust" }
serde = { version = "1.0.230", features = ["derive"] }
serde_json = "1.0.151"
cysj-room-mock = { path = "../../server/mock/rust", optional = true }

[[bin]]
name = "local"
path = "src/bin/local.rs"
required-features = ["local-mock"]
```

`src/bin/local.rs` is `fn main() -> Result<(), String> { cysj_room_mock::run_from_env_blocking::<my_game_room::GameRoom>() }`.

### Switching a TypeScript Room to Rust

1. `builda sdk install <version> --with-online --room-language rust` installs `server/rust` and `server/mock/rust`.
2. Create the Rust crate in its own directory (for example `rooms/my-room-rs`) with the layout above and port the Room; keep the client
   protocol (message types, payloads, state shape) unchanged so clients need no change.
3. In `builda.online.json` set `source` to the new directory and add `"manifestPath": "Cargo.toml"` and `"package": "<crate name>"`;
   keep every other field. A TypeScript configuration must not contain these two fields.
4. Run `cargo test`, the Rust Mock and `cargo build --target wasm32-wasip2 --release`, then the local preflight, before the first upload.
TypeScript `Room<TState>` writes the full `this.state` into the checkpoint by default; a Rust Room type must derive
`Serialize + Deserialize`, and the SDK saves the full Room by default. Override `onCheckpoint/onRestore/onActivated` (snake_case in Rust)
only when the state format is upgraded or non-serializable derived objects must be rebuilt after restore. These callbacks do not choose the platform run location, connect clients,
or submit routes, and `onCheckpoint` must not send messages or modify Host state.

## 4. Local Verification

For new or changed multiplayer behavior, first pass the [required local Mock acceptance gate](local-testing.md) against the current client, Room source, config, and Scenario. Explicit deployment authorization does not itself prove local verification. If failed or blocked, report the missing evidence and stop before upload; do not use deployment to replace local testing.

Then run the source/install check below. This is a static check, not evidence of two-client gameplay:

```bash
./.builda-online/bin/builda-online check \
  --project-root . \
  --room-source <Room source file or directory> \
  --activity-config builda.online.json
```

This check validates the Room's migration-recovery declaration and source structure before going online, requesting authorization, or uploading source; a successful result must include
`roomTransferRecovery=safe`. `deploy` repeats the same gate, so it cannot be bypassed by skipping the local command.

Then take stock of the files under `<Room source file or directory>` in the command that will be packaged. Do not read or print the contents of suspicious files; if any of the following
paths or types appears, you must stop before authorization and upload, report the path, and ask the user to move it out and check again:

- `.env`, `.env.*`, `.npmrc`, `.pypirc`, `.netrc`, `credentials`, `credentials.*`;
- `id_rsa`, `id_ed25519`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*service-account*.json`, `*credentials*.json`;
- Cloud provider, database, payment, signing, or user-system credentials, exported player data, logs, saves, database files, and backups unrelated to the Room build.

`.gitignore` does not limit what the deployment client packages from source. If the Room directory is mixed with other project content, first narrow it to a standalone Room source root that contains only the current language's source,
dependency declarations, lock files, and resources required for the build; never read, copy, or rename credential files just to pass the check. The survey result reports only
the source root, file count, and rejected paths, and never prints file contents to the terminal or the final reply.

Then run the source Mock scenario for the current language to verify Room business logic, team information, Bot policy, `lockRoom/releaseRoom` or
`lock_room/release_room` calls, and disconnect events. If the AI only modified configuration or the client and did not get the same Room source to pass verification in the current
language, deployment is forbidden. Local results do not mean real WASM, public Room WSS, cross-instance recovery, capacity, or security isolation have passed.
