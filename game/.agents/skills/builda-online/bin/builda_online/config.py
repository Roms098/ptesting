"""Read and validate the Builda Online project configuration."""

from __future__ import annotations

import hashlib
import json
import os
import re
import sys
import urllib.parse
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional

try:
    import fcntl
except ImportError:  # pragma: no cover - unavailable on Windows
    fcntl = None  # type: ignore[assignment]

TOKEN_PATTERN = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
RELEASE_ID_PATTERN = re.compile(r"^[0-9]+\.[0-9]+\.[0-9]+$")
SDK_VERSION_PATTERN = re.compile(r"^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.-]+)?$")
DEFAULT_MAX_MATCH_SECONDS = 30 * 60
MAX_MAX_MATCH_SECONDS = 24 * 60 * 60
ROOM_STATE_PATH_PATTERN = re.compile(r"^[A-Za-z_][A-Za-z0-9_.-]{0,127}$")
TEST_SLOT_PATTERN = re.compile(r"^[1-9][0-9]?$")
TEST_ONLINE_API_BASE_PATTERN = re.compile(
    r"^https://builda-test-online(?:[2-9]|[1-9][0-9])?\.poni\.fun$"
)
TEST_ONLINE_GATEWAY_PATTERN = re.compile(
    r"^wss://builda-test-online(?:[2-9]|[1-9][0-9])?\.poni\.fun(?:/.*)?$"
)
TEST_BUILDA_API_BASE_PATTERN = re.compile(
    r"^https://builda-test-godot(?:[2-9]|[1-9][0-9])?-api\.poni\.fun$"
)
PUBLISH_ENV_SLOT_LINE_PATTERN = re.compile(r"^(?:export\s+)?BUILDA_TEST_SLOT=(.*)$")
PUBLISH_ENV_AGENT_BASE_LINE_PATTERN = re.compile(r"^(?:export\s+)?BUILDA_AGENT_BASE=(.*)$")
OFFICIAL_DELIVERY_MIRRORS: dict[str, frozenset[str]] = {
    "https://ai.builda.game": frozenset({"https://ai.builda.cn"}),
}
_KNOWN_OFFICIAL_MIRROR_ORIGINS: frozenset[str] = frozenset().union(*OFFICIAL_DELIVERY_MIRRORS.values())
class ConfigError(ValueError):
    """Signals that the user project configuration violates the public deployment contract."""


@dataclass(frozen=True)
class Installation:
    """Hold the service URLs and deployment capabilities locked at install time for this project."""

    environment: str
    online_api_base_url: str
    builda_agent_api_base_url: str
    deployment_languages: tuple[str, ...]
    client_sdk: str
    client_sdk_version: str
    client_protocol_version: int
    room_language: str
    server_sdk_version: str
    room_contract_version: str
    python_interpreter: Optional[str] = None
    release_id: Optional[str] = None
    public_base_url: Optional[str] = None
    manifest_url: Optional[str] = None
    gateway_url: Optional[str] = None
    test_slot: Optional[int] = None
    has_recorded_components: bool = False


@dataclass(frozen=True)
class ActivityConfig:
    """Hold the parameters for one Room build and Match Activity update."""

    match_key: str
    room_route: str
    room_type: str
    version: str
    team_count: int
    team_size: int
    tick_rate: int
    bot_policy: "BotPolicyConfig"
    lobby_policy: "LobbyPolicyConfig"
    match_policy: "MatchPolicyConfig"
    room_parameters: dict[str, str]
    manifest_path: Optional[str]
    package: Optional[str]
    faction_layout: Optional[dict[str, Any]] = None

    def activation_body(self) -> dict[str, Any]:
        """Build the Control Plane public Match Activity request body."""

        body = {
            "room_route": self.room_route,
            "room_type": self.room_type,
            "team_count": self.team_count,
            "team_size": self.team_size,
            "tick_rate": self.tick_rate,
            "bot_policy": self.bot_policy.activation_body(),
            "lobby_policy": self.lobby_policy.activation_body(),
            "match": self.match_policy.activation_body(
                self.version,
                self.match_key,
                self.room_route,
            ),
            "room_parameters": self.room_parameters,
        }
        if self.faction_layout is not None:
            body.pop("team_count")
            body.pop("team_size")
            body["match"]["faction_layout"] = self.faction_layout
        return body



@dataclass(frozen=True)
class BotPolicyConfig:
    """Hold the Activity's bot backfill bounds."""

    enabled: bool
    default_fill_after_seconds: Optional[int]
    minimum_fill_after_seconds: int
    maximum_fill_after_seconds: int
    minimum_human_players: int
    maximum_bot_ratio: float

    def activation_body(self) -> dict[str, Any]:
        """Build the bot backfill policy used by the server."""

        return {
            "enabled": self.enabled,
            "default_fill_after_seconds": self.default_fill_after_seconds,
            "minimum_fill_after_seconds": self.minimum_fill_after_seconds,
            "maximum_fill_after_seconds": self.maximum_fill_after_seconds,
            "minimum_human_players": self.minimum_human_players,
            "maximum_bot_ratio": self.maximum_bot_ratio,
        }


@dataclass(frozen=True)
class LobbyPolicyConfig:
    """Hold the Activity's Lobby start bounds."""

    enabled: bool
    minimum_players: int
    maximum_players: int
    require_ready: bool
    allow_public: bool

    def activation_body(self) -> dict[str, Any]:
        """Build the Lobby policy used by the server."""

        return {
            "enabled": self.enabled,
            "minimum_players": self.minimum_players,
            "maximum_players": self.maximum_players,
            "require_ready": self.require_ready,
            "allow_public": self.allow_public,
        }


@dataclass(frozen=True)
class MatchPolicyConfig:
    """Hold the three Match capabilities and the Room join/resume policy."""

    mode: str
    max_score_diff: Optional[int]
    rank_expansion_stages: tuple[tuple[int, int], ...]
    max_match_seconds: int
    confirm_timeout_seconds: Optional[int]
    allowed_party_keys: tuple[str, ...]
    public_matchmaking: bool
    create_public_room: bool
    private_rooms_enabled: bool
    recovery: str
    heartbeat_millis: int
    suspect_millis: int
    disconnect_millis: int
    grace_millis: int

    def activation_body(
        self,
        version: str,
        match_key: str,
        room_route: str,
    ) -> dict[str, Any]:
        """Build the Match policy decided solely by deployment config, which Join requests cannot override."""

        return {
            "mode": self.mode,
            "game_version": version,
            "engine_version": "match-v1",
            "sub_id": match_key,
            "prepare_sub_id": room_route,
            "match_mode": self.mode,
            "client_version": version,
            "max_score_diff": self.max_score_diff,
            "rank_expansion_stages": [
                {"wait_seconds": wait_seconds, "max_score_diff": max_score_diff}
                for wait_seconds, max_score_diff in self.rank_expansion_stages
            ],
            "max_match_seconds": self.max_match_seconds,
            "confirm_timeout_seconds": self.confirm_timeout_seconds,
            "allowed_party_keys": list(self.allowed_party_keys),
            "room_policy": {
                "public_matchmaking": self.public_matchmaking,
                "create_public_room": self.create_public_room,
                "private_rooms_enabled": self.private_rooms_enabled,
                "recovery": self.recovery,
            },
            "reconnect_policy": {
                "heartbeat_millis": self.heartbeat_millis,
                "suspect_millis": self.suspect_millis,
                "disconnect_millis": self.disconnect_millis,
                "grace_millis": self.grace_millis,
            },
        }


@dataclass(frozen=True)
class PartyProfileConfig:
    """Hold the deploy-time authoritative partyKey and max member count."""

    party_key: str
    maximum_members: int

    def activation_body(self) -> dict[str, Any]:
        """Build the Control Plane Party Profile request body."""

        return {"maximum_members": self.maximum_members}


