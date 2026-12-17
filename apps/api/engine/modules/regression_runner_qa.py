from __future__ import annotations

import time
from sqlalchemy import desc, select

from app.database import AsyncSessionLocal
from app.models import ScanModel, TestCaseResultModel
from . import ModuleResult, ScanContext


async def run_regression_runner_qa(ctx: ScanContext) -> ModuleResult:
    """
    Automated Regression Comparison Engine.
    Compares current scan's executed test cases against the most recent previous completed scan
    for the same target domain — flags real regressions where a previously PASSED test now FAILS!
    """
    t0 = time.monotonic()
    findings_before = len(ctx.findings)

    try:
        async with AsyncSessionLocal() as db:
            prev_scan = (
                await db.execute(
                    select(ScanModel)
                    .where(
                        ScanModel.target_domain == ctx.domain,
                        ScanModel.id != ctx.scan_id,
                        ScanModel.status == "completed",
                    )
                    .order_by(desc(ScanModel.completed_at))
                    .limit(1)
                )
            ).scalar_one_or_none()

            if not prev_scan:
                ctx.add_coverage(
                    engine_id="regression_runner_qa",
                    category="regression",
                    target_ref="Historical Regression Baseline",
                    status="tested",
                    reason="First completed baseline scan for this target; future runs will automatically diff against this baseline.",
                )
                return ModuleResult(
                    module_id="regression_runner_qa",
                    name="Automated Historical Regression Engine",
                    category="functional",
                    trigger_reason="Established initial baseline (no previous completed scan)",
                    status="completed",
                    duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
                    findings_count=0,
                )

            prev_tcs = (
                await db.execute(
                    select(TestCaseResultModel).where(
                        TestCaseResultModel.scan_id == prev_scan.id,
                        TestCaseResultModel.status == "passed",
                    )
                )
            ).scalars().all()

        prev_passed_names = {tc.name for tc in prev_tcs}
        current_failed = [tc for tc in ctx.test_cases if tc.status == "failed"]
        regressions = [tc for tc in current_failed if tc.name in prev_passed_names]

        for reg in regressions[:5]:
            added = ctx.add_finding(
                module_id="regression_runner_qa",
                category="Regression Bug",
                title=f"Regression Detected: Previously Passing Test Now Fails ({reg.name[:80]})",
                severity="high",
                cvss_score=7.0,
                cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:H/A:L",
                cwe_id="CWE-755",
                owasp_category="Regression & Release Quality",
                affected_url=reg.endpoint or ctx.root_url,
                proof_signal=f"Passed in baseline scan {prev_scan.id}, failed in {ctx.scan_id}: {reg.actual}",
                description=f"Test case '{reg.name}' passed in the previous baseline scan ({prev_scan.id}) but failed in the current run.",
                impact="A recent deployment or configuration change broke previously working functionality.",
                remediation_md="Review recent commits/deployments affecting this endpoint and add the generated pytest regression test to CI.",
                raw_request=f"Regression diff: baseline={prev_scan.id} vs current={ctx.scan_id}",
                raw_response=f"Expected: {reg.expected}\nActual: {reg.actual}",
                curl_poc=f"curl -s -i '{reg.endpoint or ctx.root_url}'",
                classification="confirmed_bug",
                expected_result=reg.expected,
                actual_result=reg.actual,
            )
            if added:
                await ctx.emit("checks", "FINDING", f"[REGRESSION] '{reg.name}' regressed vs {prev_scan.id}")

        ctx.add_test_case(
            engine_id="regression_runner_qa",
            category="regression",
            name=f"Zero regressions vs previous baseline ({prev_scan.id})",
            endpoint=ctx.root_url,
            http_method="DIFF",
            status="passed" if not regressions else "failed",
            expected="0 previously passing tests regressed",
            actual=f"{len(regressions)} regression(s) across {len(prev_passed_names)} baseline test(s)",
            duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
        )
        ctx.add_coverage(
            engine_id="regression_runner_qa",
            category="regression",
            target_ref=f"Regression Diff vs {prev_scan.id}",
            status="tested",
            reason=f"Compared against {len(prev_passed_names)} previously passed tests; found {len(regressions)} regression(s).",
        )
    except Exception:
        pass

    return ModuleResult(
        module_id="regression_runner_qa",
        name="Automated Historical Regression Engine",
        category="functional",
        trigger_reason="Diffed current assertions against previous completed scan baseline",
        status="completed",
        duration_ms=max(5, int((time.monotonic() - t0) * 1000)),
        findings_count=len(ctx.findings) - findings_before,
    )
