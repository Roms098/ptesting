"""Validate Rust Room Cargo Workspaces locally against the online build contract."""

from __future__ import annotations

import os
import re
import stat
from collections import deque
from pathlib import Path, PurePosixPath
from typing import Any, Optional

try:
    import tomllib as _tomllib
except ModuleNotFoundError:  # Python 3.9 - 3.10
    _tomllib = None

MAX_PATH_BYTES = 240
EXCLUDED_DIRECTORIES = {".git", ".cargo", ".builda-online", "node_modules", "target", "vendor"}
EXCLUDED_FILES = {"rust-toolchain", "rust-toolchain.toml"}
PACKAGE_NAME_PATTERN = re.compile(r"^[A-Za-z0-9_-]{1,128}$")
BARE_KEY_PATTERN = re.compile(r"[A-Za-z0-9_-]+")
TOML_INT_DEC_PATTERN = re.compile(r"^[+-]?(?:0|[1-9](?:_?[0-9])*)$")
TOML_INT_HEX_PATTERN = re.compile(r"^0x[0-9A-Fa-f](?:_?[0-9A-Fa-f])*$")
TOML_INT_OCT_PATTERN = re.compile(r"^0o[0-7](?:_?[0-7])*$")
TOML_INT_BIN_PATTERN = re.compile(r"^0b[01](?:_?[01])*$")
TOML_FLOAT_PATTERN = re.compile(
    r"^[+-]?(?:(?:0|[1-9](?:_?[0-9])*)(?:\.[0-9](?:_?[0-9])*(?:[eE][+-]?[0-9](?:_?[0-9])*)?|[eE][+-]?[0-9](?:_?[0-9])*)|inf|nan)$"
)
TOML_DATETIME_PATTERN = re.compile(
    r"^(?:\d{4}-\d{2}-\d{2}(?:[Tt ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[Zz]|[+-]\d{2}:\d{2})?)?|\d{2}:\d{2}:\d{2}(?:\.\d+)?)$"
)


class RustWorkspaceError(ValueError):
    """Signals that a Rust Room Workspace violates the online build contract."""


def missing_workspace_message(manifest_path: str) -> str:
    """Return an actionable fix message when the root Cargo.toml omits [workspace]."""

    return (
        f"manifestPath must reference a root Cargo.toml with a [workspace] table: {manifest_path}. "
        "Add [workspace] to the root Cargo.toml (see line 10 of the official Rust Room template "
        "Cargo.toml), then rerun builda-online check and deploy."
    )


def validate_manifest_path(value: str) -> PurePosixPath:
    """Validate and normalize the Cargo manifest path relative to the workspace root."""

    text = value.strip()
    if (
        not text
        or len(text.encode("utf-8")) > MAX_PATH_BYTES
        or "\\" in text
        or any(ord(ch) < 32 or ord(ch) == 127 for ch in text)
    ):
        raise RustWorkspaceError("manifestPath is empty, too long, or contains invalid characters")
    path = PurePosixPath(text)
    if path.is_absolute() or ".." in path.parts or path.name != "Cargo.toml":
        raise RustWorkspaceError("manifestPath must safely reference a Cargo.toml inside the workspace")
    return path


def validate_package_name(package: str) -> str:
    """Validate the target Cargo package identifier."""

    trimmed = package.strip()
    if not PACKAGE_NAME_PATTERN.fullmatch(trimmed):
        raise RustWorkspaceError("package argument is invalid")
    return trimmed


def validate_root_workspace_manifest(workspace: Path, manifest_path: str) -> PurePosixPath:
    """Confirm the root Cargo.toml and sibling Cargo.lock exist and define a [workspace] table."""

    manifest = validate_manifest_path(manifest_path)
    root_manifest_file = workspace / Path(*manifest.parts)
    if not root_manifest_file.is_file():
        raise RustWorkspaceError(f"manifestPath does not exist in the workspace: {manifest_path}")
    lock_file = root_manifest_file.with_name("Cargo.lock")
    if not lock_file.is_file():
        raise RustWorkspaceError(
            "Rust Workspace must include Cargo.lock next to the root Cargo.toml"
        )
    text = _read_utf8(root_manifest_file, manifest.as_posix())
    document, inline_workspace = _parse_toml_with_workspace_kind(text, manifest.as_posix())
    _validate_root_workspace_table(document, inline_workspace, manifest.as_posix())
    return manifest


