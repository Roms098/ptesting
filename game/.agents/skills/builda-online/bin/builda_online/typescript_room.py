"""Pre-deploy validation for TypeScript Room SDK version alignment and local type checking."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Optional

from .config import ConfigError, Installation, SDK_VERSION_PATTERN, read_json
from .install import _NoRedirect

_SEMVER_CORE_RE = re.compile(r"^([0-9]+)\.([0-9]+)\.([0-9]+)")
_TSC_VERSION_RE = re.compile(r"Version\s+([0-9]+)\.")
_EXACT_OR_RANGE_SPEC_RE = re.compile(r"^(?P<op>=|\^|~)?\s*(?P<ver>[0-9]+\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.-]+)?)$")
_PNPM_ROOM_LOCK_RE = re.compile(
    r"['\"]?@cysj/room['\"]?\s*:\s*(?:\n\s+specifier:[^\n]*\n\s+version:\s*['\"]?([0-9]+\.[0-9]+\.[0-9]+)|['\"]?([0-9]+\.[0-9]+\.[0-9]+))",
)
_DUMMY_TEST_HOST_SUFFIXES = (".example.com", ".example.org", ".example.net", ".invalid")
_DUMMY_TEST_HOSTS = frozenset({"example.com", "example.org", "example.net", "invalid"})
_MAX_TSC_LINES = 25
_MAX_TSC_CHARS = 4000
_DEFAULT_TSC_TIMEOUT_SECONDS = 120.0


def _relative_label(project_root: Path, path: Path) -> str:
    try:
        return path.resolve().relative_to(project_root.resolve()).as_posix()
    except ValueError:
        return path.as_posix()


def _semver_core(version: str) -> Optional[tuple[int, int, int]]:
    match = _SEMVER_CORE_RE.match(version.strip())
    if not match:
        return None
    return (int(match.group(1)), int(match.group(2)), int(match.group(3)))


def _spec_accepts_version(spec: str, expected: str) -> bool:
    """Return True when a package.json semver spec is compatible with expected, or is a non-version reference."""

    stripped = spec.strip()
    if not stripped or stripped in {"*", "latest"}:
        return True
    if stripped.startswith(("file:", "link:", "workspace:", "portal:", "patch:")):
        return True
    match = _EXACT_OR_RANGE_SPEC_RE.fullmatch(stripped)
    if not match:
        return True
    op = match.group("op") or ""
    spec_ver = match.group("ver")
    if op in {"", "="}:
        return spec_ver == expected
    spec_core = _semver_core(spec_ver)
    exp_core = _semver_core(expected)
    if spec_core is None or exp_core is None:
        return True
    if exp_core < spec_core:
        return False
    if op == "~":
        return exp_core[0] == spec_core[0] and exp_core[1] == spec_core[1]
    # Caret range: for 0.y.z (y > 0), lock minor; for 0.0.z, lock patch; for x >= 1, lock major.
    if spec_core[0] == 0:
        if spec_core[1] == 0:
            return exp_core == spec_core
        return exp_core[0] == 0 and exp_core[1] == spec_core[1]
    return exp_core[0] == spec_core[0]


def _ancestor_dirs_within_project(project_root: Path, start: Optional[Path]) -> list[Path]:
    root = project_root.resolve()
    if start is None:
        dirs = [root]
        server_dir = root / "server"
        if server_dir.is_dir():
            dirs.append(server_dir)
        return dirs
    current = start.resolve()
    if current.is_file():
        current = current.parent
    dirs = []
    while True:
        dirs.append(current)
        if current == root or current.parent == current:
            break
        try:
            current.parent.relative_to(root)
        except ValueError:
            break
        current = current.parent
    return dirs


def _resolve_local_dep_package(project_root: Path, manifest_path: Path, raw_spec: str) -> Optional[Path]:
    prefix = next((item for item in ("file:", "link:") if raw_spec.startswith(item)), None)
    if prefix is None:
        return None
    target_dir = (manifest_path.parent / raw_spec[len(prefix) :]).resolve()
    try:
        target_dir.relative_to(project_root.resolve())
    except ValueError as error:
        raise ConfigError("Local package @cysj/room must be installed inside the project directory") from error
    return target_dir / "package.json"


def _package_dependency_spec(manifest: dict[str, Any], package_name: str) -> Optional[str]:
    for section_name in ("dependencies", "devDependencies", "optionalDependencies"):
        section = manifest.get(section_name)
        if isinstance(section, dict):
            value = section.get(package_name)
            if isinstance(value, str):
                return value.strip()
    return None


def _read_lockfile_room_sdk_version(directory: Path) -> Optional[tuple[Path, str]]:
    """Read @cysj/room version from package-lock.json or pnpm-lock.yaml when node_modules is absent."""

    npm_lock = directory / "package-lock.json"
    if npm_lock.is_file() and not npm_lock.is_symlink():
        try:
            data = read_json(npm_lock)
        except ConfigError:
            data = {}
        packages = data.get("packages")
        if isinstance(packages, dict):
            entry = packages.get("node_modules/@cysj/room")
            if isinstance(entry, dict) and isinstance(entry.get("version"), str):
                version = entry["version"].strip()
                if SDK_VERSION_PATTERN.fullmatch(version):
                    return npm_lock, version
        deps = data.get("dependencies")
        if isinstance(deps, dict):
            entry = deps.get("@cysj/room")
            if isinstance(entry, dict) and isinstance(entry.get("version"), str):
                version = entry["version"].strip()
                if SDK_VERSION_PATTERN.fullmatch(version):
                    return npm_lock, version

    pnpm_lock = directory / "pnpm-lock.yaml"
    if pnpm_lock.is_file() and not pnpm_lock.is_symlink():
        try:
            text = pnpm_lock.read_text(encoding="utf-8-sig")
        except (OSError, UnicodeDecodeError):
            text = ""
        match = _PNPM_ROOM_LOCK_RE.search(text)
        if match:
            version = (match.group(1) or match.group(2) or "").strip()
            if SDK_VERSION_PATTERN.fullmatch(version):
                return pnpm_lock, version
    return None


def validate_typescript_room_sdk_version(
    project_root: Path,
    installation: Installation,
    source: Optional[Path] = None,
) -> str:
    """Verify local @cysj/room copies, package dependencies, and lockfiles match installation.json#serverSdkVersion."""

    root = project_root.resolve()
    expected = str(getattr(installation, "server_sdk_version", "") or "").strip()
    if not expected:
        return "not-found"
    package_candidates: list[Path] = [
        root / "server" / "typescript" / "package.json",
        root / "vendor" / "builda-online" / "server" / "typescript" / "package.json",
        root / ".builda-online" / "server-sdk" / "typescript" / "package.json",
    ]
    declared_mismatches: list[tuple[Path, str]] = []
    lock_versions: dict[Path, str] = {}

    for directory in _ancestor_dirs_within_project(root, source):
        nm_pkg = directory / "node_modules" / "@cysj" / "room" / "package.json"
        if nm_pkg.is_file():
            package_candidates.append(nm_pkg)
        else:
            locked = _read_lockfile_room_sdk_version(directory)
            if locked is not None:
                lock_versions[locked[0].resolve()] = locked[1]

        manifest_path = directory / "package.json"
        if manifest_path.is_file() and not manifest_path.is_symlink():
            try:
                manifest = read_json(manifest_path)
            except ConfigError:
                manifest = {}
            spec = _package_dependency_spec(manifest, "@cysj/room")
            if spec is not None:
                local_pkg = _resolve_local_dep_package(root, manifest_path, spec)
                if local_pkg is not None:
                    package_candidates.append(local_pkg)
                elif not _spec_accepts_version(spec, expected):
                    declared_mismatches.append((manifest_path.resolve(), spec))

    detected: dict[Path, str] = {}
    for candidate in package_candidates:
        if not candidate.is_file():
            continue
        resolved = candidate.resolve()
        if resolved in detected:
            continue
        package = read_json(resolved)
        if package.get("name") != "@cysj/room":
            raise ConfigError(f"Invalid TypeScript Room SDK package name: {_relative_label(root, resolved)}")
        raw_version = package.get("version")
        if not isinstance(raw_version, str) or not SDK_VERSION_PATTERN.fullmatch(raw_version.strip()):
            raise ConfigError(f"Invalid TypeScript Room SDK version: {_relative_label(root, resolved)}")
        detected[resolved] = raw_version.strip()

    mismatches: list[str] = []
    for path, version in sorted(detected.items(), key=lambda item: _relative_label(root, item[0])):
        if version != expected:
            mismatches.append(f"{_relative_label(root, path)}={version}")
    for path, version in sorted(lock_versions.items(), key=lambda item: _relative_label(root, item[0])):
        if version != expected:
            mismatches.append(f"{_relative_label(root, path)}={version}")
    for path, spec in sorted(declared_mismatches, key=lambda item: _relative_label(root, item[0])):
        mismatches.append(f"{_relative_label(root, path)}({spec})")

    if mismatches:
        raise ConfigError(
            "ROOM_SDK_VERSION_DRIFT: local @cysj/room does not match installation.json "
            f"serverSdkVersion {expected} ({', '.join(mismatches)}). "
            "Run ./.builda-online/bin/builda-online upgrade to sync the pinned Online release, "
            "then reinstall Room dependencies (with npm --install-links, delete the Room package's "
            "node_modules and run npm install --install-links again)."
        )

    if not detected and not lock_versions:
        if getattr(installation, "has_recorded_components", False):
            raise ConfigError(
                "ROOM_SDK_MISSING: installed TypeScript Room SDK @cysj/room was not found in the project; "
                "run ./.builda-online/bin/builda-online upgrade"
            )
        return "not-found"

    return expected


