"""Pre-deploy static guard for TypeScript Room onRestore state initialization."""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Optional

from .config import ConfigError
from .typescript_room import _ancestor_dirs_within_project, _find_room_sdk_types_entry

ON_RESTORE_ERROR_CODE = "ROOM_ON_RESTORE_UNINITIALIZED_STATE"
ON_RESTORE_WARNING_CODE = "ROOM_ON_RESTORE_ADVISORY"
_GUARD_SCRIPT = Path(__file__).resolve().parent / "on_restore_guard.mjs"
_EXCLUDED_DIRS = frozenset({"node_modules", "target", "vendor"})

_KNOWN_NON_INIT_ROOM_METHODS = frozenset(
    {
        "log",
        "broadcast",
        "broadcastJson",
        "broadcastOn",
        "broadcastJsonOn",
        "patchState",
        "lockRoom",
        "releaseRoom",
        "disconnect",
        "random",
        "randomInt",
        "randomUint64",
        "unixTimeMillis",
        "runAsync",
        "onMessage",
        "cloudEnqueue",
        "cloudReadCurrent",
        "cloudReadManyCurrent",
        "cloudFlush",
        "cloudLoadSnapshot",
        "doOrder",
        "doOrderV2",
        "fulfill",
        "readConfig",
        "requestRoomSwitch",
        "pollRoomSwitch",
        "discardGameDataGeneration",
        "configureGameLifecycle",
        "configureManagedQueue",
    }
)

_ON_RESTORE_METHOD_RE = re.compile(
    r"(?:^|[;\n}])\s*(?:(?:public|protected|private|override)\s+)*(?P<name>onRestore)\s*\((?P<params>[^)]*)\)\s*(?::[^{=]+)?\{"
)
_ON_RESTORE_ARROW_RE = re.compile(
    r"(?:^|[;\n}])\s*(?:(?:public|protected|private|override|readonly)\s+)*(?P<name>onRestore)\s*=\s*\((?P<params>[^)]*)\)\s*(?::[^=]+)?=>\s*\{"
)
_SUPER_ON_RESTORE_RE = re.compile(
    r"\bsuper\s*(?:\.\s*onRestore|\[\s*['\"]onRestore['\"]\s*\])\s*\("
    r"|\bprototype\s*\.\s*onRestore\s*\.\s*(?:call|apply)\s*\(\s*this\b"
)
_THIS_STATE_ASSIGN_RE = re.compile(r"\bthis\s*\.\s*state\s*(?:\?\?=|\|\|=|=(?!=))")
_THIS_SET_STATE_RE = re.compile(r"\bthis\s*\.\s*setState\s*\(")
_THIS_STATE_UNSAFE_READ_RE = re.compile(
    r"(?<!\?)\bthis\s*\.\s*state\s*(?:\.(?!\.)|\[)"
    r"|\bObject\s*\.\s*(?:keys|values|entries|getOwnPropertyNames|assign)\s*\(\s*this\s*\.\s*state\b"
    r"|\.\.\.\s*this\s*\.\s*state\b"
    r"|\}\s*=\s*this\s*\.\s*state\b"
    r"|\]\s*=\s*this\s*\.\s*state\b"
    r"|\bin\s+this\s*\.\s*state\b"
)
_DYNAMIC_INIT_RE = re.compile(
    r"\bObject\s*\.\s*assign\s*\(\s*this\b(?!\s*(?:\.|\?\.|\[))"
    r"|\bReflect\s*\.\s*set\s*\(\s*this\b(?!\s*(?:\.|\?\.|\[))"
    r"|\bthis\s*\[\s*[^'\"\]]+\s*\]\s*(?:=|\()"
    r"|\bsuper\s*\.\s*(?!onRestore\b)[A-Za-z_$][A-Za-z0-9_$]*\s*\("
    r"|\bsuper\s*\[\s*[^'\"\]]+\s*\]\s*\("
    r"|\b(?!logicOf\b|call\b|apply\b)[A-Za-z_$][A-Za-z0-9_$]*\s*\([^)]*(?<![.\w$])this\b(?!\s*(?:\.|\?\.|\[))"
)
_THIS_METHOD_CALL_RE = re.compile(r"\bthis\s*\.\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*\(")
_CONDITIONAL_GUARD_RE = re.compile(
    r"\bif\s*\(\s*(?:!\s*this\s*\.\s*state\b|this\s*\.\s*state\s*===?\s*(?:undefined|null)\b)"
)
_POSITIVE_IF_STATE_GUARD_RE = re.compile(
    r"\bif\s*\(\s*(?:"
    r"Boolean\s*\(\s*this\s*\.\s*state\s*\)"
    r"|typeof\s+this\s*\.\s*state\s*!==?\s*['\"]undefined['\"]"
    r"|this\s*\.\s*state\s*!==?\s*(?:undefined|null)\b"
    r"|this\s*\.\s*state\b(?=\s*(?:\)|&&|\|\|))"
    r")"
)
_INLINE_AND_STATE_GUARD_RE = re.compile(
    r"\bthis\s*\.\s*state\s*&&"
)
_PREINIT_STATE_FIELD_RE = re.compile(
    r"(?:^|[;\n}])\s*(?:(?:public|protected|private|override|readonly)\s+)*state\s*(?::(?:[^{};=]+|\{[^{}]*\})+)?=\s*(?!=)"
)
_CONSTRUCTOR_RE = re.compile(
    r"(?:^|[;\n}])\s*(?:(?:public|protected|private)\s+)*constructor\s*\([^)]*\)\s*\{"
)
_ANY_BRANCH_RE = re.compile(r"\b(?:if|switch|try)\b")
_IMPORT_SDK_ROOM_RE = re.compile(
    r"""import\s+(?!type\b)(?:\{[^}]*\bRoom(?:\s+as\s+(?P<alias>[A-Za-z_$][A-Za-z0-9_$]*))?[^}]*\}|\*\s+as\s+(?P<ns>[A-Za-z_$][A-Za-z0-9_$]*))\s+from\s+['"]@cysj/room['"]"""
)


