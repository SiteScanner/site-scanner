from __future__ import annotations

import time
from . import ModuleResult, ScanContext, format_http_response


async def run_cookie_hygiene(ctx: ScanContext) -> ModuleResult:
    t0 = time.monotonic()
    findings_before = len(ctx.findings)
    resp = ctx.root_response

    if resp is not None:
        set_cookies = resp.headers.get_list("set-cookie")
        weak_flags: list[str] = []
        missing_samesite: list[str] = []

        for raw_cookie in set_cookies:
            cookie_name = raw_cookie.split("=", 1)[0].strip()
            lower = raw_cookie.lower()
            missing_attrs = []
            if "httponly" not in lower:
                missing_attrs.append("HttpOnly")
            if "secure" not in lower:
                missing_attrs.append("Secure")
            if missing_attrs:
                weak_flags.append(f"{cookie_name} (missing {'/'.join(missing_attrs)})")
            if "samesite=" not in lower:
                missing_samesite.append(cookie_name)

        raw_req = f"GET {resp.url.path or '/'} HTTP/1.1\nHost: {ctx.domain}\nUser-Agent: {ctx.user_agent}"
        raw_resp = format_http_response(resp)

        if weak_flags:
            added = ctx.add_finding(
                module_id="cookie_session_flags",
                category="Session Hygiene",
                title="Cookies Issued Without Strict HttpOnly / Secure Flags",
                severity="medium",
                cvss_score=4.8,
                cvss_vector="CVSS:3.1/AV:N/AC:H/PR:N/UI:R/S:U/C:L/I:L/A:N",
                cwe_id="CWE-614",
                owasp_category="A07:2021 Identification and Authentication Failures",
                affected_url=str(resp.url),
                affected_param=", ".join(weak_flags[:3]),
                proof_signal=f"Weak cookie attributes: {', '.join(weak_flags[:4])}",
                description="One or more cookies returned by the backend omit Secure or HttpOnly attributes.",
                impact="Cookies without HttpOnly can be accessed via JavaScript; cookies without Secure can traverse unencrypted HTTP connections.",
                remediation_md="Set HttpOnly; Secure; SameSite=Lax (or Strict) on all session and authentication cookies.",
                raw_request=raw_req,
                raw_response=raw_resp,
                curl_poc=f"curl -sI '{resp.url}' | grep -i set-cookie",
            )
            if added:
                await ctx.emit("checks", "FINDING", f"[COOKIES] Weak flags on: {', '.join(weak_flags[:3])}")

        if missing_samesite:
            added = ctx.add_finding(
                module_id="cookie_session_flags",
                category="Session Hygiene",
                title="Cookies Issued Without Explicit SameSite Attribute",
                severity="low",
                cvss_score=3.5,
                cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:N/I:L/A:N",
                cwe_id="CWE-1275",
                owasp_category="A01:2021 Broken Access Control",
                affected_url=str(resp.url),
                affected_param=", ".join(missing_samesite[:3]),
                proof_signal=f"Missing SameSite attribute on cookies: {', '.join(missing_samesite[:4])}",
                description="Cookies do not explicitly declare SameSite=Lax or SameSite=Strict.",
                impact="Omitting SameSite weakens browser-level CSRF defense across legacy clients and cross-site redirects.",
                remediation_md="Explicitly configure SameSite=Lax (or SameSite=Strict for sensitive admin/session cookies).",
                raw_request=raw_req,
                raw_response=raw_resp,
                curl_poc=f"curl -sI '{resp.url}' | grep -i set-cookie",
            )
            if added:
                await ctx.emit("checks", "FINDING", f"[COOKIES] Missing SameSite on: {', '.join(missing_samesite[:3])}")

    return ModuleResult(
        module_id="cookie_session_flags",
        name="Cookie & Session Hygiene",
        category="auth",
        trigger_reason="Set-Cookie response inspection",
        status="completed",
        duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
        findings_count=len(ctx.findings) - findings_before,
    )