def validate_rust_workspace(workspace: Path, manifest_path: str, package: str) -> None:
    """Validate Rust Workspace structure, [workspace], target cdylib, and dependency closure."""

    if not workspace.is_dir():
        raise RustWorkspaceError(f"Rust Workspace directory does not exist: {workspace}")
    manifest = validate_manifest_path(manifest_path)
    target_package = validate_package_name(package)

    root_manifest_file = workspace / Path(*manifest.parts)
    if not root_manifest_file.is_file():
        raise RustWorkspaceError(f"manifestPath does not exist in the workspace: {manifest_path}")
    if not root_manifest_file.with_name("Cargo.lock").is_file():
        raise RustWorkspaceError(
            "Rust Workspace must include Cargo.lock next to the root Cargo.toml"
        )

    files, manifests, root_inline_workspace = _collect_workspace_manifests(workspace, manifest)
    root = manifests.get(manifest)
    if root is None:
        raise RustWorkspaceError(f"manifestPath was not found: {manifest.as_posix()}")
    _validate_root_workspace_table(root, root_inline_workspace, manifest.as_posix())
    _validate_root_source_overrides(root, manifest.as_posix())

    selected_paths = [
        path for path, document in manifests.items() if _package_name(document) == target_package
    ]
    if len(selected_paths) != 1:
        raise RustWorkspaceError(
            f"Target package {target_package} must exist exactly once in the Workspace"
        )
    selected_path = selected_paths[0]
    selected = manifests[selected_path]
    _validate_cdylib(selected, target_package)

    root_directory = manifest.parent
    workspace_table = root.get("workspace")
    workspace_dependencies = (
        workspace_table.get("dependencies") if isinstance(workspace_table, dict) else None
    )
    if workspace_dependencies is not None and not isinstance(workspace_dependencies, dict):
        raise RustWorkspaceError("Cargo workspace.dependencies must be a table")

    queue: deque[PurePosixPath] = deque([selected_path])
    visited: set[PurePosixPath] = set()
    declares_room_sdk = False

    while queue:
        current_path = queue.popleft()
        if current_path in visited:
            continue
        visited.add(current_path)
        current_manifest = manifests.get(current_path)
        if current_manifest is None:
            raise RustWorkspaceError(
                f"Local dependency manifest is missing: {current_path.as_posix()}"
            )
        _ensure_inside_workspace_root(root_directory, current_path)
        _validate_reachable_package(files, current_path, current_manifest)

        for dep_name, dep_spec in _runtime_dependencies(current_manifest):
            declared_optional = _dependency_is_optional(dep_spec)
            if _dependency_uses_workspace(dep_spec):
                if not isinstance(workspace_dependencies, dict) or dep_name not in workspace_dependencies:
                    raise RustWorkspaceError(f"Workspace dependency {dep_name} is not defined")
                resolved_spec = workspace_dependencies[dep_name]
                dep_owner = manifest
            else:
                resolved_spec = dep_spec
                dep_owner = current_path

            if (declared_optional or _dependency_is_optional(resolved_spec)) and not _dependency_is_enabled_by_default(
                current_manifest, dep_name
            ):
                continue
            if dep_name == "cysj-room-sdk":
                declares_room_sdk = True
                continue

            dep_path = _dependency_path(resolved_spec)
            if dep_path is not None:
                dep_manifest = _resolve_dependency_manifest(dep_owner, dep_path)
                dep_document = manifests.get(dep_manifest)
                if dep_document is None:
                    raise RustWorkspaceError(
                        f"Local dependency is outside the source package: {dep_manifest.as_posix()}"
                    )
                expected_name = _dependency_package_name(dep_name, resolved_spec)
                if _package_name(dep_document) != expected_name:
                    raise RustWorkspaceError(
                        f"Local dependency {dep_name} package name does not match"
                    )
                queue.append(dep_manifest)
            else:
                _validate_external_dependency_source(dep_name, resolved_spec)

    if not declares_room_sdk:
        raise RustWorkspaceError("Target Workspace does not declare cysj-room-sdk")


