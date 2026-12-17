from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import re
import socket
import ssl
import time
from urllib.parse import urlparse

from . import ModuleResult, ScanContext, format_http_response


SERVER_VERSION_RE = re.compile(r"([a-zA-Z0-9._-]+/\d+\.\d+(?:\.\d+)?)")


def _inspect_tls_sync(host: str, port: int = 443) -> dict:
    ctx = ssl.create_default_context()
    with socket.create_connection((host, port), timeout=5.0) as sock:
        with ctx.wrap_socket(sock, server_hostname=host) as ssock:
            cert = ssock.getpeercert()
            proto = ssock.version() or ""
            cipher = ssock.cipher()
            not_after_str = cert.get("notAfter") if cert else None
            days_left = None
            if not_after_str:
                exp = datetime.strptime(not_after_str, "%b %d %H:%M:%S %Y %Z").replace(
                    tzinfo=timezone.utc
                )
                days_left = (exp - datetime.now(timezone.utc)).days
            return {
                "ok": True,
                "protocol": proto,
                "cipher": cipher[0] if cipher else "",
                "not_after": not_after_str,
                "days_left": days_left,
            }


async def run_tls_and_headers(ctx: ScanContext) -> ModuleResult:
    t0 = time.monotonic()
    findings_before = len(ctx.findings)
    resp = ctx.root_response
    parsed = urlparse(ctx.root_url)
    host = parsed.hostname or ctx.domain
    port = parsed.port or (443 if parsed.scheme == "https" else 80)

    # 1. Real TLS / SSL Certificate & Protocol Audit
    if parsed.scheme == "https":
        try:
            tls_info = await asyncio.to_thread(_inspect_tls_sync, host, port)
            proto = tls_info.get("protocol", "")
            days_left = tls_info.get("days_left")

            if proto in ("TLSv1", "TLSv1.1", "SSLv3"):
                added = ctx.add_finding(
                    module_id="tls_security_headers",
                    category="TLS / Transport",
                    title=f"Deprecated TLS Protocol Negotiated ({proto})",
                    severity="high",
                    cvss_score=7.4,
                    cvss_vector="CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:H/A:N",
                    cwe_id="CWE-327",
                    owasp_category="A02:2021 Cryptographic Failures",
                    affected_url=ctx.root_url,
                    proof_signal=f"TLS handshake negotiated deprecated protocol {proto}",
                    description=f"The origin negotiated {proto}, which is deprecated and vulnerable to cryptographic downgrade attacks.",
                    impact="Traffic confidentiality and integrity may be weakened against network-level adversaries.",
                    remediation_md="Disable TLS 1.0 and TLS 1.1 at the load balancer or reverse proxy and enforce TLS 1.2+ (prefer TLS 1.3).",
                    raw_request=f"TLS ClientHello -> {host}:{port}",
                    raw_response=f"Protocol: {proto}\nCipher: {tls_info.get('cipher')}",
                    curl_poc=f"openssl s_client -connect {host}:{port} -servername {host} </dev/null",
                )
                if added:
                    await ctx.emit("checks", "FINDING", f"[TLS] Deprecated protocol {proto} negotiated")

            if days_left is not None and days_left < 30:
                sev = "high" if days_left <= 0 else "medium"
                title = (
                    "Expired TLS Certificate Detected"
                    if days_left <= 0
                    else f"TLS Certificate Expiring Soon ({days_left} days)"
                )
                added = ctx.add_finding(
                    module_id="tls_security_headers",
                    category="TLS / Transport",
                    title=title,
                    severity=sev,
                    cvss_score=7.5 if days_left <= 0 else 4.3,
                    cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N",
                    cwe_id="CWE-295",
                    owasp_category="A02:2021 Cryptographic Failures",
                    affected_url=ctx.root_url,
                    proof_signal=f"Certificate notAfter={tls_info.get('not_after')} ({days_left} days remaining)",
                    description="The server TLS certificate is expired or nearing expiration.",
                    impact="Expired certificates trigger browser security errors and break API clients.",
                    remediation_md="Renew the TLS certificate immediately and configure automated renewal (e.g. ACME / Let's Encrypt / cloud-managed certs).",
                    raw_request=f"TLS Handshake -> {host}:{port}",
                    raw_response=f"notAfter: {tls_info.get('not_after')}\ndays_left: {days_left}",
                    curl_poc=f"echo | openssl s_client -servername {host} -connect {host}:{port} 2>/dev/null | openssl x509 -noout -dates",
                )
                if added:
                    await ctx.emit("checks", "FINDING", f"[TLS] {title}")
        except ssl.SSLCertVerificationError as exc:
            added = ctx.add_finding(
                module_id="tls_security_headers",
                category="TLS / Transport",
                title="Invalid or Untrusted TLS Certificate",
                severity="high",
                cvss_score=7.4,
                cvss_vector="CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:H/A:N",
                cwe_id="CWE-295",
                owasp_category="A02:2021 Cryptographic Failures",
                affected_url=ctx.root_url,
                proof_signal=f"SSL verification failed: {exc.verify_message}",
                description="The HTTPS endpoint presented an invalid, self-signed, or hostname-mismatched certificate.",
                impact="Clients cannot trust the identity of the backend server, enabling MitM attacks.",
                remediation_md="Install a valid CA-signed certificate covering all served hostnames with the full intermediate chain.",
                raw_request=f"TLS Handshake -> {host}:{port}",
                raw_response=f"SSLCertVerificationError: {exc}",
                curl_poc=f"curl -vI '{ctx.root_url}'",
            )
            if added:
                await ctx.emit("checks", "FINDING", f"[TLS] Certificate verification error on {host}")
        except Exception:
            pass

        # 2. HTTP -> HTTPS Redirect Enforcement Check
        http_url = f"http://{host}/"
        try:
            http_resp = await ctx.http.get(http_url, follow_redirects=False)
            loc = http_resp.headers.get("location", "")
            if http_resp.status_code == 200 or (
                http_resp.status_code in (301, 302, 307, 308)
                and not loc.lower().startswith("https://")
            ):
                added = ctx.add_finding(
                    module_id="tls_security_headers",
                    category="TLS / Transport",
                    title="Cleartext HTTP Not Redirected to HTTPS",
                    severity="medium",
                    cvss_score=5.3,
                    cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N",
                    cwe_id="CWE-319",
                    owasp_category="A02:2021 Cryptographic Failures",
                    affected_url=http_url,
                    proof_signal=f"HTTP GET {http_url} returned {http_resp.status_code} (Location: {loc or 'none'})",
                    description="The server accepts cleartext HTTP requests without redirecting them to HTTPS.",
                    impact="Users navigating over plain HTTP may transmit credentials or session tokens unencrypted.",
                    remediation_md="Configure a permanent 301/308 redirect from port 80 (HTTP) to HTTPS and enable HSTS.",
                    raw_request=f"GET / HTTP/1.1\nHost: {host}",
                    raw_response=format_http_response(http_resp),
                    curl_poc=f"curl -sI '{http_url}'",
                )
                if added:
                    await ctx.emit("checks", "FINDING", "[TLS] Cleartext HTTP does not redirect to HTTPS")
        except Exception:
            pass

    if resp is not None:
        raw_req = f"GET {resp.url.path or '/'} HTTP/1.1\nHost: {ctx.domain}\nUser-Agent: {ctx.user_agent}"
        raw_resp = format_http_response(resp)

        # 3. Missing Recommended Security Headers
        missing = [
            hdr
            for hdr in (
                "strict-transport-security",
                "content-security-policy",
                "x-frame-options",
                "x-content-type-options",
                "referrer-policy",
                "permissions-policy",
            )
            if hdr not in resp.headers
        ]
        if missing:
            sev = "low" if len(missing) <= 2 else "medium"
            added = ctx.add_finding(
                module_id="tls_security_headers",
                category="Security Headers",
                title="Missing Recommended HTTP Security Headers",
                severity=sev,
                cvss_score=3.7 if sev == "low" else 5.3,
                cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:L/A:N",
                cwe_id="CWE-693",
                owasp_category="A05:2021 Security Misconfiguration",
                affected_url=str(resp.url),
                proof_signal=f"HTTP {resp.status_code} response omitted: {', '.join(missing)}",
                description="The target origin did not include standard browser defense-in-depth headers.",
                impact="Missing HSTS, CSP, frame, or MIME protections increases exposure to clickjacking, MIME sniffing, and client-side script injection.",
                remediation_md="Configure Strict-Transport-Security, Content-Security-Policy, X-Frame-Options: DENY, X-Content-Type-Options: nosniff, Referrer-Policy: strict-origin-when-cross-origin, and Permissions-Policy at your reverse proxy or CDN.",
                raw_request=raw_req,
                raw_response=raw_resp,
                curl_poc=f"curl -sI '{resp.url}'",
            )
            if added:
                await ctx.emit("checks", "FINDING", f"[HEADERS] Missing security headers: {', '.join(missing)}")

        # 4. Weak Content-Security-Policy check
        csp = resp.headers.get("content-security-policy", "")
        if csp:
            weak_directives = [
                d for d in ("'unsafe-inline'", "'unsafe-eval'") if d in csp.lower()
            ]
            if weak_directives:
                added = ctx.add_finding(
                    module_id="tls_security_headers",
                    category="Security Headers",
                    title="Weak Content-Security-Policy Directives",
                    severity="low",
                    cvss_score=3.7,
                    cvss_vector="CVSS:3.1/AV:N/AC:H/PR:N/UI:R/S:U/C:L/I:L/A:N",
                    cwe_id="CWE-693",
                    owasp_category="A05:2021 Security Misconfiguration",
                    affected_url=str(resp.url),
                    affected_param="Content-Security-Policy",
                    proof_signal=f"CSP contains permissive directives: {', '.join(weak_directives)}",
                    description="The Content-Security-Policy header includes unsafe-inline or unsafe-eval, weakening XSS mitigation.",
                    impact="If an injection flaw occurs elsewhere, a permissive CSP will not block inline script execution.",
                    remediation_md="Replace 'unsafe-inline' and 'unsafe-eval' with cryptographic nonces or SHA-256 script hashes.",
                    raw_request=raw_req,
                    raw_response=raw_resp,
                    curl_poc=f"curl -sI '{resp.url}' | grep -i content-security-policy",
                )
                if added:
                    await ctx.emit("checks", "FINDING", f"[CSP] Weak directives detected: {', '.join(weak_directives)}")

        # 5. Verbose Server / Technology Version Disclosure
        disclosed: list[str] = []
        for hdr_name in ("server", "x-powered-by", "x-aspnet-version", "x-runtime"):
            val = resp.headers.get(hdr_name, "")
            if val and (hdr_name != "server" or SERVER_VERSION_RE.search(val)):
                disclosed.append(f"{hdr_name}: {val}")
        if disclosed:
            added = ctx.add_finding(
                module_id="tls_security_headers",
                category="Information Disclosure",
                title="Verbose Backend Server & Framework Version Headers",
                severity="info",
                cvss_score=2.0,
                cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N",
                cwe_id="CWE-200",
                owasp_category="A05:2021 Security Misconfiguration",
                affected_url=str(resp.url),
                proof_signal=f"Disclosed headers: {'; '.join(disclosed)}",
                description="HTTP responses expose exact backend server or runtime version banners.",
                impact="Version banners help attackers map known CVEs to your backend stack without guesswork.",
                remediation_md="Strip X-Powered-By and X-AspNet-Version headers, and set server_tokens off (Nginx) or ServerTokens Prod (Apache).",
                raw_request=raw_req,
                raw_response=raw_resp,
                curl_poc=f"curl -sI '{resp.url}' | grep -iE 'server|x-powered-by|x-aspnet'",
            )
            if added:
                await ctx.emit("checks", "FINDING", f"[BANNER] Disclosed backend headers: {', '.join(disclosed)}")

    return ModuleResult(
        module_id="tls_security_headers",
        name="TLS Certificate, HTTPS Redirect & Security Headers Audit",
        category="misconfig",
        trigger_reason="Always-on transport & header posture check",
        status="completed",
        duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
        findings_count=len(ctx.findings) - findings_before,
    )