@dataclass(frozen=True)
class OnlineConfig:
    """Hold the game-level Builda Online v3 config and all match entries."""

    online_compatibility_revision: int
    activities: tuple[ActivityConfig, ...]
    party_profiles: tuple[PartyProfileConfig, ...]
    room_transfer: "RoomTransferConfig"

    @property
    def build_activity(self) -> ActivityConfig:
        """Return the first Activity, which shares the same source build parameters."""

        return self.activities[0]


@dataclass(frozen=True)
class RoomTransferConfig:
    """Hold the Room checkpoint and failure recovery bounds explicitly confirmed by the user."""

    snapshot_schema_version: int
    authoritative_state: tuple[str, ...]
    failure_recovery: str
    pause_budget_millis: int


def read_json(path: Path) -> dict[str, Any]:
    """Read a UTF-8 (with optional BOM) JSON object with stable errors."""

    try:
        value = json.loads(path.read_text(encoding="utf-8-sig"))
    except FileNotFoundError as error:
        raise ConfigError(f"Missing configuration file: {path}") from error
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
        raise ConfigError(f"Unable to read JSON configuration: {path}: {error}") from error
    if not isinstance(value, dict):
        raise ConfigError(f"JSON root must be an object: {path}")
    return value


def load_installation(project_root: Path) -> Installation:
    """Read the credential-free install record produced by setup."""

    install_path = project_root / ".builda-online" / "installation.json"
    if not install_path.exists():
        raise ConfigError(
            f"Missing configuration file: {install_path} "
            "(implementation tasks follow Builda Online setup; read-only tasks report the missing installation without installing)"
        )
    value = read_json(install_path)
    environment = _required_string(value, "environment")
    if environment != "online":
        raise ConfigError("installation.json environment must be online; reinstall the Skill")
    deployment = value.get("deployment")
    if not isinstance(deployment, dict):
        raise ConfigError("installation.json is missing the deployment object")
    if deployment.get("client") != "builda-online":
        raise ConfigError("installation.json deployment.client must be builda-online")
    languages = deployment.get("source_languages")
    if not isinstance(languages, list) or not languages:
        raise ConfigError("installation.json is missing deployment.source_languages")
    normalized_languages = tuple(str(language).strip() for language in languages)
    if any(language not in {"typescript", "rust"} for language in normalized_languages):
        raise ConfigError("installation.json contains an unsupported deployment language")
    if len(set(normalized_languages)) != len(normalized_languages):
        raise ConfigError("installation.json deployment.source_languages must not contain duplicates")
    client_sdk = _required_string(value, "clientSdk")
    if client_sdk not in {"godot", "h5", "cocos", "unity"}:
        raise ConfigError("installation.json clientSdk must be godot, h5, cocos, or unity")
    client_sdk_version = _required_string(value, "clientSdkVersion")
    if not SDK_VERSION_PATTERN.fullmatch(client_sdk_version):
        raise ConfigError("installation.json clientSdkVersion must be a semantic version")
    client_protocol_version = _positive_integer(value, "clientProtocolVersion")
    if client_protocol_version != 1:
        raise ConfigError("installation.json clientProtocolVersion does not match the current client protocol")
    room_language = _required_string(value, "roomLanguage")
    if room_language not in normalized_languages:
        raise ConfigError("installation.json roomLanguage is not listed in deployment.source_languages")
    server_sdk_version = _required_string(value, "serverSdkVersion")
    if not SDK_VERSION_PATTERN.fullmatch(server_sdk_version):
        raise ConfigError("installation.json serverSdkVersion must be a semantic version")
    room_contract_version = _required_string(value, "roomContractVersion")
    if not SDK_VERSION_PATTERN.fullmatch(room_contract_version):
        raise ConfigError("installation.json roomContractVersion must be a semantic version")
    online_api_base_url = _required_url(value, "apiBaseUrl")
    builda_agent_api_base_url = _required_url(value, "buildaAgentApiBaseUrl")
    gateway_url = _optional_gateway_url(value, "gatewayUrl")
    is_test = is_test_installation(
        online_api_base_url,
        builda_agent_api_base_url,
        gateway_url,
    )
    test_slot = resolve_test_slot(project_root, is_test=is_test)
    if test_slot is not None:
        online_api_base_url, gateway_url, builda_agent_api_base_url = test_slot_endpoints(test_slot)
    return Installation(
        environment=environment,
        online_api_base_url=online_api_base_url,
        builda_agent_api_base_url=builda_agent_api_base_url,
        deployment_languages=normalized_languages,
        client_sdk=client_sdk,
        client_sdk_version=client_sdk_version,
        client_protocol_version=client_protocol_version,
        room_language=room_language,
        server_sdk_version=server_sdk_version,
        room_contract_version=room_contract_version,
        python_interpreter=_optional_string(value, "pythonInterpreter"),
        release_id=_optional_release_id(value),
        public_base_url=_optional_string(value, "publicBaseUrl"),
        manifest_url=_optional_string(value, "immutableManifestUrl") or _optional_string(value, "manifestUrl"),
        gateway_url=gateway_url,
        test_slot=test_slot,
        has_recorded_components=isinstance(value.get("components"), dict) and bool(value.get("components")),
    )


def is_test_installation(
    online_api_base_url: str,
    builda_agent_api_base_url: str,
    gateway_url: Optional[str] = None,
) -> bool:
    """Return True only when every installed service endpoint matches the test slot allowlist."""

    if not TEST_ONLINE_API_BASE_PATTERN.fullmatch(online_api_base_url.rstrip("/")):
        return False
    if not TEST_BUILDA_API_BASE_PATTERN.fullmatch(builda_agent_api_base_url.rstrip("/")):
        return False
    if gateway_url is not None and not TEST_ONLINE_GATEWAY_PATTERN.fullmatch(gateway_url):
        return False
    return True


def _parse_publish_env_value(raw: str) -> str:
    """Parse one shell-style env assignment value without executing shell syntax."""

    stripped = raw.strip()
    if not stripped:
        return ""
    if stripped[0] in {"'", '"'}:
        quote = stripped[0]
        closing = stripped.find(quote, 1)
        if closing != -1:
            trailing = stripped[closing + 1 :].strip()
            if not trailing or trailing.startswith("#"):
                return stripped[1:closing]
    return re.split(r"\s+#", stripped, maxsplit=1)[0].strip()


def read_publish_env_slot(project_root: Path) -> Optional[str]:
    """Read BUILDA_TEST_SLOT from .builda-agent/publish.env if present; last assignment wins."""

    env_path = project_root / ".builda-agent" / "publish.env"
    if not env_path.is_file():
        return None
    try:
        content = env_path.read_text(encoding="utf-8-sig")
    except OSError as error:
        raise ConfigError(f"Unable to read .builda-agent/publish.env: {error}") from error
    value: Optional[str] = None
    for line in content.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        match = PUBLISH_ENV_SLOT_LINE_PATTERN.match(stripped)
        if match:
            value = _parse_publish_env_value(match.group(1))
    return value


def read_publish_env_agent_base(project_root: Path) -> Optional[str]:
    """Read BUILDA_AGENT_BASE from .builda-agent/publish.env if present; last assignment wins."""

    env_path = project_root / ".builda-agent" / "publish.env"
    if not env_path.is_file() or env_path.is_symlink():
        return None
    try:
        content = env_path.read_text(encoding="utf-8-sig")
    except OSError:
        return None
    value: Optional[str] = None
    for line in content.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        match = PUBLISH_ENV_AGENT_BASE_LINE_PATTERN.match(stripped)
        if match:
            value = _parse_publish_env_value(match.group(1))
    return value


