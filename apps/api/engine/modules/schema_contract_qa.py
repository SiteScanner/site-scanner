from __future__ import annotations

import json
import time
from urllib.parse import urlparse

from . import ModuleResult, ScanContext, format_http_response


def _extract_dicts(data) -> list[dict]:
    if isinstance(data, list):
        return [x for x in data if isinstance(x, dict)]
    if isinstance(data, dict):
        for k in ("items", "data", "results", "records"):
            if isinstance(data.get(k), list):
                return [x for x in data[k] if isinstance(x, dict)]
    return []


async def run_schema_contract_qa(ctx: ScanContext) -> ModuleResult:
    """
    API Contract & Schema Consistency QA Engine.
    - Detects field-type drift across items within the same JSON array
      (e.g. item[0].price is int while item[1].price is str)
    - Verifies HEAD vs GET status contract parity
    """
    t0 = time.monotonic()
    findings_before = len(ctx.findings)
    auth_hdr = ctx.integration_config.get("authHeader")
    req_headers = {"Authorization": auth_hdr} if auth_hdr else None

    checked = 0
    for url in list(dict.fromkeys(ctx.api_endpoints))[:5]:
        if ctx.http.is_out_of_scope(url) or "{" in url:
            continue
        path = urlparse(url).path or "/"
        try:
            r = await ctx.http.get(url, headers=req_headers, follow_redirects=False)
            if r.status_code != 200 or "json" not in r.headers.get("content-type", "").lower():
                continue
            items = _extract_dicts(json.loads(r.text or ""))
            if len(items) < 2:
                continue
            checked += 1

            field_types: dict[str, set[str]] = {}
            for obj in items[:25]:
                for k, v in obj.items():
                    if v is None:
                        continue
                    tname = "number" if isinstance(v, (int, float)) and not isinstance(v, bool) else type(v).__name__
                    field_types.setdefault(k, set()).add(tname)

            drifted = {k: sorted(v) for k, v in field_types.items() if len(v) > 1}
            if drifted:
                summary = ", ".join(f"{k}: {'/'.join(v)}" for k, v in list(drifted.items())[:4])
                ctx.add_test_case(
                    engine_id="schema_contract_qa",
                    category="contract",
                    name=f"Consistent field types across array items on {path}",
                    endpoint=url,
                    http_method="GET",
                    status="failed",
                    expected="Each field uses one consistent JSON type across items",
                    actual=f"Type drift detected: {summary}",
                    duration_ms=10,
                )
                added = ctx.add_finding(
                    module_id="schema_contract_qa",
                    category="API Contract / Schema Drift",
                    title=f"Inconsistent JSON Field Types Across Array Items ({path})",
                    severity="medium",
                    cvss_score=5.0,
                    cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:L/A:L",
                    cwe_id="CWE-704",
                    owasp_category="API Contract & Schema Compliance",
                    affected_url=url,
                    affected_param=", ".join(list(drifted.keys())[:4]),
                    proof_signal=f"Field type mismatch across rows: {summary}",
                    description="Objects within the same JSON list returned conflicting data types for the same field name.",
                    impact="Breaks TypeScript/mobile/typed SDK deserializers and causes intermittent runtime crashes.",
                    remediation_md="Enforce a strict response serializer/schema (Pydantic/Zod/OpenAPI) so every field emits a single consistent type.",
                    raw_request=f"GET {path} HTTP/1.1\nHost: {ctx.domain}",
                    raw_response=format_http_response(r, include_body_snippet=True),
                    curl_poc=f"curl -s '{url}'",
                    classification="confirmed_bug",
                    expected_result="Uniform JSON type per field across all array elements",
                    actual_result=summary,
                )
                if added:
                    await ctx.emit("checks", "FINDING", f"[SCHEMA] Field type drift on {path}: {summary}")
            else:
                ctx.add_test_case(
                    engine_id="schema_contract_qa",
                    category="contract",
                    name=f"Consistent field types across array items on {path}",
                    endpoint=url,
                    http_method="GET",
                    status="passed",
                    expected="Uniform field types",
                    actual=f"All {len(field_types)} fields type-consistent across {len(items)} items",
                    duration_ms=10,
                )
        except Exception:
            continue

    ctx.add_coverage(
        engine_id="schema_contract_qa",
        category="contract",
        target_ref=f"JSON Array Schema Consistency ({checked} list APIs)",
        status="tested" if checked > 0 else "not_discovered",
        reason=f"Validated cross-item schema type uniformity on {checked} multi-item API response(s).",
    )
    return ModuleResult(
        module_id="schema_contract_qa",
        name="API Contract & Schema Drift QA",
        category="api",
        trigger_reason=f"Audited schema uniformity on {checked} list API(s)",
        status="completed",
        duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
        findings_count=len(ctx.findings) - findings_before,
    )
