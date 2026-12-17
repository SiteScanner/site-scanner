from __future__ import annotations

import re
import secrets
import time
from . import ModuleResult, ScanContext, format_http_response


ENV_LINE_RE = re.compile(r"^[A-Z][A-Z0-9_]{2,}\s*=\s*\S+", re.M)

# (path, title, severity, cvss, cwe, signature_fn, remediation)
EXPOSED_PROBES: list[dict] = [
    {
        "path": "/.env",
        "title": "Exposed Environment Configuration File (/.env)",
        "severity": "critical",
        "cvss": 9.8,
        "cwe": "CWE-200",
        "check": lambda body, ct: "text/html" not in ct and bool(ENV_LINE_RE.search(body)),
        "remediation": "Block public access to dotfiles (.env, .git) at the web server / reverse proxy and immediately rotate any exposed credentials.",
    },
    {
        "path": "/.git/HEAD",
        "title": "Exposed Git Repository Metadata (/.git/HEAD)",
        "severity": "high",
        "cvss": 7.5,
        "cwe": "CWE-538",
        "check": lambda body, ct: "ref: refs/" in body,
        "remediation": "Deny all HTTP access to /.git/ paths in Nginx/Apache/CDN rules and remove .git directories from web roots.",
    },
    {
        "path": "/openapi.json",
        "title": "Publicly Exposed OpenAPI Specification (/openapi.json)",
        "severity": "low",
        "cvss": 3.7,
        "cwe": "CWE-200",
        "check": lambda body, ct: ('"openapi"' in body or '"swagger"' in body) and '"paths"' in body,
        "remediation": "Restrict interactive API schemas (/openapi.json, /docs) to authenticated internal users or disable them in production if not meant to be public.",
    },
    {
        "path": "/swagger.json",
        "title": "Publicly Exposed Swagger Specification (/swagger.json)",
        "severity": "low",
        "cvss": 3.7,
        "cwe": "CWE-200",
        "check": lambda body, ct: ('"swagger"' in body or '"openapi"' in body) and '"paths"' in body,
        "remediation": "Restrict Swagger specifications to internal networks or authenticated developer portals in production.",
    },
    {
        "path": "/actuator/env",
        "title": "Exposed Spring Boot Actuator Environment Endpoint",
        "severity": "critical",
        "cvss": 9.1,
        "cwe": "CWE-200",
        "check": lambda body, ct: '"propertySources"' in body or '"activeProfiles"' in body,
        "remediation": "Disable sensitive Spring Boot Actuator endpoints in production or bind the management port strictly to localhost/internal VPC.",
    },
    {
        "path": "/phpinfo.php",
        "title": "Exposed PHP Diagnostics Page (/phpinfo.php)",
        "severity": "medium",
        "cvss": 5.3,
        "cwe": "CWE-200",
        "check": lambda body, ct: "php version" in body.lower() and "configuration" in body.lower(),
        "remediation": "Delete phpinfo.php and any diagnostic scripts from production web roots.",
    },
    {
        "path": "/server-status",
        "title": "Exposed Apache Server Status Page (/server-status)",
        "severity": "medium",
        "cvss": 5.3,
        "cwe": "CWE-200",
        "check": lambda body, ct: "apache server status" in body.lower(),
        "remediation": "Restrict mod_status (/server-status) to 127.0.0.1 or internal monitoring IPs.",
    },
]


