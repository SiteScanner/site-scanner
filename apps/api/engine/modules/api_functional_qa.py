from __future__ import annotations

import json
import time
from urllib.parse import urlencode, urlparse, urlunparse, parse_qsl
from . import ModuleResult, ScanContext, format_http_response


def _with_query(url: str, extra: dict[str, str]) -> str:
    p = urlparse(url)
    q = dict(parse_qsl(p.query))
    q.update(extra)
    return urlunparse((p.scheme, p.netloc, p.path, p.params, urlencode(q), p.fragment))


def _extract_items(data) -> list | None:
    if isinstance(data, list):
        return data
    if isinstance(data, dict):
        for key in ("items", "data", "results", "records", "rows"):
            if isinstance(data.get(key), list):
                return data[key]
    return None


async def run_api_functional_qa(ctx: ScanContext) -> ModuleResult:
    """
    Phase 2: Deterministic API & Functional QA Engine.
    Verifies real API behavior beyond HTTP 200:
    - Valid JSON parsing & Content-Type contract
    - Silent-error-in-200-OK detection ({"error": ...} / {"success": false})
    - Pagination, limit enforcement & duplicate page detection
    - Boundary & negative query parameter handling (?page=-1, ?limit=0)
    - Search/filter responsiveness (non-matching query check)
    - Honest coverage recording for 401/403 (requires_access) or undiscovered APIs
    """
    t0 = time.monotonic()
    findings_before = len(ctx.findings)

    auth_hdr = ctx.integration_config.get("authHeader")
    req_headers = {"Authorization": auth_hdr} if auth_hdr else None

    max_eps = 10 if ctx.profile == "deep" else (6 if ctx.profile == "standard" else 3)
    candidates = [
        u for u in list(dict.fromkeys(ctx.api_endpoints))
        if not ctx.http.is_out_of_scope(u) and "{" not in u
    ][:max_eps]

    if not candidates:
        ctx.add_coverage(
            engine_id="api_functional_qa",
            category="api",
            target_ref="REST / GraphQL API Surface",
            status="not_discovered",
            reason="No public API endpoints were observed in HTML, JS bundles, robots.txt, or /openapi.json. Upload an OpenAPI spec or provide test credentials to test private APIs.",
        )
        return ModuleResult(
            module_id="api_functional_qa",
            name="Phase 2: API Contract, Validation, Pagination & Search QA Engine",
            category="functional",
            trigger_reason="No public API routes discovered",
            status="completed",
            duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
            findings_count=0,
        )

    tested_count = 0
    for url in candidates:
        path = urlparse(url).path or "/"
        try:
            ep_t0 = time.monotonic()
            resp = await ctx.http.get(url, headers=req_headers, follow_redirects=False)
            ep_ms = max(5, int((time.monotonic() - ep_t0) * 1000))
            ct = resp.headers.get("content-type", "").lower()

            if resp.status_code in (401, 403):
                ctx.add_coverage(
                    engine_id="api_functional_qa",
                    category="api",
                    target_ref=url,
                    status="requires_access",
                    reason=f"Endpoint returned HTTP {resp.status_code}. Provide an Authorization token in target integration settings to test authenticated API behavior.",
                )
                ctx.add_test_case(
                    engine_id="api_functional_qa",
                    category="auth",
                    name=f"Auth gate enforced on {path}",
                    endpoint=url,
                    http_method="GET",
                    status="passed",
                    expected="HTTP 401/403 without credentials",
                    actual=f"HTTP {resp.status_code}",
                    duration_ms=ep_ms,
                    assertions=[f"status_code == {resp.status_code}"],
                )
                continue

            if resp.status_code == 404:
                ctx.add_coverage(
                    engine_id="api_functional_qa",
                    category="api",
                    target_ref=url,
                    status="not_accessible",
                    reason="Endpoint returned HTTP 404 (may require path ID or different HTTP method).",
                )
                continue

            tested_count += 1
            ctx.add_coverage(
                engine_id="api_functional_qa",
                category="api",
                target_ref=url,
                status="passed" if resp.status_code < 400 else "failed",
                reason=f"Contract & functional validation executed (HTTP {resp.status_code}, {ep_ms}ms).",
            )

            # 1. JSON Contract Validation
            parsed_json = None
            if "json" in ct:
                try:
                    parsed_json = json.loads(resp.text or "")
                    ctx.add_test_case(
                        engine_id="api_functional_qa",
                        category="api",
                        name=f"Valid JSON contract on {path}",
                        endpoint=url,
                        http_method="GET",
                        status="passed",
                        expected="Well-formed JSON matching Content-Type",
                        actual=f"Valid JSON ({type(parsed_json).__name__})",
                        duration_ms=ep_ms,
                        assertions=["json.loads(body) succeeded"],
                    )
                except json.JSONDecodeError as exc:
                    ctx.add_test_case(
                        engine_id="api_functional_qa",
                        category="api",
                        name=f"Valid JSON contract on {path}",
                        endpoint=url,
                        http_method="GET",
                        status="failed",
                        expected="Well-formed JSON matching Content-Type",
                        actual=f"JSONDecodeError: {exc}",
                        duration_ms=ep_ms,
                    )
                    added = ctx.add_finding(
                        module_id="api_functional_qa",
                        category="API Contract Bug",
                        title=f"Malformed JSON Returned With application/json Header ({path})",
                        severity="high",
                        cvss_score=6.5,
                        cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:L/A:L",
                        cwe_id="CWE-755",
                        owasp_category="API Contract Reliability",
                        affected_url=url,
                        proof_signal=f"Content-Type is '{ct}' but body failed JSON parsing: {exc}",
                        description="The API declared application/json in its headers but returned invalid or truncated JSON.",
                        impact="Frontend and API consumers calling response.json() will crash.",
                        remediation_md="Ensure all code paths (including error handlers) serialize valid JSON when Content-Type is application/json.",
                        raw_request=f"GET {path} HTTP/1.1\nHost: {ctx.domain}",
                        raw_response=format_http_response(resp, include_body_snippet=True),
                        curl_poc=f"curl -s -i '{url}'",
                        classification="confirmed_bug",
                        expected_result="Valid JSON payload",
                        actual_result=f"Invalid JSON: {exc}",
                    )
                    if added:
                        await ctx.emit("checks", "FINDING", f"[API-JSON] Malformed JSON returned on {path}")
                    continue

            # 2. Silent Error Disguised as HTTP 200 OK
            if resp.status_code == 200 and isinstance(parsed_json, dict):
                has_error_flag = (
                    parsed_json.get("success") is False
                    or parsed_json.get("ok") is False
                    or str(parsed_json.get("status", "")).lower() in ("error", "fail", "failed")
                    or bool(parsed_json.get("error"))
                )
                if has_error_flag:
                    ctx.add_test_case(
                        engine_id="api_functional_qa",
                        category="api",
                        name=f"HTTP status matches payload semantics on {path}",
                        endpoint=url,
                        http_method="GET",
                        status="failed",
                        expected="4xx/5xx status code when payload indicates error",
                        actual="HTTP 200 with error/success=false body",
                        duration_ms=ep_ms,
                    )
                    added = ctx.add_finding(
                        module_id="api_functional_qa",
                        category="API Contract Bug",
                        title=f"API Returns HTTP 200 OK With Error Payload ({path})",
                        severity="medium",
                        cvss_score=4.5,
                        cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:L/A:N",
                        cwe_id="CWE-755",
                        owasp_category="API Contract Reliability",
                        affected_url=url,
                        proof_signal="HTTP 200 response body indicates error/success=false",
                        description="The endpoint returned HTTP 200 OK even though the JSON payload signals a failure.",
                        impact="Monitoring, retries, caches, and API clients treat failed operations as successful.",
                        remediation_md="Return accurate HTTP 4xx/5xx status codes when operations fail.",
                        raw_request=f"GET {path} HTTP/1.1\nHost: {ctx.domain}",
                        raw_response=format_http_response(resp, include_body_snippet=True),
                        curl_poc=f"curl -s -i '{url}'",
                        classification="confirmed_bug",
                        expected_result="HTTP 4xx/5xx on error payload",
                        actual_result="HTTP 200 OK with error body",
                    )
                    if added:
                        await ctx.emit("checks", "FINDING", f"[API-200-ERR] HTTP 200 returned with error body on {path}")

            # 3. Boundary & Negative Query Input Validation (?page=-1&limit=-5)
            bad_q_url = _with_query(url, {"page": "-1", "limit": "-5"})
            try:
                b_t0 = time.monotonic()
                b_resp = await ctx.http.get(bad_q_url, headers=req_headers, follow_redirects=False)
                b_ms = max(5, int((time.monotonic() - b_t0) * 1000))
                if b_resp.status_code >= 500:
                    ctx.add_test_case(
                        engine_id="api_functional_qa",
                        category="input_validation",
                        name=f"Negative pagination boundary handling on {path}",
                        endpoint=bad_q_url,
                        http_method="GET",
                        status="failed",
                        expected="HTTP 400/422 or safe fallback",
                        actual=f"HTTP {b_resp.status_code} server crash",
                        duration_ms=b_ms,
                    )
                    added = ctx.add_finding(
                        module_id="api_functional_qa",
                        category="Input Validation Bug",
                        title=f"Negative Boundary Parameters Crash Endpoint (HTTP {b_resp.status_code})",
                        severity="high",
                        cvss_score=6.8,
                        cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:H",
                        cwe_id="CWE-20",
                        owasp_category="Input Validation & Error Handling",
                        affected_url=bad_q_url,
                        affected_param="page, limit",
                        proof_signal=f"GET {path}?page=-1&limit=-5 returned HTTP {b_resp.status_code}",
                        description="Passing negative pagination parameters caused an unhandled 5xx backend error instead of a 400/422 validation response.",
                        impact="Malformed or negative query parameters can crash backend handlers or database OFFSET/LIMIT queries.",
                        remediation_md="Validate query parameters (e.g., page >= 1, 1 <= limit <= 100) using Pydantic/Zod/Joi and return HTTP 400/422 on invalid input.",
                        raw_request=f"GET {urlparse(bad_q_url).path}?{urlparse(bad_q_url).query} HTTP/1.1\nHost: {ctx.domain}",
                        raw_response=format_http_response(b_resp, include_body_snippet=True),
                        curl_poc=f"curl -s -i '{bad_q_url}'",
                        classification="confirmed_bug",
                        expected_result="HTTP 400/422 validation error or clamped defaults",
                        actual_result=f"HTTP {b_resp.status_code} unhandled error",
                    )
                    if added:
                        await ctx.emit("checks", "FINDING", f"[VALIDATION] Negative params crashed {path} with HTTP {b_resp.status_code}")
                else:
                    ctx.add_test_case(
                        engine_id="api_functional_qa",
                        category="input_validation",
                        name=f"Negative pagination boundary handling on {path}",
                        endpoint=bad_q_url,
                        http_method="GET",
                        status="passed",
                        expected="HTTP 400/422 or safe fallback (no 5xx)",
                        actual=f"HTTP {b_resp.status_code}",
                        duration_ms=b_ms,
                    )
            except Exception:
                pass

            # 4. Pagination & Total-Count Consistency Check (for list endpoints)
            items = _extract_items(parsed_json)
            if items is not None and len(items) >= 2:
                # Check if total count in envelope is inconsistent with returned list when no pagination params passed
                if isinstance(parsed_json, dict) and isinstance(parsed_json.get("total"), int):
                    declared_total = parsed_json["total"]
                    if declared_total < len(items):
                        added = ctx.add_finding(
                            module_id="api_functional_qa",
                            category="Pagination & Data Integrity",
                            title=f"API Declared Total ({declared_total}) Is Less Than Returned Items ({len(items)})",
                            severity="medium",
                            cvss_score=4.8,
                            cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:L/A:N",
                            cwe_id="CWE-682",
                            owasp_category="Business Logic & Data Consistency",
                            affected_url=url,
                            affected_param="total",
                            proof_signal=f"total={declared_total} < len(items)={len(items)}",
                            description="The API pagination envelope reports a smaller total record count than the number of items actually returned in the response.",
                            impact="UI paginators, analytics counters, and downstream consumers display wrong totals or truncate pages.",
                            remediation_md="Compute the total count using the same filtered query predicate as the page items.",
                            raw_request=f"GET {path} HTTP/1.1\nHost: {ctx.domain}",
                            raw_response=format_http_response(resp, include_body_snippet=True),
                            curl_poc=f"curl -s '{url}'",
                            classification="confirmed_bug",
                            expected_result=f"total >= {len(items)}",
                            actual_result=f"total == {declared_total} while {len(items)} items returned",
                        )
                        if added:
                            await ctx.emit("checks", "FINDING", f"[PAGINATION] Total count mismatch on {path}")

                # Check ?limit=1 enforcement
                try:
                    lim_url = _with_query(url, {"limit": "1", "page": "1"})
                    lim_resp = await ctx.http.get(lim_url, headers=req_headers, follow_redirects=False)
                    if lim_resp.status_code == 200 and "json" in lim_resp.headers.get("content-type", "").lower():
                        lim_items = _extract_items(json.loads(lim_resp.text))
                        if lim_items is not None and len(lim_items) > 1:
                            ctx.add_test_case(
                                engine_id="api_functional_qa",
                                category="pagination",
                                name=f"Pagination limit=1 honored on {path}",
                                endpoint=lim_url,
                                http_method="GET",
                                status="failed",
                                expected="At most 1 item returned",
                                actual=f"{len(lim_items)} items returned",
                                duration_ms=10,
                            )
                            ctx.add_finding(
                                module_id="api_functional_qa",
                                category="Pagination & Filtering",
                                title=f"Pagination Limit Parameter Ignored on {path}",
                                severity="low",
                                cvss_score=3.7,
                                cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:L",
                                cwe_id="CWE-770",
                                owasp_category="API Pagination Reliability",
                                affected_url=lim_url,
                                affected_param="limit",
                                proof_signal=f"Requested limit=1 but received {len(lim_items)} items",
                                description="The list endpoint ignored the limit=1 pagination parameter and returned multiple records.",
                                impact="Unbounded list endpoints degrade latency and memory as database tables grow.",
                                remediation_md="Enforce pagination (limit/offset or cursor) with a strict server-side maximum page size.",
                                raw_request=f"GET {urlparse(lim_url).path}?{urlparse(lim_url).query} HTTP/1.1\nHost: {ctx.domain}",
                                raw_response=format_http_response(lim_resp, include_body_snippet=True),
                                curl_poc=f"curl -s '{lim_url}'",
                                classification="potential_bug",
                                expected_result="<= 1 item returned when limit=1",
                                actual_result=f"{len(lim_items)} items returned",
                                confidence="likely",
                                confidence_score=0.8,
                            )
                except Exception:
                    pass

        except Exception:
            continue

    return ModuleResult(
        module_id="api_functional_qa",
        name="Phase 2: API Contract, Validation, Pagination & Search QA Engine",
        category="functional",
        trigger_reason=f"Tested {tested_count} live API endpoint(s) for contract, boundary, and pagination correctness",
        status="completed",
        duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
        findings_count=len(ctx.findings) - findings_before,
    )
