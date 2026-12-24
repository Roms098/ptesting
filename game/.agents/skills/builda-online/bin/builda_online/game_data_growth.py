"""Static preflight for Game Data objects that are written under one fixed key and keep growing."""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Optional

# Write calls on a Game Data objects structure. The first argument is the object key.
_TS_WRITE = re.compile(r"\.(set|create|update|compareExchange)(?:Async)?\(")
_RUST_WRITE = re.compile(r"\.(set|create|update|compare_exchange)(?:_async)?\(")
_TS_GAME_DATA = re.compile(r"\b(?:gameData|objects)\b")
_RUST_GAME_DATA = re.compile(r"\b(?:game_data|objects)\b")

# Operations that add elements to an array or map value.
_TS_GROWTH = (
    (re.compile(r"\.(?:push|unshift|concat)\("), "appends to an array"),
    (re.compile(r"\[\s*\.\.\.\(?[A-Za-z_$][\w$.?]*|,\s*\.\.\.[A-Za-z_$][\w$.?]*\s*\]"), "spreads an array and adds an element"),
    (re.compile(r"\{\s*\.\.\.[A-Za-z_$][\w$.?]*\s*,\s*\[[^\]]+\]\s*:"), "adds a computed key to a map"),
    (re.compile(r"\[[A-Za-z_$][\w$.]*\]\s*=(?!=)"), "adds a computed key to a map"),
)
_RUST_GROWTH = (
    (re.compile(r"\.(?:push|push_back|push_front|insert|extend|append)\("), "inserts into a collection"),
    (re.compile(r"\.entry\("), "inserts into a map"),
)

# Fixed key names that usually hold a collection which grows with players, trades or time.
_GROWING_NAME = re.compile(
    r"^(?:catalog|listings?|pending\w*|settlements?|history|logs?|cancel\w*|orders?|all\w*|"
    r"trades?|mail(?:box)?|inbox|events?|records?|entries|players|members|queue)$",
    re.IGNORECASE,
)

_VALUE_ARG = re.compile(r"\s*,\s*&?(?:mut\s+)?([A-Za-z_$][\w$.]*)")
REFERENCE = 'room-game-data.md "Size limits" and "Market recipe"'
_SPAN_LINES_BEFORE = 15
_SPAN_CHARS_AFTER = 2000


@dataclass(frozen=True)
class GrowthFinding:
    path: Path
    line: int
    key: str
    reason: str

    def message(self, root: Optional[Path] = None) -> str:
        shown = self.path
        if root is not None:
            try:
                shown = self.path.relative_to(root)
            except ValueError:
                shown = self.path
        return (
            f"{shown.as_posix()}:{self.line}: Game Data object key \"{self.key}\" is one fixed key and the write "
            f"{self.reason}; such an object grows with players, trades or time until it exceeds the online "
            "object limits and becomes unreadable. "
            f"Store one object per entity (dynamic key) plus a sorted index; see {REFERENCE}. "
            "Heuristic check: confirm the key is really unbounded before changing it."
        )


def _literal_key(text: str, start: int, language: str) -> tuple[Optional[str], int]:
    """Return the first argument when it is a fixed string literal; dynamic or non-literal keys return None."""

    while start < len(text) and text[start] in " \t\r\n":
        start += 1
    key, end = _literal_at(text, start, language)
    return key, end


def _literal_at(text: str, start: int, language: str) -> tuple[Optional[str], int]:
    if start >= len(text):
        return None, start
    quote = text[start]
    if language == "rust":
        if quote != '"':
            return None, start
    elif quote not in "\"'`":
        return None, start
    end = text.find(quote, start + 1)
    if end < 0 or "\n" in text[start + 1 : end]:
        return None, start
    key = text[start + 1 : end]
    if quote == "`" and "${" in key:
        return None, start
    after = text[end + 1 : end + 40].lstrip()
    if after.startswith("+") or (language == "rust" and after.startswith(".")):
        return None, start
    if language == "rust" and "{" in key:
        return None, start
    return key, end + 1


def _call_end(masked: str, open_paren: int) -> int:
    depth = 0
    limit = min(len(masked), open_paren + _SPAN_CHARS_AFTER)
    for index in range(open_paren, limit):
        char = masked[index]
        if char in "([{":
            depth += 1
        elif char in ")]}":
            depth -= 1
            if depth == 0:
                return index + 1
    return limit