def parse_toml(text: str, source_name: str = "Cargo.toml") -> dict[str, Any]:
    """Parse a Cargo.toml document using stdlib tomllib on Python 3.11+ or a pure-Python fallback on 3.9-3.10."""

    if _tomllib is not None:
        try:
            parsed = _tomllib.loads(text)
        except Exception as error:
            raise RustWorkspaceError(f"Unable to parse {source_name}: {error}") from error
        if not isinstance(parsed, dict):
            raise RustWorkspaceError(f"Unable to parse {source_name}: root must be a table")
        return parsed
    try:
        return _parse_toml_fallback(text)
    except ValueError as error:
        raise RustWorkspaceError(f"Unable to parse {source_name}: {error}") from error


def _parse_toml_with_workspace_kind(text: str, source_name: str) -> tuple[dict[str, Any], bool]:
    """Parse Cargo.toml and report whether top-level `workspace` was declared as an inline table."""

    parsed = parse_toml(text, source_name)
    if not isinstance(parsed.get("workspace"), dict):
        return parsed, False
    try:
        parser = _TomlParser(text)
        fallback_root = parser.parse()
        return parsed, parser.is_inline_table(fallback_root.get("workspace"))
    except ValueError:
        return parsed, False


def _collect_workspace_manifests(
    workspace: Path,
    root_manifest: PurePosixPath,
) -> tuple[set[PurePosixPath], dict[PurePosixPath, dict[str, Any]], bool]:
    """Walk the non-excluded workspace tree, enforce archive safety rules, and parse Cargo.toml files."""

    files: set[PurePosixPath] = set()
    manifests: dict[PurePosixPath, dict[str, Any]] = {}
    root_inline_workspace = False

    for root, directories, file_names in os.walk(workspace, topdown=True, followlinks=False):
        root_path = Path(root)
        kept_directories: list[str] = []
        for name in sorted(directories):
            path = root_path / name
            if name in EXCLUDED_DIRECTORIES:
                continue
            if path.is_symlink():
                raise RustWorkspaceError(
                    f"Workspace cannot contain symbolic links: {path.relative_to(workspace).as_posix()}"
                )
            kept_directories.append(name)
        directories[:] = kept_directories

        for name in sorted(file_names):
            path = root_path / name
            relative_str = path.relative_to(workspace).as_posix()
            if name in EXCLUDED_FILES:
                continue
            if name == "build.rs":
                raise RustWorkspaceError(
                    f"Workspace cannot contain a user-provided build.rs: {relative_str}"
                )
            file_stat = path.lstat()
            if stat.S_ISLNK(file_stat.st_mode):
                raise RustWorkspaceError(
                    f"Workspace cannot contain symbolic links: {relative_str}"
                )
            if not stat.S_ISREG(file_stat.st_mode):
                raise RustWorkspaceError(
                    f"Workspace cannot contain special files: {relative_str}"
                )
            if file_stat.st_nlink > 1:
                raise RustWorkspaceError(
                    f"Workspace cannot contain hard links: {relative_str}"
                )
            if len(relative_str.encode("utf-8")) > MAX_PATH_BYTES:
                raise RustWorkspaceError(
                    f"Source path exceeds {MAX_PATH_BYTES} bytes: {relative_str}"
                )
            rel_path = PurePosixPath(relative_str)
            files.add(rel_path)
            if name == "Cargo.toml":
                text = _read_utf8(path, relative_str)
                if rel_path == root_manifest:
                    manifests[rel_path], root_inline_workspace = _parse_toml_with_workspace_kind(
                        text, relative_str
                    )
                else:
                    manifests[rel_path] = parse_toml(text, relative_str)

    return files, manifests, root_inline_workspace


def _read_utf8(path: Path, display_path: str) -> str:
    """Read a manifest file as UTF-8 (accepting an optional UTF-8 BOM)."""

    try:
        return path.read_text(encoding="utf-8-sig")
    except UnicodeDecodeError as error:
        raise RustWorkspaceError(f"{display_path} is not UTF-8") from error
    except OSError as error:
        raise RustWorkspaceError(f"Unable to read {display_path}: {error}") from error


def _validate_root_workspace_table(
    document: dict[str, Any],
    inline_workspace: bool,
    manifest_path: str,
) -> None:
    """Require a standard [workspace] table (matching the server Cargo policy)."""

    workspace = document.get("workspace")
    if not isinstance(workspace, dict) or inline_workspace:
        raise RustWorkspaceError(missing_workspace_message(manifest_path))