def _is_dummy_test_host(url: str) -> bool:
    parsed = urllib.parse.urlsplit(url)
    host = (parsed.hostname or "").lower()
    if host in _DUMMY_TEST_HOSTS:
        return True
    return any(host.endswith(suffix) for suffix in _DUMMY_TEST_HOST_SUFFIXES)


def _extract_semver(mapping: Any, key: str) -> Optional[str]:
    if not isinstance(mapping, dict):
        return None
    value = mapping.get(key)
    if isinstance(value, str) and SDK_VERSION_PATTERN.fullmatch(value.strip()):
        return value.strip()
    return None


def check_online_build_sdk_versions(
    installation: Installation,
    language: str,
    *,
    allow_network: bool = True,
    timeout: float = 4.0,
) -> tuple[str, Optional[str]]:
    """Probe the public /v1/sdk/builder capability endpoint and fail fast on online SDK target drift."""

    if not allow_network or os.environ.get("BUILDA_ONLINE_SKIP_REMOTE_SDK_CHECK") == "1":
        return ("skipped", None)
    base_url = str(getattr(installation, "online_api_base_url", "") or "").rstrip("/")
    if not base_url or _is_dummy_test_host(base_url):
        return ("skipped", None)
    parsed = urllib.parse.urlsplit(base_url)
    if (
        (
            parsed.scheme != "https"
            and not (parsed.scheme == "http" and parsed.hostname in {"localhost", "127.0.0.1", "::1"})
        )
        or not parsed.hostname
        or parsed.username
        or parsed.password
        or parsed.query
        or parsed.fragment
    ):
        return ("unavailable", None)

    url = f"{base_url}/v1/sdk/builder"
    request = urllib.request.Request(
        url,
        headers={"Accept": "application/json", "User-Agent": "builda-online-preflight"},
    )
    try:
        opener = urllib.request.build_opener(_NoRedirect())
        with opener.open(request, timeout=timeout) as response:
            if response.status != 200:
                return ("unavailable", None)
            raw = response.read(256 * 1024 + 1)
        if len(raw) > 256 * 1024:
            return ("unavailable", None)
        payload = json.loads(raw.decode("utf-8"))
    except (OSError, ValueError, urllib.error.URLError, urllib.error.HTTPError):
        return ("unavailable", None)

    if not isinstance(payload, dict) or payload.get("versionsReady") is not True:
        return ("unavailable", None)

    versions = payload.get("versions")
    min_versions = payload.get("minVersions")
    target_sdk = _extract_semver(versions, language) or _extract_semver(min_versions, language)
    target_contract = _extract_semver(versions, "roomContract") or _extract_semver(min_versions, "roomContract")
    if target_sdk is None and target_contract is None:
        return ("unavailable", None)

    local_sdk_version = str(getattr(installation, "server_sdk_version", "") or "").strip()
    local_contract_version = str(getattr(installation, "room_contract_version", "") or "").strip()
    local_sdk_core = _semver_core(local_sdk_version) if local_sdk_version else None
    target_sdk_core = _semver_core(target_sdk) if target_sdk else None
    local_contract_core = _semver_core(local_contract_version) if local_contract_version else None
    target_contract_core = _semver_core(target_contract) if target_contract else None

    sdk_incompatible = (
        local_sdk_core is not None
        and target_sdk_core is not None
        and (local_sdk_core[0] != target_sdk_core[0] or local_sdk_core > target_sdk_core)
    )
    contract_incompatible = (
        local_contract_core is not None
        and target_contract_core is not None
        and (local_contract_core[0] != target_contract_core[0] or local_contract_core > target_contract_core)
    )
    if sdk_incompatible or contract_incompatible:
        raise ConfigError(
            "ROOM_SDK_ONLINE_VERSION_DRIFT: local installation.json pins "
            f"{language} Room SDK {local_sdk_version} "
            f"(roomContract {local_contract_version}), "
            f"which is newer than or major-incompatible with the online source build service "
            f"({target_sdk or 'unknown'}, roomContract {target_contract or 'unknown'}). "
            "Wait for the online build service to update or align the project pin with a supported release "
            "via ./.builda-online/bin/builda-online updates before deploying."
        )

    sdk_older = (
        local_sdk_core is not None
        and target_sdk_core is not None
        and local_sdk_core < target_sdk_core
    )
    contract_older = (
        local_contract_core is not None
        and target_contract_core is not None
        and local_contract_core < target_contract_core
    )
    if sdk_older or contract_older:
        warning = (
            f"local installation.json pins {language} Room SDK {local_sdk_version} "
            f"(roomContract {local_contract_version}), while the online source build service "
            f"currently compiles with {target_sdk or 'unknown'} "
            f"(roomContract {target_contract or 'unknown'}). "
            "Same-major older pins remain accepted; run ./.builda-online/bin/builda-online updates "
            "when ready to check for a newer release."
        )
        return ("warn", warning)
    return ("ok", None)


