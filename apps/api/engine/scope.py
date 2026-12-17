import ipaddress
import socket
from urllib.parse import urlparse


PRIVATE_NETWORKS = [
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("169.254.0.0/16"),  # AWS/GCP/Azure metadata
    ipaddress.ip_network("100.64.0.0/10"),   # CGNAT
    ipaddress.ip_network("0.0.0.0/8"),
    ipaddress.ip_network("::1/128"),
    ipaddress.ip_network("fc00::/7"),
    ipaddress.ip_network("fe80::/10"),
]


class ScopeViolationError(ValueError):
    """Raised when a target violates scope, blocklist, or anti-SSRF rules."""


def normalize_root_url(raw_url: str) -> str:
    cleaned = raw_url.strip()
    if not cleaned:
        raise ScopeViolationError("Target URL cannot be empty.")
    if not cleaned.startswith(("http://", "https://")):
        cleaned = f"https://{cleaned}"
    parsed = urlparse(cleaned)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise ScopeViolationError(f"Invalid HTTP(S) URL: {raw_url}")
    return f"{parsed.scheme}://{parsed.netloc}".rstrip("/")


def extract_domain(url: str) -> str:
    parsed = urlparse(normalize_root_url(url))
    return (parsed.hostname or "").lower()


def is_ip_private_or_reserved(ip_str: str) -> bool:
    try:
        ip_obj = ipaddress.ip_address(ip_str)
    except ValueError:
        return True
    if ip_obj.is_private or ip_obj.is_loopback or ip_obj.is_link_local or ip_obj.is_reserved or ip_obj.is_multicast:
        return True
    return any(ip_obj in net for net in PRIVATE_NETWORKS)


def check_blocklist(hostname: str, blocked_patterns: list[str]) -> None:
    host = hostname.lower().strip()
    for raw in blocked_patterns:
        pat = raw.lower().strip()
        if not pat:
            continue
        if pat.startswith("*."):
            suffix = pat[1:]  # e.g. ".gov"
            if host.endswith(suffix) or host == suffix.lstrip("."):
                raise ScopeViolationError(f"Domain '{host}' is blocked by global policy ({pat}).")
        elif "/" in pat:
            try:
                net = ipaddress.ip_network(pat, strict=False)
                ip_obj = ipaddress.ip_address(host)
                if ip_obj in net:
                    raise ScopeViolationError(f"IP '{host}' is blocked by CIDR policy ({pat}).")
            except ValueError:
                pass
        elif host == pat or host.endswith(f".{pat}"):
            raise ScopeViolationError(f"Domain '{host}' is blocked by global policy ({pat}).")


def assert_public_target(
    url: str,
    blocked_patterns: list[str] | None = None,
    allow_local_dev: bool = False,
) -> tuple[str, list[str]]:
    """
    Validates URL, checks global blocklist, resolves DNS, and hard-blocks
    RFC1918 private IPs, loopback, and cloud metadata IPs (anti-SSRF).
    """
    normalized = normalize_root_url(url)
    host = extract_domain(normalized)
    check_blocklist(host, blocked_patterns or ["*.gov", "*.mil"])

    if not allow_local_dev and host in ("localhost", "metadata.google.internal"):
        raise ScopeViolationError(f"Host '{host}' is forbidden by anti-SSRF guardrails.")

    # Direct IP literal check
    try:
        ip_obj = ipaddress.ip_address(host)
        if not allow_local_dev and is_ip_private_or_reserved(str(ip_obj)):
            raise ScopeViolationError(f"Private/reserved IP '{host}' is blocked by anti-SSRF guardrails.")
        return normalized, [str(ip_obj)]
    except ValueError:
        pass

    # DNS resolution check
    try:
        infos = socket.getaddrinfo(host, None)
        ips = sorted({info[4][0] for info in infos if info[4]})
    except socket.gaierror:
        return normalized, []

    if not allow_local_dev:
        for ip_str in ips:
            if is_ip_private_or_reserved(ip_str):
                raise ScopeViolationError(
                    f"Target '{host}' resolves to private/reserved IP {ip_str} (anti-SSRF block)."
                )
    return normalized, ips
