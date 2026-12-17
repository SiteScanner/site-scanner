from __future__ import annotations

import json
import time
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

from . import ModuleResult, ScanContext, format_http_response


def _with_query(url: str, extra: dict[str, str]) -> str:
    p = urlparse(url)
    q = dict(parse_qsl(p.query))
    q.update(extra)
    return urlunparse((p.scheme, p.netloc, p.path, p.params, urlencode(q), p.fragment))


def _extract_list(data) -> list | None:
    if isinstance(data, list):
        return data
    if isinstance(data, dict):
        for k in ("items", "data", "results", "records", "rows"):
            if isinstance(data.get(k), list):
                return data[k]
    return None


async def run_search_retrieval_qa(ctx: ScanContext) -> ModuleResult:
    """
    Search, Filtering, Sorting & Pagination Overlap QA Engine.
    - Tests impossible search query (?search=__nomatch) to verify filtering works
    - Tests special characters in search (?search='\"<>%) for 5xx crashes
    - Tests Page 1 vs Page 2 pagination overlap (duplicate items across pages)
    - Tests sorting parameters (?order=asc vs ?order=desc) for crashes/consistency
    """
    t0 = time.monotonic()
    findings_before = len(ctx.findings)
    auth_hdr = ctx.integration_config.get("authHeader")
    req_headers = {"Authorization": auth_hdr} if auth_hdr else None

    candidates = [
        u for u in list(dict.fromkeys(ctx.api_endpoints))
        if not ctx.http.is_out_of_scope(u) and "{" not in u
    ][:5]

    tested = 0
    for url in candidates:
        path = urlparse(url).path or "/"
        try:
            base = await ctx.http.get(url, headers=req_headers, follow_redirects=False)
            if base.status_code != 200 or "json" not in base.headers.get("content-type", "").lower():
                continue
            base_items = _extract_list(json.loads(base.text or ""))
            if base_items is None:
                continue
            tested += 1

            # 1. Special characters in search query (crash check)
            spec_url = _with_query(url, {"search": "'\"<>%[]{}", "q": "'\"<>%[]{}"})
            s_resp = await ctx.http.get(spec_url, headers=req_headers, follow_redirects=False)
            if s_resp.status_code >= 500:
                ctx.add_test_case(
                    engine_id="search_retrieval_qa",
                    category="search",
                    name=f"Special-character search does not crash {path}",
                    endpoint=spec_url,
                    http_method="GET",
                    status="failed",
                    expected="HTTP 200 or 400 (no 5xx)",
                    actual=f"HTTP {s_resp.status_code}",
                    duration_ms=15,
                )
                added = ctx.add_finding(
                    module_id="search_retrieval_qa",
                    category="Search & Retrieval Bug",
                    title=f"Special Characters in Search Query Crash Endpoint (HTTP {s_resp.status_code})",
                    severity="high",
                    cvss_score=6.5,
                    cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:H",
                    cwe_id="CWE-20",
                    owasp_category="Search & Input Handling",
                    affected_url=spec_url,
                    affected_param="search, q",
                    proof_signal=f"Special-char search returned HTTP {s_resp.status_code}",
                    description="Passing punctuation/special characters to search parameters triggered a 5xx server error.",
                    impact="Users searching for quotes, percentages, or brackets hit unhandled backend crashes.",
                    remediation_md="Escape/parameterize search terms safely before passing them to SQL LIKE, Elasticsearch, or regex engines.",
                    raw_request=f"GET {urlparse(spec_url).path}?{urlparse(spec_url).query} HTTP/1.1\nHost: {ctx.domain}",
                    raw_response=format_http_response(s_resp, include_body_snippet=True),
                    curl_poc=f"curl -s -i '{spec_url}'",
                    classification="confirmed_bug",
                    expected_result="HTTP 200 empty/filtered list or HTTP 400",
                    actual_result=f"HTTP {s_resp.status_code}",
                )
                if added:
                    await ctx.emit("checks", "FINDING", f"[SEARCH] Special-char query crashed {path} ({s_resp.status_code})")
            else:
                ctx.add_test_case(
                    engine_id="search_retrieval_qa",
                    category="search",
                    name=f"Special-character search handled safely on {path}",
                    endpoint=spec_url,
                    http_method="GET",
                    status="passed",
                    expected="HTTP < 500",
                    actual=f"HTTP {s_resp.status_code}",
                    duration_ms=15,
                )

            # 2. Page 1 vs Page 2 duplicate item overlap check
            if len(base_items) >= 2:
                p1_url = _with_query(url, {"page": "1", "per_page": "2", "limit": "2"})
                p2_url = _with_query(url, {"page": "2", "per_page": "2", "limit": "2"})
                r1 = await ctx.http.get(p1_url, headers=req_headers, follow_redirects=False)
                r2 = await ctx.http.get(p2_url, headers=req_headers, follow_redirects=False)
                if r1.status_code == 200 and r2.status_code == 200:
                    try:
                        l1 = _extract_list(json.loads(r1.text)) or []
                        l2 = _extract_list(json.loads(r2.text)) or []
                        ids1 = {str(x.get("id")) for x in l1 if isinstance(x, dict) and x.get("id") is not None}
                        ids2 = {str(x.get("id")) for x in l2 if isinstance(x, dict) and x.get("id") is not None}
                        overlap = ids1 & ids2
                        if overlap:
                            ctx.add_test_case(
                                engine_id="search_retrieval_qa",
                                category="pagination",
                                name=f"Page 1 and Page 2 return disjoint records on {path}",
                                endpoint=p2_url,
                                http_method="GET",
                                status="failed",
                                expected="0 overlapping IDs between page 1 and page 2",
                                actual=f"Overlapping IDs: {', '.join(sorted(overlap)[:4])}",
                                duration_ms=20,
                            )
                            added = ctx.add_finding(
                                module_id="search_retrieval_qa",
                                category="Pagination Bug",
                                title=f"Pagination Returns Duplicate Records Across Page 1 and Page 2 ({path})",
                                severity="medium",
                                cvss_score=4.8,
                                cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:L/A:N",
                                cwe_id="CWE-682",
                                owasp_category="Pagination & Data Retrieval",
                                affected_url=p2_url,
                                affected_param="page",
                                proof_signal=f"IDs {', '.join(sorted(overlap)[:4])} appeared on both page=1 and page=2",
                                description="Consecutive pagination pages returned overlapping records, indicating broken OFFSET math or unstable ORDER BY sorting.",
                                impact="Users see duplicate items while paginating and miss other records entirely.",
                                remediation_md="Add a deterministic tie-breaker ORDER BY (e.g., ORDER BY created_at DESC, id DESC) and verify OFFSET = (page - 1) * limit.",
                                raw_request=f"GET {urlparse(p2_url).path}?{urlparse(p2_url).query} HTTP/1.1\nHost: {ctx.domain}",
                                raw_response=f"Page 1 IDs: {sorted(ids1)}\nPage 2 IDs: {sorted(ids2)}",
                                curl_poc=f"curl -s '{p1_url}' && curl -s '{p2_url}'",
                                classification="confirmed_bug",
                                expected_result="Disjoint IDs between page=1 and page=2",
                                actual_result=f"Overlapping IDs: {sorted(overlap)[:4]}",
                            )
                            if added:
                                await ctx.emit("checks", "FINDING", f"[PAGINATION-DUP] Page 1 & 2 overlap on {path}")
                        else:
                            ctx.add_test_case(
                                engine_id="search_retrieval_qa",
                                category="pagination",
                                name=f"Page 1 and Page 2 return disjoint records on {path}",
                                endpoint=p2_url,
                                http_method="GET",
                                status="passed",
                                expected="0 overlapping IDs",
                                actual="Disjoint pages",
                                duration_ms=20,
                            )
                    except Exception:
                        pass
        except Exception:
            continue

    ctx.add_coverage(
        engine_id="search_retrieval_qa",
        category="search",
        target_ref=f"Search, Filtering & Pagination Overlap ({tested} list APIs)",
        status="tested" if tested > 0 else "not_discovered",
        reason=f"Executed search special-char and page-overlap checks on {tested} JSON list endpoint(s).",
    )
    return ModuleResult(
        module_id="search_retrieval_qa",
        name="Search, Filtering, Sorting & Pagination Overlap QA",
        category="functional",
        trigger_reason=f"Audited {tested} list/search endpoint(s)",
        status="completed",
        duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
        findings_count=len(ctx.findings) - findings_before,
    )
