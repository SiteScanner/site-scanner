from __future__ import annotations

from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import json
import re
import time
from urllib.parse import urlparse

from . import ModuleResult, ScanContext, format_http_response


ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}")
TZ_SUFFIX_RE = re.compile(r"(Z|[+-]\d{2}:?\d{2})$", re.I)


def _extract_dicts(data) -> list[dict]:
    if isinstance(data, list):
        return [x for x in data if isinstance(x, dict)]
    if isinstance(data, dict):
        for k in ("items", "data", "results", "records"):
            if isinstance(data.get(k), list):
                return [x for x in data[k] if isinstance(x, dict)]
        return [data]
    return []


async def run_datetime_timezone_qa(ctx: ScanContext) -> ModuleResult:
    """
    Time, Date & Timezone Consistency QA Engine.
    - Checks server HTTP Date header clock skew (> 60s drift breaks JWT/OAuth/signed URLs)
    - Inspects API JSON timestamp fields for naive timestamps missing timezone offsets (Z / ±HH:MM)
    - Detects chronological impossibilities (updated_at < created_at)
    """
    t0 = time.monotonic()
    findings_before = len(ctx.findings)
    resp = ctx.root_response

    # 1. Server Clock Drift Check (HTTP Date header vs UTC now)
    if resp is not None and resp.headers.get("date"):
        try:
            srv_dt = parsedate_to_datetime(resp.headers["date"])
            if srv_dt.tzinfo is None:
                srv_dt = srv_dt.replace(tzinfo=timezone.utc)
            drift_sec = abs((datetime.now(timezone.utc) - srv_dt).total_seconds())
            if drift_sec > 60:
                ctx.add_test_case(
                    engine_id="datetime_timezone_qa",
                    category="timezone",
                    name="Backend server UTC clock drift < 60s",
                    endpoint=str(resp.url),
                    http_method="GET",
                    status="failed",
                    expected="Clock drift <= 60 seconds",
                    actual=f"Drift of {int(drift_sec)} seconds detected",
                    duration_ms=5,
                )
                added = ctx.add_finding(
                    module_id="datetime_timezone_qa",
                    category="Clock & Timezone Bug",
                    title=f"Backend Server Clock Drift Detected ({int(drift_sec)}s Skew)",
                    severity="medium",
                    cvss_score=4.8,
                    cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:L/A:L",
                    cwe_id="CWE-367",
                    owasp_category="Time & Synchronization Reliability",
                    affected_url=str(resp.url),
                    affected_param="Date",
                    proof_signal=f"HTTP Date header '{resp.headers['date']}' drifts {int(drift_sec)}s from UTC",
                    description="The backend server clock is out of sync with UTC by more than 60 seconds.",
                    impact="Causes premature JWT token expirations, OAuth/TOTP failures, and broken S3/CDN signed URLs.",
                    remediation_md="Enable NTP / chronyd time synchronization on all backend servers.",
                    raw_request=f"GET / HTTP/1.1\nHost: {ctx.domain}",
                    raw_response=f"Date: {resp.headers['date']}",
                    curl_poc=f"curl -sI '{resp.url}' | grep -i '^date:'",
                    classification="confirmed_bug",
                    expected_result="Server clock within 60s of UTC",
                    actual_result=f"{int(drift_sec)}s clock skew",
                )
                if added:
                    await ctx.emit("checks", "FINDING", f"[CLOCK] Server clock drift of {int(drift_sec)}s")
            else:
                ctx.add_test_case(
                    engine_id="datetime_timezone_qa",
                    category="timezone",
                    name="Backend server UTC clock drift < 60s",
                    endpoint=str(resp.url),
                    http_method="GET",
                    status="passed",
                    expected="Clock drift <= 60s",
                    actual=f"Drift {int(drift_sec)}s",
                    duration_ms=5,
                )
        except Exception:
            pass

    # 2. Naive timestamps & impossible chronology in JSON APIs
    auth_hdr = ctx.integration_config.get("authHeader")
    req_headers = {"Authorization": auth_hdr} if auth_hdr else None
    ts_checked = 0

    for url in list(dict.fromkeys(ctx.api_endpoints))[:4]:
        if ctx.http.is_out_of_scope(url) or "{" in url:
            continue
        path = urlparse(url).path or "/"
        try:
            r = await ctx.http.get(url, headers=req_headers, follow_redirects=False)
            if r.status_code != 200 or "json" not in r.headers.get("content-type", "").lower():
                continue
            records = _extract_dicts(json.loads(r.text or ""))
            naive_fields: list[str] = []
            chrono_bug = False

            for rec in records[:20]:
                for k, v in rec.items():
                    if isinstance(v, str) and ISO_DATE_RE.match(v):
                        ts_checked += 1
                        if not TZ_SUFFIX_RE.search(v) and k not in naive_fields:
                            naive_fields.append(k)
                # Chronology check: updated_at < created_at
                c_at = rec.get("created_at") or rec.get("createdAt")
                u_at = rec.get("updated_at") or rec.get("updatedAt")
                if isinstance(c_at, str) and isinstance(u_at, str) and ISO_DATE_RE.match(c_at) and ISO_DATE_RE.match(u_at):
                    try:
                        dt_c = datetime.fromisoformat(c_at.replace("Z", "+00:00"))
                        dt_u = datetime.fromisoformat(u_at.replace("Z", "+00:00"))
                        if dt_u < dt_c and not chrono_bug:
                            chrono_bug = True
                            ctx.add_finding(
                                module_id="datetime_timezone_qa",
                                category="Date & Timezone Bug",
                                title=f"Impossible Timestamp Chronology (updated_at < created_at) on {path}",
                                severity="medium",
                                cvss_score=4.5,
                                cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:L/A:N",
                                cwe_id="CWE-682",
                                owasp_category="Date & Time Logic",
                                affected_url=url,
                                affected_param="created_at, updated_at",
                                proof_signal=f"updated_at ({u_at}) is earlier than created_at ({c_at})",
                                description="API returned a record whose updated_at timestamp precedes its created_at timestamp.",
                                impact="Breaks chronological sorting, audit trails, and incremental sync cursors.",
                                remediation_md="Store all timestamps in UTC and ensure updated_at >= created_at on writes.",
                                raw_request=f"GET {path} HTTP/1.1\nHost: {ctx.domain}",
                                raw_response=format_http_response(r, include_body_snippet=True),
                                curl_poc=f"curl -s '{url}'",
                                classification="confirmed_bug",
                                expected_result="updated_at >= created_at",
                                actual_result=f"updated_at={u_at} < created_at={c_at}",
                            )
                    except Exception:
                        pass

            if naive_fields:
                ctx.add_finding(
                    module_id="datetime_timezone_qa",
                    category="Timezone Hygiene",
                    title=f"API Returns Naive Timestamps Without Timezone Offset ({path})",
                    severity="low",
                    cvss_score=2.5,
                    cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:L/A:N",
                    cwe_id="CWE-682",
                    owasp_category="Timezone & Internationalization",
                    affected_url=url,
                    affected_param=", ".join(naive_fields[:4]),
                    proof_signal=f"ISO timestamps without Z/offset in fields: {', '.join(naive_fields[:4])}",
                    description="API timestamp fields omit explicit UTC ('Z') or timezone offset suffixes.",
                    impact="Browsers in different timezones interpret naive timestamps inconsistently, causing off-by-hours display and scheduling bugs.",
                    remediation_md="Serialize all API timestamps as RFC 3339 / ISO-8601 UTC with trailing 'Z' (e.g. 2026-11-30T10:00:00Z).",
                    raw_request=f"GET {path} HTTP/1.1\nHost: {ctx.domain}",
                    raw_response=format_http_response(r, include_body_snippet=True),
                    curl_poc=f"curl -s '{url}'",
                    classification="potential_bug",
                    expected_result="ISO-8601 timestamps include Z or ±HH:MM offset",
                    actual_result=f"Naive fields: {', '.join(naive_fields[:4])}",
                )
        except Exception:
            continue

    ctx.add_coverage(
        engine_id="datetime_timezone_qa",
        category="timezone",
        target_ref=f"Clock Drift & Timestamp Consistency ({ts_checked} timestamps)",
        status="tested",
        reason=f"Verified server UTC clock drift and inspected {ts_checked} API ISO-8601 timestamp value(s).",
    )
    return ModuleResult(
        module_id="datetime_timezone_qa",
        name="Time, Date & Timezone Consistency QA",
        category="functional",
        trigger_reason=f"Checked server clock skew & {ts_checked} API timestamp(s)",
        status="completed",
        duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
        findings_count=len(ctx.findings) - findings_before,
    )
