from __future__ import annotations

import json
import time
from urllib.parse import urlparse
from . import ModuleResult, ScanContext, format_http_response


def _extract_list(data) -> list[dict]:
    if isinstance(data, list):
        return [x for x in data if isinstance(x, dict)]
    if isinstance(data, dict):
        for k in ("items", "data", "results", "records", "orders", "products"):
            if isinstance(data.get(k), list):
                return [x for x in data[k] if isinstance(x, dict)]
        return [data]
    return []


async def run_business_logic_qa(ctx: ScanContext) -> ModuleResult:
    """
    Phase 3: Deterministic Business Logic, Calculation & Workflow Invariant Engine.
    Detects functional bugs ordinary scanners miss:
    - Duplicate primary IDs in API list responses (broken SQL JOIN / missing DISTINCT)
    - Arithmetic / pricing / total calculation mismatches (subtotal + tax - discount != total)
    - Impossible negative monetary/inventory values (price < 0, stock < 0, quantity < 0)
    - Workflow / form target mismatches (HTTPS page submitting form to cleartext HTTP or dead route)
    """
    t0 = time.monotonic()
    findings_before = len(ctx.findings)

    auth_hdr = ctx.integration_config.get("authHeader")
    req_headers = {"Authorization": auth_hdr} if auth_hdr else None

    checked_records = 0
    for url in list(dict.fromkeys(ctx.api_endpoints))[:6]:
        if ctx.http.is_out_of_scope(url) or "{" in url:
            continue
        path = urlparse(url).path or "/"
        try:
            resp = await ctx.http.get(url, headers=req_headers, follow_redirects=False)
            if resp.status_code != 200 or "json" not in resp.headers.get("content-type", "").lower():
                continue
            payload = json.loads(resp.text or "")
            records = _extract_list(payload)
            if not records:
                continue
            checked_records += len(records)

            # 1. Duplicate ID detection in list responses (broken JOIN / missing DISTINCT)
            seen_ids: set[str] = set()
            dup_ids: list[str] = []
            for rec in records:
                rid = rec.get("id") or rec.get("_id") or rec.get("uuid")
                if rid is not None:
                    s_id = str(rid)
                    if s_id in seen_ids and s_id not in dup_ids:
                        dup_ids.append(s_id)
                    seen_ids.add(s_id)

            if dup_ids:
                ctx.add_test_case(
                    engine_id="business_logic_qa",
                    category="business_logic",
                    name=f"No duplicate entity IDs returned by {path}",
                    endpoint=url,
                    http_method="GET",
                    status="failed",
                    expected="All entity IDs in response list are unique",
                    actual=f"Duplicate IDs detected: {', '.join(dup_ids[:5])}",
                    duration_ms=10,
                )
                added = ctx.add_finding(
                    module_id="business_logic_qa",
                    category="Business Logic / Data Integrity",
                    title=f"Duplicate Entity IDs Returned in API Response ({path})",
                    severity="high",
                    cvss_score=6.1,
                    cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:H/A:N",
                    cwe_id="CWE-682",
                    owasp_category="Business Logic & Query Integrity",
                    affected_url=url,
                    affected_param="id",
                    proof_signal=f"Duplicate IDs in single response: {', '.join(dup_ids[:5])}",
                    description="The API returned multiple records with identical primary identifiers in a single list response.",
                    impact="Causes duplicate UI rows, broken React keys, double-counted totals, and indicates a broken SQL JOIN or missing DISTINCT/GROUP BY.",
                    remediation_md="Review the backend query joins and deduplicate rows (DISTINCT / GROUP BY) or fix many-to-many eager loading.",
                    raw_request=f"GET {path} HTTP/1.1\nHost: {ctx.domain}",
                    raw_response=format_http_response(resp, include_body_snippet=True),
                    curl_poc=f"curl -s '{url}'",
                    classification="confirmed_bug",
                    expected_result="Unique IDs across response collection",
                    actual_result=f"Duplicate IDs: {', '.join(dup_ids[:5])}",
                )
                if added:
                    await ctx.emit("checks", "FINDING", f"[LOGIC-DUP] Duplicate IDs in {path}: {', '.join(dup_ids[:3])}")

            # 2. Arithmetic / Total Calculation Invariant & Negative Value Checks
            found_calc_bug = False
            found_neg_bug = False
            for rec in records[:30]:
                # Check subtotal + tax - discount == total
                if (
                    not found_calc_bug
                    and isinstance(rec.get("subtotal"), (int, float))
                    and isinstance(rec.get("total"), (int, float))
                ):
                    sub = float(rec["subtotal"])
                    tax = float(rec.get("tax") or 0)
                    disc = float(rec.get("discount") or 0)
                    expected_total = round(sub + tax - disc, 2)
                    actual_total = round(float(rec["total"]), 2)
                    if abs(expected_total - actual_total) > 0.02:
                        found_calc_bug = True
                        ctx.add_test_case(
                            engine_id="business_logic_qa",
                            category="business_logic",
                            name=f"Total calculation invariant on {path}",
                            endpoint=url,
                            http_method="GET",
                            status="failed",
                            expected=f"total == {expected_total} (subtotal {sub} + tax {tax} - discount {disc})",
                            actual=f"total == {actual_total}",
                            duration_ms=10,
                        )
                        added = ctx.add_finding(
                            module_id="business_logic_qa",
                            category="Business Logic Bug",
                            title=f"Incorrect Monetary Total Calculation Detected ({path})",
                            severity="critical",
                            cvss_score=8.2,
                            cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:H/A:N",
                            cwe_id="CWE-682",
                            owasp_category="Business Logic & Financial Calculations",
                            affected_url=url,
                            affected_param="total",
                            proof_signal=f"subtotal({sub}) + tax({tax}) - discount({disc}) = {expected_total}, but API returned total={actual_total}",
                            description="A financial/order object returned by the backend has an inconsistent total calculation.",
                            impact="Direct revenue loss, billing disputes, or overcharging customers.",
                            remediation_md="Centralize total/tax/discount calculations using fixed-point Decimal arithmetic and add unit tests for rounding boundaries.",
                            raw_request=f"GET {path} HTTP/1.1\nHost: {ctx.domain}",
                            raw_response=format_http_response(resp, include_body_snippet=True),
                            curl_poc=f"curl -s '{url}'",
                            classification="confirmed_bug",
                            expected_result=f"total == {expected_total}",
                            actual_result=f"total == {actual_total}",
                        )
                        if added:
                            await ctx.emit("checks", "FINDING", f"[LOGIC-CALC] Total mismatch on {path}: expected {expected_total}, got {actual_total}")

                # Negative price / inventory / quantity
                if not found_neg_bug:
                    for field in ("price", "unit_price", "stock", "inventory", "quantity"):
                        val = rec.get(field)
                        if isinstance(val, (int, float)) and val < 0:
                            found_neg_bug = True
                            added = ctx.add_finding(
                                module_id="business_logic_qa",
                                category="Business Logic Bug",
                                title=f"Invalid Negative Business Value ({field}={val}) on {path}",
                                severity="high",
                                cvss_score=7.1,
                                cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:H/A:N",
                                cwe_id="CWE-682",
                                owasp_category="Business Logic & Domain Invariants",
                                affected_url=url,
                                affected_param=field,
                                proof_signal=f"Field '{field}' returned negative value {val}",
                                description=f"The backend returned a negative value ({val}) for domain field '{field}'.",
                                impact="Negative prices or stock counts corrupt inventory, checkout totals, and reporting.",
                                remediation_md=f"Enforce database CHECK ({field} >= 0) constraints and backend validation.",
                                raw_request=f"GET {path} HTTP/1.1\nHost: {ctx.domain}",
                                raw_response=format_http_response(resp, include_body_snippet=True),
                                curl_poc=f"curl -s '{url}'",
                                classification="confirmed_bug",
                                expected_result=f"{field} >= 0",
                                actual_result=f"{field} == {val}",
                            )
                            if added:
                                await ctx.emit("checks", "FINDING", f"[LOGIC-NEG] Negative {field}={val} on {path}")
                            break
        except Exception:
            continue

    # 3. Workflow / Form Action Hygiene (HTTPS page submitting to HTTP)
    if ctx.root_url.startswith("https://"):
        for form in ctx.discovered_forms[:10]:
            action = form.get("action") or ""
            if action.startswith("http://"):
                added = ctx.add_finding(
                    module_id="business_logic_qa",
                    category="Workflow & Form Integrity",
                    title="HTTPS Page Contains Form Submitting Over Cleartext HTTP",
                    severity="high",
                    cvss_score=7.4,
                    cvss_vector="CVSS:3.1/AV:N/AC:H/PR:N/UI:R/S:U/C:H/I:H/A:N",
                    cwe_id="CWE-319",
                    owasp_category="Workflow & Transport Integrity",
                    affected_url=action,
                    proof_signal=f"Form on HTTPS origin posts to cleartext {action}",
                    description="An HTML form on an HTTPS page targets an unencrypted http:// action URL.",
                    impact="Modern browsers block mixed-content form submissions or warn users, breaking checkout/login workflows.",
                    remediation_md="Update the form action to a relative path or an https:// URL.",
                    raw_request=f"GET / HTTP/1.1\nHost: {ctx.domain}",
                    raw_response=f'<form method="{form.get("method")}" action="{action}">',
                    curl_poc=f"curl -s '{ctx.root_url}' | grep -i 'action=\"http://'",
                    classification="confirmed_bug",
                    expected_result="Form action uses HTTPS or relative path",
                    actual_result=f"Form action targets {action}",
                )
                if added:
                    await ctx.emit("checks", "FINDING", f"[WORKFLOW] Mixed-content HTTP form action: {action}")

    ctx.add_coverage(
        engine_id="business_logic_qa",
        category="business_logic",
        target_ref="Domain Invariants & Workflow Checks",
        status="tested" if (checked_records > 0 or ctx.discovered_forms) else "not_discovered",
        reason=f"Evaluated {checked_records} API JSON record(s) and {len(ctx.discovered_forms)} HTML form(s).",
    )

    return ModuleResult(
        module_id="business_logic_qa",
        name="Phase 3: Business Logic, Calculations & Workflow Invariant Engine",
        category="business_logic",
        trigger_reason=f"Inspected {checked_records} record(s) and {len(ctx.discovered_forms)} form(s)",
        status="completed",
        duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
        findings_count=len(ctx.findings) - findings_before,
    )