async def run_exposed_files(ctx: ScanContext) -> ModuleResult:
    t0 = time.monotonic()
    findings_before = len(ctx.findings)

    # Establish soft-404 baseline so SPA catch-all 200 OK HTML pages don't trigger false positives
    baseline_len = -1
    baseline_status = 404
    try:
        nonce_path = f"/__sentinel_baseline_{secrets.token_hex(6)}"
        b_resp = await ctx.http.get(f"{ctx.root_url}{nonce_path}", follow_redirects=False)
        baseline_status = b_resp.status_code
        baseline_len = len(b_resp.text or "")
    except Exception:
        pass

    for probe in EXPOSED_PROBES:
        url = f"{ctx.root_url}{probe['path']}"
        if ctx.http.is_out_of_scope(url):
            continue
        try:
            resp = await ctx.http.get(url, follow_redirects=False)
            if resp.status_code != 200:
                continue
            body = (resp.text or "")[:12000]
            ct = resp.headers.get("content-type", "").lower()

            # Skip soft-404 clones
            if (
                baseline_status == 200
                and baseline_len > 0
                and abs(len(body) - baseline_len) < 32
                and "text/html" in ct
            ):
                continue

            if probe["check"](body, ct):
                ctx.add_asset(
                    asset_type="endpoint",
                    url=url,
                    method="GET",
                    status_code=200,
                    source="exposed_files_leak",
                )
                added = ctx.add_finding(
                    module_id="exposed_files_leak",
                    category="Exposed Config & Docs",
                    title=probe["title"],
                    severity=probe["severity"],
                    cvss_score=probe["cvss"],
                    cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N"
                    if probe["severity"] in ("critical", "high")
                    else "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N",
                    cwe_id=probe["cwe"],
                    owasp_category="A05:2021 Security Misconfiguration",
                    affected_url=url,
                    proof_signal=f"HTTP 200 at {probe['path']} matched verified content signature ({len(body)} bytes)",
                    description=f"The path {probe['path']} is publicly reachable and returned confirmed backend configuration or metadata.",
                    impact="Public exposure of configuration files, source metadata, or internal API schemas accelerates reconnaissance and credential compromise.",
                    remediation_md=probe["remediation"],
                    raw_request=f"GET {probe['path']} HTTP/1.1\nHost: {ctx.domain}",
                    raw_response=format_http_response(resp, include_body_snippet=True),
                    curl_poc=f"curl -s '{url}'",
                )
                if added:
                    await ctx.emit("checks", "FINDING", f"[EXPOSED] Confirmed {probe['path']}")
        except Exception:
            continue

    # Check for Directory Listing on root or /static /assets
    if ctx.root_response is not None and "<title>index of /" in (ctx.root_response.text or "").lower():
        added = ctx.add_finding(
            module_id="exposed_files_leak",
            category="Exposed Config & Docs",
            title="Web Server Directory Listing Enabled",
            severity="medium",
            cvss_score=5.3,
            cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N",
            cwe_id="CWE-548",
            owasp_category="A05:2021 Security Misconfiguration",
            affected_url=ctx.root_url,
            proof_signal="Response HTML contains 'Index of /' directory listing title",
            description="The web server has autoindex / directory listing enabled.",
            impact="Visitors can browse internal files, backups, and unlinked assets directly.",
            remediation_md="Disable autoindex (Nginx: autoindex off; Apache: Options -Indexes).",
            raw_request=f"GET / HTTP/1.1\nHost: {ctx.domain}",
            raw_response=format_http_response(ctx.root_response, include_body_snippet=True),
            curl_poc=f"curl -s '{ctx.root_url}'",
        )
        if added:
            await ctx.emit("checks", "FINDING", "[EXPOSED] Directory listing enabled on origin")

    # Non-destructive GraphQL Introspection Check (if /graphql discovered or in deep profile)
    graphql_urls = [u for u in ctx.api_endpoints if "graphql" in u.lower()]
    if not graphql_urls and ctx.profile == "deep":
        graphql_urls = [f"{ctx.root_url}/graphql"]

    for gql_url in graphql_urls[:2]:
        if ctx.http.is_out_of_scope(gql_url):
            continue
        try:
            g_resp = await ctx.http.post(
                gql_url,
                json_body={"query": "{ __schema { queryType { name } } }"},
                follow_redirects=False,
            )
            if (
                g_resp.status_code == 200
                and '"__schema"' in (g_resp.text or "")
                and '"queryType"' in (g_resp.text or "")
            ):
                added = ctx.add_finding(
                    module_id="exposed_files_leak",
                    category="API Exposure",
                    title="GraphQL Introspection Enabled in Production",
                    severity="medium",
                    cvss_score=5.3,
                    cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N",
                    cwe_id="CWE-200",
                    owasp_category="A05:2021 Security Misconfiguration",
                    affected_url=gql_url,
                    affected_param="__schema",
                    proof_signal="POST /graphql returned __schema.queryType metadata without authentication",
                    description="The GraphQL endpoint allows unauthenticated introspection queries.",
                    impact="Attackers can enumerate every query, mutation, and hidden field in your backend schema.",
                    remediation_md="Disable GraphQL introspection in production environments and enforce authentication on the GraphQL endpoint.",
                    raw_request=f"POST /graphql HTTP/1.1\nHost: {ctx.domain}\nContent-Type: application/json\n\n{{\"query\":\"{{ __schema {{ queryType {{ name }} }} }}\"}}",
                    raw_response=format_http_response(g_resp, include_body_snippet=True),
                    curl_poc=f"curl -s -X POST -H 'Content-Type: application/json' -d '{{\"query\":\"{{__schema{{queryType{{name}}}}}}\"}}' '{gql_url}'",
                )
                if added:
                    await ctx.emit("checks", "FINDING", f"[GRAPHQL] Introspection enabled on {gql_url}")
        except Exception:
            continue

    return ModuleResult(
        module_id="exposed_files_leak",
        name="Exposed Config, API Docs & GraphQL Introspection Audit",
        category="misconfig",
        trigger_reason=f"Checked {len(EXPOSED_PROBES)} high-signal backend config/doc paths + GraphQL",
        status="completed",
        duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
        findings_count=len(ctx.findings) - findings_before,
    )
