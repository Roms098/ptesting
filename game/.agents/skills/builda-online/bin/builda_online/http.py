"""Call the public deployment APIs of Builda Agent Server and Builda Online."""

from __future__ import annotations

import html
import http.client
import json
import re
import secrets
import socket
import ssl
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional

REQUEST_TIMEOUT_SECONDS = 60
CERTIFICATE_FAILURE_KIND = "TLS certificate verification failed"
# Statuses that an entry or proxy returns before the service answers. Only an HTML or empty page counts as such:
# the service answers in JSON or plain text, and those stay ordinary errors from the service.
_GATEWAY_STATUS_CODES = frozenset({502, 503, 504})
# Only this much of an error body is read and described, which bounds memory and parsing time.
_ERROR_BODY_LIMIT = 64 * 1024
# Each pattern stops at the next "<" or at a nested opening tag, so malformed pages (for example thousands of
# unclosed tags) are matched in linear time instead of scanning to the end once per tag.
_HTML_TITLE = re.compile(r"<title\b[^<>]*>([^<]*)</title\s*>", re.IGNORECASE)
_HTML_HIDDEN = re.compile(r"<(script|style)\b[^<>]*>(?:(?!</?\1\b).)*</\1\s*>", re.IGNORECASE | re.DOTALL)
_HTML_TAG = re.compile(r"<[^<>]*>")
# Windows socket errors; 10053 means this computer's network stack (often a proxy, VPN or firewall) aborted it.
_WINDOWS_SOCKET_ERRORS = {
    10053: "connection aborted on this computer, often by a local proxy, VPN or firewall (WinError 10053)",
    10054: "connection reset by the server or a proxy (WinError 10054)",
    10060: "connection timed out (WinError 10060)",
}


@dataclass(frozen=True)
class NetworkFailure:
    """Describe a transport failure that happened before a usable business response arrived."""

    host: str
    scheme: str
    # send: the request did not finish sending; response: it was sent but no usable response came back.
    phase: str
    kind: str
    detail: str = ""


