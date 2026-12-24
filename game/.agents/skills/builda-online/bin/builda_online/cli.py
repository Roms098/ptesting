"""Coordinate Builda authorization, source builds, and Match Activity activation."""

from __future__ import annotations

import argparse
import json
import os
import re
import random
import shlex
import shutil
import subprocess
import sys
import tempfile
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, NoReturn, Optional

from .archive import (
    ArchiveError,
    PackedSource,
    describe_typescript_source,
    pack_typescript_workspace,
    pack_rust_workspace,
)
from .config import (
    ActivityConfig,
    ConfigError,
    Installation,
    PartyProfileConfig,
    RoomTransferConfig,
    _canonical_project_root_str,
    assert_release_matches_sdk_pin,
    describe_auth_store,
    describe_online_version_lock,
    detect_language,
    load_online_config,
    load_game_id,
    load_installation,
    validate_client_sdk_installation,
    validate_unique_online_config_revision,
)
from .client_validation import validate_browser_compatibility, validate_client_runtime_detection
from .game_data_growth import scan_index_mixing, scan_room_source
from .on_restore_guard import OnRestoreGuardReport, validate_typescript_on_restore
from .rust_workspace import RustWorkspaceError, validate_rust_workspace
from .typescript_room import (
    check_online_build_sdk_versions,
    run_typescript_typecheck,
    validate_typescript_room_sdk_version,
)
from .install import InstallError, InstallRequest, run_install
from .updates import check_updates
from .http import (
    CERTIFICATE_FAILURE_KIND,
    HttpError,
    NetworkFailure,
    json_request,
    multipart_request,
    quote_path,
    response_error_summary,
)
from .network import advice_lines, diagnose_route, hosts_of


CLIENT_ADMISSION_BY_MATCH_MODE = {
    "room": "join_room",
    "pool": "join_pool",
    "rank_pool": "join_rank_pool",
}

RELEASE_DECISION_BRANCHES: tuple[tuple[str, str, str], ...] = (
    (
        "firstRelease",
        "First release of a multiplayer game",
        "local Mock acceptance -> builda publish (draft only) -> builda-online deploy -> verify new Ticket/Room -> user publishes client in Builda App",
    ),
    (
        "clientOnly",
        "Client-only change",
        "confirm active Server Release for unchanged revision -> builda publish (draft only) -> draft playtest -> user publishes client in Builda App (never run builda-online deploy)",
    ),
    (
        "compatibleRoom",
        "Room or server config change, compatible with old clients",
        "local Mock acceptance -> builda-online deploy (revision unchanged) -> verify new Ticket/Room; only if client also changed: builda publish and hand off (pure server update uploads no Bundle and does not republish client)",
    ),
    (
        "protocolIncompatible",
        "Client and Room protocol incompatible",
        "bump onlineCompatibilityRevision once -> local Mock acceptance -> builda publish (new-revision draft first, unpublished) -> builda-online deploy -> verify new Ticket/Room -> user publishes client in Builda App",
    ),
)

NETWORK_INTERRUPTED_CODE = "ONLINE_DEPLOY_NETWORK_INTERRUPTED"
_MAX_BUILD_WARNING_LINES = 20
_MAX_BUILD_WARNING_CHARACTERS = 1000


class DeployError(RuntimeError):
    """Signals that the deployment flow cannot continue."""


class UnconfirmedStageError(DeployError):
    """A public API request ended without a confirmed result: a transport interruption or an HTTP 5xx."""

    def __init__(
        self,
        stage: str,
        message: str,
        *,
        phase: str,
        network: Optional[NetworkFailure],
    ) -> None:
        """Keep the stage and phase so the deploy flow can explain what the run changed."""

        self.stage = stage
        # send: the request did not finish sending; response: it was sent, but its effect is unknown.
        self.phase = phase
        # Set only when the network, a VPN, a proxy or the service entry cut the request; only then is the
        # route worth checking.
        self.network = network
        super().__init__(message)


@dataclass
class _DeployProgress:
    """Track how far one deployment got, to report its real state after an interruption."""

    configuration_total: int
    source_bytes: int = 0
    build_id: str = ""
    configuration_applied: int = 0

    def record_configuration_applied(self) -> None:
        """Count one matchmaking configuration update that the service accepted."""

        self.configuration_applied += 1


