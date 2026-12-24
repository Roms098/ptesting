"""Check whether the user client relies on unreliable Builda Online environment detection."""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any, Iterator, Optional

from .config import ConfigError, Installation, read_json


SOURCE_SUFFIXES = {
    ".cjs",
    ".cs",
    ".gd",
    ".html",
    ".js",
    ".jslib",
    ".jsx",
    ".mjs",
    ".ts",
    ".tsx",
}
IGNORED_DIRECTORY_NAMES = {
    ".builda-agent",
    ".builda-online",
    ".dart_tool",
    ".git",
    ".godot",
    "Build",
    "Library",
    "Obj",
    "Temp",
    "build",
    "dist",
    "node_modules",
    "target",
}
IGNORED_MANAGED_PREFIXES = (
    ("addons", "builda"),
    ("addons", "cysj_online"),
    ("Packages", "com.cysj.online"),
    ("vendor", "builda-online", "client-sdk"),
)
MAX_SOURCE_BYTES = 2 * 1024 * 1024

HOSTNAME_PATTERN = re.compile(r"\b(?:window\s*\.\s*)?location\s*\.\s*hostname\b", re.IGNORECASE)
LOOPBACK_LITERAL_PATTERN = re.compile(r"[\"'](?:127\.0\.0\.1|localhost)[\"']", re.IGNORECASE)
ONLINE_CONTEXT_PATTERN = re.compile(
    r"Builda\s+Online|cysj_online|\bCysj\b|gateway|create_client|createClient|CreateClient|"
    r"restore_session|restoreSession|RestoreSession|_is_local_runtime|isLocalRuntime|"
    r"uses_local_room_mock|usesLocalRoomMock|localRoomMock",
    re.IGNORECASE,
)


def validate_client_runtime_detection(project_root: Path) -> None:
    """Reject using the page hostname, which misidentifies the Builda App loopback origin as the local Room Mock."""

    project_root = project_root.resolve()
    for path in _iter_client_sources(project_root):
        source = _read_small_utf8_file(path)
        if source is None:
            continue
        searchable = _without_full_line_and_block_comments(source)
        hostname = HOSTNAME_PATTERN.search(searchable)
        if (
            hostname is None
            or LOOPBACK_LITERAL_PATTERN.search(searchable) is None
            or ONLINE_CONTEXT_PATTERN.search(searchable) is None
        ):
            continue
        relative = path.relative_to(project_root).as_posix()
        source_hostname = HOSTNAME_PATTERN.search(source)
        line = (
            source.count("\n", 0, source_hostname.start()) + 1
            if source_hostname
            else 1
        )
        raise ConfigError(
            "UNSAFE_LOCAL_RUNTIME_DETECTION: "
            f"{relative}:{line} switches Builda Online based on location.hostname and localhost/127.0.0.1. "
            "Builda App also loads production Bundles from 127.0.0.1, so this check can send a real device "
            "to the local Room Mock. Web local development must use builda_mock_shell=1 injected by the "
            "Builda dev shell; editor runs may use the engine editor flag."
        )


def _iter_client_sources(project_root: Path) -> Iterator[Path]:
    """Walk user source, excluding the managed SDK, dependencies, build outputs, and the Room Workspace."""

    for directory, directory_names, file_names in os.walk(project_root):
        current = Path(directory)
        current_parts = current.relative_to(project_root).parts
        directory_names[:] = [
            name
            for name in directory_names
            if not name.startswith(".")
            and name not in IGNORED_DIRECTORY_NAMES
            and not _is_ignored_prefix(current_parts + (name,))
        ]
        for file_name in file_names:
            path = current / file_name
            if path.is_symlink() or path.suffix.lower() not in SOURCE_SUFFIXES:
                continue
            yield path