def _find_tsc_command(project_root: Path, source_dir: Path) -> Optional[list[str]]:
    """Locate tsc across macOS, Linux, and Windows, preferring `node <typescript/bin/tsc>` to avoid cmd.exe quoting."""

    node_exe = shutil.which("node")
    for directory in _ancestor_dirs_within_project(project_root, source_dir):
        tsc_js = directory / "node_modules" / "typescript" / "bin" / "tsc"
        if tsc_js.is_file() and node_exe:
            return [node_exe, str(tsc_js)]
        bin_dir = directory / "node_modules" / ".bin"
        if os.name == "nt":
            tsc_cmd = bin_dir / "tsc.cmd"
            if tsc_cmd.is_file():
                return [str(tsc_cmd)]
        else:
            tsc_bin = bin_dir / "tsc"
            if tsc_bin.is_file():
                return [str(tsc_bin)]

    if os.name == "nt":
        for name in ("tsc.cmd", "tsc.exe", "tsc"):
            found = shutil.which(name)
            if found:
                return [found]
    else:
        found = shutil.which("tsc")
        if found:
            return [found]
    return None


def _declares_typescript_dependency(project_root: Path, source_dir: Path) -> bool:
    for directory in _ancestor_dirs_within_project(project_root, source_dir):
        manifest_path = directory / "package.json"
        if not manifest_path.is_file() or manifest_path.is_symlink():
            continue
        try:
            manifest = read_json(manifest_path)
        except ConfigError:
            continue
        if _package_dependency_spec(manifest, "typescript") is not None:
            return True
    return False