def _validate_root_source_overrides(document: dict[str, Any], manifest_path: str) -> None:
    """Reject root Cargo source overrides that bypass allowlisted dependencies."""

    if "patch" in document:
        raise RustWorkspaceError(
            f"Workspace root manifest cannot override dependency sources with [patch]: {manifest_path}"
        )
    if "replace" in document:
        raise RustWorkspaceError(
            f"Workspace root manifest cannot override dependency sources with [replace]: {manifest_path}"
        )


def _package_name(document: dict[str, Any]) -> Optional[str]:
    """Return [package].name if declared as a string."""

    package = document.get("package")
    if isinstance(package, dict):
        name = package.get("name")
        if isinstance(name, str):
            return name
    return None


def _validate_cdylib(document: dict[str, Any], package: str) -> None:
    """Require the target package to declare a non-proc-macro cdylib [lib]."""

    library = document.get("lib")
    if not isinstance(library, dict):
        raise RustWorkspaceError(f"Target package {package} must declare [lib]")
    crate_types = library.get("crate-type")
    if not isinstance(crate_types, list):
        raise RustWorkspaceError(
            f'Target package {package} must declare [lib] crate-type=["cdylib"]'
        )
    if not any(item == "cdylib" for item in crate_types):
        raise RustWorkspaceError(f"Target package {package} must produce a cdylib")
    if library.get("proc-macro") is True:
        raise RustWorkspaceError("Room package cannot be a proc-macro")


def _ensure_inside_workspace_root(root_directory: PurePosixPath, manifest_path: PurePosixPath) -> None:
    """Ensure every reachable package manifest lies under the root manifest directory."""

    if root_directory == PurePosixPath("."):
        return
    try:
        manifest_path.parent.relative_to(root_directory)
    except ValueError as error:
        raise RustWorkspaceError(
            "Local Room dependencies must be inside the Workspace root"
        ) from error


def _validate_reachable_package(
    files: set[PurePosixPath],
    manifest_path: PurePosixPath,
    document: dict[str, Any],
) -> None:
    """Reject user build scripts, build-dependencies, and proc-macros in reachable packages."""

    build_rs = (
        PurePosixPath("build.rs")
        if manifest_path.parent == PurePosixPath(".")
        else manifest_path.parent / "build.rs"
    )
    package = document.get("package")
    has_package_build = isinstance(package, dict) and "build" in package
    if build_rs in files or has_package_build:
        raise RustWorkspaceError(
            f"Room dependency closure cannot contain build.rs: {manifest_path.as_posix()}"
        )
    library = document.get("lib")
    if isinstance(library, dict) and library.get("proc-macro") is True:
        raise RustWorkspaceError(
            f"Room dependency closure cannot contain user proc-macros: {manifest_path.as_posix()}"
        )
    if "build-dependencies" in document:
        raise RustWorkspaceError(
            f"Room dependency closure cannot contain build-dependencies: {manifest_path.as_posix()}"
        )


def _runtime_dependencies(document: dict[str, Any]) -> list[tuple[str, Any]]:
    """Collect [dependencies] and [target.*.dependencies], rejecting target build-dependencies."""

    output: list[tuple[str, Any]] = []
    _append_dependency_table(document.get("dependencies"), output)
    targets = document.get("target")
    if isinstance(targets, dict):
        for target_table in targets.values():
            if not isinstance(target_table, dict):
                continue
            _append_dependency_table(target_table.get("dependencies"), output)
            if "build-dependencies" in target_table:
                raise RustWorkspaceError(
                    "Room dependency closure cannot contain target build-dependencies"
                )
    return output


def _append_dependency_table(table: Any, output: list[tuple[str, Any]]) -> None:
    """Append entries from one Cargo dependency table."""

    if table is None:
        return
    if not isinstance(table, dict):
        raise RustWorkspaceError("Cargo dependencies must be a table")
    for name, value in table.items():
        output.append((str(name), value))


def _dependency_uses_workspace(spec: Any) -> bool:
    return isinstance(spec, dict) and spec.get("workspace") is True


def _dependency_is_optional(spec: Any) -> bool:
    return isinstance(spec, dict) and spec.get("optional") is True


def _dependency_path(spec: Any) -> Optional[str]:
    if isinstance(spec, dict):
        value = spec.get("path")
        if isinstance(value, str):
            return value
    return None