def _is_ignored_prefix(relative_parts: tuple[str, ...]) -> bool:
    """Decide whether a directory belongs to Room source or platform-managed client files."""

    if relative_parts and relative_parts[0] == "server":
        return True
    return any(
        relative_parts[: len(prefix)] == prefix
        for prefix in IGNORED_MANAGED_PREFIXES
    )


def _read_small_utf8_file(path: Path) -> Optional[str]:
    """Read only bounded UTF-8 text, avoiding scans of large or binary build files."""

    try:
        if path.stat().st_size > MAX_SOURCE_BYTES:
            return None
        return path.read_text(encoding="utf-8-sig")
    except (OSError, UnicodeDecodeError):
        return None


def _without_full_line_and_block_comments(source: str) -> str:
    """Strip common whole-block comments so rule explanations do not trigger static checks."""

    without_blocks = re.sub(r"/\*.*?\*/|<!--.*?-->", "", source, flags=re.DOTALL)
    return "\n".join(
        line
        for line in without_blocks.splitlines()
        if not re.match(r"^\s*(?://|#|;)", line)
    )


_DEFAULT_BROWSER_SDK_MIN_CHROME = 80
_SEMVER_TRIPLE_RE = re.compile(r"^([0-9]+)\.([0-9]+)\.([0-9]+)")
_ES_LEVEL_MIN_CHROME: dict[str, int] = {
    "es3": 80,
    "es5": 80,
    "es6": 80,
    "es2015": 80,
    "es2016": 80,
    "es2017": 80,
    "es2018": 80,
    "es2019": 80,
    "es2020": 80,
    "es2021": 85,
    "es2022": 94,
    "es2023": 110,
    "es2024": 119,
    "esnext": 125,
}
_BUILD_TOOL_JS_CONFIG_RE = re.compile(
    r"^(?:vite|webpack|rollup|esbuild|rspack|rsbuild|tsup|snowpack|eslint|postcss|tailwind|babel|jest|vitest|playwright|prettier|metro|svelte|nuxt|next)\.config\.[cm]?[jt]s$",
    re.IGNORECASE,
)
_BUNDLER_CONFIG_RE = re.compile(
    r"^(?:(?:vite|webpack|rollup|esbuild|rspack|rsbuild|tsup|snowpack|babel)\.config\.[cm]?[jt]s|\.babelrc(?:\.json)?|\.swcrc|parcel\.config\.json)$",
    re.IGNORECASE,
)
_BUNDLER_TOOL_NAMES = frozenset(
    {"vite", "webpack", "rollup", "esbuild", "parcel", "tsup", "rspack", "rsbuild", "snowpack"}
)
_BUNDLER_DEP_NAMES = frozenset(
    {"vite", "webpack", "webpack-cli", "rollup", "esbuild", "parcel", "parcel-bundler", "tsup", "rspack", "@rspack/cli", "@rsbuild/core", "rsbuild", "snowpack"}
)
_SCRIPT_CHAIN_SPLIT_RE = re.compile(r"\s*(?:&&|\|\||[;|&])\s*")
_SCRIPT_ENV_ASSIGN_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*=.*$")
_SCRIPT_RUNNER_TOKENS = frozenset({"npx", "pnpx", "bunx", "cross-env", "env"})
_MAX_BROWSER_SYNTAX_WARNINGS = 10
_NON_BROWSER_JS_TOP_DIRS = frozenset(
    {"scripts", "tools", "tests", "test", "__tests__", "ci", "bin", "config", "configs", "e2e", "mock", "mocks"}
)
_NON_BROWSER_JS_FILENAME_RE = re.compile(r"\.(?:test|spec|config)\.[cm]?js$", re.IGNORECASE)
_REGEX_PREFIX_KEYWORDS = frozenset(
    {"return", "case", "throw", "in", "of", "typeof", "void", "delete", "new", "yield", "await", "else", "do"}
)
_REGEX_PREFIX_CHARS = frozenset("([,{;=!:?&|+-*%^~<>\n")
_BROWSER_JS_SUFFIXES = frozenset({".js", ".mjs", ".cjs"})
_CHROME_COMPAT_SUPPRESS_RE = re.compile(r"chrome-compat-ok:\s*\S")
_BROWSER_SYNTAX_RULES: tuple[tuple[str, int, re.Pattern[str]], ...] = (
    ("logical assignment `??=`", 85, re.compile(r"\?\?=")),
    ("logical assignment `||=`", 85, re.compile(r"\|\|=")),
    ("logical assignment `&&=`", 85, re.compile(r"&&=")),
    ("class static block", 94, re.compile(r"\bstatic\s*\{")),
)