def main(argv: Optional[list[str]] = None) -> int:
    """Parse commands and print stable, traceable deployment results."""

    parser = argparse.ArgumentParser(prog="builda-online")
    subcommands = parser.add_subparsers(dest="command", required=True)
    for name, help_text in (
        ("install", "Install Builda Online for the version pinned in .builda-online/release-version (or legacy .builda-agent/sdk-version)"),
        ("upgrade", "Sync or upgrade Builda Online deliverables per .builda-online/release-version (or legacy .builda-agent/sdk-version)"),
    ):
        installer = subcommands.add_parser(name, help=help_text)
        installer.add_argument("--project-root", default=".", help="Builda game project root; defaults to the current directory")
        installer.add_argument(
            "--manifest-url",
            default="",
            help="Public Online manifest.json; required for the first install, remembered afterwards",
        )
        installer.add_argument("--client-sdk", choices=["godot", "h5", "cocos", "unity"], default="", help="Client engine; detected from the project when omitted")
        installer.add_argument("--room-language", choices=["typescript", "rust"], default="", help="Room language; detected from project evidence when omitted")
        installer.add_argument("--no-reexec", action="store_true", help=argparse.SUPPRESS)
    updates = subcommands.add_parser("updates", help="Read the published release without changing the project")
    updates.add_argument("--project-root", default=".")
    check = subcommands.add_parser(
        "check",
        help="Validate installation, game binding, client and Room SDK contracts, and environment detection",
    )
    check.add_argument("--local", action="store_true", help="Validate local readiness without requiring online game binding")
    check.add_argument(
        "--project-root",
        default=".",
        help="Builda game project root; defaults to the current directory",
    )
    check.add_argument(
        "--room-source",
        help="Optional Room source file or directory; applies the same migration-recovery checks as deploy",
    )
    check.add_argument(
        "--activity-config",
        "--config",
        dest="activity_config",
        default="builda.online.json",
        help="Room release configuration; defaults to builda.online.json",
    )
    check.add_argument(
        "--allow-duplicate-config-revision",
        action="store_true",
        help="Allow sibling builda.*.online.json files sharing the same onlineCompatibilityRevision",
    )
    deploy = subcommands.add_parser("deploy", help="Build a Room and activate its Match Activity")
    deploy.add_argument("source", help="A .ts file, a TypeScript directory containing room.ts, or a Rust workspace")
    deploy.add_argument(
        "activity_config",
        nargs="?",
        default="builda.online.json",
        help="Deployment configuration; defaults to builda.online.json",
    )
    deploy.add_argument(
        "--project-root",
        default=".",
        help="Builda game project root; defaults to the current directory",
    )
    deploy.add_argument(
        "--allow-duplicate-config-revision",
        action="store_true",
        help="Allow sibling builda.*.online.json files sharing the same onlineCompatibilityRevision",
    )
    deploy.add_argument(
        "--skip-builda-auth",
        action="store_true",
        help=argparse.SUPPRESS,
    )
    verify = subcommands.add_parser(
        "verify",
        help="Track post-deployment verification against the activated Artifact",
    )
    verify.add_argument("--project-root", default=".", help="Builda game project root")
    verify.add_argument("--room-id", default="", help="Room ID observed from a newly created Ticket")
    verify.add_argument(
        "--observed-artifact-id",
        default="",
        help="Artifact ID observed for --room-id via Builda CLI diagnostics (room.log / room.alert)",
    )
    verify.add_argument(
        "--joined-player-count",
        type=int,
        default=0,
        help="Operator-attested number of independent real players observed in the Room",
    )
    verify.add_argument(
        "--data-channels",
        default="",
        help="Comma-separated opened channels: control_reliable,game_reliable,state_unreliable",
    )
    verify.add_argument(
        "--leave-completed",
        action="store_true",
        help="Operator confirms both real players completed authoritative leave",
    )
    logs = subcommands.add_parser(
        "logs",
        help="Retired: Room logs moved to Builda CLI diagnostics (prints replacement command and exits)",
    )
    logs.add_argument("room_id", nargs="?", default="", help=argparse.SUPPRESS)
    logs.add_argument("--room-id", dest="room_id_flag", default="", help=argparse.SUPPRESS)
    logs.add_argument("--since", default="30m", help=argparse.SUPPRESS)
    logs.add_argument("--limit", type=int, default=100, help=argparse.SUPPRESS)
    logs.add_argument("--json", action="store_true", help=argparse.SUPPRESS)
    logs.add_argument("--project-root", default=".", help=argparse.SUPPRESS)
    logs.add_argument("--skip-builda-auth", action="store_true", help=argparse.SUPPRESS)
    alerts = subcommands.add_parser(
        "alerts",
        help="Retired: Room alerts moved to Builda CLI diagnostics (prints replacement command and exits)",
    )
    alerts.add_argument("--room-id", default="", help=argparse.SUPPRESS)
    alerts.add_argument("--since", default="30m", help=argparse.SUPPRESS)
    alerts.add_argument("--limit", type=int, default=100, help=argparse.SUPPRESS)
    alerts.add_argument("--json", action="store_true", help=argparse.SUPPRESS)
    alerts.add_argument("--project-root", default=".", help=argparse.SUPPRESS)
    alerts.add_argument("--skip-builda-auth", action="store_true", help=argparse.SUPPRESS)
    rooms = subcommands.add_parser(
        "rooms",
        help="Inspect active Rooms or manage gentle drain / graceful close during version rollover",
    )
    rooms.add_argument("--match-key", default="", help="Optional matchKey filter")
    rooms.add_argument("--artifact-id", default="", help="Optional Artifact ID filter")
    rooms.add_argument("--region", default="", help="Optional region filter (such as ap-beijing)")
    rooms.add_argument(
        "--outdated-only",
        action="store_true",
        help="Return only Rooms running an Artifact older than the active Release for their compatibility revision",
    )
    rooms.add_argument("--limit", type=int, default=50, help="Return 1 to 200 Rooms; defaults to 50")
    rooms.add_argument("--cursor", default="", help="Pagination cursor from a previous rooms query")
    rooms.add_argument("--json", action="store_true", help="Emit compact JSON for AI or script processing")
    rooms.add_argument("--project-root", default=".", help="Builda game project root")
    rooms.add_argument("--skip-builda-auth", action="store_true", help=argparse.SUPPRESS)
    rooms_subcommands = rooms.add_subparsers(dest="rooms_action")
    rooms_drain = rooms_subcommands.add_parser(
        "drain",
        help="Gently drain an outdated Room (or all outdated normal Rooms) without disconnecting active players",
    )
    rooms_drain.add_argument("room_id", nargs="?", default="", help="Target Room ID to drain")
    rooms_drain.add_argument(
        "--all-outdated",
        action="store_true",
        help="Drain all active outdated Rooms currently in normal lifecycle control",
    )
    rooms_drain.add_argument("--match-key", default="", help="Optional matchKey filter when using --all-outdated")
    rooms_drain.add_argument("--region", default="", help="Optional region filter when using --all-outdated")
    rooms_drain.add_argument("--reason", default="", help="Optional audit note (at most 200 characters)")
    rooms_drain.add_argument("--json", action="store_true", default=argparse.SUPPRESS, help="Emit compact JSON")
    rooms_drain.add_argument("--project-root", default=argparse.SUPPRESS, help="Builda game project root")
    rooms_drain.add_argument("--skip-builda-auth", action="store_true", default=argparse.SUPPRESS, help=argparse.SUPPRESS)
    rooms_close = rooms_subcommands.add_parser(
        "graceful-close",
        help="Explicitly confirm graceful close of one Room with batched player eviction",
    )
    rooms_close.add_argument("room_id", help="Target Room ID to gracefully close")
    rooms_close.add_argument(
        "--confirm-room-id",
        default="",
        help="Required safety confirmation that must exactly match <room_id>",
    )
    rooms_close.add_argument("--reason", default="", help="Optional audit note (at most 200 characters)")
    rooms_close.add_argument("--json", action="store_true", default=argparse.SUPPRESS, help="Emit compact JSON")
    rooms_close.add_argument("--project-root", default=argparse.SUPPRESS, help="Builda game project root")
    rooms_close.add_argument("--skip-builda-auth", action="store_true", default=argparse.SUPPRESS, help=argparse.SUPPRESS)
    args = parser.parse_args(argv)

    try:
        if args.command in {"install", "upgrade"}:
            return run_install(
                InstallRequest(
                    project_root=Path(args.project_root),
                    manifest_url=args.manifest_url or None,
                    client_sdk=args.client_sdk or None,
                    room_language=args.room_language or None,
                    upgrade=args.command == "upgrade",
                    allow_reexec=not args.no_reexec,
                )
            )
        if args.command == "updates":
            return check_updates(Path(args.project_root))
        if args.command == "check":
            project_root = Path(args.project_root).resolve()
            installation = load_installation(project_root)
            sdk_pin = assert_release_matches_sdk_pin(project_root, installation)
            detected_version = validate_client_sdk_installation(project_root, installation)
            validate_client_runtime_detection(project_root)
            browser_compat = validate_browser_compatibility(project_root, installation)
            test_slot = getattr(installation, "test_slot", None)
            game_id = None if args.local else _load_bound_game_id(project_root, test_slot=test_slot)
            auth_store_info = (
                None if args.local else describe_auth_store(project_root, test_slot=test_slot)
            )
            activity_config_path = _resolve_from_project(project_root, Path(args.activity_config))
            online_config = (
                load_online_config(activity_config_path, installation.room_language)
                if activity_config_path.is_file()
                else None
            )
            duplicate_configs: tuple[Path, ...] = ()
            if online_config is not None:
                duplicate_configs = validate_unique_online_config_revision(
                    project_root,
                    activity_config_path,
                    online_config.online_compatibility_revision,
                    allow_duplicate=args.allow_duplicate_config_revision,
                )
            room_source_path: Optional[Path] = None
            ts_typecheck_result: Optional[tuple[str, str, Optional[str]]] = None
            ts_on_restore_report: Optional[OnRestoreGuardReport] = None
            if args.room_source:
                if online_config is None:
                    raise ConfigError(f"Missing configuration file: {activity_config_path}")
                room_source_path = _resolve_from_project(project_root, Path(args.room_source))
                source = room_source_path
                language = detect_language(source)
                if language not in installation.deployment_languages:
                    raise DeployError(f"Current deployment client does not support {language}")
                if language != installation.room_language:
                    raise DeployError(
                        "Room source language does not match installation.json roomLanguage; reinstall the Skill"
                    )
                _validate_room_transfer_source(
                    source,
                    language,
                    online_config.room_transfer,
                    project_root=project_root,
                )
                if language == "typescript":
                    ts_on_restore_report = validate_typescript_on_restore(
                        project_root,
                        source,
                        display_root=project_root,
                        mask_fn=_mask_source_literals,
                        class_bodies_fn=_typescript_room_class_bodies,
                    )
                if language == "rust":
                    validate_rust_workspace(
                        source,
                        online_config.build_activity.manifest_path or "",
                        online_config.build_activity.package or "",
                    )
            ts_room_sdk_version: Optional[str] = None
            if installation.room_language == "typescript":
                ts_room_sdk_version = validate_typescript_room_sdk_version(
                    project_root,
                    installation,
                    source=room_source_path,
                )
            online_build_sdk_status, online_build_sdk_warning = check_online_build_sdk_versions(
                installation,
                installation.room_language,
                allow_network=not args.local,
            )
            if room_source_path is not None and installation.room_language == "typescript":
                ts_typecheck_result = run_typescript_typecheck(project_root, room_source_path)
            print("builda-online-check=ok")
            print(f"checkScope={'local' if args.local else 'online-binding'}")
            if args.local:
                print("gameBinding=not-checked")
            else:
                print(f"gameId={game_id}")
                assert auth_store_info is not None
                auth_store, auth_scope, auth_dir = auth_store_info
                print(f"authStore={auth_store}")
                print(f"authScope={auth_scope}")
                print(f"authDir={auth_dir}")
            lock_file, _ = describe_online_version_lock(project_root)
            print(f"onlineRelease={installation.release_id or 'unrecorded (run builda-online install to record)'}")
            print(f"sdkVersion={sdk_pin or 'unpinned'}")
            print(f"versionLockFile={lock_file}")
            print(f"clientSdk={installation.client_sdk}")
            print(f"clientSdkVersion={detected_version}")
            print(f"clientProtocolVersion={installation.client_protocol_version}")
            print(f"roomLanguage={installation.room_language}")
            print(f"serverSdkVersion={installation.server_sdk_version}")
            print(f"roomContractVersion={installation.room_contract_version}")
            print(f"pythonInterpreterSource={_python_interpreter_source()}")
            print(
                "pythonInterpreterVersion="
                f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}"
            )
            if online_config is not None:
                print(
                    f"onlineCompatibilityRevision={online_config.online_compatibility_revision}"
                )
                if duplicate_configs:
                    print("onlineConfigRevisionUniqueness=overridden")
                    print("duplicateConfigRevisionOverride=true")
                    labels = [item.relative_to(project_root).as_posix() for item in duplicate_configs]
                    print(f"duplicateConfigRevisionFiles={','.join(labels)}")
                else:
                    print("onlineConfigRevisionUniqueness=ok")
                initial_revision = online_config.online_compatibility_revision == 1
                print("compatibilityReviewRequired=true")
                print(f"initialRevision={str(initial_revision).lower()}")
                # Old fields stay for one compatibility window; the new Status field carries the manual review status so existing output keeps its meaning.
                print("compatibilityDecision=keep-unless-existing-client-protocol-breaks")
                print("compatibilityDecisionDeprecated=true")
                print("compatibilityQuestion1=old-client-requests-still-accepted")
                print("compatibilityQuestion1Status=pending")
                print("compatibilityQuestion2=old-client-understands-new-room-responses")
                print("compatibilityQuestion2Status=pending")
                print("compatibilityQuestion3=old-client-lifecycle-still-completes")
                print("compatibilityQuestion3Status=pending")
                if not args.local:
                    print("releaseDecisionRequired=true")
                    print(
                        "releaseDecisionRule="
                        "answer-3-compatibility-questions-then-pick-one-branch-never-invent-fifth"
                    )
                    for branch_key, branch_name, branch_order in RELEASE_DECISION_BRANCHES:
                        print(f"releaseBranch.{branch_key}={branch_name} | {branch_order}")
            print("clientRuntimeDetection=safe")
            print(f"clientBrowserCompat={browser_compat['status']}")
            if browser_compat["minChromeMajor"] is not None:
                print(f"clientBrowserMinChrome={browser_compat['minChromeMajor']}")
            for warning in browser_compat.get("warnings") or []:
                print(f"clientBrowserCompatWarning={warning}")
            if ts_room_sdk_version is not None:
                print(f"typescriptRoomSdkVersion={ts_room_sdk_version}")
            print(f"onlineBuildSdkCheck={online_build_sdk_status}")
            if online_build_sdk_warning:
                print(f"onlineBuildSdkWarning={online_build_sdk_warning}")
            if args.room_source:
                print(f"roomSourceLanguage={language}")
                print("roomTransferRecovery=safe")
                if ts_on_restore_report is not None:
                    print(f"typescriptOnRestoreGuard=ok:{ts_on_restore_report.mode}")
                    print(f"typescriptOnRestoreWarnings={len(ts_on_restore_report.warnings)}")
                    for warning in ts_on_restore_report.warnings:
                        print(f"typescriptOnRestoreWarning={warning}")
                if ts_typecheck_result is not None:
                    tc_status, tc_detail, tc_warning = ts_typecheck_result
                    print(f"typescriptTypecheck={tc_status}:{tc_detail}")
                    if tc_warning:
                        print(f"typescriptTypecheckWarning={tc_warning}")
                if language == "rust":
                    print("rustWorkspace=valid")
                growth = _scan_game_data_growth(source, language)
                print(f"gameDataGrowthWarnings={len(growth) if growth is not None else 'not-checked'}")
                for finding in growth or []:
                    print(f"gameDataGrowthWarning={finding.message(project_root)}")
                mixing = _scan_index_mixing(source, language)
                print(f"gameDataIndexMixingWarnings={len(mixing) if mixing is not None else 'not-checked'}")
                for finding in mixing or []:
                    print(f"gameDataIndexMixingWarning={finding.message(project_root)}")
            return 0
        if args.command == "deploy":
            advisories: list[str] = []
            result = deploy_room(
                Path(args.project_root).resolve(),
                Path(args.source),
                Path(args.activity_config),
                run_auth=not args.skip_builda_auth,
                advisory_out=advisories,
                allow_duplicate_config_revision=args.allow_duplicate_config_revision,
            )
            print("builda-online-deploy=ok")
            for key in (
                "gameId",
                "buildId",
                "artifactId",
                "sourceSha256",
                "onlineCompatibilityRevision",
                "serverReleaseId",
                "releaseStatus",
            ):
                print(f"{key}={result[key]}")
            print(f"matchKeys={','.join(result['matchKeys'])}")
            print(f"partyKeys={','.join(result['partyKeys'])}")
            for line in advisories:
                print(line)
            return 0
        if args.command == "verify":
            return verify_deployment(
                Path(args.project_root).resolve(),
                room_id=args.room_id,
                observed_artifact_id=args.observed_artifact_id,
                joined_player_count=args.joined_player_count,
                data_channels=args.data_channels,
                leave_completed=args.leave_completed,
            )
        if args.command == "alerts":
            return _retire_diagnostics_command("alerts", room_id=args.room_id)
        if args.command == "rooms":
            rooms_action = getattr(args, "rooms_action", None)
            if rooms_action == "drain":
                if args.all_outdated:
                    if args.room_id:
                        raise DeployError("Pass either <room_id> or --all-outdated, not both")
                    result = drain_all_outdated_rooms(
                        Path(args.project_root).resolve(),
                        match_key=args.match_key,
                        region=args.region,
                        reason=args.reason,
                        run_auth=not args.skip_builda_auth,
                    )
                    exit_code = 0 if int(result.get("failed_count", 0)) == 0 else 1
                    if args.json:
                        print(json.dumps(result, ensure_ascii=False, separators=(",", ":")))
                        return exit_code
                    _print_drain_all_text(result)
                    return exit_code
                if not args.room_id:
                    raise DeployError("Specify <room_id> or pass --all-outdated to drain outdated Rooms")
                result = drain_room(
                    Path(args.project_root).resolve(),
                    args.room_id,
                    reason=args.reason,
                    run_auth=not args.skip_builda_auth,
                )
                if args.json:
                    print(json.dumps(result, ensure_ascii=False, separators=(",", ":")))
                    return 0
                _print_drain_text(result)
                return 0
            if rooms_action == "graceful-close":
                result = graceful_close_room(
                    Path(args.project_root).resolve(),
                    args.room_id,
                    confirm_room_id=args.confirm_room_id,
                    reason=args.reason,
                    run_auth=not args.skip_builda_auth,
                )
                if args.json:
                    print(json.dumps(result, ensure_ascii=False, separators=(",", ":")))
                    return 0
                _print_graceful_close_text(result)
                return 0
            result = get_rooms(
                Path(args.project_root).resolve(),
                match_key=args.match_key,
                artifact_id=args.artifact_id,
                region=args.region,
                outdated_only=args.outdated_only,
                limit=args.limit,
                cursor=args.cursor,
                run_auth=not args.skip_builda_auth,
            )
            if args.json:
                print(json.dumps(result, ensure_ascii=False, separators=(",", ":")))
                return 0
            _print_rooms_text(result)
            return 0
        if args.command == "logs":
            room_id = args.room_id_flag or args.room_id
            return _retire_diagnostics_command("logs", room_id=room_id)
    except (
        ArchiveError,
        ConfigError,
        DeployError,
        HttpError,
        InstallError,
        RustWorkspaceError,
    ) as error:
        print(f"builda-online-{args.command}=failed\n{error}", file=sys.stderr)
        return 1
    return 1