def _canonical_https_origin(raw: Optional[str], *, allow_path: bool = False) -> Optional[str]:
    if not isinstance(raw, str):
        return None
    candidate = raw.strip()
    if not candidate:
        return None
    if not allow_path:
        candidate = candidate.rstrip("/")
    parsed = urllib.parse.urlsplit(candidate)
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or parsed.port is not None
        or parsed.username
        or parsed.password
        or parsed.query
        or parsed.fragment
    ):
        return None
    if not allow_path and parsed.path:
        return None
    return f"https://{parsed.hostname}"


def resolve_delivery_mirror_origin(project_root: Optional[Path], manifest_url: Optional[str] = None) -> Optional[str]:
    """Return an official delivery mirror origin when requested via URL, process env, or publish.env."""

    url_origin = _canonical_https_origin(manifest_url, allow_path=True)
    if url_origin in _KNOWN_OFFICIAL_MIRROR_ORIGINS:
        return url_origin
    env_origin = _canonical_https_origin(os.environ.get("BUILDA_AGENT_BASE"))
    if env_origin in _KNOWN_OFFICIAL_MIRROR_ORIGINS:
        return env_origin
    if project_root is not None:
        file_origin = _canonical_https_origin(read_publish_env_agent_base(project_root))
        if file_origin in _KNOWN_OFFICIAL_MIRROR_ORIGINS:
            return file_origin
    return None


def rewrite_official_mirror_url(url: str, mirror_origin: Optional[str]) -> str:
    """Map a canonical delivery URL to an allowlisted official mirror origin while preserving the path."""

    if not mirror_origin or not isinstance(url, str):
        return url
    mirror = mirror_origin.rstrip("/")
    for canonical, allowed in OFFICIAL_DELIVERY_MIRRORS.items():
        if mirror in allowed:
            if url == canonical:
                return mirror
            if url.startswith(canonical + "/"):
                return mirror + url[len(canonical) :]
    return url


def resolve_test_slot(project_root: Path, *, is_test: bool) -> Optional[int]:
    """Resolve effective test slot (env > publish.env > 1) and fail closed on invalid or production overrides."""

    env_value = os.environ.get("BUILDA_TEST_SLOT")
    raw_slot: Optional[str] = None
    source: Optional[str] = None
    if env_value is not None and env_value != "":
        raw_slot = env_value
        source = "BUILDA_TEST_SLOT"
    else:
        file_value = read_publish_env_slot(project_root)
        if file_value is not None and file_value != "":
            raw_slot = file_value
            source = ".builda-agent/publish.env"

    if not is_test:
        if raw_slot is not None:
            raise ConfigError(
                f"BUILDA_TEST_SLOT from {source} is rejected for non-test installations"
            )
        return None

    if raw_slot is None:
        return 1
    normalized = raw_slot.strip()
    if not TEST_SLOT_PATTERN.fullmatch(normalized):
        raise ConfigError(
            f"Invalid BUILDA_TEST_SLOT from {source}: expected an integer from 1 to 99"
        )
    return int(normalized)


def test_slot_endpoints(slot: int) -> tuple[str, str, str]:
    """Return (apiBaseUrl, gatewayUrl, buildaAgentApiBaseUrl) for test slot 1..99."""

    if isinstance(slot, bool) or not isinstance(slot, int) or not 1 <= slot <= 99:
        raise ConfigError("Invalid test slot: expected an integer from 1 to 99")
    suffix = "" if slot == 1 else str(slot)
    return (
        f"https://builda-test-online{suffix}.poni.fun",
        f"wss://builda-test-online{suffix}.poni.fun/ws",
        f"https://builda-test-godot{suffix}-api.poni.fun",
    )


_UNIX_AUTH_KEY_ALLOWED_BYTES = frozenset(b"abcdefghijklmnopqrstuvwxyz0123456789._-")


def _canonical_project_root_str(project_root: Path) -> str:
    """Resolve project_root; on macOS also canonicalize to on-disk spelling (NFC/case) matching `pwd -P`."""

    resolved = project_root.resolve()
    if sys.platform == "darwin" and fcntl is not None and hasattr(fcntl, "F_GETPATH"):
        try:
            fd = os.open(resolved, os.O_RDONLY)
            try:
                raw = fcntl.fcntl(fd, fcntl.F_GETPATH, b"\x00" * 1024)
                canonical = os.fsdecode(raw.split(b"\x00", 1)[0])
                if canonical:
                    return canonical
            finally:
                os.close(fd)
        except OSError:
            pass
    return str(resolved)


def _auth_project_key(project_root: Path) -> str:
    """Compute the per-checkout auth directory key matching Builda CLI."""

    resolved_str = _canonical_project_root_str(project_root)
    if os.name == "nt":
        # Match builda.ps1 Get-AuthProjectKey: ToLowerInvariant(), character regex, UTF-8 SHA-256.
        lowered = resolved_str.lower()
        base_name = os.path.basename(lowered.rstrip("/\\"))
        sanitized = re.sub(r"[^a-z0-9._-]", "_", base_name)[:40] or "project"
        digest = hashlib.sha256(lowered.encode("utf-8")).hexdigest()[:12]
        return f"{sanitized}-{digest}"
    # Match Unix builda auth_project_key: LC_ALL=C tr 'A-Z' 'a-z' and byte-level tr -c 'a-z0-9._-' '_'.
    raw_bytes = os.fsencode(resolved_str)
    lowered_bytes = bytes(byte + 32 if 65 <= byte <= 90 else byte for byte in raw_bytes)
    stripped_bytes = lowered_bytes.rstrip(b"/")
    base_bytes = stripped_bytes.rsplit(b"/", 1)[-1] if stripped_bytes else b"/"
    sanitized = (
        bytes(byte if byte in _UNIX_AUTH_KEY_ALLOWED_BYTES else 95 for byte in base_bytes)[:40].decode("ascii")
        or "project"
    )
    digest = hashlib.sha256(lowered_bytes).hexdigest()[:12]
    return f"{sanitized}-{digest}"


def _auth_scope(project_root: Path) -> str:
    """Builda CLI credential scope: BUILDA_AUTH_SCOPE, else the first line of .builda-agent/auth-scope."""

    scope = os.environ.get("BUILDA_AUTH_SCOPE", "")
    if not scope:
        # Match Builda CLI per platform: Windows builda.ps1 ReadAllLines strips UTF-8 BOM,
        # while Unix builda (`head -n 1 | tr -d '\\r[:space:]'`) keeps BOM bytes intact.
        encoding = "utf-8-sig" if os.name == "nt" else "utf-8"
        try:
            lines = (project_root / ".builda-agent" / "auth-scope").read_text(encoding=encoding).splitlines()
        except (OSError, UnicodeError):
            lines = []
        scope = "".join(lines[0].split()) if lines else ""
    return "project" if scope == "project" else "global"


def resolve_auth_directories(
    project_root: Optional[Path] = None,
    *,
    test_slot: Optional[int] = None,
) -> tuple[Path, ...]:
    """Resolve auth credential directories matching Builda CLI (ADR 0061):
    - Explicit BUILDA_AUTH_DIR (not auto-inherited) is used verbatim without appending /slot-<N>.
    - Auto-inherited BUILDA_AUTH_DIR == BUILDA_AUTH_DIR_AUTO is ignored and recomputed per slot under $HOME/.builda-agent/test/<project_key>[/slot-<N>].
    """

    explicit_dir = os.environ.get("BUILDA_AUTH_DIR")
    auto_dir = os.environ.get("BUILDA_AUTH_DIR_AUTO")
    home_auth = Path.home() / ".builda-agent"
    # Production (test_slot is None) keeps exact legacy behavior, preserving ADR 0061 project-scoped inheritance.
    if test_slot is None:
        if explicit_dir:
            return (Path(explicit_dir),)
        # Standalone run after `builda auth --project`: the child builda's export never reaches us,
        # so read the same scope switch it uses (env first, then .builda-agent/auth-scope).
        if project_root is not None and _auth_scope(project_root) == "project":
            return (home_auth / "projects" / _auth_project_key(project_root),)
        return (home_auth,)
    if explicit_dir and explicit_dir != auto_dir:
        return (Path(explicit_dir),)

    project_key = _auth_project_key(project_root) if project_root is not None else None
    if test_slot == 1:
        if project_key is not None:
            return (home_auth / "test" / project_key, home_auth)
        return (home_auth,)

    slot_name = f"slot-{test_slot}"
    if project_key is not None:
        return (
            home_auth / "test" / project_key / slot_name,
            home_auth / slot_name,
            home_auth / "test" / slot_name / project_key,
        )
    return (home_auth / slot_name,)