def _find_room_tsconfig(project_root: Path, source: Path) -> Optional[Path]:
    """Find a Room-owned tsconfig.json without accidentally compiling an H5 client root tsconfig."""

    root = project_root.resolve()
    resolved = source.resolve()
    source_dir = resolved if resolved.is_dir() else resolved.parent
    candidates: list[Path] = []
    if resolved.is_dir():
        candidates.append(resolved / "tsconfig.json")
    elif source_dir != root:
        candidates.append(source_dir / "tsconfig.json")
    if source_dir.name == "src" and source_dir.parent != root:
        candidates.append(source_dir.parent / "tsconfig.json")
    for candidate in candidates:
        if candidate.is_file() and not candidate.is_symlink():
            return candidate
    return None


def _find_room_sdk_types_entry(project_root: Path, source_dir: Path) -> Optional[Path]:
    """Find the local @cysj/room TypeScript entry or declaration file for synthesized type checking."""

    root = project_root.resolve()
    candidates: list[Path] = [
        root / "server" / "typescript" / "src" / "index.ts",
        root / "vendor" / "builda-online" / "server" / "typescript" / "src" / "index.ts",
        root / ".builda-online" / "server-sdk" / "typescript" / "src" / "index.ts",
    ]
    for directory in _ancestor_dirs_within_project(root, source_dir):
        candidates.extend(
            [
                directory / "node_modules" / "@cysj" / "room" / "src" / "index.ts",
                directory / "node_modules" / "@cysj" / "room" / "dist" / "index.d.ts",
            ]
        )
    for candidate in candidates:
        if candidate.is_file():
            return candidate.resolve()
    return None