def _retire_diagnostics_command(command: str, *, room_id: str = "") -> int:
    """Fail locally without network/auth calls and print the unified Builda CLI replacement."""

    cleaned_room_id = room_id.strip() if room_id else ""
    builda_cli = r".\.builda-agent\builda.cmd" if os.name == "nt" else "./.builda-agent/builda"
    if cleaned_room_id:
        quoted_room_id = (
            subprocess.list2cmdline([cleaned_room_id])
            if os.name == "nt"
            else shlex.quote(cleaned_room_id)
        )
        room_flag = f" --room-id {quoted_room_id}"
    else:
        room_flag = " [--room-id <room-id>]"
    print(f"builda-online-{command}=retired", file=sys.stderr)
    if command == "alerts":
        print(
            "Online Room alerts moved to Builda CLI diagnostics (legacy endpoint retired with 410 ROOM_ALERTS_MOVED).",
            file=sys.stderr,
        )
        print(
            f"Detail (<=24h, paginated): {builda_cli} diagnostics game-events logs --category developer "
            f"--event-name room.alert{room_flag} --from <UTC> --to <UTC> --limit 200 --json",
            file=sys.stderr,
        )
        print(
            f"Totals (<=7d): {builda_cli} diagnostics game-events logs --category developer "
            f"--event-name room.alert{room_flag} --group-by attributes.code --measure occurrences "
            f"--function sum --from <UTC> --to <UTC> --json",
            file=sys.stderr,
        )
        print(
            f"Peak (<=7d): {builda_cli} diagnostics game-events logs --category developer "
            f"--event-name room.alert{room_flag} --group-by attributes.code --measure observed "
            f"--function max --from <UTC> --to <UTC> --json",
            file=sys.stderr,
        )
    else:
        print(
            "Online Room logs moved to Builda CLI diagnostics (legacy endpoint retired with 410 ROOM_LOGS_MOVED).",
            file=sys.stderr,
        )
        print(
            f"Logs (<=24h, paginated): {builda_cli} diagnostics game-events logs --category developer "
            f"--event-name room.log{room_flag} --from <UTC> --to <UTC> --limit 200 --json",
            file=sys.stderr,
        )
    return 1


def _validate_room_query_filters(
    *,
    match_key: str,
    artifact_id: str,
    region: str,
    limit: int,
    cursor: str,
) -> None:
    """Validate read-only room list filters before requesting deployment authorization."""

    if isinstance(limit, bool) or not isinstance(limit, int) or not 1 <= limit <= 200:
        raise DeployError("Invalid limit: must be between 1 and 200")
    if match_key and (len(match_key) > 128 or not re.fullmatch(r"[A-Za-z0-9._-]+", match_key)):
        raise DeployError("Invalid --match-key filter")
    if artifact_id and (len(artifact_id) > 128 or not re.fullmatch(r"[A-Za-z0-9._:-]+", artifact_id)):
        raise DeployError("Invalid --artifact-id filter")
    if region and (len(region) > 64 or not re.fullmatch(r"[A-Za-z0-9_-]+", region)):
        raise DeployError("Invalid --region filter")
    if cursor and (len(cursor) > 256 or any(ch.isspace() for ch in cursor)):
        raise DeployError("Invalid --cursor value")


def get_rooms(
    project_root: Path,
    *,
    match_key: str = "",
    artifact_id: str = "",
    region: str = "",
    outdated_only: bool = False,
    limit: int = 50,
    cursor: str = "",
    run_auth: bool = True,
) -> dict[str, Any]:
    """Query active Rooms' running Artifact, build time, creation time, and live player counts."""

    _validate_room_query_filters(
        match_key=match_key,
        artifact_id=artifact_id,
        region=region,
        limit=limit,
        cursor=cursor,
    )
    installation, game_id, deploy_token = _authorize_room_operation(project_root, run_auth)
    params = [f"limit={limit}"]
    if match_key:
        params.append(f"match_key={quote_path(match_key)}")
    if artifact_id:
        params.append(f"artifact_id={quote_path(artifact_id)}")
    if region:
        params.append(f"region={quote_path(region)}")
    if outdated_only:
        params.append("outdated_only=true")
    if cursor:
        params.append(f"cursor={quote_path(cursor)}")
    query = "&".join(params)
    try:
        return json_request(
            "GET",
            f"{installation.online_api_base_url}/v1/games/{quote_path(game_id)}/rooms?{query}",
            bearer_token=deploy_token,
        )
    except HttpError as error:
        _raise_stage_http_error(
            "Query game rooms",
            error,
            unauthorized_hint="Rerun the command to request a new diagnostics token",
        )


