"""Explain how the deployment client reaches a host after a request was interrupted."""

from __future__ import annotations

import ipaddress
import socket
import threading
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Optional, Sequence

# Clash, mihomo, sing-box and Surge hand out addresses from this range in TUN or fake-IP DNS mode.
FAKE_IP_NETWORK = ipaddress.ip_network("198.18.0.0/15")
RESOLVE_TIMEOUT_SECONDS = 2.0


@dataclass(frozen=True)
class RouteDiagnosis:
    """Describe the proxy path to one host, without proxy credentials."""

    proxy_source: Optional[str] = None
    proxy_address: Optional[str] = None
    fake_ip: bool = False


def diagnose_route(host: str, scheme: str = "https") -> RouteDiagnosis:
    """Detect the environment or system proxy used for a host and whether DNS returns a fake IP."""

    if not host:
        return RouteDiagnosis()
    try:
        source, address = _configured_proxy(host, scheme)
    except Exception:  # noqa: BLE001 - diagnostics must never replace the original failure.
        source, address = None, None
    port = 443 if scheme == "https" else 80
    return RouteDiagnosis(source, address, _resolves_to_fake_ip(host, port))


def hosts_of(*urls: str) -> tuple[str, ...]:
    """Return the distinct host names of the given URLs, in order."""

    hosts: list[str] = []
    for url in urls:
        try:
            host = urllib.parse.urlsplit(url).hostname
        except ValueError:
            host = None
        if host and host not in hosts:
            hosts.append(host)
    return tuple(hosts)


def advice_lines(host: str, diagnosis: RouteDiagnosis, bypass_hosts: Sequence[str] = ()) -> list[str]:
    """Return proxy findings and the fixes that apply: connect directly, bypass the proxy, or fix TUN.

    bypass_hosts lists every host the deployment uses. Bypass advice names all of them, so following it does
    not just move the failure to the next host behind the same proxy.
    """

    targets = [host]
    for other in bypass_hosts:
        if other and other not in targets:
            targets.append(other)
    names = _join_names(targets)
    value = ",".join(targets)
    lines: list[str] = []
    if diagnosis.proxy_address:
        lines.append(
            f"Proxy: requests to {host} go through the {diagnosis.proxy_source} proxy "
            f"{diagnosis.proxy_address}."
        )
    if diagnosis.fake_ip:
        lines.append(
            f"Proxy: {host} resolves to a fake-IP address (198.18.0.0/15), so a VPN or proxy "
            "TUN mode is probably active."
        )
    uses_all = " Deploy uses all of these hosts." if len(targets) > 1 else ""
    if diagnosis.proxy_address:
        lines.append(
            f"Fix: connect directly, or add {names} to the proxy bypass (DIRECT) list, then deploy again."
            f"{uses_all}"
        )
        # Set both spellings: urllib prefers lowercase no_proxy, and the prefix form keeps the parent shell unchanged.
        lines.append(
            f"  Direct for one run (POSIX shell): NO_PROXY={value} no_proxy={value} "
            "./.builda-online/bin/builda-online deploy ..."
        )
        lines.append(
            f'  Direct for one run (PowerShell): $p = $env:NO_PROXY; $env:NO_PROXY = "{value}"; '
            ".\\.builda-online\\bin\\builda-online.cmd deploy ...; $env:NO_PROXY = $p"
        )
        lines.append(
            f"  If VPN or TUN mode is also on: add a DIRECT rule for {names}, or turn TUN off while deploying."
        )
    elif diagnosis.fake_ip:
        lines.append(
            f"Fix: add a DIRECT rule for {names} in the VPN or proxy app, or turn TUN off while deploying, "
            f"then deploy again.{uses_all}"
        )
    else:
        lines.append(
            f"Fix: check the network connection to {host} and any VPN or TUN mode that is running, "
            "then deploy again."
        )
    return lines


def _join_names(names: Sequence[str]) -> str:
    """Join host names for a sentence: a, a and b, or a, b and c."""

    if len(names) <= 1:
        return "".join(names)
    return f"{', '.join(names[:-1])} and {names[-1]}"


def _configured_proxy(host: str, scheme: str) -> tuple[Optional[str], Optional[str]]:
    """Mirror urllib: environment proxies win; otherwise the system (registry or macOS) settings apply."""

    environment = urllib.request.getproxies_environment()
    if environment:
        value = environment.get(scheme)
        if not value or urllib.request.proxy_bypass_environment(host, environment):
            return None, None
        return "environment", _proxy_address(value)
    system = urllib.request.getproxies()
    value = system.get(scheme)
    if not value or urllib.request.proxy_bypass(host):
        return None, None
    return "system", _proxy_address(value)


def _proxy_address(value: str) -> str:
    """Return only host:port of a proxy URL so user names and passwords are never printed."""

    parts = urllib.parse.urlsplit(value if "://" in value else f"http://{value}")
    host = parts.hostname
    if not host:
        return "(configured)"
    if ":" in host:
        host = f"[{host}]"
    try:
        port = parts.port
    except ValueError:
        port = None
    return f"{host}:{port}" if port else host


def _resolves_to_fake_ip(host: str, port: int) -> bool:
    """Resolve the host with a bounded wait and report whether any address is a fake IP."""

    addresses: list[str] = []

    def resolve() -> None:
        try:
            for info in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM):
                addresses.append(str(info[4][0]))
        except (OSError, UnicodeError):
            return

    worker = threading.Thread(target=resolve, name="builda-online-route-check", daemon=True)
    worker.start()
    worker.join(RESOLVE_TIMEOUT_SECONDS)
    for address in list(addresses):
        try:
            if ipaddress.ip_address(address.split("%", 1)[0]) in FAKE_IP_NETWORK:
                return True
        except ValueError:
            continue
    return False
