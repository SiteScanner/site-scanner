from __future__ import annotations

import re
import time
from urllib.parse import urlparse
from . import ModuleResult, ScanContext, format_http_response


STACK_TRACE_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("Python Traceback", re.compile(r"Traceback \(most recent call last\):")),
    ("Node.js Stack Trace", re.compile(r"\n\s+at\s+[A-Za-z0-9_.$<>]+\s+\([^)]+:\d+:\d+\)")),
    ("PHP Fatal Error", re.compile(r"(?:Fatal error|Parse error|Warning):\s+.+\s+in\s+/.+\.php\s+on line\s+\d+", re.I)),
    ("Django Debug Page", re.compile(r"DJANGO_SETTINGS_MODULE|You're seeing this error because you have <code>DEBUG = True</code>")),
    ("Laravel/Symfony Debug", re.compile(r"Whoops! There was an error|Symfony\\Component\\HttpKernel")),
    ("Java/Spring Exception", re.compile(r"java\.lang\.[A-Za-z]+Exception:|org\.springframework\.")),
    ("SQL Error Disclosure", re.compile(r"SQLSTATE\[|You have an error in your SQL syntax|PostgreSQL.*ERROR:|sqlite3\.OperationalError", re.I)),
]


async def run_api_health_audit(ctx: ScanContext) -> ModuleResult:
    t0 = time.monotonic()
    findings_before = len(ctx.findings)

    # 1. Check TRACE HTTP method on root
    try:
        trace_resp = await ctx.http.request("TRACE", ctx.root_url, follow_redirects=False)
        if trace_resp.status_code == 200 and "message/http" in trace_resp.headers.get("content-type", "").lower():
            added = ctx.add_finding(
                module_id="api_health_audit",
                category="HTTP Methods",
                title="HTTP TRACE Method Enabled on Backend",
                severity="medium",
                cvss_score=5.3,
                cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N",
                cwe_id="CWE-693",
                owasp_category="A05:2021 Security Misconfiguration",
                affected_url=ctx.root_url,
                affected_param="TRACE",
                proof_signal="HTTP TRACE returned 200 OK with message/http echo",
                description="The web server responds to HTTP TRACE requests by echoing received request headers.",
                impact="Enables diagnostic header leakage and Cross-Site Tracing (XST) in legacy environments.",
                remediation_md="Disable HTTP TRACE at the web server or reverse proxy (Apache: TraceEnable Off).",
                raw_request=f"TRACE / HTTP/1.1\nHost: {ctx.domain}",
                raw_response=format_http_response(trace_resp),
                curl_poc=f"curl -s -X TRACE -i '{ctx.root_url}'",
            )
            if added:
                await ctx.emit("checks", "FINDING", "[HTTP] TRACE method enabled on origin")
    except Exception:
        pass

    # 2. Audit discovered API endpoints + root for 5xx errors, stack traces, and API posture
    max_eps = 10 if ctx.profile == "deep" else 5
    candidates = list(dict.fromkeys(ctx.api_endpoints[:max_eps]))
    checked_count = 0
    missing_ratelimit_urls: list[str] = []

    # Also check root response body for accidental stack trace / debug mode
    if ctx.root_response is not None:
        _check_body_for_debug(ctx, ctx.root_url, ctx.root_response)

    for url in candidates:
        if ctx.http.is_out_of_scope(url):
            continue
        try:
            resp = await ctx.http.get(url, follow_redirects=False)
            checked_count += 1
            ct = resp.headers.get("content-type", "").lower()

            # Record live status on asset
            ctx.add_asset(
                asset_type="endpoint",
                url=url,
                method="GET",
                status_code=resp.status_code,
                source="api_health_audit",
            )

            # 5xx Unhandled Backend Crash / Server Bug
            if resp.status_code >= 500:
                added = ctx.add_finding(
                    module_id="api_health_audit",
                    category="Backend Stability",
                    title=f"Unhandled Backend Server Error (HTTP {resp.status_code})",
                    severity="medium",
                    cvss_score=5.3,
                    cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:L",
                    cwe_id="CWE-755",
                    owasp_category="A05:2021 Security Misconfiguration",
                    affected_url=url,
                    proof_signal=f"GET {urlparse(url).path} returned HTTP {resp.status_code}",
                    description="A discovered backend endpoint returned an unhandled 5xx server error on a standard GET request.",
                    impact="Unhandled 5xx errors indicate backend bugs, broken dependencies, or missing input validation that can cause reliability issues or leak internal state.",
                    remediation_md="Inspect server logs for this route, add proper error handling and validation, and return structured 4xx responses instead of unhandled 5xx crashes.",
                    raw_request=f"GET {urlparse(url).path} HTTP/1.1\nHost: {ctx.domain}",
                    raw_response=format_http_response(resp, include_body_snippet=True),
                    curl_poc=f"curl -s -i '{url}'",
                )
                if added:
                    await ctx.emit("checks", "FINDING", f"[API-5XX] {urlparse(url).path} returned HTTP {resp.status_code}")

            # Debug / Stack trace leakage
            if _check_body_for_debug(ctx, url, resp):
                await ctx.emit("checks", "FINDING", f"[DEBUG] Stack trace or debug output leaked on {urlparse(url).path}")

            # Check Rate-Limit headers on live JSON API endpoints
            if resp.status_code in (200, 401, 403) and "application/json" in ct:
                has_rl = any(
                    h in resp.headers
                    for h in (
                        "x-ratelimit-limit",
                        "ratelimit-limit",
                        "x-rate-limit-limit",
                        "retry-after",
                    )
                )
                if not has_rl:
                    missing_ratelimit_urls.append(urlparse(url).path or "/")

                cc = resp.headers.get("cache-control", "").lower()
                if resp.status_code == 200 and "no-store" not in cc and "private" not in cc:
                    ctx.add_finding(
                        module_id="api_health_audit",
                        category="API Caching",
                        title="API JSON Endpoint Missing Cache-Control: no-store",
                        severity="low",
                        cvss_score=3.1,
                        cvss_vector="CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:L/I:N/A:N",
                        cwe_id="CWE-525",
                        owasp_category="A05:2021 Security Misconfiguration",
                        affected_url=url,
                        affected_param="Cache-Control",
                        proof_signal=f"JSON API returned Cache-Control: {cc or 'missing'}",
                        description="An API endpoint returning JSON does not specify Cache-Control: no-store or private.",
                        impact="Shared proxies or CDNs may cache sensitive API responses across users.",
                        remediation_md="Set Cache-Control: no-store, private on dynamic or user-specific API responses.",
                        raw_request=f"GET {urlparse(url).path} HTTP/1.1\nHost: {ctx.domain}",
                        raw_response=format_http_response(resp),
                        curl_poc=f"curl -sI '{url}' | grep -i cache-control",
                    )
        except Exception:
            continue

    if missing_ratelimit_urls:
        ctx.add_finding(
            module_id="api_health_audit",
            category="API Resilience",
            title="API Endpoints Do Not Advertise Rate-Limit Headers",
            severity="info",
            cvss_score=2.0,
            cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:L",
            cwe_id="CWE-770",
            owasp_category="A04:2021 Insecure Design",
            affected_url=ctx.root_url,
            proof_signal=f"No RateLimit/X-RateLimit headers observed on: {', '.join(missing_ratelimit_urls[:4])}",
            description="Probed JSON API routes did not return standard rate-limiting headers (RateLimit-Limit / X-RateLimit-Limit).",
            impact="If backend rate limiting is not enforced at the gateway, endpoints may be exposed to brute-force or resource exhaustion.",
            remediation_md="Enforce per-IP/per-token rate limits at the API gateway and expose standard RateLimit-* headers.",
            raw_request=f"GET {missing_ratelimit_urls[0]} HTTP/1.1\nHost: {ctx.domain}",
            raw_response="RateLimit headers absent from API response.",
            curl_poc=f"curl -sI '{ctx.root_url}{missing_ratelimit_urls[0]}'",
        )

    return ModuleResult(
        module_id="api_health_audit",
        name="Backend API Health, Stack-Trace & HTTP Method Audit",
        category="api",
        trigger_reason=f"Audited TRACE method and {checked_count} discovered API route(s)",
        status="completed",
        duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
        findings_count=len(ctx.findings) - findings_before,
    )


def _check_body_for_debug(ctx: ScanContext, url: str, resp) -> bool:
    body = (resp.text or "")[:20000]
    for label, pattern in STACK_TRACE_PATTERNS:
        if pattern.search(body):
            return ctx.add_finding(
                module_id="api_health_audit",
                category="Debug & Error Leakage",
                title=f"Backend Stack Trace / Debug Information Exposed ({label})",
                severity="high",
                cvss_score=7.5,
                cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N",
                cwe_id="CWE-209",
                owasp_category="A05:2021 Security Misconfiguration",
                affected_url=url,
                proof_signal=f"Response body matched {label} signature (HTTP {resp.status_code})",
                description=f"The backend exposed a raw {label} in its HTTP response.",
                impact="Stack traces reveal internal file paths, framework versions, SQL queries, and sometimes environment variables.",
                remediation_md="Disable DEBUG mode in production, log stack traces server-side only, and return generic error messages to clients.",
                raw_request=f"GET {urlparse(url).path or '/'} HTTP/1.1\nHost: {ctx.domain}",
                raw_response=format_http_response(resp, include_body_snippet=True),
                curl_poc=f"curl -s '{url}'",
            )
    return False