_WIT_DECLARE_MODULE_RE = re.compile(r"""^\s*declare\s+module\s+["']([^"']+)["']""", re.MULTILINE)
_FALLBACK_WIT_HOST_MODULES = (
    "cysj:room/room-switch@0.11.0",
    "cysj:room/host@0.11.0",
    "builda:cloud/cloud-state-api@1.0.0",
    "builda:cloud/cloud-state-bits-api@1.0.0",
    "builda:cloud/order-delivery-api@1.0.0",
    "cysj:room/user-messaging@0.11.0",
    "builda:player-data/player-data-api@1.0.0",
)


def _extract_wit_host_modules(wit_host: Path) -> tuple[str, ...]:
    """Parse ambient `declare module "..."` bindings from the installed wit-host.d.ts."""

    try:
        text = wit_host.read_text(encoding="utf-8-sig")
    except (OSError, UnicodeDecodeError):
        return _FALLBACK_WIT_HOST_MODULES
    modules: list[str] = []
    seen: set[str] = set()
    for match in _WIT_DECLARE_MODULE_RE.finditer(text):
        name = match.group(1).strip()
        if name and name not in seen:
            seen.add(name)
            modules.append(name)
    return tuple(modules) if modules else _FALLBACK_WIT_HOST_MODULES


def _resolve_room_entry_file(source: Path) -> Optional[Path]:
    resolved = source.resolve()
    if resolved.is_file():
        return resolved
    entry = resolved / "room.ts"
    if entry.is_file() and not entry.is_symlink():
        return entry.resolve()
    return None


def _tsc_timeout_seconds() -> float:
    raw = os.environ.get("BUILDA_ONLINE_TSC_TIMEOUT_SECONDS", "").strip()
    if raw:
        try:
            value = float(raw)
            if 1.0 <= value <= 600.0:
                return value
        except ValueError:
            pass
    return _DEFAULT_TSC_TIMEOUT_SECONDS


def _format_tsc_output(stdout: str, stderr: str) -> str:
    combined = "\n".join(part for part in (stdout.strip(), stderr.strip()) if part)
    lines = [line.rstrip() for line in combined.splitlines() if line.strip()]
    truncated = len(lines) > _MAX_TSC_LINES
    selected = lines[:_MAX_TSC_LINES]
    body = "\n".join(selected)
    if len(body) > _MAX_TSC_CHARS:
        body = body[:_MAX_TSC_CHARS].rstrip() + "\n... (output truncated)"
    elif truncated:
        body += f"\n... ({len(lines) - _MAX_TSC_LINES} more lines omitted)"
    return body or "(no compiler output)"


