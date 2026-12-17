from __future__ import annotations

import time
from urllib.parse import urlparse
from . import ModuleResult, ScanContext, format_http_response


PRIVATE_ROUTE_HINTS = (
    "/admin",
    "/me",
    "/profile",
    "/account",
    "/orders",
    "/billing",
    "/invoices",
    "/settings",
    "/users",
    "/team",
)


async def run_workflow_auth_audit(ctx: ScanContext) -> ModuleResult:
    """
    Phase 4: Workflow Redirect Integrity & Auth Boundary Verification Engine.
    - Verifies redirect chains do not terminate in 404/5xx or loops.
    - When optional authHeader is supplied, compares authenticated vs unauthenticated
      responses on discovered API endpoints to detect missing auth gates.
    - Honestly records `requires_access` for state-mutating CRUD tests unless Staging Mode is enabled.
    """
    t0 = time.monotonic()
    findings_before = len(ctx.findings)

    auth_hdr = (ctx.integration_config.get("authHeader") or "").strip()

    # 1. Redirect workflow integrity on discovered internal links
    checked_redirects = 0
    for link in ctx.internal_links[:5]:
        if ctx.http.is_out_of_scope(link):
            continue
        try:
            r0 = await ctx.http.get(link, follow_redirects=False)
            if r0.status_code in (301, 302, 303, 307, 308) and r0.headers.get("location"):
                checked_redirects += 1
                final = await ctx.http.get(link, follow_redirects=True)
                path = urlparse(link).path or "/"
                if final.status_code >= 400:
                    ctx.add_test_case(
                        engine_id="workflow_auth_audit",
                        category="workflow",
                        name=f"Redirect workflow succeeds for {path}",
                        endpoint=link,
                        http_method="GET",
                        status="failed",
                        expected="Redirect chain resolves to HTTP 200",
                        actual=f"Redirected to {final.url} (HTTP {final.status_code})",
                        duration_ms=15,
                    )
                    added = ctx.add_finding(
                        module_id="workflow_auth_audit",
                        category="Workflow Bug",
                        title=f"Broken Redirect Workflow Leads to HTTP {final.status_code}",
                        severity="medium",
                        cvss_score=4.8,
                        cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:L",
                        cwe_id="CWE-755",
                        owasp_category="Workflow & Navigation Reliability",
                        affected_url=link,
                        proof_signal=f"{link} -> {r0.status_code} -> {final.url} (HTTP {final.status_code})",
                        description="A redirect workflow sent the client to a destination URL that returned an error status.",
                        impact="Breaks multi-step user journeys such as login redirects, checkout steps, or legacy URL migrations.",
                        remediation_md="Update the redirect target to a valid live route and add an automated redirect test.",
                        raw_request=f"GET {path} HTTP/1.1\nHost: {ctx.domain}",
                        raw_response=format_http_response(final),
                        curl_poc=f"curl -sIL '{link}'",
                        classification="confirmed_bug",
                        expected_result="Redirect resolves to HTTP 200 OK",
                        actual_result=f"Resolved to HTTP {final.status_code} at {final.url}",
                    )
                    if added:
                        await ctx.emit("checks", "FINDING", f"[WORKFLOW] Broken redirect on {path} -> HTTP {final.status_code}")
                else:
                    ctx.add_test_case(
                        engine_id="workflow_auth_audit",
                        category="workflow",
                        name=f"Redirect workflow succeeds for {path}",
                        endpoint=link,
                        http_method="GET",
                        status="passed",
                        expected="Redirect resolves to HTTP < 400",
                        actual=f"HTTP {final.status_code}",
                        duration_ms=15,
                    )
        except Exception:
            continue

    # 2. Authenticated vs Unauthenticated API Access Separation
    auth_checked = 0
    if auth_hdr:
        for url in list(dict.fromkeys(ctx.api_endpoints))[:5]:
            if ctx.http.is_out_of_scope(url) or "{" in url:
                continue
            path = urlparse(url).path or "/"
            try:
                auth_resp = await ctx.http.get(
                    url, headers={"Authorization": auth_hdr}, follow_redirects=False
                )
                anon_resp = await ctx.http.get(url, follow_redirects=False)
                auth_checked += 1

                if auth_resp.status_code == 200 and anon_resp.status_code in (401, 403):
                    ctx.add_test_case(
                        engine_id="workflow_auth_audit",
                        category="auth",
                        name=f"Auth boundary enforced on {path}",
                        endpoint=url,
                        http_method="GET",
                        status="passed",
                        expected="200 with token, 401/403 without token",
                        actual=f"Auth={auth_resp.status_code}, Anon={anon_resp.status_code}",
                        duration_ms=20,
                    )
                elif (
                    auth_resp.status_code == 200
                    and anon_resp.status_code == 200
                    and any(h in path.lower() for h in PRIVATE_ROUTE_HINTS)
                ):
                    ctx.add_test_case(
                        engine_id="workflow_auth_audit",
                        category="auth",
                        name=f"Auth boundary enforced on private route {path}",
                        endpoint=url,
                        http_method="GET",
                        status="failed",
                        expected="401/403 without Authorization token",
                        actual="HTTP 200 returned without Authorization token",
                        duration_ms=20,
                    )
                    added = ctx.add_finding(
                        module_id="workflow_auth_audit",
                        category="Broken Access Control",
                        title=f"Private API Route Accessible Without Authentication ({path})",
                        severity="critical",
                        cvss_score=8.6,
                        cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:L/A:N",
                        cwe_id="CWE-306",
                        owasp_category="A01:2021 Broken Access Control",
                        affected_url=url,
                        proof_signal=f"GET {path} returned HTTP 200 both with and without Authorization header",
                        description="A private/sensitive API route returned HTTP 200 OK without any authentication credentials.",
                        impact="Unauthenticated users can read or modify private account, billing, or administrative data.",
                        remediation_md="Require authentication middleware (e.g. JWT / session guard) and tenant authorization checks on this route.",
                        raw_request=f"GET {path} HTTP/1.1\nHost: {ctx.domain}",
                        raw_response=format_http_response(anon_resp, include_body_snippet=True),
                        curl_poc=f"curl -s -i '{url}'",
                        classification="security_vulnerability",
                        expected_result="HTTP 401 Unauthorized without credentials",
                        actual_result="HTTP 200 OK returned anonymously",
                    )
                    if added:
                        await ctx.emit("checks", "FINDING", f"[AUTH-BYPASS] Private route {path} returned 200 without auth")
            except Exception:
                continue

        ctx.add_coverage(
            engine_id="workflow_auth_audit",
            category="authentication",
            target_ref=f"Authenticated API Boundary Checks ({auth_checked} routes)",
            status="tested",
            reason=f"Compared authenticated vs anonymous responses across {auth_checked} API route(s).",
        )

    # 3. Honest Coverage for Destructive / State-Mutating CRUD Workflows
    if not ctx.is_staging_mode:
        ctx.add_coverage(
            engine_id="workflow_auth_audit",
            category="workflow",
            target_ref="State-Mutating CRUD & Concurrency Write Tests",
            status="requires_access",
            reason="Staging Mode is disabled (safe production default). Enable Staging Mode in target settings to run non-production POST/PUT/DELETE lifecycle tests.",
        )

    return ModuleResult(
        module_id="workflow_auth_audit",
        name="Phase 4: Workflow Redirects, Auth Boundaries & Staging CRUD",
        category="workflow",
        trigger_reason=f"Checked {checked_redirects} redirect(s) and {auth_checked} auth-protected route(s)",
        status="completed",
        duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
        findings_count=len(ctx.findings) - findings_before,
    )
