"""Strip API keys and bot tokens from log records so they never appear in logs."""
from __future__ import annotations

import logging
import re

_PATTERNS = [
    re.compile(r"(api-key=)[^&\s\"']+", re.I),
    re.compile(r"(api_key=)[^&\s\"']+", re.I),
    re.compile(r"(HELIUS_API_KEY=)[^\s\"']+", re.I),
    re.compile(r"\d{9,10}:AA[A-Za-z0-9_-]{30,}"),
]


def _scrub(s: str) -> str:
    s = _PATTERNS[-1].sub("<redacted-token>", s)
    for p in _PATTERNS[:-1]:
        s = p.sub(r"\1***", s)
    return s


class RedactSecretsFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        try:
            record.msg = _scrub(str(record.msg))
            if record.args:
                if isinstance(record.args, dict):
                    record.args = {k: _scrub(v) if isinstance(v, str) else v for k, v in record.args.items()}
                else:
                    record.args = tuple(_scrub(a) if isinstance(a, str) else a for a in record.args)
        except Exception:  # noqa: BLE001
            pass
        return True


def install():
    f = RedactSecretsFilter()
    logging.getLogger().addFilter(f)
    for name in ("httpx", "httpcore", "feeds", "helius", "pumpportal", "desk", "uvicorn", "uvicorn.error"):
        logging.getLogger(name).addFilter(f)