@dataclass(frozen=True)
class OnRestoreGuardReport:
    """Result of TypeScript Room onRestore validation."""

    mode: str
    errors: tuple[str, ...]
    warnings: tuple[str, ...]


def _collect_ts_files(source: Path) -> list[Path]:
    resolved = source.resolve()
    if resolved.is_file():
        return [resolved]
    files: list[Path] = []
    for path in sorted(resolved.rglob("*")):
        if not path.is_file():
            continue
        if path.suffix not in {".ts", ".js", ".mts", ".mjs"} or path.name.endswith(".d.ts"):
            continue
        rel = path.relative_to(resolved)
        if any(part.startswith(".") or part in _EXCLUDED_DIRS for part in rel.parts):
            continue
        files.append(path)
    return files


def _find_typescript_library(project_root: Path, source_dir: Path) -> Optional[Path]:
    for directory in _ancestor_dirs_within_project(project_root, source_dir):
        candidate = directory / "node_modules" / "typescript" / "lib" / "typescript.js"
        if candidate.is_file():
            return candidate.resolve()
    return None


def _run_ast_guard(
    node_exe: str,
    ts_lib: Path,
    files: list[Path],
    display_root: Path,
    sdk_root: Optional[Path],
) -> Optional[OnRestoreGuardReport]:
    if not _GUARD_SCRIPT.is_file():
        return None
    payload = {
        "tsPath": str(ts_lib),
        "files": [str(item) for item in files],
        "displayRoot": str(display_root.resolve()),
        "sdkRoot": str(sdk_root.resolve()) if sdk_root is not None else "",
    }
    with tempfile.TemporaryDirectory(prefix="builda-online-onrestore-") as temporary:
        request_file = Path(temporary) / "request.json"
        request_file.write_text(json.dumps(payload), encoding="utf-8")
        try:
            process = subprocess.run(
                [node_exe, str(_GUARD_SCRIPT), str(request_file)],
                cwd=display_root,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=30.0,
                check=False,
            )
        except (OSError, subprocess.TimeoutExpired):
            return None
    if process.returncode != 0 or not process.stdout.strip():
        return None
    try:
        parsed = json.loads(process.stdout)
    except ValueError:
        return None
    errors = tuple(
        str(item["message"])
        for item in parsed.get("errors") or []
        if isinstance(item, dict) and isinstance(item.get("message"), str)
    )
    warnings = tuple(
        str(item["message"])
        for item in parsed.get("warnings") or []
        if isinstance(item, dict) and isinstance(item.get("message"), str)
    )
    return OnRestoreGuardReport(mode="typescript-ast", errors=errors, warnings=warnings)


def _display_path(path: Path, display_root: Path) -> str:
    try:
        return path.resolve().relative_to(display_root.resolve()).as_posix()
    except ValueError:
        return path.as_posix()


def _extract_brace_block(text: str, open_brace: int) -> Optional[int]:
    depth = 0
    for idx in range(open_brace, len(text)):
        ch = text[idx]
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return idx
    return None