def _semver_triple(version: str) -> Optional[tuple[int, int, int]]:
    match = _SEMVER_TRIPLE_RE.match(version.strip())
    if not match:
        return None
    return (int(match.group(1)), int(match.group(2)), int(match.group(3)))


def _sdk_min_chrome_major(project_root: Path, installation: Installation) -> int:
    """Determine the minimum Chrome major version required by the installed H5/Cocos client SDK."""

    client_sdk = installation.client_sdk
    package_dir = "h5" if client_sdk == "h5" else "cocos"
    candidates = (
        project_root / "vendor" / "builda-online" / "client-sdk" / package_dir / "package.json",
        project_root / ".builda-online" / "client-sdk" / package_dir / "package.json",
        project_root / "node_modules" / "@cysj" / f"online-{package_dir}" / "package.json",
    )
    for path in candidates:
        if not path.is_file():
            continue
        try:
            package = read_json(path)
        except ConfigError:
            continue
        meta = package.get("cysjOnline")
        if isinstance(meta, dict):
            raw_min = meta.get("minChromeMajor")
            if isinstance(raw_min, int) and not isinstance(raw_min, bool) and raw_min > 0:
                return raw_min

    version_tuple = _semver_triple(installation.client_sdk_version)
    if version_tuple is not None:
        if client_sdk == "h5" and (0, 18, 0) <= version_tuple < (0, 20, 2):
            return 85
        if client_sdk == "cocos" and (0, 11, 0) <= version_tuple < (0, 13, 2):
            return 85
    return _DEFAULT_BROWSER_SDK_MIN_CHROME


def _read_publish_min_chrome_major(project_root: Path) -> tuple[Optional[Path], Optional[int]]:
    """Read builda.publish.json#minChromeMajor from the project root or game/ workspace when present."""

    for candidate in (project_root / "builda.publish.json", project_root / "game" / "builda.publish.json"):
        if not candidate.is_file() or candidate.is_symlink():
            continue
        try:
            payload = read_json(candidate)
        except ConfigError:
            continue
        raw = payload.get("minChromeMajor")
        if isinstance(raw, int) and not isinstance(raw, bool) and raw > 0:
            return candidate, raw
        return candidate, None
    return None, None


def _parse_jsonc(text: str) -> Optional[dict[str, Any]]:
    """Parse a tsconfig.json file tolerating // comments, /* */ comments, and trailing commas."""

    cleaned: list[str] = []
    index = 0
    length = len(text)
    in_string = False
    while index < length:
        char = text[index]
        nxt = text[index + 1] if index + 1 < length else ""
        if in_string:
            cleaned.append(char)
            if char == "\\" and index + 1 < length:
                cleaned.append(nxt)
                index += 2
                continue
            if char == '"':
                in_string = False
            index += 1
            continue
        if char == '"':
            in_string = True
            cleaned.append(char)
            index += 1
            continue
        if char == "/" and nxt == "/":
            index += 2
            while index < length and text[index] != "\n":
                index += 1
            continue
        if char == "/" and nxt == "*":
            index += 2
            while index + 1 < length and not (text[index] == "*" and text[index + 1] == "/"):
                index += 1
            index += 2
            continue
        cleaned.append(char)
        index += 1
    normalized = re.sub(r",(\s*[}\]])", r"\1", "".join(cleaned))
    try:
        parsed = json.loads(normalized)
    except json.JSONDecodeError:
        return None
    return parsed if isinstance(parsed, dict) else None