def _has_token_file(directory: Path) -> bool:
    """Probe token presence without failing on restricted or unreadable credential directories."""

    try:
        return (directory / "token").is_file()
    except OSError:
        return False


def describe_auth_store(
    project_root: Optional[Path] = None,
    *,
    test_slot: Optional[int] = None,
) -> tuple[str, str, Path]:
    """Return (auth_store, auth_scope, active_dir) matching resolve_auth_directories without reading token contents."""

    candidates = resolve_auth_directories(project_root, test_slot=test_slot)
    if len(candidates) == 1:
        active_dir = candidates[0]
    else:
        active_dir = next(
            (directory for directory in candidates if _has_token_file(directory)),
            candidates[0],
        )
    explicit_dir = os.environ.get("BUILDA_AUTH_DIR")
    auto_dir = os.environ.get("BUILDA_AUTH_DIR_AUTO")
    home_auth = Path.home() / ".builda-agent"
    if test_slot is None:
        if explicit_dir:
            if auto_dir and explicit_dir == auto_dir:
                return ("project", "project", active_dir)
            return ("custom", "global", active_dir)
        if project_root is not None and _auth_scope(project_root) == "project":
            return ("project", "project", active_dir)
        return ("user", "global", active_dir)
    if explicit_dir and explicit_dir != auto_dir:
        return ("custom", "global", active_dir)
    if active_dir == home_auth:
        return ("user", "global", active_dir)
    return ("project", "project", active_dir)


def _optional_release_id(value: dict[str, Any]) -> Optional[str]:
    """Read the delivery snapshot version recorded by builda-online install; old manual installs lack this field."""

    release_id = _optional_string(value, "releaseId")
    if release_id is not None and not RELEASE_ID_PATTERN.fullmatch(release_id):
        raise ConfigError("installation.json releaseId must be a release version")
    return release_id


ONLINE_RELEASE_VERSION_FILE = Path(".builda-online") / "release-version"
SDK_PIN_FILE = Path(".builda-agent") / "sdk-version"


def read_online_release_version(project_root: Path) -> Optional[str]:
    """Read the project's independent Online release version pin (.builda-online/release-version) when present."""

    pin_path = project_root / ONLINE_RELEASE_VERSION_FILE
    if not pin_path.exists():
        return None
    if pin_path.is_symlink() or not pin_path.is_file():
        return None
    pin = pin_path.read_text(encoding="utf-8-sig").strip()
    return pin if RELEASE_ID_PATTERN.fullmatch(pin) else None


def read_sdk_pin(project_root: Path) -> Optional[str]:
    """Read the current Online SDK version pin, preferring .builda-online/release-version over .builda-agent/sdk-version."""

    online_pin_path = project_root / ONLINE_RELEASE_VERSION_FILE
    if online_pin_path.exists():
        return read_online_release_version(project_root)
    pin_path = project_root / SDK_PIN_FILE
    if not pin_path.is_file():
        return None
    pin = pin_path.read_text(encoding="utf-8-sig").strip()
    return pin if RELEASE_ID_PATTERN.fullmatch(pin) else None


def describe_online_version_lock(project_root: Path) -> tuple[str, str]:
    """Return the active Online version lock path and user-authorized upgrade command."""

    if (project_root / ONLINE_RELEASE_VERSION_FILE).exists():
        return (ONLINE_RELEASE_VERSION_FILE.as_posix(), "./.builda-agent/builda online upgrade")
    if (project_root / SDK_PIN_FILE).is_file():
        return (SDK_PIN_FILE.as_posix(), "./.builda-agent/builda sdk upgrade")
    return ("unpinned", "./.builda-agent/builda online upgrade")


def assert_release_matches_sdk_pin(project_root: Path, installation: Installation) -> Optional[str]:
    """The Online delivery snapshot must equal the project's effective Online version pin; return the current pin.

    Independent Online installations pin their version in `.builda-online/release-version`; legacy projects
    fall back to `.builda-agent/sdk-version`. Records written by `builda-online install` carry `releaseId`;
    never deploy with a drifted version. Old manual installs lack `releaseId` and only return the pin.
    """

    has_online_pin = (project_root / ONLINE_RELEASE_VERSION_FILE).exists()
    pin = read_sdk_pin(project_root)
    release_id = getattr(installation, "release_id", None)
    if release_id is None:
        return pin
    if pin is None:
        if has_online_pin:
            raise ConfigError(
                "Builda Online release pin .builda-online/release-version is invalid; "
                "implementation tasks only: run ./.builda-online/bin/builda-online upgrade "
                "(read-only tasks report this without repairing)"
            )
        raise ConfigError(
            "Builda SDK pin .builda-agent/sdk-version is missing while Builda Online is installed; "
            "run ./.builda-agent/builda sdk install first"
        )
    if pin != release_id:
        source_label = ".builda-online/release-version" if has_online_pin else "Builda SDK"
        raise ConfigError(
            "ONLINE_RELEASE_DRIFT: Builda Online was installed from release "
            f"{release_id} but the project pins {source_label} {pin}; "
            "implementation tasks only: run ./.builda-online/bin/builda-online upgrade, reread both Skills, "
            "and recheck (read-only tasks report this drift without repairing)"
        )
    return pin


def validate_client_sdk_installation(project_root: Path, installation: Installation) -> str:
    """Check the project's actual client SDK against the install record version and reject silent drift."""

    detected_versions = _installed_client_sdk_versions(project_root, installation.client_sdk)
    if not detected_versions:
        raise ConfigError(
            f"Installed {installation.client_sdk} client SDK was not found; run Builda Online setup again"
        )
    versions = set(detected_versions.values())
    if len(versions) != 1:
        raise ConfigError(
            f"Multiple {installation.client_sdk} SDK versions are installed: {', '.join(sorted(versions))}"
        )
    detected = next(iter(versions))
    if detected != installation.client_sdk_version:
        raise ConfigError(
            "Client SDK version drift from installation.json: "
            f"recorded {installation.client_sdk_version}, detected {detected}; reinstall Builda Online"
        )
    return detected