def _build_read_error(rel_path: str, line: int, helper_note: str = "") -> str:
    via = f" ({helper_note})" if helper_note else ""
    return (
        f"{ON_RESTORE_ERROR_CODE}: {rel_path}:{line}: onRestore reads this.state before it is initialized{via}. "
        "Migration and recovery run onRestore on a fresh Room instance without calling onCreate first, "
        "so this.state is undefined until restored. "
        "Fix: call super.onRestore(context, snapshot, reason) before reading or modifying this.state "
        "(or remove the onRestore override to use default JSON restore), "
        "or decode snapshot.data and assign this.state = ... (and this.context = context) before reading this.state."
    )


def _build_missing_init_error(rel_path: str, line: int) -> str:
    return (
        f"{ON_RESTORE_ERROR_CODE}: {rel_path}:{line}: onRestore overrides default checkpoint restore "
        "without calling super.onRestore(context, snapshot, reason) or assigning this.state. "
        "Migration and recovery run onRestore on a fresh Room instance without calling onCreate first, "
        "so this.state remains undefined after restore. "
        "Fix: call super.onRestore(context, snapshot, reason) at the start of onRestore "
        "(or remove the onRestore override to use default JSON restore), "
        "or decode snapshot.data and assign this.state = ... (and this.context = context)."
    )


def _build_advisory_warning(rel_path: str, line: int, detail: str) -> str:
    return (
        f"{ON_RESTORE_WARNING_CODE}: {rel_path}:{line}: {detail}. "
        "Verify that onRestore restores this.state via super.onRestore(context, snapshot, reason) "
        "or snapshot.data before reading this.state."
    )


def _find_class_method_body(class_body: str, method_name: str) -> Optional[tuple[int, str]]:
    pattern = re.compile(
        rf"(?:^|[;\n}}])\s*(?:(?:public|protected|private|override)\s+)*{re.escape(method_name)}\s*\([^)]*\)\s*(?::[^{{=]+)?\{{"
    )
    match = pattern.search(class_body)
    if match is None:
        return None
    open_brace = match.end() - 1
    close_brace = _extract_brace_block(class_body, open_brace)
    if close_brace is None:
        return None
    return open_brace + 1, class_body[open_brace + 1 : close_brace]


def _extract_second_param_ident(params_text: str) -> Optional[str]:
    parts = [item.strip() for item in params_text.split(",") if item.strip()]
    if len(parts) < 2:
        return None
    match = re.match(r"([A-Za-z_$][A-Za-z0-9_$]*)", parts[1])
    return match.group(1) if match else None


def _find_first_init_position(masked_body: str) -> Optional[int]:
    positions: list[int] = []
    for regex in (_SUPER_ON_RESTORE_RE, _THIS_STATE_ASSIGN_RE, _THIS_SET_STATE_RE):
        match = regex.search(masked_body)
        if match is not None:
            positions.append(match.start())
    return min(positions) if positions else None


def _blank_span(chars: list[str], start: int, end: int) -> None:
    for idx in range(start, min(end, len(chars))):
        if chars[idx] != "\n":
            chars[idx] = " "


def _match_balanced(text: str, open_idx: int, open_ch: str, close_ch: str) -> Optional[int]:
    depth = 0
    for idx in range(open_idx, len(text)):
        ch = text[idx]
        if ch == open_ch:
            depth += 1
        elif ch == close_ch:
            depth -= 1
            if depth == 0:
                return idx
    return None


def _find_assignment_rhs_end(masked_body: str, start: int) -> Optional[int]:
    """Find the end of a single assignment RHS, handling both semicolons and semicolon-free ASI newlines."""

    paren = 0
    bracket = 0
    brace = 0
    length = len(masked_body)
    idx = start
    while idx < length:
        ch = masked_body[idx]
        if ch == "(":
            paren += 1
        elif ch == ")":
            if paren == 0:
                return idx
            paren -= 1
        elif ch == "[":
            bracket += 1
        elif ch == "]":
            if bracket == 0:
                return idx
            bracket -= 1
        elif ch == "{":
            brace += 1
        elif ch == "}":
            if brace == 0:
                return idx
            brace -= 1
        elif paren == 0 and bracket == 0 and brace == 0:
            if ch == ";":
                return idx
            if ch == "\n":
                prev_cursor = idx - 1
                while prev_cursor >= start and masked_body[prev_cursor] in " \t\r":
                    prev_cursor -= 1
                prev_ch = masked_body[prev_cursor] if prev_cursor >= start else ""
                next_cursor = idx + 1
                while next_cursor < length and masked_body[next_cursor] in " \t\r\n":
                    next_cursor += 1
                next_ch = masked_body[next_cursor] if next_cursor < length else ""
                if prev_ch not in {"=", "+", "-", "*", "/", "%", "&", "|", "?", ":", ",", ".", ">"} and next_ch not in {".", "?", ":", "+", "-", "*", "/", "&", "|", ")", "]", "}"}:
                    return idx
        idx += 1
    if paren != 0 or bracket != 0 or brace != 0:
        return None
    return length


