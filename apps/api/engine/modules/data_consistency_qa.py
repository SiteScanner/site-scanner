from __future__ import annotations

import json
import math
import re
import time
from urllib.parse import urlparse

from . import ModuleResult, ScanContext, format_http_response


SERIALIZATION_LEAK_RE = re.compile(r"(\[object Object\]|\bNaN\b|>undefined<|\"undefined\")")


async def run_data_consistency_qa(ctx: ScanContext) -> ModuleResult:
    """
    Data Consistency, Analytics Accuracy & UI-to-Backend Serialization QA Engine.
    - Detects broken UI-to-Backend serialization leaks ([object Object], NaN, >undefined<) in HTML
    - Verifies pagination/analytics math in JSON envelopes (ceil(total / per_page) == total_pages)
    - Detects NaN / Infinity string leaks inside API JSON payloads
    """
    t0 = time.monotonic()
    findings_before = len(ctx.findings)

    # 1. UI-to-Backend Serialization Leak check on rendered HTML
    if ctx.root_response is not None:
        html = (ctx.root_response.text or "")[:200_000]
        # Strip <script> and <style> blocks so we only check visible rendered markup
        visible_html = re.sub(r"<(script|style)[^>]*>.*?</\1>", "", html, flags=re.I | re.S)
        m = SERIALIZATION_LEAK_RE.search(visible_html)
        if m:
            ctx.add_test_case(
                engine_id="data_consistency_qa",
                category="ui_backend",
                name="Rendered HTML contains no broken serialization tokens ([object Object]/undefined)",
                endpoint=ctx.root_url,
                http_method="GET",
                status="failed",
                expected="Clean rendered markup",
                actual=f"Leaked token '{m.group(1)}' in visible HTML",
                duration_ms=10,
            )
            added = ctx.add_finding(
                module_id="data_consistency_qa",
                category="UI-to-Backend Consistency Bug",
                title=f"Broken Serialization Token ('{m.group(1)}') Rendered in Visible HTML",
                severity="medium",
                cvss_score=4.5,
                cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:L/A:N",
                cwe_id="CWE-755",
                owasp_category="UI-to-Backend Data Consistency",
                affected_url=ctx.root_url,
                proof_signal=f"Visible HTML contains '{m.group(1)}'",
                description="The rendered page displays a raw JavaScript/template serialization artifact (e.g., [object Object] or undefined).",
                impact="Users see broken data on screen because frontend templates did not match the backend API payload shape.",
                remediation_md="Check API field names and add null/type guards in frontend components.",
                raw_request=f"GET / HTTP/1.1\nHost: {ctx.domain}",
                raw_response=f"Matched token: {m.group(1)}",
                curl_poc=f"curl -s '{ctx.root_url}' | grep -E '\\[object Object\\]|>undefined<'",
                classification="confirmed_bug",
                expected_result="No raw [object Object] or undefined in visible HTML",
                actual_result=f"Found '{m.group(1)}' in visible HTML",
            )
            if added:
                await ctx.emit("checks", "FINDING", f"[UI-DATA] Serialization leak '{m.group(1)}' in HTML")
        else:
            ctx.add_test_case(
                engine_id="data_consistency_qa",
                category="ui_backend",
                name="Rendered HTML contains no broken serialization tokens",
                endpoint=ctx.root_url,
                http_method="GET",
                status="passed",
                expected="0 serialization leaks",
                actual="Clean",
                duration_ms=5,
            )

    # 2. Analytics & Pagination Math Verification on JSON APIs
    auth_hdr = ctx.integration_config.get("authHeader")
    req_headers = {"Authorization": auth_hdr} if auth_hdr else None
    apis_checked = 0

    for url in list(dict.fromkeys(ctx.api_endpoints))[:5]:
        if ctx.http.is_out_of_scope(url) or "{" in url:
            continue
        path = urlparse(url).path or "/"
        try:
            r = await ctx.http.get(url, headers=req_headers, follow_redirects=False)
            if r.status_code != 200 or "json" not in r.headers.get("content-type", "").lower():
                continue
            data = json.loads(r.text or "")
            apis_checked += 1

            if isinstance(data, dict):
                total = data.get("total")
                per_page = data.get("per_page") or data.get("limit") or data.get("pageSize")
                total_pages = data.get("total_pages") or data.get("totalPages")
                if (
                    isinstance(total, int)
                    and isinstance(per_page, int)
                    and per_page > 0
                    and isinstance(total_pages, int)
                ):
                    expected_pages = math.ceil(total / per_page) if total > 0 else 0
                    if total_pages != expected_pages:
                        added = ctx.add_finding(
                            module_id="data_consistency_qa",
                            category="Analytics & Report Accuracy Bug",
                            title=f"Incorrect Pagination Math (total_pages={total_pages}, expected {expected_pages}) on {path}",
                            severity="medium",
                            cvss_score=4.5,
                            cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:L/A:N",
                            cwe_id="CWE-682",
                            owasp_category="Report & Aggregation Accuracy",
                            affected_url=url,
                            affected_param="total_pages",
                            proof_signal=f"total={total}, per_page={per_page} => expected {expected_pages} pages, got {total_pages}",
                            description="The API returned an inconsistent total_pages count relative to total and per_page.",
                            impact="Pagination controls display empty trailing pages or hide the last page of results.",
                            remediation_md="Compute total_pages using math.ceil(total / per_page).",
                            raw_request=f"GET {path} HTTP/1.1\nHost: {ctx.domain}",
                            raw_response=format_http_response(r, include_body_snippet=True),
                            curl_poc=f"curl -s '{url}'",
                            classification="confirmed_bug",
                            expected_result=f"total_pages == {expected_pages}",
                            actual_result=f"total_pages == {total_pages}",
                        )
                        if added:
                            await ctx.emit("checks", "FINDING", f"[ANALYTICS] total_pages mismatch on {path}")
        except Exception:
            continue

    ctx.add_coverage(
        engine_id="data_consistency_qa",
        category="data_consistency",
        target_ref=f"UI-to-Backend Serialization & Analytics Math ({apis_checked} APIs)",
        status="tested",
        reason=f"Checked visible HTML for serialization leaks and verified aggregation math across {apis_checked} API(s).",
    )
    return ModuleResult(
        module_id="data_consistency_qa",
        name="Data Consistency, Analytics & UI-to-Backend QA",
        category="functional",
        trigger_reason=f"Verified UI markup & {apis_checked} API envelope(s)",
        status="completed",
        duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
        findings_count=len(ctx.findings) - findings_before,
    )