def _dependency_package_name(name: str, spec: Any) -> str:
    if isinstance(spec, dict):
        renamed = spec.get("package")
        if isinstance(renamed, str):
            return renamed
    return name


def _dependency_is_enabled_by_default(document: dict[str, Any], dependency_name: str) -> bool:
    """Check whether an optional dependency is enabled by the default feature closure."""

    features = document.get("features")
    if not isinstance(features, dict):
        return False
    if "default" not in features:
        return False
    default_features = features["default"]
    if not isinstance(default_features, list):
        raise RustWorkspaceError("Cargo features.default must be an array")

    queue: deque[str] = deque()
    for entry in default_features:
        if not isinstance(entry, str):
            raise RustWorkspaceError("Cargo feature entry must be a string")
        queue.append(entry)

    visited: set[str] = set()
    while queue:
        feature = queue.popleft()
        if feature in visited:
            continue
        visited.add(feature)
        direct = feature[4:] if feature.startswith("dep:") else feature
        direct = re.split(r"[/?]", direct, maxsplit=1)[0]
        if direct == dependency_name:
            return True
        children = features.get(feature)
        if children is None:
            continue
        if not isinstance(children, list):
            raise RustWorkspaceError(f"Cargo feature {feature} must be an array")
        for child in children:
            if not isinstance(child, str):
                raise RustWorkspaceError(f"Cargo feature {feature} entry must be a string")
            queue.append(child)
    return False


def _resolve_dependency_manifest(manifest_path: PurePosixPath, dependency_path: str) -> PurePosixPath:
    """Resolve a local path dependency to its archive-relative Cargo.toml path."""

    if "\\" in dependency_path:
        raise RustWorkspaceError(f"Local dependency path escapes the source package: {dependency_path}")
    raw = PurePosixPath(dependency_path)
    if raw.is_absolute():
        raise RustWorkspaceError(f"Local dependency path escapes the source package: {dependency_path}")
    base_parts = [] if manifest_path.parent == PurePosixPath(".") else list(manifest_path.parent.parts)
    normalized: list[str] = list(base_parts)
    for part in raw.parts:
        if part in ("", "."):
            continue
        if part == "..":
            if not normalized:
                raise RustWorkspaceError(
                    f"Local dependency path escapes the source package: {dependency_path}"
                )
            normalized.pop()
        else:
            normalized.append(part)
    if normalized and normalized[-1] == "Cargo.toml":
        return PurePosixPath(*normalized)
    return PurePosixPath(*normalized, "Cargo.toml")


def _validate_external_dependency_source(name: str, spec: Any) -> None:
    """Reject Git and custom registry dependency sources."""

    if isinstance(spec, dict) and ("git" in spec or "registry" in spec):
        raise RustWorkspaceError(f"Room dependency {name} cannot use Git or a custom registry")


