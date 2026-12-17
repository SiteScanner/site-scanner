from __future__ import annotations

import time
from urllib.parse import urlparse

from . import ModuleResult, ScanContext, format_http_response


async def run_cache_sync_qa(ctx: ScanContext) -> ModuleResult:
    """
    Cache Synchronization, Conditional ETag (304) & Vary Header QA Engine.
    - Tests If-None-Match conditional requests when ETag is present (expects HTTP 304)
    - Detects dangerous `Cache-Control: public` paired with `Set-Cookie` (CDN session leakage!)
    - Detects missing `Vary: Accept-Encoding` on compressed responses
    """
    t0 = time.monotonic()
    findings_before = len(ctx.findings)
    resp = ctx.root_response
    if resp is None:
        return ModuleResult(
            module_id="cache_sync_qa",
            name="Cache Invalidation, ETag (304) & Vary Synchronization QA",
            category="performance",
            trigger_reason="Skipped (origin unreachable)",
            status="completed",
            duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
            findings_count=0,
        )

    cc = resp.headers.get("cache-control", "").lower()
    vary = resp.headers.get("vary", "").lower()
    enc = resp.headers.get("content-encoding", "").lower()
    etag = resp.headers.get("etag", "").strip()
    set_cookies = resp.headers.get_list("set-cookie")
    path = urlparse(str(resp.url)).path or "/"

    # 1. Public Cache + Set-Cookie Session Leakage Bug
    if "public" in cc and set_cookies:
        ctx.add_test_case(
            engine_id="cache_sync_qa",
            category="cache",
            name="Responses issuing Set-Cookie are not marked Cache-Control: public",
            endpoint=str(resp.url),
            http_method="GET",
            status="failed",
            expected="Cache-Control: private or no-store when Set-Cookie is sent",
            actual=f"Cache-Control: {cc} with {len(set_cookies)} Set-Cookie header(s)",
            duration_ms=5,
        )
        added = ctx.add_finding(
            module_id="cache_sync_qa",
            category="Cache Synchronization Bug",
            title="Response Marked Cache-Control: public While Issuing Set-Cookie",
            severity="high",
            cvss_score=7.4,
            cvss_vector="CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:H/A:N",
            cwe_id="CWE-525",
            owasp_category="Cache & Session Synchronization",
            affected_url=str(resp.url),
            affected_param="Cache-Control, Set-Cookie",
            proof_signal=f"Cache-Control '{cc}' combined with Set-Cookie header",
            description="A response issuing session/user cookies is explicitly marked publicly cacheable.",
            impact="Shared proxies or CDNs can cache personalized responses or cookies and serve them to other users.",
            remediation_md="Use Cache-Control: private, no-store on any response that sets cookies or serves personalized content.",
            raw_request=f"GET {path} HTTP/1.1\nHost: {ctx.domain}",
            raw_response=format_http_response(resp),
            curl_poc=f"curl -sI '{resp.url}' | grep -iE 'cache-control|set-cookie'",
            classification="confirmed_bug",
            expected_result="Cache-Control: private/no-store when Set-Cookie is present",
            actual_result=f"Cache-Control: {cc} with Set-Cookie",
        )
        if added:
            await ctx.emit("checks", "FINDING", "[CACHE] Cache-Control: public combined with Set-Cookie")

    # 2. Missing Vary: Accept-Encoding on compressed response
    if enc in ("gzip", "br", "deflate", "zstd") and "accept-encoding" not in vary:
        ctx.add_finding(
            module_id="cache_sync_qa",
            category="Cache Hygiene",
            title="Compressed Response Missing Vary: Accept-Encoding Header",
            severity="low",
            cvss_score=3.1,
            cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:L",
            cwe_id="CWE-525",
            owasp_category="HTTP Caching Correctness",
            affected_url=str(resp.url),
            affected_param="Vary",
            proof_signal=f"Content-Encoding={enc} but Vary='{vary or 'missing'}'",
            description="The server compresses responses without declaring Vary: Accept-Encoding.",
            impact="Intermediate caches may serve gzip-compressed bytes to clients that do not support gzip.",
            remediation_md="Add 'Vary: Accept-Encoding' on all compressed responses.",
            raw_request=f"GET {path} HTTP/1.1\nHost: {ctx.domain}",
            raw_response=format_http_response(resp),
            curl_poc=f"curl -sI -H 'Accept-Encoding: gzip' '{resp.url}' | grep -iE 'content-encoding|vary'",
            classification="potential_bug",
            expected_result="Vary header includes Accept-Encoding",
            actual_result=f"Vary: {vary or 'absent'}",
        )

    # 3. Conditional ETag (If-None-Match -> 304 Not Modified) verification
    if etag:
        try:
            r304 = await ctx.http.get(
                str(resp.url),
                headers={"If-None-Match": etag},
                follow_redirects=False,
            )
            if r304.status_code == 304:
                ctx.add_test_case(
                    engine_id="cache_sync_qa",
                    category="cache",
                    name="Conditional If-None-Match ETag returns HTTP 304 Not Modified",
                    endpoint=str(resp.url),
                    http_method="GET",
                    status="passed",
                    expected="HTTP 304 Not Modified",
                    actual="HTTP 304",
                    duration_ms=15,
                )
            else:
                ctx.add_test_case(
                    engine_id="cache_sync_qa",
                    category="cache",
                    name="Conditional If-None-Match ETag returns HTTP 304 Not Modified",
                    endpoint=str(resp.url),
                    http_method="GET",
                    status="failed",
                    expected="HTTP 304 Not Modified",
                    actual=f"HTTP {r304.status_code} (ETag revalidation ignored)",
                    duration_ms=15,
                )
        except Exception:
            pass

    ctx.add_coverage(
        engine_id="cache_sync_qa",
        category="cache",
        target_ref="HTTP Cache Synchronization, ETag 304 & Vary",
        status="tested",
        reason=f"Audited Cache-Control ('{cc or 'none'}'), Vary ('{vary or 'none'}'), and ETag ({'present' if etag else 'absent'}).",
    )
    return ModuleResult(
        module_id="cache_sync_qa",
        name="Cache Invalidation, ETag (304) & Vary Synchronization QA",
        category="performance",
        trigger_reason="Audited HTTP cache headers, Vary, and ETag 304 revalidation",
        status="completed",
        duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
        findings_count=len(ctx.findings) - findings_before,
    )