def _blank_positive_state_guards(masked_body: str) -> str:
    """Blank out positive `if (this.state ...)` then-branches and `this.state && ...` short-circuits, keeping offsets."""

    chars = list(masked_body)
    for match in _POSITIVE_IF_STATE_GUARD_RE.finditer(masked_body):
        open_paren = masked_body.find("(", match.start())
        if open_paren < 0:
            continue
        close_paren = _match_balanced(masked_body, open_paren, "(", ")")
        if close_paren is None:
            continue
        # Blank remainder of the condition after the guard (e.g. `&& this.state.round > 0`).
        _blank_span(chars, match.end(), close_paren)
        cursor = close_paren + 1
        while cursor < len(masked_body) and masked_body[cursor].isspace():
            cursor += 1
        if cursor >= len(masked_body):
            continue
        if masked_body[cursor] == "{":
            close_brace = _extract_brace_block(masked_body, cursor)
            if close_brace is not None:
                _blank_span(chars, cursor + 1, close_brace)
        else:
            stmt_end = _find_assignment_rhs_end(masked_body, cursor)
            if stmt_end is not None:
                _blank_span(chars, cursor, stmt_end)

    guarded = "".join(chars)
    chars = list(guarded)
    for match in _INLINE_AND_STATE_GUARD_RE.finditer(guarded):
        end = _find_assignment_rhs_end(guarded, match.end())
        if end is not None:
            _blank_span(chars, match.end(), end)
    return "".join(chars)


def _class_body_preinitializes_state(class_body: str) -> bool:
    """Return True when class_body has a `state = ...` field initializer or initializes `this.state` in constructor."""

    # Blank nested method bodies to check top-level class fields for `state = ...`.
    chars = list(class_body)
    brace_depth = 0
    for idx, ch in enumerate(class_body):
        if ch == "{":
            brace_depth += 1
            if brace_depth > 1:
                chars[idx] = " "
        elif ch == "}":
            if brace_depth > 1:
                chars[idx] = " "
            brace_depth = max(0, brace_depth - 1)
        elif brace_depth > 0 and ch != "\n":
            chars[idx] = " "
    top_level = "".join(chars)
    if _PREINIT_STATE_FIELD_RE.search(top_level):
        return True
    ctor = _CONSTRUCTOR_RE.search(class_body)
    if ctor is not None:
        close_brace = _extract_brace_block(class_body, ctor.end() - 1)
        if close_brace is not None:
            ctor_body = class_body[ctor.end() : close_brace]
            if _THIS_STATE_ASSIGN_RE.search(ctor_body) or _THIS_SET_STATE_RE.search(ctor_body):
                return True
    return False