def _installed_client_sdk_versions(project_root: Path, client_sdk: str) -> dict[Path, str]:
    """Read the client SDK version from each engine's managed install location."""

    project_root = project_root.resolve()
    candidates: list[tuple[Path, str, str]] = []
    if client_sdk == "godot":
        plugin = project_root / "addons" / "cysj_online" / "plugin.cfg"
        if plugin.is_file():
            match = re.search(r'^version="([^"]+)"', plugin.read_text(encoding="utf-8-sig"), re.MULTILINE)
            if not match:
                raise ConfigError("Godot Builda Online plugin.cfg is missing version")
            return {plugin: _validated_sdk_version(match.group(1), plugin)}
        return {}

    if client_sdk in {"h5", "cocos"}:
        package_name = "@cysj/online-h5" if client_sdk == "h5" else "@cysj/online-cocos"
        package_directory = "h5" if client_sdk == "h5" else "cocos"
        package_label = "H5" if client_sdk == "h5" else "Cocos"
        candidates.extend(
            [
                (
                    project_root / ".builda-online" / "client-sdk" / package_directory / "package.json",
                    package_name,
                    package_label,
                ),
                (
                    project_root / "vendor" / "builda-online" / "client-sdk" / package_directory / "package.json",
                    package_name,
                    package_label,
                ),
                (
                    project_root / "node_modules" / "@cysj" / f"online-{package_directory}" / "package.json",
                    package_name,
                    package_label,
                ),
            ]
        )
        dependency = _local_dependency_package(
            project_root,
            project_root / "package.json",
            package_name,
        )
        if dependency is not None:
            candidates.append((dependency, package_name, package_label))
    elif client_sdk == "unity":
        candidates.extend(
            [
                (
                    project_root / ".builda-online" / "client-sdk" / "unity" / "package.json",
                    "com.cysj.online",
                    "Unity",
                ),
                (
                    project_root / "vendor" / "builda-online" / "client-sdk" / "unity" / "package.json",
                    "com.cysj.online",
                    "Unity",
                ),
                (
                    project_root / "Packages" / "com.cysj.online" / "package.json",
                    "com.cysj.online",
                    "Unity",
                ),
            ]
        )
        dependency = _local_dependency_package(
            project_root,
            project_root / "Packages" / "manifest.json",
            "com.cysj.online",
        )
        if dependency is not None:
            candidates.append((dependency, "com.cysj.online", "Unity"))

    versions: dict[Path, str] = {}
    for package_path, expected_name, label in candidates:
        if not package_path.is_file() or package_path in versions:
            continue
        package = read_json(package_path)
        if package.get("name") != expected_name:
            raise ConfigError(f"Invalid {label} SDK package name: {package_path}")
        versions[package_path] = _validated_sdk_version(
            _required_string(package, "version"),
            package_path,
        )
    return versions


def _local_dependency_package(
    project_root: Path,
    manifest_path: Path,
    package_name: str,
) -> Optional[Path]:
    """Resolve local file/link SDK packages in the project manifest that point inside the project."""

    if not manifest_path.is_file():
        return None
    manifest = read_json(manifest_path)
    dependency_value: Any = None
    for section_name in ("dependencies", "devDependencies", "optionalDependencies"):
        section = manifest.get(section_name)
        if isinstance(section, dict) and package_name in section:
            dependency_value = section[package_name]
            break
    if not isinstance(dependency_value, str):
        return None
    prefix = next(
        (candidate for candidate in ("file:", "link:") if dependency_value.startswith(candidate)),
        None,
    )
    if prefix is None:
        return None
    package_directory = (manifest_path.parent / dependency_value[len(prefix):]).resolve()
    try:
        package_directory.relative_to(project_root.resolve())
    except ValueError as error:
        raise ConfigError(f"Local package {package_name} must be installed inside the project directory") from error
    return package_directory / "package.json"


def _validated_sdk_version(version: str, source: Path) -> str:
    """Validate the semantic version in SDK metadata and return the normalized value."""

    normalized = version.strip()
    if not SDK_VERSION_PATTERN.fullmatch(normalized):
        raise ConfigError(f"Invalid client SDK version: {source}")
    return normalized


def load_game_id(
    project_root: Path,
    binding: Optional[Path] = None,
    *,
    test_slot: Optional[int] = None,
) -> str:
    """Read gameId from the official Builda project binding file.

    Test slots 2-5 strictly read game.slot-<N>.json without falling back to game.json; otherwise use the binding the
    Builda CLI reports (if any) or game.json.
    """

    if test_slot is not None and test_slot != 1:
        slot_path = project_root / ".builda-agent" / f"game.slot-{test_slot}.json"
        if not slot_path.is_file():
            raise ConfigError(
                f".builda-agent/game.slot-{test_slot}.json is missing for test slot {test_slot}; "
                "run Builda in this test slot to create or bind a game first"
            )
        value = read_json(slot_path)
        game_id = value.get("gameId")
        if not isinstance(game_id, str) or not game_id.strip():
            raise ConfigError(f".builda-agent/game.slot-{test_slot}.json is missing a valid gameId")
        return game_id.strip()
    path = binding if binding is not None else project_root / ".builda-agent" / "game.json"
    if not path.is_file():
        raise ConfigError(
            f"Missing configuration file: {path} "
            "(use --local for local Mock/source checks without a game binding, "
            "or run Builda auth to bind a game for online checks and deploy)"
        )
    try:
        label = str(path.relative_to(project_root))
    except ValueError:
        label = str(path)
    value = read_json(path)
    game_id = value.get("gameId")
    if not isinstance(game_id, str) or not game_id.strip():
        raise ConfigError(f"{label} is missing a valid gameId")
    return game_id.strip()


ONLINE_CONFIG_VARIANT_PATTERN = re.compile(r"^builda\.[^/\\]+\.online\.json$", re.IGNORECASE)
ONLINE_CONFIG_SCAN_IGNORED_DIRS = frozenset(
    {
        ".git",
        ".builda-online",
        ".builda-agent",
        ".agents",
        ".godot",
        ".dart_tool",
        "node_modules",
        "target",
        "dist",
        "build",
        "Build",
        "Library",
        "Obj",
        "Temp",
        "addons",
        "vendor",
        "examples",
        "Packages",
        "contracts",
    }
)
ONLINE_CONFIG_SCAN_IGNORED_PREFIXES = (
    ("server", "typescript"),
    ("server", "rust"),
    ("server", "mock"),
)
MAX_ONLINE_CONFIG_SCAN_BYTES = 2 * 1024 * 1024


def find_online_config_files(project_root: Path) -> tuple[Path, ...]:
    """Find builda.online.json and builda.*.online.json files inside project_root using relative-path pruning."""

    root = project_root.resolve()
    found: list[Path] = []
    for directory, directory_names, file_names in os.walk(root, topdown=True, followlinks=False):
        current = Path(directory)
        current_parts = current.relative_to(root).parts
        kept: list[str] = []
        for name in sorted(directory_names):
            rel_parts = current_parts + (name,)
            if name.startswith(".") or name in ONLINE_CONFIG_SCAN_IGNORED_DIRS:
                continue
            if any(rel_parts[: len(prefix)] == prefix for prefix in ONLINE_CONFIG_SCAN_IGNORED_PREFIXES):
                continue
            if (current / name).is_symlink():
                continue
            kept.append(name)
        directory_names[:] = kept

        for file_name in sorted(file_names):
            lower = file_name.lower()
            if lower != "builda.online.json" and not ONLINE_CONFIG_VARIANT_PATTERN.fullmatch(file_name):
                continue
            candidate = current / file_name
            if candidate.is_symlink():
                continue
            try:
                if candidate.stat().st_size > MAX_ONLINE_CONFIG_SCAN_BYTES:
                    continue
            except OSError:
                continue
            found.append(candidate.resolve())
    return tuple(sorted(set(found), key=lambda item: item.as_posix()))