async def run_cors_audit(ctx: ScanContext) -> ModuleResult:
    t0 = time.monotonic()
    findings_before = len(ctx.findings)

    # Audit root URL + up to 3 discovered API endpoints
    targets = [ctx.root_url] + [u for u in ctx.api_endpoints[:3] if u != ctx.root_url]
    test_origins = [
        ("https://cors-audit.invalid", "Permissive CORS Arbitrary Origin Reflection With Credentials"),
        ("null", "Permissive CORS Null Origin Allowed With Credentials"),
    ]

    for url in targets:
        if ctx.http.is_out_of_scope(url):
            continue
        for test_origin, title in test_origins:
            try:
                cors_resp = await ctx.http.get(
                    url, headers={"Origin": test_origin}, follow_redirects=False
                )
                acao = cors_resp.headers.get("access-control-allow-origin", "").strip()
                acac = cors_resp.headers.get("access-control-allow-credentials", "").strip().lower()

                if acao == test_origin and acac == "true":
                    added = ctx.add_finding(
                        module_id="cors_misconfig",
                        category="CORS Policy",
                        title=title,
                        severity="high",
                        cvss_score=8.1,
                        cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:H/I:H/A:N",
                        cwe_id="CWE-942",
                        owasp_category="A05:2021 Security Misconfiguration",
                        affected_url=url,
                        affected_param="Origin",
                        proof_signal=f"Origin '{test_origin}' reflected in ACAO with Access-Control-Allow-Credentials: true",
                        description="The backend echoes untrusted Origin headers while permitting credentialed cross-origin reads.",
                        impact="Authenticated user data or API responses may be readable cross-origin from untrusted sites.",
                        remediation_md="Replace dynamic Origin reflection (and 'null' origin trust) with an explicit server-side allowlist of trusted origins.",
                        raw_request=f"GET {cors_resp.url.path or '/'} HTTP/1.1\nHost: {ctx.domain}\nOrigin: {test_origin}",
                        raw_response=format_http_response(cors_resp),
                        curl_poc=f"curl -sI -H 'Origin: {test_origin}' '{url}'",
                    )
                    if added:
                        await ctx.emit("checks", "FINDING", f"[CORS] {title} on {url}")
                    break  # Avoid duplicate CORS alerts on same URL
                elif acao == "*" and acac == "true":
                    added = ctx.add_finding(
                        module_id="cors_misconfig",
                        category="CORS Policy",
                        title="CORS Wildcard Combined With Allow-Credentials",
                        severity="medium",
                        cvss_score=5.4,
                        cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:L/I:L/A:N",
                        cwe_id="CWE-942",
                        owasp_category="A05:2021 Security Misconfiguration",
                        affected_url=url,
                        affected_param="Access-Control-Allow-Origin",
                        proof_signal="ACAO: * paired with Access-Control-Allow-Credentials: true",
                        description="The backend returns a wildcard CORS policy together with Allow-Credentials: true.",
                        impact="Indicates misconfigured CORS middleware that breaks browser credentialed requests and often signals insecure origin handling.",
                        remediation_md="Use an explicit allowlist of trusted origins whenever Access-Control-Allow-Credentials is true.",
                        raw_request=f"GET {cors_resp.url.path or '/'} HTTP/1.1\nHost: {ctx.domain}\nOrigin: {test_origin}",
                        raw_response=format_http_response(cors_resp),
                        curl_poc=f"curl -sI -H 'Origin: {test_origin}' '{url}'",
                    )
                    if added:
                        await ctx.emit("checks", "FINDING", f"[CORS] Wildcard + credentials misconfig on {url}")
                    break
            except Exception:
                continue

    return ModuleResult(
        module_id="cors_misconfig",
        name="CORS Policy Analyzer (Origin, Null & Credentials)",
        category="misconfig",
        trigger_reason=f"Audited CORS policy on {len(targets)} endpoint(s)",
        status="completed",
        duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
        findings_count=len(ctx.findings) - findings_before,
    )