def _run_python_fallback_guard(
    files: list[Path],
    display_root: Path,
    mask_fn: Callable[[str, str], str],
    class_bodies_fn: Callable[[str], list[tuple[int, str]]],
) -> OnRestoreGuardReport:
    """Conservative pure-Python fallback used only when local Node/TypeScript is unavailable."""

    errors: list[str] = []
    warnings: list[str] = []

    for path in files:
        try:
            content = path.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue
        masked = mask_fn(content, "typescript")
        if "@cysj/room" not in content:
            continue
        # Only inspect classes in files that actually import Room from @cysj/room to avoid unrelated classes.
        if not _IMPORT_SDK_ROOM_RE.search(content):
            continue
        rel = _display_path(path, display_root)
        for class_offset, class_body in class_bodies_fn(masked):
            match = _ON_RESTORE_METHOD_RE.search(class_body) or _ON_RESTORE_ARROW_RE.search(class_body)
            if match is None:
                continue
            open_brace = match.end() - 1
            close_brace = _extract_brace_block(class_body, open_brace)
            if close_brace is None:
                continue
            body_start = open_brace + 1
            body = class_body[body_start:close_brace]
            method_line = masked.count("\n", 0, class_offset + match.start("name")) + 1

            # Split class body excluding onRestore to check if the Room uses this.state elsewhere.
            other_body = class_body[: match.start()] + class_body[close_brace + 1 :]
            uses_state_elsewhere = bool(re.search(r"\bthis\s*\.\s*(?:state|setState)\b", other_body))
            preinitialized_state = _class_body_preinitializes_state(other_body)

            if preinitialized_state:
                snap_ident = _extract_second_param_ident(match.group("params"))
                uses_snap = bool(
                    _SUPER_ON_RESTORE_RE.search(body)
                    or (snap_ident and re.search(rf"\b{re.escape(snap_ident)}\b", body))
                    or re.search(r"\barguments\b", body)
                )
                if not uses_snap and not (re.search(r"\bthrow\b", body) and not re.search(r"\breturn\b", body)):
                    warnings.append(
                        _build_advisory_warning(
                            rel,
                            method_line,
                            "this.state is pre-initialized in a field or constructor, but onRestore never reads snapshot or calls super.onRestore, so migrated checkpoint state may be discarded",
                        )
                    )
                continue

            # Locate earliest initialization point inside onRestore (direct or 1-hop class helper).
            first_init_pos = _find_first_init_position(body)
            dynamic_match = _DYNAMIC_INIT_RE.search(body)
            dynamic_pos = dynamic_match.start() if dynamic_match else None

            # Inspect same-class helper calls in order before any direct init.
            helper_init_pos: Optional[int] = None
            helper_unknown_pos: Optional[int] = None
            helper_error: Optional[tuple[int, str, int]] = None
            scan_limit = first_init_pos if first_init_pos is not None else len(body)
            for call in _THIS_METHOD_CALL_RE.finditer(body, 0, scan_limit):
                helper_name = call.group(1)
                if helper_name in _KNOWN_NON_INIT_ROOM_METHODS or helper_name in {"setState", "onRestore"}:
                    continue
                if dynamic_pos is not None and call.start() > dynamic_pos:
                    break
                helper = _find_class_method_body(class_body, helper_name)
                if helper is None:
                    if helper_unknown_pos is None:
                        helper_unknown_pos = call.start()
                    break
                helper_body_offset, helper_body = helper
                h_init = _find_first_init_position(helper_body)
                h_prefix = helper_body[:h_init] if h_init is not None else helper_body
                h_read = _THIS_STATE_UNSAFE_READ_RE.search(_blank_positive_state_guards(h_prefix))
                if h_read is not None:
                    call_line = masked.count("\n", 0, class_offset + body_start + call.start()) + 1
                    helper_line = masked.count("\n", 0, class_offset + helper_body_offset + h_read.start()) + 1
                    helper_error = (call_line, helper_name, helper_line)
                    break
                if h_init is not None:
                    helper_init_pos = call.start()
                    break
                if _DYNAMIC_INIT_RE.search(helper_body):
                    helper_unknown_pos = call.start()
                    break

            effective_init_candidates = [pos for pos in (first_init_pos, helper_init_pos) if pos is not None]
            effective_init_pos = min(effective_init_candidates) if effective_init_candidates else None
            uncertain_candidates = [pos for pos in (dynamic_pos, helper_unknown_pos) if pos is not None]
            earliest_uncertain = min(uncertain_candidates) if uncertain_candidates else None

            # Check unsafe reads before initialization (skip if preceded by a dynamic/uncertain call).
            read_limit = effective_init_pos if effective_init_pos is not None else len(body)
            if earliest_uncertain is not None:
                read_limit = min(read_limit, earliest_uncertain)

            # Check if assignment RHS itself reads this.state (e.g. `this.state = { ...this.state }`).
            if first_init_pos is not None and first_init_pos == read_limit:
                assign_match = _THIS_STATE_ASSIGN_RE.match(body, first_init_pos)
                if assign_match is not None:
                    rhs_end = _find_assignment_rhs_end(body, assign_match.end())
                    if rhs_end is None:
                        warnings.append(
                            _build_advisory_warning(
                                rel,
                                method_line,
                                "cannot statically determine the end of the this.state assignment in onRestore",
                            )
                        )
                        continue
                    rhs_read = _THIS_STATE_UNSAFE_READ_RE.search(
                        _blank_positive_state_guards(body[assign_match.end() : rhs_end])
                    )
                    if rhs_read is not None:
                        line = masked.count("\n", 0, class_offset + body_start + assign_match.end() + rhs_read.start()) + 1
                        errors.append(_build_read_error(rel, line))
                        continue

            guarded_body = _blank_positive_state_guards(body)
            unsafe_read = _THIS_STATE_UNSAFE_READ_RE.search(guarded_body, 0, read_limit)
            if unsafe_read is not None:
                line = masked.count("\n", 0, class_offset + body_start + unsafe_read.start()) + 1
                errors.append(_build_read_error(rel, line))
                continue

            if helper_error is not None:
                call_line, helper_name, helper_line = helper_error
                errors.append(_build_read_error(rel, call_line, f"via helper method {helper_name} at {rel}:{helper_line}"))
                continue

            if earliest_uncertain is not None and (effective_init_pos is None or earliest_uncertain < effective_init_pos):
                line = masked.count("\n", 0, class_offset + body_start + earliest_uncertain) + 1
                warnings.append(
                    _build_advisory_warning(
                        rel,
                        line,
                        "dynamic or external initialization in onRestore cannot be statically verified",
                    )
                )
                continue

            if effective_init_pos is None:
                if re.search(r"\bthrow\b", body) and not re.search(r"\breturn\b", body):
                    continue
                if uses_state_elsewhere:
                    errors.append(_build_missing_init_error(rel, method_line))
                else:
                    warnings.append(
                        _build_advisory_warning(
                            rel,
                            method_line,
                            "onRestore overrides default checkpoint restore without calling super.onRestore or assigning this.state",
                        )
                    )
                continue

            # Initialized, but check if initialization sits inside a non-guard conditional branch.
            prefix_before_init = body[:effective_init_pos]
            if _ANY_BRANCH_RE.search(prefix_before_init) and not _CONDITIONAL_GUARD_RE.search(prefix_before_init):
                # Conservative warning only if there is a branch without a clear throw-guard.
                if "else" not in body and "throw" not in prefix_before_init:
                    warnings.append(
                        _build_advisory_warning(
                            rel,
                            method_line,
                            "this.state may be initialized only on some control-flow paths in onRestore",
                        )
                    )
                    continue

            # Initialized without super.onRestore and without reading snapshot parameter -> warning only.
            if not _SUPER_ON_RESTORE_RE.search(body) and helper_init_pos is None:
                snap_ident = _extract_second_param_ident(match.group("params"))
                uses_snap = bool(
                    (snap_ident and re.search(rf"\b{re.escape(snap_ident)}\b", body))
                    or re.search(r"\barguments\b", body)
                )
                if not uses_snap:
                    warnings.append(
                        _build_advisory_warning(
                            rel,
                            method_line,
                            "onRestore assigns this.state without reading snapshot, so migrated checkpoint state will be discarded",
                        )
                    )

    return OnRestoreGuardReport(
        mode="python-fallback",
        errors=tuple(errors),
        warnings=tuple(warnings),
    )