def validate_unique_online_config_revision(
    project_root: Path,
    target_config_path: Path,
    target_revision: int,
    *,
    allow_duplicate: bool = False,
) -> tuple[Path, ...]:
    """Block deploying when sibling builda.*.online.json configs share the same onlineCompatibilityRevision."""

    root = project_root.resolve()
    target_resolved = target_config_path.resolve()
    conflicts: list[Path] = []
    for candidate in find_online_config_files(root):
        if candidate == target_resolved:
            continue
        try:
            value = json.loads(candidate.read_text(encoding="utf-8-sig"))
        except (OSError, UnicodeDecodeError, json.JSONDecodeError):
            continue
        if not isinstance(value, dict):
            continue
        if value.get("schemaVersion") not in (3, 4):
            continue
        revision = value.get("onlineCompatibilityRevision")
        if isinstance(revision, bool) or not isinstance(revision, int) or revision <= 0:
            continue
        if revision == target_revision:
            conflicts.append(candidate)

    if conflicts and not allow_duplicate:
        try:
            target_label = target_resolved.relative_to(root).as_posix()
        except ValueError:
            target_label = target_resolved.as_posix()
        conflict_labels = []
        for item in conflicts:
            try:
                conflict_labels.append(item.relative_to(root).as_posix())
            except ValueError:
                conflict_labels.append(item.as_posix())
        raise ConfigError(
            "DUPLICATE_ONLINE_COMPATIBILITY_REVISION: "
            f"{target_label} shares onlineCompatibilityRevision={target_revision} with sibling config(s): "
            f"{', '.join(conflict_labels)}. Deploying multiple builda.*.online.json files on the same revision "
            "overwrites the single active Server Release head for that revision. Consolidate all matchKeys into "
            "one authoritative builda.online.json, remove or move unused sibling configs, or bump "
            "onlineCompatibilityRevision only for an intentional incompatible protocol branch "
            "(pass --allow-duplicate-config-revision only when explicitly intended)."
        )
    return tuple(conflicts)


def load_online_config(path: Path, language: str) -> OnlineConfig:
    """Read the Builda Online v3 config including the Room transfer declaration."""

    value = read_json(path)
    if value.get("schemaVersion") not in (3, 4):
        raise ConfigError("builda.online.json schemaVersion must be 3 or 4")
    online_compatibility_revision = _positive_integer(value, "onlineCompatibilityRevision")
    room_transfer = _room_transfer(value.get("roomTransfer"))
    manifest_path = _optional_string(value, "manifestPath")
    package = _optional_string(value, "package")
    if language == "typescript" and (manifest_path or package):
        raise ConfigError("TypeScript configuration cannot contain Rust manifestPath or package")
    if language == "rust" and (not manifest_path or not package):
        raise ConfigError(
            "Rust configuration must contain manifestPath and package; "
            "see deployment.md, section \"Rust Room project layout\""
        )
    if package and not TOKEN_PATTERN.fullmatch(package):
        raise ConfigError("package must contain 1-64 letters, digits, dots, underscores, or hyphens")

    room_route = _token(value, "roomRoute")
    room_type = _token(value, "roomType")
    version = _token(value, "version")
    tick_rate = _positive_integer(value, "tickRate")
    if tick_rate > 240:
        raise ConfigError("tickRate must not exceed 240")
    common_parameters = _room_parameters(value.get("roomParameters"), "roomParameters")

    raw_party_keys = value.get("partyKeys", {})
    if not isinstance(raw_party_keys, dict) or len(raw_party_keys) > 32:
        raise ConfigError("partyKeys must be an object with at most 32 entries")
    party_profiles: list[PartyProfileConfig] = []
    for party_key in sorted(raw_party_keys):
        if not TOKEN_PATTERN.fullmatch(party_key):
            raise ConfigError(f"Invalid partyKey: {party_key}")
        profile = raw_party_keys[party_key]
        if not isinstance(profile, dict):
            raise ConfigError(f"partyKeys.{party_key} must be an object")
        maximum_members = _positive_integer(profile, "maxMembers")
        if maximum_members > 10:
            raise ConfigError(f"partyKeys.{party_key}.maxMembers must not exceed 10")
        party_profiles.append(PartyProfileConfig(party_key, maximum_members))

    raw_match_keys = value.get("matchKeys")
    if not isinstance(raw_match_keys, dict) or not raw_match_keys or len(raw_match_keys) > 64:
        raise ConfigError("matchKeys must be an object with 1 to 64 entries")
    known_party_keys = {profile.party_key for profile in party_profiles}
    activities: list[ActivityConfig] = []
    for match_key in sorted(raw_match_keys):
        if not TOKEN_PATTERN.fullmatch(match_key):
            raise ConfigError(f"Invalid matchKey: {match_key}")
        entry = raw_match_keys[match_key]
        if not isinstance(entry, dict):
            raise ConfigError(f"matchKeys.{match_key} must be an object")
        faction_layout = _faction_layout(entry, value["schemaVersion"])
        team_count = 0 if faction_layout is not None else _positive_integer(entry, "teamCount")
        team_size = 0 if faction_layout is not None else _positive_integer(entry, "teamSize")
        capacity = sum(faction["size"] for faction in faction_layout["factions"]) if faction_layout is not None else team_count * team_size
        if capacity > 50:
            raise ConfigError(f"matchKeys.{match_key} Room capacity must not exceed 50 players")
        raw_allowed = entry.get("partyKeys", [])
        if not isinstance(raw_allowed, list) or any(not isinstance(item, str) for item in raw_allowed):
            raise ConfigError(f"matchKeys.{match_key}.partyKeys must be an array of strings")
        allowed_party_keys = tuple(sorted(set(raw_allowed)))
        if len(allowed_party_keys) != len(raw_allowed):
            raise ConfigError(f"matchKeys.{match_key}.partyKeys must not contain duplicates")
        unknown = set(allowed_party_keys) - known_party_keys
        if unknown:
            raise ConfigError(f"matchKeys.{match_key} references undeclared partyKey: {sorted(unknown)[0]}")
        if faction_layout is not None and allowed_party_keys and "partyFactionPolicy" not in entry:
            raise ConfigError(
                f"matchKeys.{match_key}.partyFactionPolicy must explicitly be same_faction or mixed when partyKeys is non-empty"
            )
        parameters = dict(common_parameters)
        parameters.update(
            _room_parameters(entry.get("roomParameters"), f"matchKeys.{match_key}.roomParameters")
        )
        match_policy = _match_policy(entry, allowed_party_keys)
        lobby_policy = _lobby_policy(entry.get("lobbyPolicy"), capacity)
        if faction_layout is not None and (
            match_policy.mode not in ("pool", "rank_pool") or not match_policy.public_matchmaking
            or match_policy.private_rooms_enabled or lobby_policy.enabled
        ):
            raise ConfigError("Faction matching requires public pool or rank_pool without private Rooms or Lobby entry")
        activities.append(
            ActivityConfig(
                faction_layout=faction_layout,
                match_key=match_key,
                room_route=room_route,
                room_type=room_type,
                version=version,
                team_count=team_count,
                team_size=team_size,
                tick_rate=tick_rate,
                bot_policy=_bot_policy(entry.get("botPolicy"), capacity),
                lobby_policy=lobby_policy,
                match_policy=match_policy,
                room_parameters=parameters,
                manifest_path=manifest_path,
                package=package,
            )
        )
    return OnlineConfig(
        online_compatibility_revision,
        tuple(activities),
        tuple(party_profiles),
        room_transfer,
    )