def _is_room_only_tsconfig(parsed: dict[str, Any]) -> bool:
    include = parsed.get("include")
    if isinstance(include, list) and include and all(
        isinstance(item, str) and (item.startswith(("server/", "./server/", "rooms/", "./rooms/")))
        for item in include
    ):
        return True
    files = parsed.get("files")
    if isinstance(files, list) and files and all(
        isinstance(item, str) and (item.endswith("room.ts") or item.startswith(("server/", "./server/", "rooms/", "./rooms/")))
        for item in files
    ):
        return True
    return False


def _es_level_min_chrome(raw_level: str) -> Optional[int]:
    normalized = raw_level.strip().lower()
    if not normalized.startswith("es"):
        return None
    base = normalized.split(".", 1)[0]
    return _ES_LEVEL_MIN_CHROME.get(base)


def _script_command_name(segment: str) -> tuple[str, list[str]]:
    """Extract the effective command basename and arguments from one shell segment in package.json scripts."""

    tokens = [token.strip("\"'") for token in segment.strip().split() if token.strip("\"'")]
    index = 0
    while index < len(tokens):
        token = tokens[index]
        if _SCRIPT_ENV_ASSIGN_RE.match(token):
            index += 1
            continue
        base = token.replace("\\", "/").rsplit("/", 1)[-1].lower()
        if base.endswith((".cmd", ".exe", ".bat")):
            base = base.rsplit(".", 1)[0]
        if base in _SCRIPT_RUNNER_TOKENS:
            index += 1
            while index < len(tokens):
                flag = tokens[index]
                if flag == "--":
                    index += 1
                    break
                if flag in {"-p", "--package", "-c", "--call"}:
                    index += 2
                    continue
                if flag.startswith("-"):
                    index += 1
                    continue
                break
            continue
        if base in {"pnpm", "yarn", "npm", "bun"} and index + 1 < len(tokens):
            index += 1
            while index < len(tokens):
                sub = tokens[index]
                sub_lower = sub.lower()
                if sub == "--":
                    index += 1
                    break
                if sub_lower in {"exec", "dlx", "x"}:
                    index += 1
                    continue
                if sub_lower in {"-p", "--package", "--prefix", "--dir", "-c", "--cwd"}:
                    index += 2
                    continue
                if sub.startswith("-"):
                    index += 1
                    continue
                break
            if index < len(tokens) and tokens[index].lower() == "run":
                return "run", tokens[index + 1 :]
            continue
        return base, tokens[index + 1 :]
    return "", []


def _analyze_package_json_bundlers(package_path: Path) -> tuple[bool, bool, bool]:
    """Return (script_runs_bundler, has_bundler_dep, script_emits_tsc) for one package.json."""

    if not package_path.is_file() or package_path.is_symlink():
        return (False, False, False)
    try:
        manifest = read_json(package_path)
    except ConfigError:
        return (False, False, False)

    script_runs_bundler = False
    script_emits_tsc = False
    scripts = manifest.get("scripts")
    if isinstance(scripts, dict):
        for raw_cmd in scripts.values():
            if not isinstance(raw_cmd, str):
                continue
            for segment in _SCRIPT_CHAIN_SPLIT_RE.split(raw_cmd):
                cmd, cmd_args = _script_command_name(segment)
                if not cmd:
                    continue
                if cmd in _BUNDLER_TOOL_NAMES:
                    script_runs_bundler = True
                elif cmd == "tsc":
                    lowered_args = [arg.lower() for arg in cmd_args]
                    has_no_emit = any(
                        arg == "--noemit" or arg.startswith("--noemit=true")
                        for arg in lowered_args
                    )
                    if not has_no_emit:
                        script_emits_tsc = True

    has_bundler_dep = False
    for section_name in ("dependencies", "devDependencies"):
        section = manifest.get(section_name)
        if isinstance(section, dict) and any(
            isinstance(dep, str) and dep.lower() in _BUNDLER_DEP_NAMES
            for dep in section.keys()
        ):
            has_bundler_dep = True
            break

    return (script_runs_bundler, has_bundler_dep, script_emits_tsc)