def _key_segment(key: str) -> str:
    parts = [part for part in re.split(r"[:/\-_.]", key) if part]
    return parts[-1] if parts else key


def scan_text(
    path: Path,
    text: str,
    language: str,
    mask: Callable[[str, str], str],
) -> list[GrowthFinding]:
    masked = mask(text, language)
    write = _RUST_WRITE if language == "rust" else _TS_WRITE
    growth = _RUST_GROWTH if language == "rust" else _TS_GROWTH
    game_data = _RUST_GAME_DATA if language == "rust" else _TS_GAME_DATA
    if not game_data.search(masked):
        return []
    findings: list[GrowthFinding] = []
    for match in write.finditer(masked):
        open_paren = match.end() - 1
        key, key_end = _literal_key(text, match.end(), language)
        if key is None:
            continue
        line_start = masked.rfind("\n", 0, match.start()) + 1
        receiver = masked[line_start : match.start()]
        before_start = line_start
        for _ in range(_SPAN_LINES_BEFORE):
            previous = masked.rfind("\n", 0, max(before_start - 1, 0))
            if previous < 0:
                before_start = 0
                break
            before_start = previous + 1
        context = masked[before_start : match.start()]
        if not game_data.search(context) and not game_data.search(receiver):
            continue
        span = masked[open_paren : _call_end(masked, open_paren)]
        reason = next((label for pattern, label in growth if pattern.search(span)), None)
        value = _VALUE_ARG.match(text, key_end)
        if reason is None and value is not None:
            root = re.escape(value.group(1).split(".")[0])
            grows = re.compile(rf"\b{root}\b[\w$.]*\.(?:push|unshift|concat|insert|extend|append|push_back|entry)\(")
            if grows.search(masked[before_start : match.start()]):
                reason = "stores a collection that is appended to just before"
        if reason is None and _GROWING_NAME.match(_key_segment(key)):
            reason = "uses a name that usually holds a growing collection"
        if reason is None:
            continue
        line = text.count("\n", 0, match.start()) + 1
        findings.append(GrowthFinding(path=path, line=line, key=key, reason=reason))
    return findings


def _room_source_texts(source: Path, language: str) -> list[tuple[Path, str]]:
    suffix = ".ts" if language == "typescript" else ".rs"
    if source.is_file():
        files = [source]
    else:
        files = [
            path
            for path in sorted(source.rglob(f"*{suffix}"))
            if path.is_file()
            and not any(
                part.startswith(".") or part in ("node_modules", "target")
                for part in path.relative_to(source).parts
            )
        ]
    texts: list[tuple[Path, str]] = []
    for path in files:
        try:
            texts.append((path, path.read_text(encoding="utf-8-sig")))
        except (OSError, UnicodeDecodeError):
            continue
    return texts


def scan_room_source(source: Path, language: str, mask: Callable[[str, str], str]) -> list[GrowthFinding]:
    """Scan a Room source file or directory. Findings are warnings; they never block a check or deploy."""

    findings: list[GrowthFinding] = []
    for path, text in _room_source_texts(source, language):
        findings.extend(scan_text(path, text, language, mask))
    return findings


# Opening a sorted index by namespace: the legacy handle and the bounded handle.
_TS_INDEX_OPEN = re.compile(r"\b(sortedIndex|boundedIndex)\s*\(")
_RUST_INDEX_OPEN = re.compile(r"\b(sorted_index|bounded_index)\s*\(")
INDEX_REFERENCE = 'room-game-data.md "Bounded indexes and leaderboards"'
# A namespace held in a string constant: TS `const|readonly NAME (: string)? = "..."`, Rust `const|static NAME: &str = "..."`.
# Matched on the masked source (comments and strings blanked, same length); the value is read from the original.
_TS_STRING_CONSTANT = re.compile(r"\b(?:const|readonly)\s+([A-Za-z_$][\w$]*)\s*(?::\s*string\s*)?=(?![=>])")
_RUST_STRING_CONSTANT = re.compile(r"\b(?:const|static)\s+([A-Za-z_]\w*)\s*:\s*&\s*(?:'static\s+)?str\s*=(?![=>])")
# A constant passed as the first argument, possibly qualified: `NS`, `this.NS`, `Keys.NS`, `keys::NS`.
_TS_CONSTANT_ARGUMENT = re.compile(r"\s*(?:[A-Za-z_$][\w$]*\s*\.\s*)*([A-Za-z_$][\w$]*)\s*[,)]")
_CONSTANT_NAME = re.compile(r"[A-Z][A-Z0-9_]*")
_RUST_CONSTANT_ARGUMENT = re.compile(r"\s*&?\s*(?:[A-Za-z_]\w*\s*::\s*)*([A-Za-z_]\w*)\s*[,)]")