def _faction_layout(entry: dict[str, Any], schema: int) -> Optional[dict[str, Any]]:
    """Validate explicit faction capacities without guessing a player's faction."""
    if "factions" not in entry:
        if "partyFactionPolicy" in entry:
            raise ConfigError("partyFactionPolicy requires factions")
        return None
    if schema != 4:
        raise ConfigError("Faction matching requires schemaVersion 4")
    if "teamCount" in entry or "teamSize" in entry:
        raise ConfigError("factions and teamCount/teamSize are mutually exclusive")
    factions = entry["factions"]
    if not isinstance(factions, list) or not 1 <= len(factions) <= 50:
        raise ConfigError("factions must contain 1 to 50 entries")
    ids: set[str] = set()
    normalized: list[dict[str, Any]] = []
    for faction in factions:
        if not isinstance(faction, dict) or set(faction) != {"id", "size"}:
            raise ConfigError("Each faction must contain only id and size")
        identity = faction["id"]
        if not isinstance(identity, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", identity) or identity in ids:
            raise ConfigError("Faction IDs must be unique and contain 1-64 letters, digits, underscores, or hyphens")
        size = _positive_integer(faction, "size")
        ids.add(identity)
        normalized.append({"id": identity, "size": size})
    # Solo-only layouts omit the policy; the platform still requires an explicit wire value.
    policy = entry.get("partyFactionPolicy", "same_faction")
    if policy not in ("same_faction", "mixed"):
        raise ConfigError("partyFactionPolicy must be same_faction or mixed")
    return {"contract": "factions_v1", "factions": normalized, "party_policy": policy}


def _room_transfer(value: Any) -> RoomTransferConfig:
    """Require the user to explicitly declare the Room's complete migratable authoritative state before publishing."""

    if not isinstance(value, dict):
        raise ConfigError("roomTransfer must be an object")
    snapshot_schema_version = _positive_integer(value, "snapshotSchemaVersion")
    if snapshot_schema_version > 65535:
        raise ConfigError("roomTransfer.snapshotSchemaVersion must not exceed 65535")
    authoritative_state = value.get("authoritativeState")
    if (
        not isinstance(authoritative_state, list)
        or not authoritative_state
        or len(authoritative_state) > 128
        or any(
            not isinstance(path, str) or not ROOM_STATE_PATH_PATTERN.fullmatch(path)
            for path in authoritative_state
        )
    ):
        raise ConfigError("roomTransfer.authoritativeState must contain 1 to 128 stable state paths")
    normalized_state = tuple(dict.fromkeys(authoritative_state))
    if len(normalized_state) != len(authoritative_state):
        raise ConfigError("roomTransfer.authoritativeState must not contain duplicates")
    failure_recovery = value.get("failureRecovery")
    if failure_recovery != "latest-checkpoint":
        raise ConfigError("roomTransfer.failureRecovery must be latest-checkpoint")
    pause_budget_millis = _positive_integer(value, "pauseBudgetMillis")
    if pause_budget_millis != 1000:
        raise ConfigError("roomTransfer.pauseBudgetMillis must currently be 1000")
    return RoomTransferConfig(
        snapshot_schema_version,
        normalized_state,
        failure_recovery,
        pause_budget_millis,
    )


def _room_parameters(value: Any, field: str) -> dict[str, str]:
    """Read a non-secret Room string parameter."""

    if value is None:
        return {}
    if not isinstance(value, dict) or any(
        not isinstance(key, str) or not isinstance(item, str)
        for key, item in value.items()
    ):
        raise ConfigError(f"{field} must be an object with string keys and values")
    return dict(value)

def detect_language(source: Path) -> str:
    """Determine the Room language from the public input shape without probing the other language's toolchain."""

    if source.is_file() and source.suffix.lower() == ".ts":
        return "typescript"
    if source.is_dir():
        has_typescript_entry = (source / "room.ts").is_file()
        has_rust_manifest = (source / "Cargo.toml").is_file()
        if has_typescript_entry and has_rust_manifest:
            raise ConfigError("Room source directory cannot be both a TypeScript and Rust entry point")
        if has_typescript_entry:
            return "typescript"
        if has_rust_manifest:
            return "rust"
    raise ConfigError("Room source must be a .ts file, a TypeScript directory containing room.ts, or a Rust Cargo workspace")


def _required_string(value: dict[str, Any], name: str) -> str:
    """Read a required non-empty string."""

    item = value.get(name)
    if not isinstance(item, str) or not item.strip():
        raise ConfigError(f"Missing or invalid field: {name}")
    return item.strip()


def _required_url(value: dict[str, Any], name: str) -> str:
    """Read an absolute HTTP(S) service URL from the install record."""

    item = _required_string(value, name).rstrip("/")
    parsed = urllib.parse.urlparse(item)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ConfigError(f"{name} must be an absolute HTTP(S) URL")
    if parsed.query or parsed.fragment:
        raise ConfigError(f"{name} cannot contain query or fragment")
    return item


def _optional_gateway_url(value: dict[str, Any], name: str) -> Optional[str]:
    """Read an optional absolute WS(S) Gateway URL from the install record."""

    item = _optional_string(value, name)
    if item is None:
        return None
    parsed = urllib.parse.urlparse(item)
    if parsed.scheme not in {"ws", "wss"} or not parsed.netloc:
        raise ConfigError(f"{name} must be an absolute WS(S) URL")
    if parsed.query or parsed.fragment:
        raise ConfigError(f"{name} cannot contain query or fragment")
    return item


def _optional_string(value: dict[str, Any], name: str) -> Optional[str]:
    """Read an optional non-empty string."""

    item = value.get(name)
    if item is None:
        return None
    if not isinstance(item, str) or not item.strip():
        raise ConfigError(f"{name} must be a non-empty string")
    return item.strip()


def _token(value: dict[str, Any], name: str) -> str:
    """Read a restricted public identifier."""

    item = _required_string(value, name)
    if not TOKEN_PATTERN.fullmatch(item):
        raise ConfigError(f"{name} must contain 1-64 letters, digits, dots, underscores, or hyphens")
    return item


def _positive_integer(value: dict[str, Any], name: str) -> int:
    """Read a strictly positive integer, rejecting booleans."""

    item = value.get(name)
    if isinstance(item, bool) or not isinstance(item, int) or item <= 0:
        raise ConfigError(f"{name} must be a positive integer")
    return item


def _bot_policy(value: Any, capacity: int) -> BotPolicyConfig:
    """Read the bot backfill policy fully frozen by the Activity."""

    if value is None:
        return BotPolicyConfig(False, None, 0, 0, 1, 0.0)
    if not isinstance(value, dict):
        raise ConfigError("botPolicy must be an object")
    enabled = _boolean(value, "enabled", False)
    if "clientCanChoose" in value:
        raise ConfigError("botPolicy.clientCanChoose has been removed; clients cannot upload or select bot policies")
    default_fill = _optional_non_negative_integer(value, "defaultFillAfterSeconds")
    minimum_fill = _non_negative_integer(value, "minimumFillAfterSeconds", 0)
    maximum_fill = _non_negative_integer(value, "maximumFillAfterSeconds", 0)
    minimum_humans = _integer_with_default(value, "minimumHumanPlayers", 1)
    maximum_ratio = value.get("maximumBotRatio", 0.0)
    if isinstance(maximum_ratio, bool) or not isinstance(maximum_ratio, (int, float)):
        raise ConfigError("botPolicy.maximumBotRatio must be a number")
    maximum_ratio = float(maximum_ratio)
    if enabled:
        if default_fill is None:
            raise ConfigError("botPolicy.defaultFillAfterSeconds is required when botPolicy.enabled is true")
        if minimum_fill > maximum_fill:
            raise ConfigError("botPolicy fill-delay range is invalid")
        if default_fill is not None and not minimum_fill <= default_fill <= maximum_fill:
            raise ConfigError("botPolicy.defaultFillAfterSeconds is outside the allowed range")
        if minimum_humans <= 0 or minimum_humans >= capacity:
            raise ConfigError("botPolicy.minimumHumanPlayers exceeds Room capacity")
        if not 1.0 / capacity <= maximum_ratio < 1.0:
            raise ConfigError("botPolicy.maximumBotRatio must allow at least one bot and be less than 1")
    elif default_fill is not None:
        raise ConfigError("botPolicy.defaultFillAfterSeconds cannot be set when botPolicy is disabled")
    return BotPolicyConfig(
        enabled,
        default_fill,
        minimum_fill,
        maximum_fill,
        minimum_humans,
        maximum_ratio,
    )


def _lobby_policy(value: Any, capacity: int) -> LobbyPolicyConfig:
    """Read the Lobby policy and ensure its player bounds do not exceed Activity capacity."""

    if value is None:
        return LobbyPolicyConfig(False, 1, capacity, True, False)
    if not isinstance(value, dict):
        raise ConfigError("lobbyPolicy must be an object")
    enabled = _boolean(value, "enabled", False)
    minimum_players = _integer_with_default(value, "minimumPlayers", 1)
    maximum_players = _integer_with_default(value, "maximumPlayers", capacity)
    require_ready = _boolean(value, "requireReady", True)
    allow_public = _boolean(value, "allowPublic", False)
    if enabled and (
        minimum_players <= 0
        or minimum_players > maximum_players
        or maximum_players > capacity
    ):
        raise ConfigError("lobbyPolicy player-count range exceeds Activity capacity")
    if not enabled and allow_public:
        raise ConfigError("Public Lobby cannot be enabled when lobbyPolicy is disabled")
    return LobbyPolicyConfig(
        enabled,
        minimum_players,
        maximum_players,
        require_ready,
        allow_public,
    )


def _match_policy(value: Any, allowed_party_keys: tuple[str, ...]) -> MatchPolicyConfig:
    """Read the matchKey's public matching, private room, confirmation, ranked, and reconnect policies."""

    if not isinstance(value, dict):
        raise ConfigError("matchKey configuration must be an object")
    mode = _required_string(value, "mode")
    if mode not in {"room", "pool", "rank_pool"}:
        raise ConfigError("mode must be room, pool, or rank_pool")
    max_score_diff = _optional_non_negative_integer(value, "maxScoreDiff")
    if mode == "rank_pool" and (max_score_diff is None or max_score_diff == 0):
        raise ConfigError("rank_pool requires a positive integer maxScoreDiff")
    if mode != "rank_pool" and max_score_diff is not None:
        raise ConfigError("Only rank_pool may configure maxScoreDiff")
    max_match_seconds = _integer_with_default(
        value, "maxMatchSeconds", DEFAULT_MAX_MATCH_SECONDS
    )
    if max_match_seconds <= 0 or max_match_seconds > MAX_MAX_MATCH_SECONDS:
        raise ConfigError("maxMatchSeconds must be between 1 and 86400")
    rank_expansion_stages = _rank_expansion_stages(
        value.get("expansionStages"), mode, max_score_diff, max_match_seconds
    )
    confirm_timeout = value.get("confirmTimeoutSeconds")
    if mode == "room":
        if confirm_timeout is not None:
            raise ConfigError("room mode has no Confirm phase and cannot configure confirmTimeoutSeconds")
        parsed_confirm_timeout = None
    else:
        parsed_confirm_timeout = 30 if confirm_timeout is None else confirm_timeout
        if (
            isinstance(parsed_confirm_timeout, bool)
            or not isinstance(parsed_confirm_timeout, int)
            or not 1 <= parsed_confirm_timeout <= 60
        ):
            raise ConfigError("pool and rank_pool confirmTimeoutSeconds must be between 1 and 60")

    public_matchmaking = _boolean(value, "publicMatchmaking", True)
    create_public_room = _boolean(value, "createPublicRoom", mode == "room")
    private_rooms_enabled = _boolean(value, "privateRoomsEnabled", False)
    if mode != "room" and create_public_room:
        raise ConfigError("Only room mode allows the matchmaking system to create public Rooms")
    if create_public_room and not public_matchmaking:
        raise ConfigError("Public Rooms cannot be created when public matchmaking is disabled")

    reconnect = value.get("reconnect", {})
    if not isinstance(reconnect, dict):
        raise ConfigError("reconnect must be an object")
    recovery = value.get("recovery", "recoverable")
    if recovery not in {"ephemeral", "recoverable"}:
        raise ConfigError("recovery is invalid")
    heartbeat = _integer_with_default(reconnect, "heartbeatMillis", 3000)
    suspect = _integer_with_default(reconnect, "suspectMillis", 8000)
    disconnect = _integer_with_default(reconnect, "disconnectMillis", 10000)
    grace = _integer_with_default(reconnect, "graceMillis", 30000)
    if heartbeat <= 0 or suspect <= heartbeat or disconnect <= suspect or grace <= 0:
        raise ConfigError("reconnect time bounds are invalid")
    return MatchPolicyConfig(
        mode,
        max_score_diff,
        rank_expansion_stages,
        max_match_seconds,
        parsed_confirm_timeout,
        allowed_party_keys,
        public_matchmaking,
        create_public_room,
        private_rooms_enabled,
        str(recovery),
        heartbeat,
        suspect,
        disconnect,
        grace,
    )

def _rank_expansion_stages(
    value: Any,
    mode: str,
    maximum_score_diff: Optional[int],
    max_match_seconds: int,
) -> tuple[tuple[int, int], ...]:
    """Read RankPool discrete window-expansion stages; default to a bounded three-stage policy."""

    if mode != "rank_pool":
        if value not in (None, []):
            raise ConfigError("Only rank_pool may configure expansionStages")
        return ()
    assert maximum_score_diff is not None
    if value is None:
        candidates = [(0, max(1, maximum_score_diff // 4))]
        if max_match_seconds > 2 and maximum_score_diff > candidates[-1][1] + 1:
            candidates.append(
                (max(1, max_match_seconds // 3), max(candidates[-1][1] + 1, maximum_score_diff // 2))
            )
        final_wait = max_match_seconds * 2 // 3
        if maximum_score_diff > candidates[-1][1] and final_wait > candidates[-1][0]:
            candidates.append((final_wait, maximum_score_diff))
        elif maximum_score_diff != candidates[-1][1]:
            candidates[-1] = (candidates[-1][0], maximum_score_diff)
        return tuple(candidates)
    if not isinstance(value, list) or not value or len(value) > 16:
        raise ConfigError("matchPolicy.expansionStages must be an array with 1 to 16 entries")
    stages: list[tuple[int, int]] = []
    for index, item in enumerate(value):
        if not isinstance(item, dict):
            raise ConfigError(f"matchPolicy.expansionStages[{index}] must be an object")
        wait_seconds = _non_negative_integer(item, "waitSeconds", -1)
        score_diff = _non_negative_integer(item, "maxScoreDiff", -1)
        if score_diff <= 0:
            raise ConfigError("Expansion-stage maxScoreDiff must be a positive integer")
        stages.append((wait_seconds, score_diff))
    if stages[0][0] != 0:
        raise ConfigError("The first expansion-stage waitSeconds must be 0")
    if any(
        left_wait >= right_wait or left_diff >= right_diff
        for (left_wait, left_diff), (right_wait, right_diff) in zip(stages, stages[1:])
    ):
        raise ConfigError("Expansion stage waitSeconds and maxScoreDiff must be strictly increasing")
    if stages[-1][1] != maximum_score_diff:
        raise ConfigError("The final expansion stage must reach matchPolicy.maxScoreDiff")
    if stages[-1][0] >= max_match_seconds:
        raise ConfigError("Expansion stages must complete before maxMatchSeconds")
    return tuple(stages)


def _boolean(value: dict[str, Any], name: str, default: bool) -> bool:
    """Read a boolean config value, rejecting string or number substitutes."""

    item = value.get(name, default)
    if not isinstance(item, bool):
        raise ConfigError(f"{name} must be a boolean")
    return item


def _integer_with_default(value: dict[str, Any], name: str, default: int) -> int:
    """Read an integer config value, rejecting booleans."""

    item = value.get(name, default)
    if isinstance(item, bool) or not isinstance(item, int):
        raise ConfigError(f"{name} must be an integer")
    return item


def _non_negative_integer(value: dict[str, Any], name: str, default: int) -> int:
    """Read a non-negative seconds config value."""

    item = _integer_with_default(value, name, default)
    if item < 0:
        raise ConfigError(f"{name} must not be negative")
    return item


def _optional_non_negative_integer(value: dict[str, Any], name: str) -> Optional[int]:
    """Read an optional non-negative seconds config value."""

    item = value.get(name)
    if item is None:
        return None
    if isinstance(item, bool) or not isinstance(item, int) or item < 0:
        raise ConfigError(f"{name} must be a non-negative integer or null")
    return item