def _has_bundler_config(tsconfig_dir: Path, project_root: Path) -> bool:
    dirs = [tsconfig_dir]
    if project_root != tsconfig_dir:
        dirs.append(project_root)
    any_script_runs_bundler = False
    any_has_bundler_dep = False
    any_script_emits_tsc = False
    for directory in dirs:
        try:
            for entry in directory.iterdir():
                if entry.is_file() and _BUNDLER_CONFIG_RE.fullmatch(entry.name):
                    return True
        except OSError:
            continue
        runs_bundler, has_dep, emits_tsc = _analyze_package_json_bundlers(directory / "package.json")
        any_script_runs_bundler = any_script_runs_bundler or runs_bundler
        any_has_bundler_dep = any_has_bundler_dep or has_dep
        any_script_emits_tsc = any_script_emits_tsc or emits_tsc
    if any_script_runs_bundler:
        return True
    if any_has_bundler_dep and not any_script_emits_tsc:
        return True
    return False


def _validate_client_tsconfig_target(project_root: Path, effective_min_chrome: int) -> list[str]:
    """Validate H5/Cocos client tsconfig.json target/lib settings against minChromeMajor.

    Hard-blocks when tsc emits the shipped browser JS; emits an advisory warning when noEmit=true
    or a bundler config (Vite/Webpack/Rollup/etc.) controls the actual emitted bundle target.
    """

    warnings: list[str] = []
    candidates = [project_root / "tsconfig.json", project_root / "game" / "tsconfig.json"]
    for path in candidates:
        if not path.is_file() or path.is_symlink():
            continue
        try:
            raw_text = path.read_text(encoding="utf-8-sig")
        except (OSError, UnicodeDecodeError):
            continue
        parsed = _parse_jsonc(raw_text)
        if parsed is None or _is_room_only_tsconfig(parsed):
            continue
        options = parsed.get("compilerOptions")
        if not isinstance(options, dict):
            continue
        rel_path = path.relative_to(project_root).as_posix()
        advisory_only = options.get("noEmit") is True or _has_bundler_config(path.parent, project_root)
        checks: list[tuple[str, str]] = []
        target = options.get("target")
        if isinstance(target, str) and target.strip():
            checks.append(("target", target.strip()))
        libs = options.get("lib")
        if isinstance(libs, list):
            for entry in libs:
                if isinstance(entry, str) and entry.strip():
                    checks.append(("lib", entry.strip()))
        for field, value in checks:
            needed = _es_level_min_chrome(value)
            if needed is not None and needed > effective_min_chrome:
                if advisory_only:
                    warnings.append(
                        "BROWSER_COMPAT_TSCONFIG_TARGET_ADVISORY: "
                        f"{rel_path} sets compilerOptions.{field}=\"{value}\" (Chrome {needed}+), "
                        f"which exceeds effective minChromeMajor={effective_min_chrome}; "
                        "noEmit or a bundler config is present, so ensure your bundler output target "
                        f"stays Chrome {effective_min_chrome}-compatible (for example ES2020 / chrome80)."
                    )
                    continue
                raise ConfigError(
                    "BROWSER_COMPAT_TSCONFIG_TARGET_TOO_NEW: "
                    f"{rel_path} sets compilerOptions.{field}=\"{value}\" (requires Chrome {needed}+), "
                    f"which exceeds effective minChromeMajor={effective_min_chrome}. "
                    "Lower compilerOptions target/lib to ES2020 for Chrome 80+ compatibility, "
                    f"raise minChromeMajor in builda.publish.json to at least {needed}, "
                    "or if a bundler produces the shipped JS, set compilerOptions.noEmit to true."
                )
    return warnings