def validate_typescript_on_restore(
    project_root: Path,
    source: Path,
    *,
    display_root: Optional[Path] = None,
    mask_fn: Optional[Callable[[str, str], str]] = None,
    class_bodies_fn: Optional[Callable[[str], list[tuple[int, str]]]] = None,
) -> OnRestoreGuardReport:
    """Validate TypeScript Room onRestore overrides; raise ConfigError on definite errors and return warnings."""

    resolved_root = project_root.resolve()
    effective_display_root = (display_root or resolved_root).resolve()
    resolved_source = source.resolve()
    source_dir = resolved_source if resolved_source.is_dir() else resolved_source.parent
    files = _collect_ts_files(resolved_source)
    if not files:
        return OnRestoreGuardReport(mode="skipped", errors=(), warnings=())

    report: Optional[OnRestoreGuardReport] = None
    node_exe = shutil.which("node")
    ts_lib = _find_typescript_library(resolved_root, source_dir) if node_exe else None
    if node_exe and ts_lib is not None:
        sdk_entry = _find_room_sdk_types_entry(resolved_root, source_dir)
        sdk_root = sdk_entry.parent if sdk_entry is not None else None
        report = _run_ast_guard(node_exe, ts_lib, files, effective_display_root, sdk_root)

    if report is None:
        if mask_fn is None or class_bodies_fn is None:
            from .cli import _mask_source_literals, _typescript_room_class_bodies

            mask_fn = mask_fn or _mask_source_literals
            class_bodies_fn = class_bodies_fn or _typescript_room_class_bodies
        report = _run_python_fallback_guard(files, effective_display_root, mask_fn, class_bodies_fn)

    if report.errors:
        raise ConfigError("\n".join(report.errors))
    return report