def _detect_tsc_major_version(tsc_cmd: list[str], cwd: Path) -> Optional[int]:
    try:
        process = subprocess.run(
            [*tsc_cmd, "--version"],
            cwd=cwd,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=10.0,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    if process.returncode != 0:
        return None
    output = f"{process.stdout or ''}\n{process.stderr or ''}"
    match = _TSC_VERSION_RE.search(output)
    return int(match.group(1)) if match else None


def run_typescript_typecheck(
    project_root: Path,
    source: Path,
    *,
    timeout: Optional[float] = None,
) -> tuple[str, str, Optional[str]]:
    """Run local `tsc --noEmit` on the TypeScript Room entry before auth and upload.

    Mirrors the online TypeScript Room builder compiler options (entry file only, ES2022+DOM lib,
    allowJs=true, checkJs=false, strict=true) so local preflight neither misses broken entry code
    nor rejects code the online build accepts. When a Room-owned tsconfig.json also exists, it is
    checked in advisory mode only.
    """

    root = project_root.resolve()
    resolved_source = source.resolve()
    source_dir = resolved_source if resolved_source.is_dir() else resolved_source.parent
    room_tsconfig = _find_room_tsconfig(root, resolved_source)
    sdk_entry = _find_room_sdk_types_entry(root, source_dir)

    tsc_cmd = _find_tsc_command(root, source_dir)
    if tsc_cmd is None:
        if _declares_typescript_dependency(root, source_dir) or room_tsconfig is not None:
            raise ConfigError(
                "ROOM_TYPESCRIPT_TOOLCHAIN_MISSING: TypeScript Room type check requires tsc, "
                "but tsc was not found in node_modules or PATH. Install project dependencies "
                "(for example npm install or pnpm install) and retry."
            )
        return ("skipped", "tsc-not-found", None)

    if sdk_entry is None:
        return ("skipped", "room-sdk-types-not-found", None)

    entry_file = _resolve_room_entry_file(resolved_source)
    if entry_file is None:
        return ("skipped", "no-ts-files", None)

    tsc_major = _detect_tsc_major_version(tsc_cmd, root)
    if tsc_major is not None and tsc_major < 5:
        return (
            "skipped",
            "tsc-version-unsupported",
            f"local tsc {tsc_major}.x is older than TypeScript 5; local Room type check was skipped "
            "(install TypeScript 5+ in project dependencies to enable local preflight).",
        )

    effective_timeout = _tsc_timeout_seconds() if timeout is None else timeout
    paths: dict[str, list[str]] = {"@cysj/room": [sdk_entry.as_posix()]}
    wit_host = sdk_entry.parent / "wit-host.d.ts"
    if wit_host.is_file():
        wit_posix = wit_host.as_posix()
        for module_name in _extract_wit_host_modules(wit_host):
            paths[module_name] = [wit_posix]

    with tempfile.TemporaryDirectory(prefix="builda-online-tsc-") as temporary:
        temp_config = Path(temporary) / "tsconfig.json"
        config_payload = {
            "compilerOptions": {
                "target": "ES2022",
                "module": "ESNext",
                "moduleResolution": "Bundler",
                "lib": ["ES2022", "DOM"],
                "strict": True,
                "noEmit": True,
                "allowJs": True,
                "checkJs": False,
                "skipLibCheck": True,
                "allowImportingTsExtensions": True,
                "types": [],
                "paths": paths,
            },
            "files": [entry_file.as_posix()],
        }
        temp_config.write_text(json.dumps(config_payload, indent=2) + "\n", encoding="utf-8")
        status, mode = _exec_tsc(tsc_cmd, temp_config, root, effective_timeout, mode="synthesized")

    advisory_warning: Optional[str] = None
    if room_tsconfig is not None:
        advisory_warning = _exec_tsc_advisory(
            tsc_cmd,
            room_tsconfig,
            room_tsconfig.parent,
            root,
            effective_timeout,
        )
    return (status, mode, advisory_warning)


def _exec_tsc_advisory(
    tsc_cmd: list[str],
    tsconfig_path: Path,
    cwd: Path,
    project_root: Path,
    timeout: float,
) -> Optional[str]:
    argv = [*tsc_cmd, "--noEmit", "--pretty", "false", "-p", str(tsconfig_path)]
    try:
        process = subprocess.run(
            argv,
            cwd=cwd,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout,
            check=False,
        )
    except (subprocess.TimeoutExpired, OSError):
        return None
    if process.returncode == 0:
        return None
    details = _format_tsc_output(process.stdout or "", process.stderr or "")
    first_line = details.splitlines()[0] if details else f"exit {process.returncode}"
    rel = _relative_label(project_root, tsconfig_path)
    return (
        f"advisory project {rel} reported diagnostics (Room entry check matching online build passed): "
        f"{first_line}"
    )


def _exec_tsc(
    tsc_cmd: list[str],
    tsconfig_path: Path,
    cwd: Path,
    timeout: float,
    *,
    mode: str,
) -> tuple[str, str]:
    argv = [*tsc_cmd, "--noEmit", "--pretty", "false", "-p", str(tsconfig_path)]
    try:
        process = subprocess.run(
            argv,
            cwd=cwd,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout,
            check=False,
        )
    except subprocess.TimeoutExpired as error:
        raise ConfigError(
            f"ROOM_TYPESCRIPT_TYPECHECK_FAILED: local tsc --noEmit timed out after {int(timeout)}s"
        ) from error
    except OSError as error:
        raise ConfigError(
            f"ROOM_TYPESCRIPT_TYPECHECK_FAILED: unable to run local tsc ({error})"
        ) from error

    if process.returncode != 0:
        details = _format_tsc_output(process.stdout or "", process.stderr or "")
        raise ConfigError(
            "ROOM_TYPESCRIPT_TYPECHECK_FAILED: local TypeScript type check failed before upload "
            f"(exit {process.returncode}). Fix the errors below and retry:\n{details}"
        )
    return ("ok", mode)
