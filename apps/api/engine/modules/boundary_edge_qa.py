from __future__ import annotations

import time
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

from . import ModuleResult, ScanContext, format_http_response


def _with_query(url: str, extra: dict[str, str]) -> str:
    p = urlparse(url)
    q = dict(parse_qsl(p.query))
    q.update(extra)
    return urlunparse((p.scheme, p.netloc, p.path, p.params, urlencode(q), p.fragment))


BOUNDARY_VECTORS: list[tuple[str, dict[str, str]]] = [
    ("Zero & extreme numeric limit", {"limit": "0", "per_page": "999999"}),
    ("Invalid non-numeric type", {"id": "not_an_integer", "page": "NaN"}),
    ("Impossible calendar date", {"date": "2026-02-31", "from": "2099-99-99"}),
    ("Oversized 1024-char query value", {"filter": "A" * 1024}),
]


async def run_boundary_edge_qa(ctx: ScanContext) -> ModuleResult:
    """
    ISTQB Boundary Value & Edge-Case Input QA Engine.
    Probes discovered API endpoints with zero/huge limits, invalid types,
    impossible dates, and oversized query parameters to catch unhandled 5xx crashes.
    """
    t0 = time.monotonic()
    findings_before = len(ctx.findings)
    auth_hdr = ctx.integration_config.get("authHeader")
    req_headers = {"Authorization": auth_hdr} if auth_hdr else None

    candidates = [
        u for u in list(dict.fromkeys(ctx.api_endpoints))
        if not ctx.http.is_out_of_scope(u) and "{" not in u
    ][:4]

    checks_run = 0
    for url in candidates:
        path = urlparse(url).path or "/"
        for label, params in BOUNDARY_VECTORS:
            test_url = _with_query(url, params)
            try:
                p_t0 = time.monotonic()
                resp = await ctx.http.get(test_url, headers=req_headers, follow_redirects=False)
                p_ms = max(5, int((time.monotonic() - p_t0) * 1000))
                checks_run += 1

                if resp.status_code >= 500:
                    ctx.add_test_case(
                        engine_id="boundary_edge_qa",
                        category="boundary",
                        name=f"{label} handled without 5xx on {path}",
                        endpoint=test_url[:240],
                        http_method="GET",
                        status="failed",
                        expected="HTTP 400/422 or safe fallback",
                        actual=f"HTTP {resp.status_code} Server Error",
                        duration_ms=p_ms,
                    )
                    added = ctx.add_finding(
                        module_id="boundary_edge_qa",
                        category="Boundary Value Bug",
                        title=f"Boundary Input ({label}) Triggers HTTP {resp.status_code} on {path}",
                        severity="high",
                        cvss_score=6.5,
                        cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:H",
                        cwe_id="CWE-20",
                        owasp_category="Input Validation & Boundary Handling",
                        affected_url=test_url[:512],
                        affected_param=", ".join(params.keys()),
                        proof_signal=f"{label} returned HTTP {resp.status_code}",
                        description=f"Supplying boundary edge-case input ({label}) caused an unhandled HTTP {resp.status_code} error.",
                        impact="Invalid client parameters, type mismatches, or extreme pagination values crash backend handlers.",
                        remediation_md="Enforce strict schema validation with min/max bounds, date parsing guards, and max string lengths returning HTTP 400/422.",
                        raw_request=f"GET {path}?{urlencode(params)[:200]} HTTP/1.1\nHost: {ctx.domain}",
                        raw_response=format_http_response(resp, include_body_snippet=True),
                        curl_poc=f"curl -s -i '{test_url[:300]}'",
                        classification="confirmed_bug",
                        expected_result="HTTP 400/422 validation error or clamped default",
                        actual_result=f"HTTP {resp.status_code}",
                    )
                    if added:
                        await ctx.emit("checks", "FINDING", f"[BOUNDARY] {label} crashed {path} ({resp.status_code})")
                else:
                    ctx.add_test_case(
                        engine_id="boundary_edge_qa",
                        category="boundary",
                        name=f"{label} handled cleanly on {path}",
                        endpoint=test_url[:240],
                        http_method="GET",
                        status="passed",
                        expected="HTTP < 500",
                        actual=f"HTTP {resp.status_code}",
                        duration_ms=p_ms,
                    )
            except Exception:
                continue

    ctx.add_coverage(
        engine_id="boundary_edge_qa",
        category="boundary",
        target_ref=f"ISTQB Boundary & Edge-Case Matrix ({checks_run} probes)",
        status="tested" if checks_run > 0 else "not_discovered",
        reason=f"Executed {checks_run} boundary/edge-case probes across {len(candidates)} API route(s).",
    )
    return ModuleResult(
        module_id="boundary_edge_qa",
        name="Boundary Value & Edge-Case Input QA",
        category="functional",
        trigger_reason=f"Executed {checks_run} ISTQB boundary probes",
        status="completed",
        duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
        findings_count=len(ctx.findings) - findings_before,
    )