@dataclass(frozen=True)
class IndexMixingFinding:
    namespace: str
    legacy: tuple[Path, int]
    bounded: tuple[Path, int]
    language: str

    def message(self, root: Optional[Path] = None) -> str:
        def shown(location: tuple[Path, int]) -> str:
            path = location[0]
            if root is not None:
                try:
                    path = path.relative_to(root)
                except ValueError:
                    pass
            return f"{path.as_posix()}:{location[1]}"

        legacy, bounded = ("sorted_index", "bounded_index") if self.language == "rust" else ("sortedIndex", "boundedIndex")
        limit = "max_entries" if self.language == "rust" else "maxEntries"
        return (
            f"Game Data index \"{self.namespace}\" is opened with both {legacy} ({shown(self.legacy)}) and "
            f"{bounded} ({shown(self.bounded)}). Mixing legacy and bounded writes on one index is the author's choice, "
            f"but legacy writes ignore {limit} and period, and a period reset will drop them; reads on the legacy "
            f"handle are fine. See {INDEX_REFERENCE}. Heuristic check: confirm the legacy handle really writes."
        )


def _string_constants(texts: list[tuple[Path, str, str]], language: str) -> dict[str, str]:
    """Names bound to one fixed string across the Room source; a name with two different values is left out."""

    pattern = _RUST_STRING_CONSTANT if language == "rust" else _TS_STRING_CONSTANT
    values: dict[str, set[str]] = {}
    for _, text, masked in texts:
        for match in pattern.finditer(masked):
            value, _ = _literal_key(text, match.end(), language)
            if value is not None:
                values.setdefault(match.group(1), set()).add(value)
    return {name: next(iter(found)) for name, found in values.items() if len(found) == 1}


def _index_namespace(text: str, start: int, language: str, constants: dict[str, str]) -> Optional[str]:
    """The namespace of an index opening: a string literal, or a constant defined once with a string literal."""

    namespace, _ = _literal_key(text, start, language)
    if namespace is not None:
        return namespace
    argument = (_RUST_CONSTANT_ARGUMENT if language == "rust" else _TS_CONSTANT_ARGUMENT).match(text, start)
    if not argument:
        return None
    name = argument.group(1)
    # A bare lowercase name is usually a parameter or local, not the constant of the same name elsewhere.
    qualified = argument.group(0).strip()[:-1].strip() != name
    return constants.get(name) if qualified or _CONSTANT_NAME.fullmatch(name) else None


def scan_index_mixing(source: Path, language: str, mask: Callable[[str, str], str]) -> list[IndexMixingFinding]:
    """Report namespaces (string literals or string constants) opened with both the legacy and the bounded sorted
    index handle. Warnings only."""

    pattern = _RUST_INDEX_OPEN if language == "rust" else _TS_INDEX_OPEN
    first: dict[tuple[str, bool], tuple[Path, int]] = {}
    texts = [(path, text, mask(text, language)) for path, text in _room_source_texts(source, language)]
    constants = _string_constants(texts, language)
    for path, text, masked in texts:
        for match in pattern.finditer(masked):
            namespace = _index_namespace(text, match.end(), language, constants)
            if namespace is None:
                continue
            bounded = match.group(1).startswith("bounded")
            line = text.count("\n", 0, match.start()) + 1
            first.setdefault((namespace, bounded), (path, line))
    return [
        IndexMixingFinding(namespace=namespace, legacy=location, bounded=first[(namespace, True)], language=language)
        for (namespace, bounded), location in sorted(first.items(), key=lambda item: item[0][0])
        if not bounded and (namespace, True) in first
    ]
