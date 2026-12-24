# Deployment: Verification and Troubleshooting

Back to [Deployment core guide](deployment.md).

## 6. Post-deployment Verification

- First run `builda-online verify` (on Windows, `builda-online.cmd verify`) to obtain the pending
  checklist locked to the target Artifact; it does not use the author's credentials to impersonate real players;
- In the Builda App, use two independent real identities to create new Tickets and enter a new Room, and record the Room ID; never reuse pre-deployment Tickets/Rooms;
- Check the Room's running `attributes.artifact_id` through Builda diagnostics (`builda diagnostics game-events logs --category developer --event-name room.log --room-id '<room-id>' --from <UTC> --to <UTC> --limit 10 --json`, or `--event-name room.alert`), then rerun: `verify --room-id '<room-id>' --observed-artifact-id '<artifact-id>' --joined-player-count 2
  --data-channels control_reliable,game_reliable,state_unreliable --leave-completed`. The command compares `--observed-artifact-id` against the deployment receipt's `artifactId`; the real player count, gameplay on the three logical Room channels, and voluntary leave are explicitly confirmed by the operator based on observed runtime
  evidence, and the command does not observe or fake these pieces of evidence automatically. Without the corresponding client events, diagnostics record, or network snapshots, never pass
  the completed flags; if any item is missing or inconsistent with the deployment receipt, the result stays `builda-online-verify=pending`;
- Against the deployment receipt, confirm that all `matchKey`s exactly match the confirmation sheet, the project JSON, the client entry points, and the Room branches;
- Verify public auto-matchmaking for each `matchKey`;
- For Pool, verify that commit happens only after all human players enter, and timeout requeueing when a single player fails to enter;
- For Room, verify automatic joining, full-room contention, `locked/released`, and empty-room cleanup;
- Verify the selected client SDK in this game against the public control semantics; cross-engine consistency is SDK maintainer coverage, not a requirement to install or test other engines in the user project;


### Incompatible source SDK

`ROOM_SOURCE_SDK_INCOMPATIBLE` rejects this new source deployment. Inspect the reported installed/target contract, run
`builda-online updates`, and explain the upgrade requirement. Obtain the project owner's approval before advancing
`.builda-online/release-version` with `./.builda-agent/builda online upgrade` (or `.builda-agent/sdk-version` with `builda sdk upgrade` and `builda-online upgrade` on legacy `< 0.40.0` projects); reread the guidance and rerun
local Mock acceptance before deploying again. Do not blindly retry, edit compatibility metadata or bump the game's
compatibility revision to bypass this error. A failed deployment does not replace the existing published server.
An already published game continues using its original server Artifact; lack of recent traffic is not an instruction
to redeploy it or upgrade the project's SDK.

### `WARN` lines from the online build

After a successful build, `deploy` prints the build's `WARN ...` lines on stderr and continues. `WARN roomInitialMemory` means
every new Room starts with unusually high memory: tell the user the measured value, then follow
[Startup Memory and Large Strings](resource-limits.md#startup-memory-and-large-strings) and deploy again. It does not block
the release, so do not report the deployment as failed. Handle other `WARN`
lines by following the action in their text.

### Network or proxy interruption

`ONLINE_DEPLOY_NETWORK_INTERRUPTED` means the network, a VPN, a local proxy or the service entry cut off a deployment
request: for example a reset or aborted connection (Windows error 10053), an SSL EOF, a timeout, or an HTML or empty
HTTP 502/503/504 page instead of a service response. The first line names the failed stage and host. The `State:` line
says what this run changed: nothing before a build succeeds, or how many matchmaking configuration updates went through
before the release could be activated. Report that state to the user as printed; do not guess whether the upload was
accepted.

- You may rerun the same deploy once unchanged. If it fails the same way, stop and show the user the printed `Proxy:` and
  `Fix:` lines.
- With the user's agreement, rerun that single command the way the printed `Direct for one run` line shows: keep its
  `NO_PROXY` value exactly as printed (it already lists every host the deployment uses, so do not swap hosts one at a
  time) and replace `...` with the original deploy arguments. The POSIX form sets `NO_PROXY` and `no_proxy` only for
  that command; the PowerShell form restores the previous `NO_PROXY` afterwards. This bypasses system and environment
  proxies, but not VPN or TUN mode: for those the user must add DIRECT rules for the printed hosts or turn TUN off while
  deploying.
- A `TLS:` line means certificate verification failed; check the local Python certificates first, then a proxy that
  inspects TLS traffic.
- Never change system proxy, VPN or TUN settings yourself, and do not keep retrying.

When the service itself answers a deployment request with an HTTP 5xx error, the first line keeps the service's own error
(its message or business code) and the same `State:` line follows, without proxy advice. This is not a network problem,
so do not suggest proxy changes: you may rerun the same deploy once, and if the same error comes back, stop and show the
user the error and the `State:` line.

In both cases, when the `State:` line says updates were applied but the release was not activated, deploy again as soon
as the network or the service works again; deploying again is the supported way to finish or repair such a deployment.

### Project-scoped Builda authorization and HTTP 401 errors

`builda-online deploy` reads the Builda publish grant using the same credential store rules as the Builda CLI:

1. Explicit `BUILDA_AUTH_DIR` in the process environment takes highest precedence.
2. Otherwise, when `BUILDA_AUTH_SCOPE=project` or `.builda-agent/auth-scope` is `project` (set by `./.builda-agent/builda auth --project`), `builda-online` reads from that checkout's project store (`$HOME/.builda-agent/projects/<project-key>/`).
3. Otherwise, it reads from the shared user store (`$HOME/.builda-agent/`).

Run `./.builda-online/bin/builda-online check` (without `--local`) and `./.builda-agent/builda auth status` (Windows: `builda-online.cmd` / `builda.cmd`) to verify that `authDir` matches `auth-dir`. When `Request deploy code` fails with HTTP 401, the CLI prints which store it read—compare that path with `builda auth status` rather than blindly retrying. Never copy `token` or `refresh-token` files between stores and never print their contents.

If the project is pinned to an older Builda Online or Builda SDK release that does not yet resolve the project-scoped store (or a non-ASCII project directory name on macOS/Linux):

- **Recommended fix**: with the project owner's approval, upgrade via `./.builda-agent/builda online upgrade` (or `./.builda-agent/builda sdk upgrade` and `./.builda-online/bin/builda-online upgrade` on legacy `< 0.40.0` projects) after reviewing the SDK changelog.
- **One-run workaround for pinned older releases (without copying credentials)**: capture `auth-dir` from `builda auth status` first, abort if it fails or is empty, and pass it through `BUILDA_AUTH_DIR` for that single command:
  - macOS / Linux:
    ```bash
    status_out="$(./.builda-agent/builda auth status)" || exit 1
    auth_dir="$(printf '%s\n' "$status_out" | sed -n 's/^auth-dir=//p')"
    [ -n "$auth_dir" ] || { echo "Unable to resolve auth-dir from builda auth status" >&2; exit 1; }
    BUILDA_AUTH_DIR="$auth_dir" ./.builda-online/bin/builda-online deploy ...
    ```
  - Windows PowerShell:
    ```powershell
    $statusOut = & .\.builda-agent\builda.cmd auth status
    if ($LASTEXITCODE -ne 0) { throw "builda.cmd auth status failed with exit code $LASTEXITCODE" }
    $authDir = (($statusOut | Select-String '^auth-dir=' | Select-Object -First 1) -replace '^auth-dir=', '').Trim()
    if (-not $authDir) { throw "Unable to resolve auth-dir from builda.cmd auth status" }
    $prev = $env:BUILDA_AUTH_DIR
    try {
      $env:BUILDA_AUTH_DIR = $authDir
      .\.builda-online\bin\builda-online.cmd deploy ...
    } finally {
      if ($null -eq $prev) { Remove-Item Env:BUILDA_AUTH_DIR -ErrorAction SilentlyContinue } else { $env:BUILDA_AUTH_DIR = $prev }
    }
    ```

## Inspecting and Rolling Over Running Rooms

Redeploying only affects newly created Rooms; existing long-running Rooms keep running their original Artifact. After `builda-online deploy` activates a new Server Release, the CLI performs a best-effort check and prints a short notice if older long-running Rooms remain active.

### Inspecting Running Room Versions

```bash
./.builda-online/bin/builda-online rooms
./.builda-online/bin/builda-online rooms --outdated-only
./.builda-online/bin/builda-online rooms --match-key hub --region ap-beijing --limit 50 --json
./.builda-online/bin/builda-online rooms --cursor <next_cursor>
```

Each entry reports `room_id`, `region`, `match_key`, `artifact_id`, `artifact_built_at` (UTC), `created_at` (UTC), `online_players`, `occupied_seats/capacity`, `version_status` (`latest` / `outdated`), `phase`, and `lifecycle_control` (`normal` / `draining` / `closing`).

### Rolling Over Long-Running Rooms (`drain` vs `graceful-close`)

1. **Gentle drain (`rooms drain`, recommended default)**:
   ```bash
   ./.builda-online/bin/builda-online rooms drain <room_id>
   ./.builda-online/bin/builda-online rooms drain --all-outdated
   ```
   Stops all new joins, Room-ID joins, and invites while keeping currently seated players connected and able to reconnect or switch out. New players automatically enter fresh Rooms running the latest Artifact, and the legacy Room recycles once empty.

2. **Graceful close (`rooms graceful-close`, emergency fallback)**:
   ```bash
   ./.builda-online/bin/builda-online rooms graceful-close <room_id> --confirm-room-id <room_id>
   ```
   Requires exact `--confirm-room-id <room_id>` confirmation (no bulk kick-all option), returns `202 Accepted` asynchronously, blocks new joins and reconnects, and gently evicts seated players in small batches while protecting `onLeave` Player Data flushes and in-flight orders (typically up to ~41s; monitor exit with `builda-online rooms`).

### Long-Running Room Best Practices

- **Persist assets in Player Data / Game Data**: never rely on in-memory Room state or Checkpoints across a Room code upgrade; a fresh Room on the new Artifact always starts clean.
- **Implement robust `onLeave` / `on_leave`**: cleanly settle or roll back in-progress matches, trades, or locks when a player leaves or a Room closes.
- **Client rollover reconnect backoff**: on rollover `room_closed`, do not reconnect to the old Room; wait a randomized jittered backoff of **1.5s–3.5s** (`1500ms + random(0..2000ms)`) before re-entering matchmaking. If matchmaking briefly returns `ROOM_ROLE_BINDING_BUSY` or `MATCH_ROLE_BUSY`, respect `retry_after_millis` (or `500ms -> 1s -> 2s`, max 4 retries). In the new Room's `onJoin`, if initial Player Data reads return `not-ready`, retry every `200ms–500ms` (up to `5s`).
- **Two-phase Game Data schema rollouts**: ship a backward-compatible reader first, wait until `builda-online rooms --outdated-only` is empty, then switch writes or remove legacy compatibility code.