def _format_utc_millis(value: Any) -> str:
    """Format epoch milliseconds as a compact ISO-8601 UTC timestamp."""

    if isinstance(value, bool) or not isinstance(value, (int, float)) or value < 0:
        return "unknown"
    try:
        return datetime.fromtimestamp(value / 1000.0, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    except (OverflowError, OSError, ValueError):
        return "unknown"


def _room_version_status(is_outdated: Any) -> str:
    """Map nullable is_outdated boolean to a stable version status label."""

    if is_outdated is True:
        return "outdated"
    if is_outdated is False:
        return "latest"
    return "unknown"


def _format_optional_count(value: Any) -> str:
    """Render an optional integer count without fabricating zero when live presence is unavailable."""

    if isinstance(value, bool) or not isinstance(value, int):
        return "unknown"
    return str(value)


def _print_rooms_text(result: dict[str, Any]) -> None:
    """Print stable human- and AI-readable room version and live occupancy output."""

    summary = result.get("summary") if isinstance(result.get("summary"), dict) else {}
    rooms = result.get("rooms") if isinstance(result.get("rooms"), list) else []
    active_releases = (
        result.get("active_releases") if isinstance(result.get("active_releases"), list) else []
    )
    has_more = bool(summary.get("has_more", False))
    next_cursor = summary.get("next_cursor")
    print("builda-online-rooms=ok")
    print(f"gameId={result.get('game_id', '')}")
    print(f"queriedAt={_format_utc_millis(result.get('queried_at_millis'))}")
    print(f"totalReturned={summary.get('total_returned', len(rooms))}")
    print(f"outdatedCount={summary.get('outdated_count', 0)}")
    print(f"hasMore={str(has_more).lower()}")
    if isinstance(next_cursor, str) and next_cursor:
        print(f"nextCursor={next_cursor}")
    if active_releases:
        for release in active_releases:
            if not isinstance(release, dict):
                continue
            print(
                "activeRelease="
                f"revision={release.get('online_compatibility_revision', 'unknown')} "
                f"server_release_id={release.get('server_release_id', '')} "
                f"artifact_id={release.get('artifact_id', '')} "
                f"artifact_built_at={_format_utc_millis(release.get('artifact_built_at_millis'))} "
                f"activated_at={_format_utc_millis(release.get('activated_at_millis'))}"
            )
    else:
        print("activeReleases=none")
    if not rooms:
        print("No active rooms matched the query")
    for room in rooms:
        if not isinstance(room, dict):
            continue
        occupied = _format_optional_count(room.get("occupied_seats"))
        capacity = _format_optional_count(room.get("capacity"))
        online_players = _format_optional_count(room.get("online_players"))
        phase = room.get("phase") or "unknown"
        version_status = _room_version_status(room.get("is_outdated"))
        presence_source = room.get("presence_source") or "unknown"
        lifecycle_control = room.get("lifecycle_control")
        if not isinstance(lifecycle_control, str) or not lifecycle_control:
            lifecycle_control = "normal" if presence_source == "directory" else "unknown"
        line = (
            "room="
            f"room_id={room.get('room_id', '')} "
            f"region={room.get('region', '')} "
            f"match_key={room.get('match_key', '')} "
            f"artifact_id={room.get('artifact_id', '')} "
            f"artifact_built_at={_format_utc_millis(room.get('artifact_built_at_millis'))} "
            f"created_at={_format_utc_millis(room.get('created_at_millis'))} "
            f"online_players={online_players} "
            f"occupied_seats={occupied}/{capacity} "
            f"version_status={version_status} "
            f"phase={phase}"
        )
        if presence_source != "directory":
            line += f" presence_source={presence_source}"
        line += f" lifecycle_control={lifecycle_control}"
        print(line)
    if has_more and isinstance(next_cursor, str) and next_cursor:
        print(f"More rooms available; rerun with --cursor {next_cursor} to fetch the next page")


def _validate_room_id(room_id: str) -> str:
    """Validate a single Room ID before requesting author authorization."""

    cleaned = room_id.strip() if isinstance(room_id, str) else ""
    if not cleaned or len(cleaned) > 128 or not re.fullmatch(r"[A-Za-z0-9_:-]+", cleaned):
        raise DeployError("Invalid room_id")
    return cleaned


def _validate_control_reason(reason: str) -> Optional[str]:
    """Validate an optional human audit note for room lifecycle control."""

    if not reason:
        return None
    if len(reason) > 200 or any(ord(ch) < 32 or ord(ch) == 127 for ch in reason):
        raise DeployError("Invalid --reason: must be at most 200 printable characters")
    return reason


def drain_room(
    project_root: Path,
    room_id: str,
    *,
    reason: str = "",
    run_auth: bool = True,
) -> dict[str, Any]:
    """Mark one active Room as draining: stops new joins and invites while keeping active players connected."""

    target_room_id = _validate_room_id(room_id)
    cleaned_reason = _validate_control_reason(reason)
    installation, game_id, deploy_token = _authorize_room_operation(project_root, run_auth)
    body: dict[str, Any] = {}
    if cleaned_reason is not None:
        body["reason"] = cleaned_reason
    try:
        return json_request(
            "POST",
            f"{installation.online_api_base_url}/v1/games/{quote_path(game_id)}/rooms/{quote_path(target_room_id)}/drain",
            body,
            deploy_token,
        )
    except HttpError as error:
        _raise_stage_http_error(
            "Drain Room",
            error,
            unauthorized_hint="Rerun the command to request a new deployment token",
        )


def drain_all_outdated_rooms(
    project_root: Path,
    *,
    match_key: str = "",
    region: str = "",
    reason: str = "",
    run_auth: bool = True,
    max_pages: int = 20,
) -> dict[str, Any]:
    """Gently drain all active outdated Rooms currently in normal lifecycle control."""

    _validate_room_query_filters(
        match_key=match_key,
        artifact_id="",
        region=region,
        limit=200,
        cursor="",
    )
    cleaned_reason = _validate_control_reason(reason)
    installation, game_id, deploy_token = _authorize_room_operation(project_root, run_auth)
    cursor = ""
    seen_ids: set[str] = set()
    drained_count = 0
    already_draining_count = 0
    skipped_closing_count = 0
    failed_count = 0
    scanned_outdated = 0
    results: list[dict[str, Any]] = []
    truncated = False
    drain_body: dict[str, Any] = {}
    if cleaned_reason is not None:
        drain_body["reason"] = cleaned_reason

    for page_index in range(max_pages):
        params = ["limit=200", "outdated_only=true"]
        if match_key:
            params.append(f"match_key={quote_path(match_key)}")
        if region:
            params.append(f"region={quote_path(region)}")
        if cursor:
            params.append(f"cursor={quote_path(cursor)}")
        try:
            page = json_request(
                "GET",
                f"{installation.online_api_base_url}/v1/games/{quote_path(game_id)}/rooms?{'&'.join(params)}",
                bearer_token=deploy_token,
            )
        except HttpError as error:
            _raise_stage_http_error(
                "Query outdated Rooms for drain",
                error,
                unauthorized_hint="Rerun the command to request a new deployment token",
            )
        rooms = page.get("rooms") if isinstance(page.get("rooms"), list) else []
        for room in rooms:
            if not isinstance(room, dict):
                continue
            rid = str(room.get("room_id") or "")
            if not rid or rid in seen_ids:
                continue
            seen_ids.add(rid)
            scanned_outdated += 1
            control = room.get("lifecycle_control")
            if control == "draining":
                already_draining_count += 1
                results.append({"room_id": rid, "outcome": "already_draining"})
                continue
            if control == "closing":
                skipped_closing_count += 1
                results.append({"room_id": rid, "outcome": "skipped_closing"})
                continue
            try:
                resp = json_request(
                    "POST",
                    f"{installation.online_api_base_url}/v1/games/{quote_path(game_id)}/rooms/{quote_path(rid)}/drain",
                    drain_body,
                    deploy_token,
                )
            except HttpError as error:
                failed_count += 1
                results.append({"room_id": rid, "outcome": "failed", "status_code": error.status_code})
                continue
            if resp.get("already_draining"):
                already_draining_count += 1
                results.append({"room_id": rid, "outcome": "already_draining"})
            else:
                drained_count += 1
                results.append(
                    {
                        "room_id": rid,
                        "outcome": "drained",
                        "online_seats": resp.get("online_seats"),
                        "occupied_seats": resp.get("occupied_seats"),
                    }
                )
        summary = page.get("summary") if isinstance(page.get("summary"), dict) else {}
        next_cursor = summary.get("next_cursor")
        if summary.get("has_more") and isinstance(next_cursor, str) and next_cursor:
            if page_index + 1 >= max_pages:
                truncated = True
                break
            cursor = next_cursor
        else:
            break

    return {
        "ok": failed_count == 0,
        "game_id": game_id,
        "scanned_outdated": scanned_outdated,
        "drained_count": drained_count,
        "already_draining_count": already_draining_count,
        "skipped_closing_count": skipped_closing_count,
        "failed_count": failed_count,
        "truncated": truncated,
        "results": results,
    }


def graceful_close_room(
    project_root: Path,
    room_id: str,
    *,
    confirm_room_id: str = "",
    reason: str = "",
    run_auth: bool = True,
) -> dict[str, Any]:
    """Explicitly confirm graceful close of one active Room (returns 202 Accepted)."""

    target_room_id = _validate_room_id(room_id)
    if confirm_room_id != target_room_id:
        raise DeployError(
            "Graceful close requires explicit confirmation: pass "
            f"--confirm-room-id {target_room_id} matching the target room ID. "
            f"For gentle rollover without disconnecting active players, use: "
            f"builda-online rooms drain {target_room_id}"
        )
    cleaned_reason = _validate_control_reason(reason)
    installation, game_id, deploy_token = _authorize_room_operation(project_root, run_auth)
    body: dict[str, Any] = {
        "confirm_room_id": target_room_id,
        "confirm_action": "graceful_close",
    }
    if cleaned_reason is not None:
        body["reason"] = cleaned_reason
    try:
        return json_request(
            "POST",
            f"{installation.online_api_base_url}/v1/games/{quote_path(game_id)}/rooms/{quote_path(target_room_id)}/graceful-close",
            body,
            deploy_token,
        )
    except HttpError as error:
        _raise_stage_http_error(
            "Graceful Close Room",
            error,
            unauthorized_hint="Rerun the command to request a new deployment token",
        )


def _print_drain_text(result: dict[str, Any]) -> None:
    """Print clear operator output after marking one Room as draining."""

    print("builda-online-rooms-drain=ok")
    print(f"gameId={result.get('game_id', '')}")
    print(f"roomId={result.get('room_id', '')}")
    print(f"lifecycleControl={result.get('lifecycle_control', 'draining')}")
    print(f"alreadyDraining={str(bool(result.get('already_draining', False))).lower()}")
    print(f"onlineSeats={_format_optional_count(result.get('online_seats'))}")
    print(f"occupiedSeats={_format_optional_count(result.get('occupied_seats'))}")
    print(f"artifactId={result.get('artifact_id', '')}")
    print(
        "Room is draining: new joins and invites are blocked, existing players can keep playing "
        "and reconnect, new players will enter updated Rooms, and this Room will recycle automatically once empty."
    )


def _print_drain_all_text(result: dict[str, Any]) -> None:
    """Print summary output after gently draining all outdated normal Rooms."""

    failed_count = int(result.get("failed_count", 0))
    status = "ok" if failed_count == 0 else "partial"
    print(f"builda-online-rooms-drain-all={status}")
    print(f"gameId={result.get('game_id', '')}")
    print(f"scannedOutdated={result.get('scanned_outdated', 0)}")
    print(f"drainedCount={result.get('drained_count', 0)}")
    print(f"alreadyDrainingCount={result.get('already_draining_count', 0)}")
    print(f"skippedClosingCount={result.get('skipped_closing_count', 0)}")
    print(f"failedCount={result.get('failed_count', 0)}")
    for item in result.get("results", []):
        if isinstance(item, dict):
            print(f"room={item.get('room_id', '')} outcome={item.get('outcome', 'unknown')}")
    if result.get("scanned_outdated", 0) == 0:
        print("No active outdated rooms needed draining")
    else:
        print(
            "Draining rooms reject new joins while keeping current players connected; "
            "new players will enter updated Rooms automatically."
        )
    if result.get("truncated"):
        print("More outdated rooms remain; rerun `builda-online rooms drain --all-outdated` to continue.")


def _print_graceful_close_text(result: dict[str, Any]) -> None:
    """Print clear async 202 acceptance output after triggering graceful close."""

    max_secs = result.get("estimated_max_drain_seconds", 41)
    print("builda-online-rooms-graceful-close=accepted")
    print(f"gameId={result.get('game_id', '')}")
    print(f"roomId={result.get('room_id', '')}")
    print(f"lifecycleControl={result.get('lifecycle_control', 'closing')}")
    print(f"alreadyClosing={str(bool(result.get('already_closing', False))).lower()}")
    print(f"onlineSeats={_format_optional_count(result.get('online_seats'))}")
    print(f"occupiedSeats={_format_optional_count(result.get('occupied_seats'))}")
    print(f"evictionBatchSize={_format_optional_count(result.get('eviction_batch_size'))}")
    print(f"evictionBatchIntervalMs={_format_optional_count(result.get('eviction_batch_interval_ms'))}")
    print(f"estimatedMaxDrainSeconds={max_secs}")
    print(
        "Graceful close accepted (202): new joins and reconnects are blocked. "
        f"Players will be gently evicted in batches while protecting onLeave cloud saves and in-flight orders "
        f"(typically up to ~{max_secs}s). Run `builda-online rooms` to observe completion."
    )


def _check_outdated_rooms_advisory(
    installation: Installation,
    game_id: str,
    deploy_token: str,
) -> list[str]:
    """Best-effort post-deploy check for legacy active Rooms; never fails or alters deploy success."""

    try:
        result = json_request(
            "GET",
            f"{installation.online_api_base_url}/v1/games/{quote_path(game_id)}/rooms?outdated_only=true&limit=1",
            bearer_token=deploy_token,
            timeout=3.0,
        )
    except Exception:
        return []
    if not isinstance(result, dict):
        return []
    rooms = result.get("rooms") if isinstance(result.get("rooms"), list) else []
    summary = result.get("summary") if isinstance(result.get("summary"), dict) else {}
    outdated_count = summary.get("outdated_count", 0)
    has_outdated = bool(rooms) or (isinstance(outdated_count, int) and outdated_count > 0)
    if not has_outdated:
        return []
    return [
        "Notice: active long-running Rooms are still running an older Artifact for this compatibility revision.",
        "Inspect them with `builda-online rooms --outdated-only` and gently roll them over with `builda-online rooms drain <room_id>`.",
    ]


def _authorize_room_operation(
    project_root: Path,
    run_auth: bool,
) -> tuple[Installation, str, str]:
    """Reuse Builda author authorization to obtain a one-time Online token scoped to the current game."""

    project_root = project_root.resolve()
    installation = load_installation(project_root)
    assert_release_matches_sdk_pin(project_root, installation)
    test_slot = getattr(installation, "test_slot", None)
    game_id = _load_bound_game_id(project_root, test_slot=test_slot)
    if run_auth:
        _run_builda_command(project_root, "check", test_slot=test_slot)
        _run_builda_command(project_root, "auth", test_slot=test_slot)
    publish_grant = _read_publish_grant(project_root, test_slot=test_slot)
    auth_hint = _deploy_auth_unauthorized_hint(project_root, test_slot=test_slot)
    return installation, game_id, _request_deploy_token(
        installation,
        game_id,
        publish_grant,
        unauthorized_hint=auth_hint,
    )


def deploy_room(
    project_root: Path,
    source_argument: Path,
    activity_config_argument: Path,
    *,
    run_auth: bool,
    advisory_out: Optional[list[str]] = None,
    allow_duplicate_config_revision: bool = False,
) -> dict[str, Any]:
    """Run one full deployment from Builda author authorization to the Match Activity update."""

    project_root = project_root.resolve()
    source = _resolve_from_project(project_root, source_argument)
    activity_config_path = _resolve_from_project(project_root, activity_config_argument)
    language = detect_language(source)
    installation = load_installation(project_root)
    assert_release_matches_sdk_pin(project_root, installation)
    validate_client_sdk_installation(project_root, installation)
    validate_client_runtime_detection(project_root)
    browser_compat = validate_browser_compatibility(project_root, installation)
    for warning in browser_compat.get("warnings") or []:
        print(f"WARN clientBrowserCompat {warning}", file=sys.stderr)
    if language not in installation.deployment_languages:
        raise DeployError(f"Current deployment client does not support {language}")
    if language != installation.room_language:
        raise DeployError(
            "Room source language does not match installation.json roomLanguage; reinstall the Skill"
        )
    online_config = load_online_config(activity_config_path, language)
    duplicate_configs = validate_unique_online_config_revision(
        project_root,
        activity_config_path,
        online_config.online_compatibility_revision,
        allow_duplicate=allow_duplicate_config_revision,
    )
    if duplicate_configs:
        labels = [item.relative_to(project_root).as_posix() for item in duplicate_configs]
        print(
            "WARN duplicateConfigRevision proceeding with --allow-duplicate-config-revision "
            f"despite sibling config(s): {', '.join(labels)}",
            file=sys.stderr,
        )
    _validate_room_transfer_source(
        source, language, online_config.room_transfer, project_root=project_root
    )
    if language == "rust":
        validate_rust_workspace(
            source,
            online_config.build_activity.manifest_path or "",
            online_config.build_activity.package or "",
        )
        online_sdk_status, online_sdk_warning = check_online_build_sdk_versions(
            installation, language, allow_network=True
        )
        if online_sdk_status == "warn" and online_sdk_warning:
            print(f"WARN onlineBuildSdkDrift {online_sdk_warning}", file=sys.stderr)
    else:
        on_restore_report = validate_typescript_on_restore(
            project_root,
            source,
            display_root=project_root,
            mask_fn=_mask_source_literals,
            class_bodies_fn=_typescript_room_class_bodies,
        )
        for warning in on_restore_report.warnings:
            print(f"WARN typescriptOnRestore {warning}", file=sys.stderr)
        validate_typescript_room_sdk_version(project_root, installation, source=source)
        online_sdk_status, online_sdk_warning = check_online_build_sdk_versions(
            installation, language, allow_network=True
        )
        if online_sdk_status == "warn" and online_sdk_warning:
            print(f"WARN onlineBuildSdkDrift {online_sdk_warning}", file=sys.stderr)
        _tc_status, _tc_detail, tc_warning = run_typescript_typecheck(project_root, source)
        if tc_warning:
            print(f"WARN typescriptTypecheck {tc_warning}", file=sys.stderr)
    # Advisory only: report fixed Game Data keys that keep growing, then continue the deploy.
    for finding in _scan_game_data_growth(source, language) or []:
        print(f"WARN gameDataGrowth {finding.message(project_root)}", file=sys.stderr)
    for finding in _scan_index_mixing(source, language) or []:
        print(f"WARN gameDataIndexMixing {finding.message(project_root)}", file=sys.stderr)
    build_config = online_config.build_activity
    test_slot = getattr(installation, "test_slot", None)
    game_id = _load_bound_game_id(project_root, test_slot=test_slot)

    if run_auth:
        _run_builda_command(project_root, "check", test_slot=test_slot)
        _run_builda_command(project_root, "auth", test_slot=test_slot)
    publish_grant = _read_publish_grant(project_root, test_slot=test_slot)
    auth_hint = _deploy_auth_unauthorized_hint(project_root, test_slot=test_slot)

    progress = _DeployProgress(
        configuration_total=len(online_config.party_profiles) + len(online_config.activities)
    )
    try:
        with tempfile.TemporaryDirectory(prefix="builda-online-deploy-") as temporary:
            packed = _prepare_source(
                source,
                language,
                build_config,
                Path(temporary),
            )
            progress.source_bytes = _source_size(packed)
            deploy_token = _request_deploy_token(
                installation,
                game_id,
                publish_grant,
                expected_compatibility_revision=online_config.online_compatibility_revision,
                unauthorized_hint=auth_hint,
            )
            build = _create_build(
                installation,
                game_id,
                language,
                build_config,
                packed,
                deploy_token,
            )
            progress.build_id = str(build.get("build_id") or "")
            build = _wait_for_build(
                installation,
                game_id,
                build,
                deploy_token,
            )
            # Advisory only: surface what the online build warned about, then continue the deploy.
            for line in _build_warning_lines(build.get("build_log")):
                print(line, file=sys.stderr)
            artifact_id = build.get("artifact_id")
            if not artifact_id:
                raise DeployError("Build succeeded but did not return artifact_id")
            release = _publish_release_configuration(
                installation,
                game_id,
                online_config.party_profiles,
                online_config.activities,
                deploy_token,
                f"release-{artifact_id}",
                on_configuration_applied=progress.record_configuration_applied,
            )
    except UnconfirmedStageError as error:
        deploy_hosts = hosts_of(installation.builda_agent_api_base_url, installation.online_api_base_url)
        raise DeployError(_unconfirmed_stage_message(error, progress, deploy_hosts)) from error

    returned_revision = int(release.get("online_compatibility_revision", 0))
    if returned_revision != online_config.online_compatibility_revision:
        raise DeployError(
            "Activated release compatibility revision does not match builda.online.json; "
            "sync the Builda client draft before deploying"
        )

    receipt = {
        "environment": installation.environment,
        "gameId": game_id,
        "buildId": str(build.get("build_id")),
        "artifactId": str(artifact_id),
        "onlineCompatibilityRevision": returned_revision,
        "serverReleaseId": str(release.get("server_release_id", "")),
        "releaseStatus": str(release.get("status", "")),
        "matchKeys": [activity.match_key for activity in online_config.activities],
        "partyKeys": [profile.party_key for profile in online_config.party_profiles],
        "clientAdmissions": {
            activity.match_key: _client_admission(activity.match_policy.mode)
            for activity in online_config.activities
            if activity.match_policy.public_matchmaking
        },
        "sourceLanguage": language,
        "sourceSha256": packed.sha256,
        "roomTransfer": {
            "snapshotSchemaVersion": online_config.room_transfer.snapshot_schema_version,
            "authoritativeState": list(online_config.room_transfer.authoritative_state),
            "failureRecovery": online_config.room_transfer.failure_recovery,
            "pauseBudgetMillis": online_config.room_transfer.pause_budget_millis,
        },
    }
    _write_receipt(project_root, receipt)
    if advisory_out is not None:
        advisory_out.extend(_check_outdated_rooms_advisory(installation, game_id, deploy_token))
    return receipt


def verify_deployment(
    project_root: Path,
    *,
    room_id: str,
    observed_artifact_id: str = "",
    joined_player_count: int,
    data_channels: str,
    leave_completed: bool,
) -> int:
    """Check the deployment receipt and track acceptance evidence that only a real player runtime can provide."""

    receipt = _read_deployment_receipt(project_root)
    target_artifact_id = receipt["artifactId"]
    observed_artifact_id = observed_artifact_id.strip()
    channels = {value.strip() for value in data_channels.split(",") if value.strip()}
    expected_channels = {"control_reliable", "game_reliable", "state_unreliable"}
    artifact_matches = bool(room_id) and observed_artifact_id == target_artifact_id
    checks = (
        ("newTicketRoom", bool(room_id), "create-a-new-ticket-after-deployment-and-record-room-id"),
        (
            "targetArtifact",
            artifact_matches,
            f"confirm-room-artifact-{target_artifact_id}-via-builda-diagnostics-room-log-and-pass-observed-artifact-id",
        ),
        ("twoRealPlayers", joined_player_count >= 2, "join-with-two-independent-builda-app-identities"),
        ("threeDataChannels", channels == expected_channels, "open-control_reliable-game_reliable-state_unreliable"),
        ("authoritativeLeave", leave_completed, "leave-both-players-and-wait-for-authoritative-completion"),
    )
    complete = all(passed for _, passed, _ in checks)
    print(f"builda-online-verify={'ok' if complete else 'pending'}")
    print("verificationMode=operator-attested-runtime-checklist")
    print("artifactVerificationSource=operator-attested-builda-diagnostics")
    print("runtimeEvidenceSource=operator-attestation")
    print("runtimeEvidenceAutomaticallyObserved=false")
    print(f"gameId={receipt['gameId']}")
    print(f"onlineCompatibilityRevision={receipt['onlineCompatibilityRevision']}")
    print(f"serverReleaseId={receipt['serverReleaseId']}")
    print(f"releaseStatus={receipt['releaseStatus']}")
    print(f"targetArtifactId={target_artifact_id}")
    if observed_artifact_id:
        print(f"observedArtifactId={observed_artifact_id}")
    for name, passed, instruction in checks:
        print(f"check.{name}={'ok' if passed else f'pending:{instruction}'}")
    return 0 if complete else 2


def _read_deployment_receipt(project_root: Path) -> dict[str, Any]:
    """Read only the stable public receipt fields needed for post-deploy verification."""

    path = project_root / ".builda-online" / "last-deployment.json"
    try:
        value = json.loads(path.read_text(encoding="utf-8-sig"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
        raise DeployError("Deployment receipt is missing or invalid; run deploy first") from error
    if not isinstance(value, dict):
        raise DeployError("Deployment receipt must be a JSON object; run deploy again")
    required_strings = ("gameId", "artifactId", "serverReleaseId")
    if any(not isinstance(value.get(key), str) or not value[key].strip() for key in required_strings):
        raise DeployError("Deployment receipt is incomplete; run deploy again")
    if value.get("releaseStatus") != "active":
        raise DeployError("Deployment receipt does not contain an active Release")
    revision = value.get("onlineCompatibilityRevision")
    if not isinstance(revision, int) or isinstance(revision, bool) or revision <= 0:
        raise DeployError("Deployment receipt has an invalid compatibility revision")
    return {
        "gameId": value["gameId"],
        "artifactId": value["artifactId"],
        "onlineCompatibilityRevision": revision,
        "serverReleaseId": value["serverReleaseId"],
        "releaseStatus": value["releaseStatus"],
    }


def _publish_release_configuration(
    installation: Installation,
    game_id: str,
    party_profiles: tuple[PartyProfileConfig, ...],
    activities: tuple[ActivityConfig, ...],
    deploy_token: str,
    server_release_id: str = "release-test",
    *,
    on_configuration_applied: Optional[Callable[[], None]] = None,
) -> dict[str, Any]:
    """Allow Release activation only after all versioned configuration succeeds."""

    for profile in party_profiles:
        _update_party_profile(installation, game_id, profile, deploy_token)
        if on_configuration_applied is not None:
            on_configuration_applied()
    for activity in activities:
        _update_activity(installation, game_id, activity, deploy_token)
        if on_configuration_applied is not None:
            on_configuration_applied()
    release = _activate_release(installation, game_id, server_release_id, deploy_token)
    _validate_activated_release(release)
    return release


def _client_admission(match_mode: str) -> str:
    """Return the client Admission name uniquely mapped to the Match mode."""

    try:
        return CLIENT_ADMISSION_BY_MATCH_MODE[match_mode]
    except KeyError as error:
        raise DeployError(f"Unsupported Match mode: {match_mode}") from error


def _validate_room_transfer_source(
    source: Path,
    language: str,
    transfer: RoomTransferConfig,
    *,
    project_root: Optional[Path] = None,
) -> None:
    """Before authorization and upload, confirm the source uses the current recoverable Room lifecycle and covers the declared state."""

    suffix = ".ts" if language == "typescript" else ".rs"
    if source.is_file():
        files = [source]
    else:
        files = [
            path
            for path in sorted(source.rglob(f"*{suffix}"))
            if path.is_file()
            and not any(part.startswith(".") for part in path.relative_to(source).parts)
        ]
    if not files:
        raise DeployError(f"{language} Room source does not contain a {suffix} file")
    try:
        sources = [(path, path.read_text(encoding="utf-8-sig")) for path in files]
    except (OSError, UnicodeDecodeError) as error:
        raise DeployError(f"Unable to read Room source as UTF-8 during validation: {error}") from error
    text = "\n".join(content for _, content in sources)

    legacy_names = (
        ("onSave", "onResume", "onMigrationCommitted", "onMigrationAborted")
        if language == "typescript"
        else ("on_save", "on_resume", "on_migration_committed", "on_migration_aborted")
    )
    structural_text = _mask_source_literals(text, language)
    legacy = next((name for name in legacy_names if name in structural_text), None)
    if legacy:
        raise DeployError(
            f"Room source still uses legacy lifecycle method {legacy}; use checkpoint/restore/activated"
        )

    if language == "typescript":
        display_root = project_root or (source if source.is_dir() else source.parent)
        _validate_typescript_room_fields(sources, display_root)
    else:
        room_types = re.findall(
            r"\bimpl\s*(?:<[^>{}]*>\s*)?(?:(?:cysj_room_sdk|crate)::)?Room\s+for\s+([A-Za-z_][A-Za-z0-9_]*)",
            structural_text,
        )
        if not room_types:
            raise DeployError("Rust Room must implement cysj_room_sdk::Room")
        unserializable = next(
            (
                room_type
                for room_type in room_types
                if not _rust_room_is_serializable(structural_text, room_type)
            ),
            None,
        )
        if unserializable is not None:
            raise DeployError(
                f"Rust Room {unserializable} must derive Serialize + Deserialize for checkpoints"
            )

    for state_path in transfer.authoritative_state:
        leaf = state_path.rsplit(".", 1)[-1]
        if not re.search(rf"\b{re.escape(leaf)}\b", text):
            raise DeployError(
                f"roomTransfer.authoritativeState path {state_path} was not found in Room source"
            )


def _scan_game_data_growth(source: Path, language: str) -> Optional[list[Any]]:
    """Run the heuristic Game Data growth scan; any scanner failure is reported and never blocks check or deploy."""

    try:
        return scan_room_source(source, language, _mask_source_literals)
    except Exception as error:  # noqa: BLE001 - advisory scan must never change the command result
        print(f"WARN gameDataGrowth scan skipped: {type(error).__name__}", file=sys.stderr)
        return None


def _scan_index_mixing(source: Path, language: str) -> Optional[list[Any]]:
    """Run the heuristic legacy/bounded index mixing scan; a scanner failure is reported and never blocks."""

    try:
        return scan_index_mixing(source, language, _mask_source_literals)
    except Exception as error:  # noqa: BLE001 - advisory scan must never change the command result
        print(f"WARN gameDataIndexMixing scan skipped: {type(error).__name__}", file=sys.stderr)
        return None


def _mask_source_literals(text: str, language: str) -> str:
    """Mask comments and strings per source language, keeping structural characters and identifier positions."""

    result = list(text)
    index = 0
    state = "code"
    quote = ""
    quotes = ('"', "'", "`") if language == "typescript" else ('"',)
    while index < len(text):
        current = text[index]
        following = text[index + 1] if index + 1 < len(text) else ""
        if state == "code":
            if language == "rust" and current == "'":
                char_end = _rust_char_literal_end(text, index)
                if char_end is not None:
                    for cursor in range(index, char_end + 1):
                        result[cursor] = " "
                    index = char_end + 1
                    continue
            if current == "/" and following == "/":
                result[index] = result[index + 1] = " "
                state = "line_comment"
                index += 2
                continue
            if current == "/" and following == "*":
                result[index] = result[index + 1] = " "
                state = "block_comment"
                index += 2
                continue
            if current in quotes:
                result[index] = " "
                quote = current
                state = "string"
        elif state == "line_comment":
            if current == "\n":
                state = "code"
            else:
                result[index] = " "
        elif state == "block_comment":
            if current == "*" and following == "/":
                result[index] = result[index + 1] = " "
                state = "code"
                index += 2
                continue
            if current != "\n":
                result[index] = " "
        else:
            if current == "\\":
                result[index] = " "
                if index + 1 < len(text) and text[index + 1] != "\n":
                    result[index + 1] = " "
                index += 2
                continue
            if current == quote:
                result[index] = " "
                state = "code"
            elif current != "\n":
                result[index] = " "
        index += 1
    return "".join(result)


def _rust_char_literal_end(text: str, start: int) -> Optional[int]:
    """Return the closing single quote of a Rust char literal; return None for lifetimes and labels."""

    cursor = start + 1
    if cursor >= len(text) or text[cursor] in ("'", "\r", "\n"):
        return None
    if text[cursor] != "\\":
        cursor += 1
    else:
        cursor += 1
        if cursor >= len(text):
            return None
        if text[cursor] == "x":
            digits = text[cursor + 1 : cursor + 3]
            if len(digits) != 2 or any(value not in "0123456789abcdefABCDEF" for value in digits):
                return None
            cursor += 3
        elif text[cursor] == "u" and cursor + 1 < len(text) and text[cursor + 1] == "{":
            closing = text.find("}", cursor + 2)
            if closing < 0 or "\n" in text[cursor:closing]:
                return None
            cursor = closing + 1
        else:
            cursor += 1
    return cursor if cursor < len(text) and text[cursor] == "'" else None


def _validate_typescript_room_fields(sources: list[tuple[Path, str]], display_root: Path) -> None:
    """Require a Room<TState> class and reject mutable instance fields that bypass checkpointed state."""

    found_room = False
    for path, content in sources:
        if path.name.endswith(".d.ts"):
            continue
        masked = _mask_source_literals(content, "typescript")
        for offset, body in _typescript_room_class_bodies(masked):
            found_room = True
            for position, name in _typescript_mutable_room_fields(body):
                if name == "state":
                    continue
                line = masked.count("\n", 0, offset + position) + 1
                try:
                    shown = path.relative_to(display_root)
                except ValueError:
                    shown = path
                raise DeployError(
                    "TypeScript Room has a mutable field outside checkpointed state: "
                    f"{name} at {shown.as_posix()}:{line}; store it under this.state"
                )
    if not found_room:
        raise DeployError(
            "TypeScript Room must extend Room<TState> so its state can be checkpointed "
            "(for example: `export default class GameRoom extends Room<RoomState> { ... }`; "
            "extend `Room` directly instead of a renamed alias or helper base class)"
        )


_TS_IDENT_RE = re.compile(r"[A-Za-z_$][A-Za-z0-9_$]*")
_TS_CLASS_KEYWORD_RE = re.compile(r"(?<![A-Za-z0-9_$])class(?![A-Za-z0-9_$])")


def _skip_ts_whitespace(text: str, pos: int) -> int:
    """Advance past ASCII/Unicode whitespace in masked TypeScript source."""

    length = len(text)
    while pos < length and text[pos].isspace():
        pos += 1
    return pos


def _previous_ts_token(text: str, pos: int) -> tuple[Optional[str], int]:
    """Return `(token, start)` for the identifier or `.` immediately preceding `pos` (ignoring whitespace)."""

    end = pos - 1
    while end >= 0 and text[end].isspace():
        end -= 1
    if end < 0:
        return None, -1
    if text[end] == ".":
        return ".", end
    if text[end].isalnum() or text[end] in "_$":
        start = end
        while start > 0 and (text[start - 1].isalnum() or text[start - 1] in "_$"):
            start -= 1
        token = text[start : end + 1]
        if _TS_IDENT_RE.fullmatch(token):
            return token, start
    return None, end


def _is_ambient_declare_class(text: str, class_pos: int) -> bool:
    """Return True when `class` at `class_pos` is preceded by `declare` or `declare abstract`."""

    prev, prev_start = _previous_ts_token(text, class_pos)
    if prev == "declare":
        before_declare, _ = _previous_ts_token(text, prev_start)
        return before_declare != "."
    if prev == "abstract":
        before_abstract, before_start = _previous_ts_token(text, prev_start)
        if before_abstract == "declare":
            before_declare, _ = _previous_ts_token(text, before_start)
            return before_declare != "."
    return False


def _consume_ts_angle_group(text: str, start: int) -> Optional[int]:
    """Consume a non-empty balanced TypeScript `<...>` type list starting at `start`, returning end index or None."""

    if start >= len(text) or text[start] != "<":
        return None
    angle = 0
    brace = 0
    paren = 0
    bracket = 0
    cursor = start
    length = len(text)
    while cursor < length:
        current = text[cursor]
        if current == ";" and brace == 0 and paren == 0 and bracket == 0:
            return None
        if current == "{":
            brace += 1
        elif current == "}":
            if brace == 0:
                return None
            brace -= 1
        elif current == "(":
            paren += 1
        elif current == ")":
            if paren == 0:
                return None
            paren -= 1
        elif current == "[":
            bracket += 1
        elif current == "]":
            if bracket == 0:
                return None
            bracket -= 1
        elif current == "<":
            angle += 1
        elif current == ">" and not (cursor > start and text[cursor - 1] == "="):
            angle -= 1
            if angle == 0:
                if brace == 0 and paren == 0 and bracket == 0 and text[start + 1 : cursor].strip():
                    return cursor + 1
                return None
        cursor += 1
    return None


def _consume_ts_implements_clause(text: str, start: int) -> Optional[int]:
    """Parse a comma-separated TypeScript `implements` type-reference list and return the index of `{`."""

    cursor = start
    length = len(text)
    parsed_any = False
    while cursor < length:
        cursor = _skip_ts_whitespace(text, cursor)
        part = _TS_IDENT_RE.match(text, cursor)
        if part is None:
            return None
        cursor = _skip_ts_whitespace(text, part.end())
        while cursor < length and text[cursor] == ".":
            cursor = _skip_ts_whitespace(text, cursor + 1)
            nested = _TS_IDENT_RE.match(text, cursor)
            if nested is None:
                return None
            cursor = _skip_ts_whitespace(text, nested.end())
        if cursor < length and text[cursor] == "<":
            after = _consume_ts_angle_group(text, cursor)
            if after is None:
                return None
            cursor = _skip_ts_whitespace(text, after)
        parsed_any = True
        if cursor >= length:
            return None
        if text[cursor] == "{":
            return cursor if parsed_any else None
        if text[cursor] == ",":
            cursor += 1
            continue
        return None
    return None


def _typescript_room_class_bodies(text: str) -> list[tuple[int, str]]:
    """Extract (offset, body) for every TypeScript class body that directly extends Room or Room<TState>."""

    bodies: list[tuple[int, str]] = []
    length = len(text)
    for match in _TS_CLASS_KEYWORD_RE.finditer(text):
        prev_token, _ = _previous_ts_token(text, match.start())
        if prev_token == "." or _is_ambient_declare_class(text, match.start()):
            continue

        cursor = _skip_ts_whitespace(text, match.end())
        name_match = _TS_IDENT_RE.match(text, cursor)
        if name_match is not None and name_match.group(0) != "extends":
            cursor = _skip_ts_whitespace(text, name_match.end())

        if cursor < length and text[cursor] == "<":
            after_params = _consume_ts_angle_group(text, cursor)
            if after_params is None:
                continue
            cursor = _skip_ts_whitespace(text, after_params)

        extends_match = _TS_IDENT_RE.match(text, cursor)
        if extends_match is None or extends_match.group(0) != "extends":
            continue
        cursor = _skip_ts_whitespace(text, extends_match.end())

        base_parts: list[str] = []
        while True:
            part_match = _TS_IDENT_RE.match(text, cursor)
            if part_match is None:
                base_parts = []
                break
            base_parts.append(part_match.group(0))
            cursor = _skip_ts_whitespace(text, part_match.end())
            if cursor < length and text[cursor] == ".":
                cursor = _skip_ts_whitespace(text, cursor + 1)
                continue
            break
        if not base_parts or base_parts[-1] != "Room":
            continue

        if cursor < length and text[cursor] == "<":
            after_args = _consume_ts_angle_group(text, cursor)
            if after_args is None:
                continue
            cursor = _skip_ts_whitespace(text, after_args)

        opening: Optional[int] = None
        if cursor < length and text[cursor] == "{":
            opening = cursor
        else:
            impl_match = _TS_IDENT_RE.match(text, cursor)
            if impl_match is not None and impl_match.group(0) == "implements":
                opening = _consume_ts_implements_clause(text, impl_match.end())

        if opening is None:
            continue

        depth = 1
        body_cursor = opening + 1
        while body_cursor < length and depth > 0:
            if text[body_cursor] == "{":
                depth += 1
            elif text[body_cursor] == "}":
                depth -= 1
            body_cursor += 1
        if depth == 0:
            bodies.append((opening + 1, text[opening + 1 : body_cursor - 1]))
    return bodies


def _typescript_mutable_room_fields(body: str) -> list[tuple[int, str]]:
    """Return (offset, name) for the outermost instance fields of the Room class that are not declared readonly.

    Block bodies, parameter lists and generic parameter lists are blanked first, so wrapped parameters such as
    `run: number,` or `run = 0,` are never read as member declarations. Offsets index into `body`.
    """

    top_level = _blank_typescript_type_parameters(_blank_typescript_nested_groups(body))
    declaration = re.compile(
        r"(?:^|;)\s*"
        r"(?:(?:public|protected|private|static|declare|override|abstract|accessor)\s+)*"
        r"(?P<readonly>readonly\s+)?"
        r"(?P<name>#[A-Za-z_][A-Za-z0-9_]*|[A-Za-z_][A-Za-z0-9_]*)"
        r"\s*[!?]?\s*(?::[^;={]+)?\s*(?:=|;)",
        re.MULTILINE,
    )
    return [
        (match.start("name"), match.group("name").removeprefix("#"))
        for match in declaration.finditer(top_level)
        if match.group("readonly") is None
    ]


def _blank_typescript_nested_groups(body: str) -> str:
    """Blank everything inside top-level (...) and {...} groups, keeping the outer delimiters, newlines and offsets.

    Parentheses only count at class-member level (outside every {...}); inside a method body only braces count, so an
    unmatched parenthesis in a regular expression literal cannot shift the member boundaries.
    """

    blanked = list(body)
    braces = 0
    parens = 0
    for index, current in enumerate(body):
        if parens > 0:
            if current == "(":
                parens += 1
            elif current == ")":
                parens -= 1
            if parens > 0 and current != "\n":
                blanked[index] = " "
            continue
        if current == "(" and braces == 0:
            parens = 1
        elif current == "{":
            braces += 1
            if braces > 1:
                blanked[index] = " "
        elif current == "}":
            braces = max(0, braces - 1)
            if braces > 0:
                blanked[index] = " "
        elif braces > 0 and current != "\n":
            blanked[index] = " "
    return "".join(blanked)


def _blank_typescript_type_parameters(text: str) -> str:
    """Blank generic lists such as `pick<T = Item>` that directly follow an identifier, keeping newlines and offsets."""

    blanked = list(text)
    index = 0
    while index < len(text):
        if text[index] != "<" or index == 0 or not (text[index - 1].isalnum() or text[index - 1] in "_$"):
            index += 1
            continue
        depth = 0
        cursor = index
        closing = None
        while cursor < len(text) and text[cursor] != ";":
            if text[cursor] == "<":
                depth += 1
            elif text[cursor] == ">" and text[cursor - 1] != "=":
                depth -= 1
                if depth == 0:
                    closing = cursor
                    break
            cursor += 1
        if closing is None:
            index += 1
            continue
        for position in range(index + 1, closing):
            if blanked[position] != "\n":
                blanked[position] = " "
        index = closing + 1
    return "".join(blanked)


def _rust_room_is_serializable(text: str, room_type: str) -> bool:
    """Confirm the Rust type that actually implements Room has full Serialize/Deserialize."""

    escaped = re.escape(room_type)
    structure = re.search(
        rf"(?P<attributes>(?:\s*#\s*\[[^\]]+\]\s*)*)"
        rf"(?:pub(?:\s*\([^)]*\))?\s+)?struct\s+{escaped}\b",
        text,
    )
    if structure is None:
        return False
    derived: set[str] = set()
    for derive in re.findall(r"#\s*\[\s*derive\s*\(([^)]*)\)\s*\]", structure.group("attributes")):
        derived.update(re.findall(r"[A-Za-z_][A-Za-z0-9_]*", derive))
    serialize = "Serialize" in derived or re.search(
        rf"\bimpl(?:\s*<[^>{{}}]*>)?\s+(?:serde::)?Serialize\s+for\s+{escaped}\b",
        text,
    )
    deserialize = "Deserialize" in derived or re.search(
        rf"\bimpl(?:\s*<[^>{{}}]*>)?\s+(?:serde::)?Deserialize(?:\s*<[^>{{}}]*>)?\s+for\s+{escaped}\b",
        text,
    )
    return bool(serialize and deserialize)
def _prepare_source(
    source: Path,
    language: str,
    activity_config: ActivityConfig,
    temporary: Path,
) -> PackedSource:
    """Run only the source preparation logic needed for the current language."""

    if language == "typescript":
        if source.is_dir():
            return pack_typescript_workspace(source, temporary / "source.tar.gz")
        return describe_typescript_source(source)
    return pack_rust_workspace(
        source,
        temporary / "source.tar.gz",
        activity_config.manifest_path or "",
    )


def _request_deploy_token(
    installation: Installation,
    game_id: str,
    publish_grant: str,
    *,
    expected_compatibility_revision: Optional[int] = None,
    unauthorized_hint: Optional[str] = None,
) -> str:
    """Obtain and exchange a one-time deploy code via the Builda author authorization broker."""

    try:
        broker = json_request(
            "POST",
            f"{installation.builda_agent_api_base_url}/api/v1/agent/online/deploy-code",
            {"gameId": game_id},
            publish_grant,
        )
    except HttpError as error:
        _raise_stage_http_error(
            "Request deploy code",
            error,
            unauthorized_hint=unauthorized_hint or "Rerun Builda auth",
        )
    code = broker.get("code")
    if not isinstance(code, str) or not code:
        detail = response_error_summary(broker)
        suffix = f": {detail}" if detail else ""
        raise DeployError(f"Builda deploy-code broker returned an invalid response{suffix}")
    exchange_url = (
        f"{installation.online_api_base_url.rstrip('/')}"
        "/v1/deploy-codes/exchange"
    )
    try:
        exchange = json_request("POST", exchange_url, {"code": code})
    except HttpError as error:
        _raise_stage_http_error(
            "Exchange deploy code",
            error,
            unauthorized_hint="Rerun deployment to request a new deploy code",
        )
    deploy_token = exchange.get("access_token")
    if not isinstance(deploy_token, str) or not deploy_token:
        detail = response_error_summary(exchange)
        suffix = f": {detail}" if detail else ""
        raise DeployError(f"Deploy code is missing access_token{suffix}")
    if expected_compatibility_revision is not None:
        returned_revision = exchange.get("online_compatibility_revision")
        if (
            isinstance(returned_revision, bool)
            or not isinstance(returned_revision, int)
            or returned_revision != expected_compatibility_revision
        ):
            raise DeployError(
                "Builda client draft onlineCompatibilityRevision does not match "
                "builda.online.json; sync the client draft before uploading Room source"
            )
    return deploy_token


def _create_build(
    installation: Installation,
    game_id: str,
    language: str,
    activity_config: ActivityConfig,
    source: PackedSource,
    deploy_token: str,
) -> dict[str, Any]:
    """Upload the public source inputs for the current language and create an async build."""

    fields = {
        "language": language,
        "sdk_version": installation.server_sdk_version,
        "room_contract_version": installation.room_contract_version,
        "room_type": activity_config.room_type,
        "version": activity_config.version,
        "source_format": source.source_format,
    }
    if source.manifest_path is not None:
        fields["manifest_path"] = source.manifest_path
    elif language == "rust":
        fields["manifest_path"] = activity_config.manifest_path or ""
    if language == "rust":
        fields["package"] = activity_config.package or ""
    try:
        return multipart_request(
            (
                f"{installation.online_api_base_url}/v1/games/"
                f"{quote_path(game_id)}/room-builds"
            ),
            fields,
            source.path,
            source.content_type,
            deploy_token,
        )
    except HttpError as error:
        _raise_stage_http_error(
            "Create Room Build",
            error,
            unauthorized_hint="Rerun deployment to request a new deploy token",
        )


def _build_warning_lines(build_log: Any) -> list[str]:
    """Return the bounded, printable ``WARN`` lines of a successful online build log.

    The platform appends its own hints at the end, so the newest lines win when there are too many.
    """

    if not isinstance(build_log, str):
        return []
    warnings: list[str] = []
    for raw_line in build_log.splitlines():
        line = "".join(char for char in raw_line if char.isprintable()).strip()
        if line.startswith("WARN ") and line not in warnings:
            warnings.append(line[:_MAX_BUILD_WARNING_CHARACTERS])
    return warnings[-_MAX_BUILD_WARNING_LINES:]


def _wait_for_build(
    installation: Installation,
    game_id: str,
    initial_build: dict[str, Any],
    deploy_token: str,
) -> dict[str, Any]:
    """Poll until the build succeeds or fails explicitly."""

    build_id = initial_build.get("build_id")
    if not build_id:
        raise DeployError("Build creation did not return build_id")
    poll_seconds = float(os.environ.get("BUILDA_ONLINE_BUILD_POLL_SECONDS", "2"))
    for _attempt in range(300):
        try:
            build = json_request(
                "GET",
                (
                    f"{installation.online_api_base_url}/v1/games/"
                    f"{quote_path(game_id)}/room-builds/{quote_path(str(build_id))}"
                ),
                bearer_token=deploy_token,
            )
        except HttpError as error:
            _raise_stage_http_error(
                "Query Room Build",
                error,
                unauthorized_hint="Rerun deployment to request a new deploy token",
            )
        status = build.get("status")
        if status == "succeeded":
            return build
        if status == "failed":
            detail = build.get("build_log") or "No build log was returned"
            code = build.get("error_code") or "ROOM_SOURCE_BUILD_FAILED"
            if code == "ROOM_SOURCE_SDK_INCOMPATIBLE":
                raise DeployError(
                    f"ROOM_SOURCE_SDK_INCOMPATIBLE: {detail} "
                    "Check available SDK updates. With the project owner's upgrade approval, run "
                    "`builda online upgrade` (or `builda sdk upgrade` and `builda-online upgrade` for legacy `< 0.40.0` projects), "
                    "rerun local Mock acceptance, then deploy again. "
                    "This failed upload does not replace the existing published server."
                )
            raise DeployError(f"Online source build failed [{code}]: {detail}")
        if status not in {"queued", "building"}:
            raise DeployError(f"Online source build returned an unknown status: {status}")
        if poll_seconds > 0:
            time.sleep(poll_seconds)
    raise DeployError("Online source build timed out")


def _update_activity(
    installation: Installation,
    game_id: str,
    activity_config: ActivityConfig,
    deploy_token: str,
) -> dict[str, Any]:
    """Write the versioned matchKey of the Bundle bound to the current deploy authorization."""

    try:
        return json_request(
            "PUT",
            (
                f"{installation.online_api_base_url}/v1/games/{quote_path(game_id)}"
                f"/activities/{quote_path(activity_config.match_key)}"
            ),
            activity_config.activation_body(),
            deploy_token,
        )
    except HttpError as error:
        _raise_stage_http_error(
            "Update Match Activity",
            error,
            unauthorized_hint="Rerun deployment to request a new deploy token",
        )


def _update_party_profile(
    installation: Installation,
    game_id: str,
    profile: PartyProfileConfig,
    deploy_token: str,
) -> dict[str, Any]:
    """Write the partyKey max member count, which clients cannot override."""

    try:
        return json_request(
            "PUT",
            (
                f"{installation.online_api_base_url}/v1/games/{quote_path(game_id)}"
                f"/party-profiles/{quote_path(profile.party_key)}"
            ),
            profile.activation_body(),
            deploy_token,
        )
    except HttpError as error:
        _raise_stage_http_error(
            "Update Party Profile",
            error,
            unauthorized_hint="Rerun deployment to request a new deploy token",
        )


def _activate_release(
    installation: Installation,
    game_id: str,
    server_release_id: str,
    deploy_token: str,
) -> dict[str, Any]:
    """Atomically activate the client/server version binding after the source build and all gameplay configuration succeed."""

    try:
        return json_request(
            "POST",
            (
                f"{installation.online_api_base_url}/v1/games/{quote_path(game_id)}"
                "/releases:activate"
            ),
            {"serverReleaseId": server_release_id},
            deploy_token,
        )
    except HttpError as error:
        _raise_stage_http_error(
            "Activate Game Release",
            error,
            unauthorized_hint="Rerun deployment to request a new deploy token",
        )


def _validate_activated_release(release: dict[str, Any]) -> None:
    """Treat the publish as successful only when the server explicitly confirms an active Release."""

    if release.get("status") != "active":
        raise DeployError("Game Release activation did not return active status")
    if int(release.get("online_compatibility_revision", 0)) <= 0:
        raise DeployError("Game Release activation did not return online_compatibility_revision")
    if not str(release.get("server_release_id", "")).strip():
        raise DeployError("Game Release activation did not return server_release_id")


def _raise_stage_http_error(
    stage: str,
    error: HttpError,
    *,
    unauthorized_hint: str,
) -> NoReturn:
    """Keep the server error; add stage recovery advice only for an explicit HTTP 401.

    Interruptions and HTTP 5xx keep their stage: the request may still have taken effect, so the deploy flow
    must explain what the run changed.
    """

    message = f"{stage} failed: {error}"
    if error.status_code == 401:
        message = f"{message}; {unauthorized_hint}"
    if error.network is not None:
        raise UnconfirmedStageError(stage, message, phase=error.network.phase, network=error.network) from error
    if error.status_code is not None and error.status_code >= 500:
        raise UnconfirmedStageError(stage, message, phase="response", network=None) from error
    raise DeployError(message) from error


_UNCHANGED = "the published server and matchmaking were not changed"


def _unconfirmed_stage_message(
    error: UnconfirmedStageError,
    progress: _DeployProgress,
    deploy_hosts: tuple[str, ...] = (),
) -> str:
    """Explain a deploy stage without a confirmed result: what failed, what this run changed and, when the
    route cut the request, how to fix the route for every host the deployment uses."""

    state = f"State: {_deploy_state(error.stage, error.phase, progress)}"
    network = error.network
    if network is None:
        # The service or its gateway answered with an error: keep that error and add only the deploy state.
        return f"{error}\n{state}"
    detail = f" ({network.detail})" if network.detail else ""
    lines = [
        f"{NETWORK_INTERRUPTED_CODE}: {error.stage} request to {network.host} was interrupted: "
        f"{network.kind}{detail}.",
        state,
        *advice_lines(network.host, diagnose_route(network.host, network.scheme), deploy_hosts),
    ]
    if network.kind == CERTIFICATE_FAILURE_KIND:
        lines.append(
            "TLS: if this computer's Python has no trusted root certificates (for example a python.org build "
            "on macOS that still needs Install Certificates.command), fix that first; a proxy that inspects "
            "TLS traffic causes the same error."
        )
    return "\n".join(lines)


def _deploy_state(stage: str, phase: str, progress: _DeployProgress) -> str:
    """Describe what a deployment that stopped without a confirmed result changed, based on the stage it reached."""

    if stage in {"Request deploy code", "Exchange deploy code"}:
        return f"No Room source was uploaded and {_UNCHANGED}. Deploying again is safe."
    if stage == "Create Room Build":
        size = f" ({_format_bytes(progress.source_bytes)})" if progress.source_bytes > 0 else ""
        if phase == "send":
            return (
                f"The Room source upload{size} did not finish, so this run created no build and "
                f"{_UNCHANGED}. Deploying again is safe."
            )
        return (
            f"The Room source upload{size} may have reached the server, but no build ID came back; "
            f"this run activated nothing and {_UNCHANGED}. Deploying again is safe."
        )
    if stage == "Query Room Build":
        return (
            f"Build {progress.build_id} was created and may still finish, but this run activated nothing "
            f"and {_UNCHANGED}. Deploying again is safe."
        )
    if stage in {"Update Party Profile", "Update Match Activity"}:
        counted = f"{progress.configuration_applied} of {progress.configuration_total} matchmaking configuration updates"
        if phase == "send":
            applied = f"{counted} were applied before the interruption"
        else:
            # The request in flight may have been applied even though no success response confirmed it.
            applied = f"{counted} were confirmed, and the update in progress may also have been applied"
        return (
            f"Build {progress.build_id} succeeded and {applied}; the release was not activated, and updates "
            "already applied may already use the new build. Deploy again now to finish; deploying again is safe."
        )
    if stage == "Activate Game Release":
        # Applied matchmaking updates take effect at once and may already use the new build.
        applied = (
            f"All {progress.configuration_total} matchmaking configuration updates were applied and may "
            "already use the new build"
        )
        if phase == "send":
            return (
                f"{applied}, but the release activation request did not finish, so the release is not active "
                "yet. Deploy again now to finish; deploying again is safe."
            )
        return (
            f"{applied}; release activation was requested but not confirmed, so the release may not be "
            "active yet. Deploy again now to make sure the release is active; deploying again is safe."
        )
    return "Deploying again is safe."


def _source_size(packed: Any) -> int:
    """Return the packed source size for messages, or 0 when it cannot be read; never fails the deploy."""

    path = getattr(packed, "path", None)
    if not isinstance(path, Path):
        return 0
    try:
        return path.stat().st_size
    except OSError:
        return 0


def _format_bytes(size: int) -> str:
    """Format a byte count for error messages."""

    if size >= 1024 * 1024:
        return f"{size / (1024 * 1024):.1f} MiB"
    if size >= 1024:
        return f"{size / 1024:.1f} KiB"
    return f"{size} bytes"


def _run_builda_command(
    project_root: Path,
    command: str,
    *,
    test_slot: Optional[int] = None,
) -> None:
    """Reuse only Builda's environment check and login; never call its legacy Online deploy subcommands."""

    effective_root = project_root if os.name == "nt" else Path(_canonical_project_root_str(project_root))
    unix_cli = effective_root / ".builda-agent" / "builda"
    windows_cli = project_root / ".builda-agent" / "builda.cmd"
    run_kwargs: dict[str, Any] = {"cwd": effective_root, "check": False}
    explicit_auth = os.environ.get("BUILDA_AUTH_DIR")
    auto_auth = os.environ.get("BUILDA_AUTH_DIR_AUTO")
    # In test slots, if BUILDA_AUTH_DIR was auto-inherited from a parent builda invocation, clear both
    # variables so the child builda recomputes the per-slot auth bucket cleanly instead of treating it as custom.
    if test_slot is not None and explicit_auth and auto_auth and explicit_auth == auto_auth:
        child_env = os.environ.copy()
        child_env.pop("BUILDA_AUTH_DIR", None)
        child_env.pop("BUILDA_AUTH_DIR_AUTO", None)
        run_kwargs["env"] = child_env
    # On macOS, if inherited PWD points to effective_root with a non-canonical spelling (case or NFD/symlink),
    # bash trusts $PWD and `cd ".builda-agent" && pwd -P` can diverge from SELF_DIR; drop PWD so bash uses getcwd().
    if os.name != "nt" and sys.platform == "darwin":
        env_pwd = os.environ.get("PWD")
        if env_pwd and env_pwd != str(effective_root):
            try:
                same_dir = os.path.samefile(env_pwd, effective_root)
            except OSError:
                same_dir = False
            if same_dir:
                child_env = run_kwargs.get("env")
                if child_env is None:
                    child_env = os.environ.copy()
                    run_kwargs["env"] = child_env
                child_env.pop("PWD", None)
    if os.name == "nt":
        if not windows_cli.is_file():
            raise DeployError(
                "Builda Windows CLI is not installed; run Builda setup again to install builda.cmd"
            )
        command_processor = os.environ.get("COMSPEC") or shutil.which("cmd.exe")
        if not command_processor:
            raise DeployError("Windows command processor was not found; cannot run Builda auth")
        # Run from the verified project root so cmd.exe never reparses an absolute
        # path with embedded quotes, spaces, or shell metacharacters.
        if command not in {"check", "auth"}:
            raise DeployError("Unsupported Builda prerequisite command")
        command_line = f"call .builda-agent\\builda.cmd {command}"
        process = subprocess.run(
            [command_processor, "/d", "/s", "/c", command_line],
            **run_kwargs,
        )
    elif unix_cli.is_file():
        process = subprocess.run(
            ["bash", str(unix_cli), command],
            **run_kwargs,
        )
    else:
        raise DeployError("Builda CLI is not installed in the project; run Builda setup first")
    if process.returncode != 0:
        raise DeployError(f"Builda {command} failed")


def _python_interpreter_source() -> str:
    """Return the stable Python source injected by the launcher without exposing the local interpreter path."""

    source = os.environ.get("BUILDA_ONLINE_PYTHON_SOURCE", "current-process")
    if source not in {"installation", "python3", "python", "py", "current-process"}:
        return "current-process"
    return source


_BUILDA_AUTH_STATUS: dict[str, dict[str, str]] = {}


def _builda_auth_status(project_root: Path) -> dict[str, str]:
    """Ask the project's Builda CLI for its credential store and game binding (`auth status`: no network call,
    never prints a token). Returns {} when the CLI is missing or fails; the result is cached per project."""

    key = str(project_root.resolve())
    if key in _BUILDA_AUTH_STATUS:
        return _BUILDA_AUTH_STATUS[key]
    unix_cli = project_root / ".builda-agent" / "builda"
    windows_cli = project_root / ".builda-agent" / "builda.cmd"
    argv: Optional[list[str]] = None
    if os.name == "nt":
        command_processor = os.environ.get("COMSPEC") or shutil.which("cmd.exe")
        if windows_cli.is_file() and command_processor:
            argv = [command_processor, "/d", "/s", "/c", "call .builda-agent\\builda.cmd auth status"]
    elif unix_cli.is_file():
        argv = ["bash", str(unix_cli), "auth", "status"]
    status: dict[str, str] = {}
    if argv is not None:
        try:
            process = subprocess.run(
                argv,
                cwd=project_root,
                check=False,
                capture_output=True,
                text=True,
                timeout=60,
                env={**os.environ, "BUILDA_DISABLE_AUTO_UPDATE": "1"},
            )
        except (OSError, subprocess.SubprocessError):
            process = None
        if process is not None and process.returncode == 0:
            for line in process.stdout.splitlines():
                name, separator, value = line.strip().partition("=")
                if separator and name in {"auth-dir", "auth-env", "game-binding"} and value.strip():
                    status[name] = value.strip()
    _BUILDA_AUTH_STATUS[key] = status
    return status


def _load_bound_game_id(project_root: Path, *, test_slot: Optional[int] = None) -> str:
    """Use the same game binding as the project's Builda CLI (it may be environment-specific).

    Test slots 2-5 read their own slot binding strictly, exactly like the Builda CLI.
    """

    if test_slot is not None and test_slot != 1:
        return load_game_id(project_root, test_slot=test_slot)
    binding = _builda_auth_status(project_root).get("game-binding")
    if not binding:
        return load_game_id(project_root)
    root = project_root.resolve()
    return load_game_id(root, _resolve_from_project(root, Path(binding)))


def _format_auth_store_label(auth_store: str, auth_dir: Path) -> str:
    """Format the resolved Builda credential store location without exposing credential contents."""

    if auth_store == "custom":
        return f"BUILDA_AUTH_DIR={auth_dir}"
    if auth_store == "project":
        return f"project auth store {auth_dir}"
    return f"shared auth store {auth_dir}"


def _deploy_auth_unauthorized_hint(
    project_root: Optional[Path] = None,
    *,
    test_slot: Optional[int] = None,
) -> str:
    """Explain which Builda credential store was read when deploy-code returns HTTP 401."""

    auth_store, _auth_scope, auth_dir = describe_auth_store(project_root, test_slot=test_slot)
    store_label = _format_auth_store_label(auth_store, auth_dir)
    if auth_store == "custom":
        return (
            f"Rerun Builda auth (read publish grant from {store_label}; confirm it matches "
            "`builda auth status` auth-dir or unset BUILDA_AUTH_DIR, then run `builda auth` or `builda auth --force`)"
        )
    if auth_store == "project":
        return (
            f"Rerun Builda auth (read publish grant from {store_label}; confirm `builda auth status` "
            "shows the same auth-dir and run `builda auth` or `builda auth --force` to refresh this project's grant)"
        )
    return (
        f"Rerun Builda auth (read publish grant from {store_label}; if this project uses `builda auth --project`, "
        "confirm `builda auth status` shows auth-scope=project and matching auth-dir, or run `builda auth --force`)"
    )


def _read_publish_grant(
    project_root: Optional[Path] = None,
    *,
    test_slot: Optional[int] = None,
) -> str:
    """Read the user-level short-lived grant saved by Builda auth, never printing its contents."""

    auth_store, _auth_scope, auth_dir = describe_auth_store(project_root, test_slot=test_slot)
    store_label = _format_auth_store_label(auth_store, auth_dir)
    token_path = auth_dir / "token"
    try:
        value = token_path.read_text(encoding="utf-8-sig").strip()
    except (OSError, UnicodeDecodeError) as error:
        raise DeployError(
            f"Builda auth did not generate a user grant in {store_label}; "
            "confirm `builda auth status` auth-dir and rerun Builda auth"
        ) from error
    if not value:
        raise DeployError(
            f"Builda user grant is empty in {store_label}; "
            "confirm `builda auth status` auth-dir and rerun Builda auth"
        )
    return value


def _resolve_from_project(project_root: Path, value: Path) -> Path:
    """Resolve the argument stably to the game project root and reject uploading files outside the workspace."""

    if value.is_absolute():
        resolved = value.resolve()
    else:
        resolved = (project_root / value).resolve()
    try:
        resolved.relative_to(project_root)
    except ValueError as error:
        raise DeployError(f"Deployment input must be inside the game project: {value}") from error
    return resolved


def _write_receipt(project_root: Path, receipt: dict[str, Any]) -> None:
    """Atomically write a deployment receipt containing no credentials."""

    state_directory = project_root / ".builda-online"
    state_directory.mkdir(parents=True, exist_ok=True)
    target = state_directory / "last-deployment.json"
    temporary: Optional[Path] = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            prefix=".last-deployment.",
            suffix=".tmp",
            dir=state_directory,
            delete=False,
        ) as output:
            temporary = Path(output.name)
            json.dump(receipt, output, ensure_ascii=False, indent=2)
            output.write("\n")
        for attempt in range(10):
            try:
                temporary.replace(target)
                temporary = None
                break
            except PermissionError:
                if attempt == 9:
                    raise
                # Windows scanners and concurrent publishers can briefly hold the destination.
                time.sleep(min(0.01 * (2 ** attempt), 0.2) * (0.5 + random.random()))
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)