class HttpError(RuntimeError):
    """Hold the HTTP status, business code, and public error message of a public deployment API."""

    def __init__(
        self,
        message: str,
        *,
        status_code: Optional[int] = None,
        business_code: Optional[str] = None,
        network: Optional[NetworkFailure] = None,
    ) -> None:
        """Build a server error free of caller guesses."""

        self.status_code = status_code
        self.business_code = business_code
        self.network = network
        super().__init__(message)


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Refuse automatic redirects so the Authorization header is not sent to other services."""

    def redirect_request(
        self,
        _request: urllib.request.Request,
        _file_pointer: Any,
        _code: int,
        _message: str,
        _headers: Any,
        _new_url: str,
    ) -> None:
        """Treat 3xx as an ordinary HTTP error."""

        return None


_OPENER = urllib.request.build_opener(_NoRedirectHandler())


def json_request(
    method: str,
    url: str,
    body: Optional[dict[str, Any]] = None,
    bearer_token: Optional[str] = None,
    *,
    timeout: Optional[float] = None,
) -> dict[str, Any]:
    """Send a JSON request and parse a JSON object response."""

    headers = {"Accept": "application/json"}
    data = None
    if body is not None:
        data = json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        headers["Content-Type"] = "application/json"
    if bearer_token:
        headers["Authorization"] = f"Bearer {bearer_token}"
    request = urllib.request.Request(url, data=data, headers=headers, method=method)
    return _execute(request, timeout=timeout)


def multipart_request(
    url: str,
    fields: dict[str, str],
    file_path: Path,
    content_type: str,
    bearer_token: str,
) -> dict[str, Any]:
    """Send one size-limited source multipart request."""

    boundary = f"----builda-online-{secrets.token_hex(16)}"
    body = bytearray()
    for name, value in fields.items():
        body.extend(f"--{boundary}\r\n".encode())
        body.extend(f'Content-Disposition: form-data; name="{name}"\r\n\r\n'.encode())
        body.extend(value.encode("utf-8"))
        body.extend(b"\r\n")
    body.extend(f"--{boundary}\r\n".encode())
    filename = file_path.name.replace('"', "")
    body.extend(
        (
            f'Content-Disposition: form-data; name="file"; filename="{filename}"\r\n'
            f"Content-Type: {content_type}\r\n\r\n"
        ).encode()
    )
    body.extend(file_path.read_bytes())
    body.extend(b"\r\n")
    body.extend(f"--{boundary}--\r\n".encode())
    request = urllib.request.Request(
        url,
        data=bytes(body),
        headers={
            "Accept": "application/json",
            "Authorization": f"Bearer {bearer_token}",
            "Content-Type": f"multipart/form-data; boundary={boundary}",
        },
        method="POST",
    )
    return _execute(request)


def quote_path(value: str) -> str:
    """Encode a single URL path segment."""

    return urllib.parse.quote(value, safe="")


def response_error_summary(value: dict[str, Any]) -> Optional[str]:
    """Preserve the business code and public message from an abnormal business response under a success status."""

    business_code, message = _mapping_error(value)
    if business_code is None and message is None:
        return None
    code_prefix = (
        f"business code {business_code}: " if business_code is not None else ""
    )
    return f"{code_prefix}{message or 'Request was rejected'}"


def _execute(
    request: urllib.request.Request,
    *,
    timeout: Optional[float] = None,
) -> dict[str, Any]:
    """Execute a request and convert HTTP and transport errors into messages that do not leak credentials."""

    parts = urllib.parse.urlsplit(request.full_url)
    host = parts.hostname or ""
    scheme = parts.scheme or "https"
    effective_timeout = REQUEST_TIMEOUT_SECONDS if timeout is None else timeout
    try:
        with _OPENER.open(request, timeout=effective_timeout) as response:
            payload = response.read()
    except urllib.error.HTTPError as error:
        raise _status_error(error, host, scheme) from error
    except urllib.error.URLError as error:
        # urllib wraps only connect, proxy tunnel and send failures: the request was not fully sent.
        raise _transport_error(host, scheme, "send", error.reason) from error
    except (OSError, http.client.HTTPException) as error:
        # The request was sent, but no complete response came back (closed, timed out or cut off).
        raise _transport_error(host, scheme, "response", error) from error
    try:
        value = json.loads(payload.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise HttpError("Server returned invalid JSON") from error
    if not isinstance(value, dict):
        raise HttpError("Server JSON root is not an object")
    return value


def _status_error(error: urllib.error.HTTPError, host: str, scheme: str) -> HttpError:
    """Convert an HTTP status response; a cut-off 5xx body or a 502/503/504 HTML or empty page counts as an
    interrupted request."""

    cut_off: Optional[BaseException] = None
    try:
        payload = _read_error_body(error)
    except (OSError, http.client.HTTPException) as read_error:
        payload = b""
        cut_off = read_error
    finally:
        error.close()
    business_code, text, structured = _response_error(payload)
    code_suffix = f" / business code {business_code}" if business_code is not None else ""
    network = None
    if cut_off is not None and error.code >= 500:
        # The status line arrived but its body did not: the connection itself failed mid-response.
        network = NetworkFailure(
            host=host,
            scheme=scheme,
            phase="response",
            kind=_transport_kind(cut_off),
            detail=f"after HTTP {error.code}",
        )
    elif error.code in _GATEWAY_STATUS_CODES and not structured and _is_entry_page(payload, error.headers):
        network = NetworkFailure(
            host=host,
            scheme=scheme,
            phase="response",
            kind=f"HTTP {error.code} from the service entry or a proxy",
            # An empty page has nothing worth quoting next to the status.
            detail=text[:200],
        )
    return HttpError(
        f"HTTP {error.code}{code_suffix}: {text or 'Request was rejected'}",
        status_code=error.code,
        business_code=business_code,
        network=network,
    )


def _read_error_body(error: urllib.error.HTTPError) -> bytes:
    """Read at most _ERROR_BODY_LIMIT bytes; a body that ends before its declared length counts as cut off."""

    payload = error.read(_ERROR_BODY_LIMIT)
    # Unlike read(), read(n) returns a short body without raising, so compare with the declared length.
    remaining = getattr(getattr(error, "fp", None), "length", None)
    if len(payload) < _ERROR_BODY_LIMIT and isinstance(remaining, int) and remaining > 0:
        raise http.client.IncompleteRead(payload, remaining)
    return payload


def _is_entry_page(payload: bytes, headers: Any) -> bool:
    """Tell an entry or proxy error page (HTML or empty) from a plain-text message written by the service."""

    if not payload.strip():
        return True
    content_type = headers.get("Content-Type", "") if headers is not None else ""
    if "html" in str(content_type).lower():
        return True
    # HTML or XML pages served without a Content-Type still start with markup.
    return payload.lstrip().startswith(b"<")


def _transport_error(host: str, scheme: str, phase: str, reason: object) -> HttpError:
    """Convert a socket, TLS, proxy, or HTTP framing failure into a classified HttpError."""

    if not isinstance(reason, (OSError, http.client.HTTPException)):
        return HttpError(f"Request failed: {reason}")
    kind = _transport_kind(reason)
    detail = _single_line(str(reason))[:200]
    if detail == kind:
        detail = ""
    suffix = f" ({detail})" if detail else ""
    return HttpError(
        f"Request failed: {kind}{suffix}",
        network=NetworkFailure(host=host, scheme=scheme, phase=phase, kind=kind, detail=detail),
    )


def _transport_kind(error: BaseException) -> str:
    """Return a short public description of a transport failure."""

    code = getattr(error, "winerror", None) or getattr(error, "errno", None)
    if code in _WINDOWS_SOCKET_ERRORS:
        return _WINDOWS_SOCKET_ERRORS[code]
    if isinstance(error, ssl.SSLCertVerificationError):
        return CERTIFICATE_FAILURE_KIND
    if isinstance(error, ssl.SSLError):
        if isinstance(error, ssl.SSLEOFError) or "EOF" in str(error):
            return "TLS connection closed early (SSL EOF)"
        return "TLS error"
    # RemoteDisconnected is also a ConnectionResetError, so it must be checked first.
    if isinstance(error, http.client.RemoteDisconnected):
        return "the server or a proxy closed the connection without a response"
    if isinstance(error, http.client.IncompleteRead):
        return "the response was cut off"
    if isinstance(error, http.client.HTTPException):
        return "invalid HTTP response"
    if isinstance(error, (socket.timeout, TimeoutError)):
        return "timed out"
    if isinstance(error, ConnectionAbortedError):
        return "connection aborted"
    if isinstance(error, ConnectionResetError):
        return "connection reset"
    if isinstance(error, BrokenPipeError):
        return "connection closed while sending"
    if isinstance(error, ConnectionRefusedError):
        return "connection refused"
    if isinstance(error, socket.gaierror):
        return "host name lookup failed"
    if str(error).startswith("Tunnel connection failed"):
        return "the proxy could not open a tunnel to the host"
    return "network error"


def _response_error(payload: bytes) -> tuple[Optional[str], str, bool]:
    """Extract the public business code and one-line error text, limiting output length.

    The text is empty when the body carries none. The last value tells whether the body was a JSON object,
    which means the service itself answered.
    """

    try:
        value = json.loads(payload.decode("utf-8"))
        if isinstance(value, dict):
            business_code, message = _mapping_error(value)
            if business_code is not None or message is not None:
                return business_code, message or "", True
            return None, _single_line(payload.decode("utf-8", errors="replace"))[:500], True
    except (UnicodeDecodeError, json.JSONDecodeError):
        pass
    return None, _page_text(payload.decode("utf-8", errors="replace"))[:500], False


def _page_text(text: str) -> str:
    """Reduce a non-JSON error body to one line: an HTML page's title or visible text, or the plain text."""

    title = _HTML_TITLE.search(text)
    if title:
        text = html.unescape(title.group(1))
    elif text.lstrip().startswith("<"):
        # A page without a title: keep its visible text, not its markup or scripts.
        text = html.unescape(_HTML_TAG.sub(" ", _HTML_HIDDEN.sub(" ", text)))
    return _single_line(text)


def _single_line(text: str) -> str:
    """Collapse whitespace and replace control characters so a detail prints on one line."""

    return "".join(character if character.isprintable() else "?" for character in " ".join(text.split()))


def _mapping_error(value: dict[str, Any]) -> tuple[Optional[str], Optional[str]]:
    """Extract length-limited business error fields from a JSON object."""

    code = value.get("code") or value.get("error_code") or value.get("errorCode")
    message = value.get("message") or value.get("msg") or value.get("detail")
    # Service text goes into a one-line error, so newlines and control characters are flattened here too.
    normalized_code = None
    if isinstance(code, (str, int)) and not isinstance(code, bool):
        normalized_code = _single_line(str(code))[:100] or None
    normalized_message = None
    if isinstance(message, (str, int)) and not isinstance(message, bool):
        normalized_message = _single_line(str(message))[:500]
    return normalized_code, normalized_message
