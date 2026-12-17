from __future__ import annotations

import asyncio
import math
import time
from urllib.parse import urlparse
from . import ModuleResult, ScanContext


def _percentile(sorted_vals: list[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    idx = min(len(sorted_vals) - 1, max(0, math.ceil((pct / 100.0) * len(sorted_vals)) - 1))
    return sorted_vals[idx]


async def run_performance_reliability(ctx: ScanContext) -> ModuleResult:
    """
    Phase 5: Performance Percentiles (P50/P90/P95/P99), Bottleneck & Flakiness Engine.
    Runs a strictly bounded, safe concurrent probe against root + key discovered endpoints
    to measure real latency percentiles, throughput, and intermittent failure flakiness.
    """
    t0 = time.monotonic()
    findings_before = len(ctx.findings)

    auth_hdr = ctx.integration_config.get("authHeader")
    req_headers = {"Authorization": auth_hdr} if auth_hdr else None

    targets = [ctx.root_url] + [
        u for u in ctx.api_endpoints[:3] if u != ctx.root_url and "{" not in u
    ]
    targets = [u for u in targets if not ctx.http.is_out_of_scope(u)]

    samples_per_ep = 8 if ctx.profile == "deep" else 5
    concurrency = 3 if ctx.profile == "deep" else 2
    sem = asyncio.Semaphore(concurrency)

    for url in targets:
        path = urlparse(url).path or "/"
        latencies_ms: list[float] = []
        statuses: list[int] = []
        failed = 0

        ep_start = time.monotonic()

        async def _probe_once() -> None:
            nonlocal failed
            async with sem:
                s0 = time.monotonic()
                try:
                    resp = await ctx.http.get(url, headers=req_headers, follow_redirects=True)
                    dt_ms = (time.monotonic() - s0) * 1000.0
                    latencies_ms.append(dt_ms)
                    statuses.append(resp.status_code)
                    if resp.status_code >= 500:
                        failed += 1
                except Exception:
                    latencies_ms.append((time.monotonic() - s0) * 1000.0)
                    statuses.append(0)
                    failed += 1

        await asyncio.gather(*[_probe_once() for _ in range(samples_per_ep)])
        total_sec = max(0.05, time.monotonic() - ep_start)

        latencies_ms.sort()
        avg_ms = sum(latencies_ms) / max(1, len(latencies_ms))
        p50 = _percentile(latencies_ms, 50)
        p90 = _percentile(latencies_ms, 90)
        p95 = _percentile(latencies_ms, 95)
        p99 = _percentile(latencies_ms, 99)
        rps = len(latencies_ms) / total_sec
        is_bottleneck = p95 >= 1500.0 or failed > 0

        rec = ""
        if p95 >= 1500.0:
            rec = "P95 latency exceeds 1500ms. Profile backend queries, enable caching/CDN, or optimize database indexes."
        elif failed > 0:
            rec = "Endpoint experienced errors under light concurrent load. Inspect worker pool limits and backend logs."
        else:
            rec = "Latency and reliability within healthy thresholds."

        ctx.add_performance_metric(
            endpoint=url,
            http_method="GET",
            requests_count=len(latencies_ms),
            failed_count=failed,
            avg_ms=avg_ms,
            p50_ms=p50,
            p90_ms=p90,
            p95_ms=p95,
            p99_ms=p99,
            throughput_rps=rps,
            is_bottleneck=is_bottleneck,
            recommendation=rec,
        )

        ctx.add_test_case(
            engine_id="performance_reliability",
            category="performance",
            name=f"P95 latency < 1500ms & 0% 5xx under concurrency on {path}",
            endpoint=url,
            http_method="GET",
            status="passed" if not is_bottleneck else "failed",
            expected="P95 < 1500ms, 0 errors",
            actual=f"P50={p50:.0f}ms, P95={p95:.0f}ms, P99={p99:.0f}ms, errors={failed}/{len(latencies_ms)}",
            duration_ms=int(avg_ms),
            assertions=[f"p95_ms={p95:.1f}", f"rps={rps:.1f}"],
        )

        # Detect slow endpoint bottleneck
        if p95 >= 1500.0:
            added = ctx.add_finding(
                module_id="performance_reliability",
                category="Performance Bottleneck",
                title=f"Slow Endpoint Bottleneck Detected (P95: {p95:.0f}ms) on {path}",
                severity="medium" if p95 < 3000.0 else "high",
                cvss_score=4.5 if p95 < 3000.0 else 6.2,
                cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:L",
                cwe_id="CWE-400",
                owasp_category="Performance & Scalability",
                affected_url=url,
                proof_signal=f"P50={p50:.0f}ms, P90={p90:.0f}ms, P95={p95:.0f}ms, P99={p99:.0f}ms across {len(latencies_ms)} concurrent requests",
                description=f"The endpoint {path} exhibited high response latency (P95 = {p95:.0f}ms) under light concurrent load.",
                impact="Poor user experience, request timeouts under traffic spikes, and thread/connection exhaustion.",
                remediation_md="Add response caching, optimize slow database queries/N+1 calls, and enable compression.",
                raw_request=f"GET {path} HTTP/1.1 (x{len(latencies_ms)}, concurrency={concurrency})",
                raw_response=f"Avg={avg_ms:.1f}ms | P50={p50:.1f}ms | P95={p95:.1f}ms | P99={p99:.1f}ms | Throughput={rps:.2f} req/s",
                curl_poc=f"curl -w 'time_total: %{{time_total}}s\\n' -o /dev/null -s '{url}'",
                classification="performance_warning",
                expected_result="P95 response time < 1500ms",
                actual_result=f"P95 response time = {p95:.0f}ms",
            )
            if added:
                await ctx.emit("checks", "FINDING", f"[PERF] Slow endpoint {path} (P95={p95:.0f}ms)")

        # Detect flaky / intermittent failures under concurrency
        unique_ok = any(200 <= s < 400 for s in statuses)
        unique_err = any(s == 0 or s >= 500 for s in statuses)
        if unique_ok and unique_err:
            added = ctx.add_finding(
                module_id="performance_reliability",
                category="Concurrency & Reliability",
                title=f"Flaky / Intermittent Server Errors Under Concurrent Load ({path})",
                severity="high",
                cvss_score=6.8,
                cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:H",
                cwe_id="CWE-362",
                owasp_category="Concurrency & Reliability",
                affected_url=url,
                proof_signal=f"Mixed statuses under {concurrency}x concurrency: {statuses}",
                description="Identical concurrent requests to the same endpoint returned a mix of successful and 5xx/timeout responses.",
                impact="Indicates race conditions, DB pool saturation, or unstable upstream dependencies.",
                remediation_md="Investigate connection pool limits, thread safety, and lock contention in the backend handler.",
                raw_request=f"GET {path} HTTP/1.1 (x{len(latencies_ms)}, concurrency={concurrency})",
                raw_response=f"Observed status codes: {statuses}",
                curl_poc=f"for i in $(seq 1 5); do curl -s -o /dev/null -w '%{{http_code}} ' '{url}' & done; wait",
                classification="confirmed_bug",
                expected_result="Consistent 2xx responses across concurrent requests",
                actual_result=f"Intermittent failures observed: {statuses}",
                reproducibility="intermittent",
            )
            if added:
                await ctx.emit("checks", "FINDING", f"[FLAKY] Intermittent errors on {path}: {statuses}")

    ctx.add_coverage(
        engine_id="performance_reliability",
        category="performance",
        target_ref=f"Latency & Concurrency Profiling ({len(targets)} endpoints)",
        status="tested",
        reason=f"Profiled {len(targets)} endpoint(s) with {samples_per_ep} requests each (concurrency={concurrency}).",
    )

    return ModuleResult(
        module_id="performance_reliability",
        name="Phase 5: Performance Percentiles (P50-P99) & Reliability Engine",
        category="performance",
        trigger_reason=f"Profiled {len(targets)} endpoint(s) for P50/P90/P95/P99 & flakiness",
        status="completed",
        duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
        findings_count=len(ctx.findings) - findings_before,
    )
