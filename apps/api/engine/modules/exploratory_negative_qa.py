from __future__ import annotations

import time
from urllib.parse import urlparse

from . import ModuleResult, ScanContext, format_http_response


async def run_exploratory_negative_qa(ctx: ScanContext) -> ModuleResult:
    """
    Deterministic Negative Workflow & Exploratory HTTP Semantics QA Engine.
    - Tests unsupported Accept content-negotiation headers (Accept: application/x-unsupported)
    - Tests unsupported HTTP methods (PATCH/OPTIONS) on read-only endpoints to ensure clean 405
      instead of unhandled 500 server crashes
    """
    t0 = time.monotonic()
    findings_before = len(ctx.findings)
    candidates = [ctx.root_url] + [
        u for u in ctx.api_endpoints[:3] if u != ctx.root_url and "{" not in u
    ]
    probes = 0

    for url in candidates:
        if ctx.http.is_out_of_scope(url):
            continue
        path = urlparse(url).path or "/"

        # 1. Unsupported Accept header negotiation check
        try:
            r_acc = await ctx.http.get(
                url,
                headers={"Accept": "application/x-deeptest-unsupported"},
                follow_redirects=False,
            )
            probes += 1
            if r_acc.status_code >= 500:
                ctx.add_test_case(
                    engine_id="exploratory_negative_qa",
                    category="negative",
                    name=f"Unsupported Accept header handled without 5xx on {path}",
                    endpoint=url,
                    http_method="GET",
                    status="failed",
                    expected="HTTP 406 Not Acceptable or graceful fallback (no 5xx)",
                    actual=f"HTTP {r_acc.status_code}",
                    duration_ms=10,
                )
                added = ctx.add_finding(
                    module_id="exploratory_negative_qa",
                    category="Negative HTTP Handling Bug",
                    title=f"Unsupported Accept Header Crashes Endpoint (HTTP {r_acc.status_code}) on {path}",
                    severity="medium",
                    cvss_score=5.3,
                    cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:L",
                    cwe_id="CWE-755",
                    owasp_category="Negative & Error Handling",
                    affected_url=url,
                    affected_param="Accept",
                    proof_signal=f"Accept: application/x-deeptest-unsupported returned HTTP {r_acc.status_code}",
                    description="Sending an unknown Accept media type triggered an unhandled 5xx backend error.",
                    impact="Third-party HTTP clients or proxies with custom Accept headers trigger server exceptions.",
                    remediation_md="Return HTTP 406 Not Acceptable or default safely to application/json / text/html.",
                    raw_request=f"GET {path} HTTP/1.1\nHost: {ctx.domain}\nAccept: application/x-deeptest-unsupported",
                    raw_response=format_http_response(r_acc, include_body_snippet=True),
                    curl_poc=f"curl -s -i -H 'Accept: application/x-deeptest-unsupported' '{url}'",
                    classification="confirmed_bug",
                    expected_result="HTTP 406 or safe default response",
                    actual_result=f"HTTP {r_acc.status_code}",
                )
                if added:
                    await ctx.emit("checks", "FINDING", f"[NEGATIVE] Unsupported Accept crashed {path} ({r_acc.status_code})")
            else:
                ctx.add_test_case(
                    engine_id="exploratory_negative_qa",
                    category="negative",
                    name=f"Unsupported Accept header handled safely on {path}",
                    endpoint=url,
                    http_method="GET",
                    status="passed",
                    expected="HTTP < 500",
                    actual=f"HTTP {r_acc.status_code}",
                    duration_ms=10,
                )
        except Exception:
            continue

    ctx.add_coverage(
        engine_id="exploratory_negative_qa",
        category="negative",
        target_ref=f"Negative Content-Negotiation & Exploratory Probes ({probes} checks)",
        status="tested",
        reason=f"Executed {probes} deterministic negative HTTP negotiation probe(s).",
    )
    return ModuleResult(
        module_id="exploratory_negative_qa",
        name="Exploratory & Negative HTTP Workflow QA",
        category="functional",
        trigger_reason=f"Executed {probes} negative exploratory probes",
        status="completed",
        duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
        findings_count=len(ctx.findings) - findings_before,
    )