def _previous_significant_token(source: str, index: int) -> tuple[str, str]:
    pos = index - 1
    while pos >= 0 and source[pos] in (" ", "\t", "\r"):
        pos -= 1
    if pos < 0:
        return ("", "\n")
    ch = source[pos]
    if ch.isalnum() or ch in ("_", "$"):
        end = pos + 1
        while pos >= 0 and (source[pos].isalnum() or source[pos] in ("_", "$")):
            pos -= 1
        return (source[pos + 1 : end], ch)
    return ("", ch)


def _mask_js_comments_and_strings(source: str) -> str:
    """Replace JS comments, strings, and common regex literals with spaces while keeping line offsets intact."""

    chars = list(source)
    index = 0
    length = len(source)
    state = "code"
    quote = ""
    in_regex_class = False
    while index < length:
        char = source[index]
        nxt = source[index + 1] if index + 1 < length else ""
        if state == "code":
            if char == "/" and nxt == "/":
                chars[index] = chars[index + 1] = " "
                state = "line_comment"
                index += 2
                continue
            if char == "/" and nxt == "*":
                chars[index] = chars[index + 1] = " "
                state = "block_comment"
                index += 2
                continue
            if char == "/":
                prev_word, prev_ch = _previous_significant_token(source, index)
                if prev_word in _REGEX_PREFIX_KEYWORDS or (not prev_word and prev_ch in _REGEX_PREFIX_CHARS):
                    chars[index] = " "
                    state = "regex"
                    in_regex_class = False
                    index += 1
                    continue
            if char in ("'", '"', "`"):
                chars[index] = " "
                quote = char
                state = "string"
        elif state == "line_comment":
            if char == "\n":
                state = "code"
            else:
                chars[index] = " "
        elif state == "block_comment":
            if char == "*" and nxt == "/":
                chars[index] = chars[index + 1] = " "
                state = "code"
                index += 2
                continue
            if char != "\n":
                chars[index] = " "
        elif state == "regex":
            if char == "\n":
                state = "code"
            elif char == "\\":
                chars[index] = " "
                if index + 1 < length and source[index + 1] != "\n":
                    chars[index + 1] = " "
                index += 2
                continue
            elif char == "[":
                chars[index] = " "
                in_regex_class = True
            elif char == "]" and in_regex_class:
                chars[index] = " "
                in_regex_class = False
            elif char == "/" and not in_regex_class:
                chars[index] = " "
                state = "code"
            else:
                chars[index] = " "
        else:
            if char == "\\":
                chars[index] = " "
                if index + 1 < length and source[index + 1] != "\n":
                    chars[index + 1] = " "
                index += 2
                continue
            if char == quote:
                chars[index] = " "
                state = "code"
            elif char != "\n":
                chars[index] = " "
        index += 1
    return "".join(chars)