class _TomlParser:
    """Minimal stdlib-only TOML 1.0 parser for Cargo.toml compatibility on Python 3.9 and 3.10."""

    def __init__(self, text: str) -> None:
        self._text = text
        self._length = len(text)
        self._pos = 0
        self._explicit_tables: set[int] = set()
        self._dotted_tables: set[int] = set()
        self._inline_tables: set[int] = set()

    def is_inline_table(self, value: Any) -> bool:
        return isinstance(value, dict) and id(value) in self._inline_tables

    def parse(self) -> dict[str, Any]:
        root: dict[str, Any] = {}
        current = root
        while True:
            self._skip_ws_and_comments(allow_newlines=True)
            if self._pos >= self._length:
                break
            if self._text[self._pos] == "[":
                is_array = self._text.startswith("[[", self._pos)
                self._pos += 2 if is_array else 1
                self._skip_horizontal_ws()
                keys = self._parse_key_path()
                self._skip_horizontal_ws()
                closing = "]]" if is_array else "]"
                if not self._text.startswith(closing, self._pos):
                    raise ValueError(f"Expected '{closing}' at offset {self._pos}")
                self._pos += len(closing)
                self._expect_line_end()
                current = self._select_table(root, keys, is_array=is_array)
            else:
                keys = self._parse_key_path()
                self._skip_horizontal_ws()
                if self._pos >= self._length or self._text[self._pos] != "=":
                    raise ValueError(f"Expected '=' at offset {self._pos}")
                self._pos += 1
                self._skip_horizontal_ws()
                value = self._parse_value()
                self._expect_line_end()
                self._assign(current, keys, value)
        return root

    def _skip_horizontal_ws(self) -> None:
        while self._pos < self._length and self._text[self._pos] in (" ", "\t"):
            self._pos += 1

    def _skip_ws_and_comments(self, *, allow_newlines: bool) -> None:
        while self._pos < self._length:
            ch = self._text[self._pos]
            if ch in (" ", "\t"):
                self._pos += 1
            elif allow_newlines and ch in ("\r", "\n"):
                self._pos += 1
            elif ch == "#":
                while self._pos < self._length and self._text[self._pos] != "\n":
                    self._pos += 1
            else:
                break

    def _expect_line_end(self) -> None:
        self._skip_horizontal_ws()
        if self._pos < self._length and self._text[self._pos] == "#":
            while self._pos < self._length and self._text[self._pos] != "\n":
                self._pos += 1
        if self._pos >= self._length:
            return
        if self._text[self._pos] == "\r":
            self._pos += 1
        if self._pos < self._length and self._text[self._pos] == "\n":
            self._pos += 1
            return
        raise ValueError(f"Unexpected trailing token at offset {self._pos}")

    def _parse_key_path(self) -> list[str]:
        keys = [self._parse_single_key()]
        while True:
            self._skip_horizontal_ws()
            if self._pos < self._length and self._text[self._pos] == ".":
                self._pos += 1
                self._skip_horizontal_ws()
                keys.append(self._parse_single_key())
            else:
                break
        return keys

    def _parse_single_key(self) -> str:
        if self._pos >= self._length:
            raise ValueError("Unexpected end of input while reading key")
        ch = self._text[self._pos]
        if ch == '"':
            return self._parse_basic_string()
        if ch == "'":
            return self._parse_literal_string()
        match = BARE_KEY_PATTERN.match(self._text, self._pos)
        if not match:
            raise ValueError(f"Invalid key at offset {self._pos}")
        self._pos = match.end()
        return match.group(0)

    def _parse_value(self) -> Any:
        if self._pos >= self._length:
            raise ValueError("Unexpected end of input while reading value")
        if self._text.startswith('"""', self._pos):
            return self._parse_multiline_basic_string()
        if self._text.startswith("'''", self._pos):
            return self._parse_multiline_literal_string()
        ch = self._text[self._pos]
        if ch == '"':
            return self._parse_basic_string()
        if ch == "'":
            return self._parse_literal_string()
        if ch == "[":
            return self._parse_array()
        if ch == "{":
            return self._parse_inline_table()
        return self._parse_scalar()

    def _parse_basic_string(self) -> str:
        self._pos += 1
        chars: list[str] = []
        while self._pos < self._length:
            ch = self._text[self._pos]
            if ch == '"':
                self._pos += 1
                return "".join(chars)
            if ch == "\\":
                self._pos += 1
                chars.append(self._parse_escape())
            elif ch in ("\r", "\n"):
                raise ValueError(f"Unterminated string at offset {self._pos}")
            else:
                chars.append(ch)
                self._pos += 1
        raise ValueError("Unterminated basic string")

    def _parse_multiline_basic_string(self) -> str:
        self._pos += 3
        if self._text.startswith("\r\n", self._pos):
            self._pos += 2
        elif self._text.startswith("\n", self._pos):
            self._pos += 1
        chars: list[str] = []
        while self._pos < self._length:
            if self._text.startswith('"""', self._pos):
                run_end = self._pos
                while run_end < self._length and self._text[run_end] == '"':
                    run_end += 1
                quote_count = run_end - self._pos
                if quote_count > 5:
                    raise ValueError(f"Too many consecutive quotes at offset {self._pos}")
                chars.append('"' * (quote_count - 3))
                self._pos = run_end
                return "".join(chars)
            ch = self._text[self._pos]
            if ch == "\\":
                self._pos += 1
                if self._pos < self._length and self._text[self._pos] in (" ", "\t", "\r", "\n"):
                    while self._pos < self._length and self._text[self._pos] in (" ", "\t", "\r", "\n"):
                        self._pos += 1
                else:
                    chars.append(self._parse_escape())
            else:
                chars.append(ch)
                self._pos += 1
        raise ValueError("Unterminated multiline basic string")

    def _parse_escape(self) -> str:
        if self._pos >= self._length:
            raise ValueError("Unterminated escape sequence")
        ch = self._text[self._pos]
        self._pos += 1
        simple = {
            "b": "\b",
            "t": "\t",
            "n": "\n",
            "f": "\f",
            "r": "\r",
            '"': '"',
            "\\": "\\",
        }
        if ch in simple:
            return simple[ch]
        if ch in ("u", "U"):
            width = 4 if ch == "u" else 8
            digits = self._text[self._pos : self._pos + width]
            if len(digits) != width:
                raise ValueError("Invalid unicode escape")
            self._pos += width
            return chr(int(digits, 16))
        raise ValueError(f"Unsupported escape \\{ch}")

    def _parse_literal_string(self) -> str:
        self._pos += 1
        start = self._pos
        while self._pos < self._length:
            ch = self._text[self._pos]
            if ch == "'":
                result = self._text[start : self._pos]
                self._pos += 1
                return result
            if ch in ("\r", "\n"):
                raise ValueError(f"Unterminated literal string at offset {self._pos}")
            self._pos += 1
        raise ValueError("Unterminated literal string")

    def _parse_multiline_literal_string(self) -> str:
        self._pos += 3
        if self._text.startswith("\r\n", self._pos):
            self._pos += 2
        elif self._text.startswith("\n", self._pos):
            self._pos += 1
        end = self._text.find("'''", self._pos)
        if end < 0:
            raise ValueError("Unterminated multiline literal string")
        run_end = end
        while run_end < self._length and self._text[run_end] == "'":
            run_end += 1
        quote_count = run_end - end
        if quote_count > 5:
            raise ValueError(f"Too many consecutive single quotes at offset {end}")
        result = self._text[self._pos : end] + ("'" * (quote_count - 3))
        self._pos = run_end
        return result

    def _parse_array(self) -> list[Any]:
        self._pos += 1
        items: list[Any] = []
        while True:
            self._skip_ws_and_comments(allow_newlines=True)
            if self._pos >= self._length:
                raise ValueError("Unterminated array")
            if self._text[self._pos] == "]":
                self._pos += 1
                return items
            items.append(self._parse_value())
            self._skip_ws_and_comments(allow_newlines=True)
            if self._pos < self._length and self._text[self._pos] == ",":
                self._pos += 1
                continue
            if self._pos < self._length and self._text[self._pos] == "]":
                self._pos += 1
                return items
            raise ValueError(f"Expected ',' or ']' in array at offset {self._pos}")

    def _parse_inline_table(self) -> dict[str, Any]:
        self._pos += 1
        table: dict[str, Any] = {}
        self._inline_tables.add(id(table))
        self._skip_horizontal_ws()
        if self._pos < self._length and self._text[self._pos] == "}":
            self._pos += 1
            return table
        while True:
            self._skip_horizontal_ws()
            if self._pos >= self._length:
                raise ValueError("Unterminated inline table")
            keys = self._parse_key_path()
            self._skip_horizontal_ws()
            if self._pos >= self._length or self._text[self._pos] != "=":
                raise ValueError(f"Expected '=' in inline table at offset {self._pos}")
            self._pos += 1
            self._skip_horizontal_ws()
            value = self._parse_value()
            self._assign(table, keys, value, allow_inline_root=True)
            self._skip_horizontal_ws()
            if self._pos < self._length and self._text[self._pos] == ",":
                self._pos += 1
                self._skip_horizontal_ws()
                if self._pos < self._length and self._text[self._pos] == "}":
                    raise ValueError(f"Trailing comma is not allowed in inline table at offset {self._pos}")
                continue
            if self._pos < self._length and self._text[self._pos] == "}":
                self._pos += 1
                return table
            raise ValueError(f"Expected ',' or '}}' in inline table at offset {self._pos}")

    def _parse_scalar(self) -> Any:
        start = self._pos
        while self._pos < self._length and self._text[self._pos] not in (" ", "\t", "\r", "\n", ",", "]", "}", "#"):
            self._pos += 1
        token = self._text[start : self._pos]
        if not token:
            raise ValueError(f"Expected value at offset {self._pos}")
        if token == "true":
            return True
        if token == "false":
            return False
        if TOML_INT_DEC_PATTERN.fullmatch(token):
            return int(token.replace("_", ""), 10)
        if TOML_INT_HEX_PATTERN.fullmatch(token):
            return int(token.replace("_", ""), 16)
        if TOML_INT_OCT_PATTERN.fullmatch(token):
            return int(token.replace("_", ""), 8)
        if TOML_INT_BIN_PATTERN.fullmatch(token):
            return int(token.replace("_", ""), 2)
        if TOML_FLOAT_PATTERN.fullmatch(token):
            return float(token.replace("_", ""))
        # TOML 1.0 permits a single space between date and time in RFC 3339 timestamps.
        if (
            len(token) == 10
            and TOML_DATETIME_PATTERN.fullmatch(token)
            and self._pos + 1 < self._length
            and self._text[self._pos] == " "
            and self._text[self._pos + 1].isdigit()
        ):
            saved = self._pos
            self._pos += 1
            time_start = self._pos
            while self._pos < self._length and self._text[self._pos] not in (" ", "\t", "\r", "\n", ",", "]", "}", "#"):
                self._pos += 1
            candidate = f"{token} {self._text[time_start : self._pos]}"
            if TOML_DATETIME_PATTERN.fullmatch(candidate):
                return candidate
            self._pos = saved
        if TOML_DATETIME_PATTERN.fullmatch(token):
            return token
        raise ValueError(f"Invalid TOML scalar '{token}' at offset {start}")

    def _select_table(self, root: dict[str, Any], keys: list[str], *, is_array: bool) -> dict[str, Any]:
        target: Any = root
        for key in keys[:-1]:
            if key not in target:
                target[key] = {}
            nxt = target[key]
            if isinstance(nxt, list):
                if not nxt or not isinstance(nxt[-1], dict):
                    raise ValueError(f"Invalid table path at '{key}'")
                target = nxt[-1]
            elif isinstance(nxt, dict):
                if id(nxt) in self._inline_tables:
                    raise ValueError(f"Cannot extend inline table '{key}'")
                target = nxt
            else:
                raise ValueError(f"Conflicting table key '{key}'")
        leaf = keys[-1]
        if is_array:
            existing = target.get(leaf)
            if existing is None:
                entry: dict[str, Any] = {}
                target[leaf] = [entry]
                self._explicit_tables.add(id(entry))
                return entry
            if not isinstance(existing, list):
                raise ValueError(f"Conflicting array table key '{leaf}'")
            entry = {}
            existing.append(entry)
            self._explicit_tables.add(id(entry))
            return entry
        existing = target.get(leaf)
        if existing is None:
            entry = {}
            target[leaf] = entry
            self._explicit_tables.add(id(entry))
            return entry
        if not isinstance(existing, dict):
            raise ValueError(f"Conflicting table key '{leaf}'")
        if id(existing) in self._inline_tables:
            raise ValueError(f"Cannot extend inline table '{leaf}'")
        if id(existing) in self._explicit_tables or id(existing) in self._dotted_tables:
            raise ValueError(f"Duplicate table header '{leaf}'")
        self._explicit_tables.add(id(existing))
        return existing

    def _assign(
        self,
        target: dict[str, Any],
        keys: list[str],
        value: Any,
        *,
        allow_inline_root: bool = False,
    ) -> None:
        current = target
        for index, key in enumerate(keys[:-1]):
            if index > 0 or not allow_inline_root:
                if id(current) in self._inline_tables:
                    raise ValueError(f"Cannot extend inline table with dotted key '{key}'")
            nxt = current.get(key)
            if nxt is None:
                nxt = {}
                current[key] = nxt
                self._dotted_tables.add(id(nxt))
            elif not isinstance(nxt, dict):
                raise ValueError(f"Conflicting dotted key '{key}'")
            elif id(nxt) in self._inline_tables:
                raise ValueError(f"Cannot extend inline table with dotted key '{key}'")
            current = nxt
        if (len(keys) > 1 or not allow_inline_root) and id(current) in self._inline_tables:
            raise ValueError(f"Cannot extend inline table with key '{keys[-1]}'")
        leaf = keys[-1]
        if leaf in current:
            raise ValueError(f"Duplicate key '{leaf}'")
        current[leaf] = value


def _parse_toml_fallback(text: str) -> dict[str, Any]:
    """Parse TOML without Python 3.11+ tomllib."""

    return _TomlParser(text).parse()