def _validate_plain_browser_js_syntax(project_root: Path, effective_min_chrome: int) -> list[str]:
    """Emit advisory warnings for un-transpiled ES2021+ syntax in plain browser JS files.

    Because this lightweight static scan has no full JS parser, findings are reported as warnings
    while `builda bundle-check` remains the authoritative check on built client bundles.
    """

    warnings: list[str] = []
    if effective_min_chrome >= 94:
        return warnings
    candidates = sorted(
        (
            path
            for path in _iter_client_sources(project_root)
            if path.suffix.lower() in _BROWSER_JS_SUFFIXES
        ),
        key=lambda item: item.relative_to(project_root).as_posix(),
    )
    for path in candidates:
        rel = path.relative_to(project_root)
        if rel.parts and rel.parts[0] in _NON_BROWSER_JS_TOP_DIRS:
            continue
        if _BUILD_TOOL_JS_CONFIG_RE.fullmatch(path.name) or _NON_BROWSER_JS_FILENAME_RE.search(path.name):
            continue
        source = _read_small_utf8_file(path)
        if source is None or source.startswith("#!"):
            continue
        masked = _mask_js_comments_and_strings(source)
        raw_lines = source.splitlines()
        rel_posix = rel.as_posix()
        for feature, needed, pattern in _BROWSER_SYNTAX_RULES:
            if needed <= effective_min_chrome:
                continue
            first_line: Optional[int] = None
            count = 0
            for match in pattern.finditer(masked):
                line_num = masked.count("\n", 0, match.start()) + 1
                line_text = raw_lines[line_num - 1] if 0 < line_num <= len(raw_lines) else ""
                if _CHROME_COMPAT_SUPPRESS_RE.search(line_text):
                    continue
                if first_line is None:
                    first_line = line_num
                count += 1
            if count == 0 or first_line is None:
                continue
            occurrence_note = f"{count} occurrences; " if count > 1 else ""
            warnings.append(
                "BROWSER_COMPAT_SYNTAX_WARNING: "
                f"{rel_posix}:{first_line} uses {feature} ({occurrence_note}requires Chrome {needed}+), "
                f"which exceeds effective minChromeMajor={effective_min_chrome}. "
                f"Rewrite for Chrome {effective_min_chrome}, transpile to ES2020, raise "
                f"builda.publish.json minChromeMajor to at least {needed}, or suppress non-browser "
                "code with `chrome-compat-ok: <reason>` (run builda bundle-check on the built bundle)."
            )
    if len(warnings) > _MAX_BROWSER_SYNTAX_WARNINGS:
        omitted = len(warnings) - _MAX_BROWSER_SYNTAX_WARNINGS
        warnings = warnings[:_MAX_BROWSER_SYNTAX_WARNINGS] + [
            "BROWSER_COMPAT_SYNTAX_WARNING: "
            f"... {omitted} more file/feature browser-compatibility warning(s) omitted "
            "(run builda bundle-check on the built bundle for the full report)."
        ]
    return warnings


def validate_browser_compatibility(project_root: Path, installation: Installation) -> dict[str, Any]:
    """Check H5/Cocos client browser compatibility baseline against the installed Online SDK and builda.publish.json."""

    client_sdk = getattr(installation, "client_sdk", None)
    if client_sdk not in {"h5", "cocos"}:
        return {"status": "not-applicable", "minChromeMajor": None, "sdkMinChromeMajor": None, "warnings": []}

    root = project_root.resolve()
    sdk_min_chrome = _sdk_min_chrome_major(root, installation)
    publish_path, declared_min_chrome = _read_publish_min_chrome_major(root)
    package_name = "@cysj/online-h5" if client_sdk == "h5" else "@cysj/online-cocos"
    client_sdk_version = str(getattr(installation, "client_sdk_version", "") or "")

    if declared_min_chrome is not None and declared_min_chrome < sdk_min_chrome:
        assert publish_path is not None
        rel_publish = publish_path.relative_to(root).as_posix()
        raise ConfigError(
            "BROWSER_COMPAT_MIN_CHROME_TOO_LOW: "
            f"{rel_publish} declares minChromeMajor={declared_min_chrome}, "
            f"but installed {package_name} {client_sdk_version} requires Chrome {sdk_min_chrome}+ "
            f"(ES2020 syntax). Raise minChromeMajor in {rel_publish} to at least {sdk_min_chrome} "
            "(or upgrade the Online client SDK if pinned to a legacy Chrome 85+ version)."
        )

    effective_min_chrome = declared_min_chrome if declared_min_chrome is not None else sdk_min_chrome
    warnings: list[str] = []
    warnings.extend(_validate_client_tsconfig_target(root, effective_min_chrome))
    warnings.extend(_validate_plain_browser_js_syntax(root, effective_min_chrome))
    return {
        "status": "warn" if warnings else "ok",
        "minChromeMajor": effective_min_chrome,
        "sdkMinChromeMajor": sdk_min_chrome,
        "warnings": warnings,
    }
