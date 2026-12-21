from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import time
from sqlalchemy import select

from app.config import settings
from app.database import AsyncSessionLocal
from app.models import (
    BlockedPatternModel,
    GlobalModuleModel,
    ScanEventModel,
    ScanModel,
    TargetModel,
)
from app.security import uid
from .correlator import correlate_and_deduplicate_findings
from .cvss import compute_risk_grade, compute_risk_score
from .modules import ALL_MODULES, ScanContext
from .modules.ai_auditor import (
    build_redacted_evidence_bundle,
    run_ai_full_audit_on_bundle,
)
from .modules.api_functional_qa import run_api_functional_qa
from .modules.api_health import run_api_health_audit
from .modules.backend_qa_deep import run_backend_qa_deep
from .modules.boundary_edge_qa import run_boundary_edge_qa
from .modules.browser_qa import run_browser_qa
from .modules.business_logic_qa import run_business_logic_qa
from .modules.cache_sync_qa import run_cache_sync_qa
from .modules.cookies_cors import run_cookie_hygiene, run_cors_audit
from .modules.data_consistency_qa import run_data_consistency_qa
from .modules.database_integrity import run_database_integrity
from .modules.datetime_timezone_qa import run_datetime_timezone_qa
from .modules.dns_hygiene import run_dns_hygiene
from .modules.exploratory_negative_qa import run_exploratory_negative_qa
from .modules.exposed_files import run_exposed_files
from .modules.http_client import SafeHttpClient
from .modules.performance_reliability import run_performance_reliability
from .modules.recon import run_js_secret_miner, run_recon_discovery
from .modules.regression_runner_qa import run_regression_runner_qa
from .modules.schema_contract_qa import run_schema_contract_qa
from .modules.search_retrieval_qa import run_search_retrieval_qa
from .modules.state_transition_qa import run_state_transition_qa
from .modules.transport_tls import run_tls_and_headers
from .modules.workflow_crud import run_workflow_auth_audit
from .scope import ScopeViolationError, assert_public_target


# In-process pub/sub bus for real-time SSE streaming
_sse_subscribers: dict[str, set[asyncio.Queue[dict]]] = {}
_running_tasks: dict[str, asyncio.Task] = {}

MODULE_RUNNERS = {
    "browser_functional_qa": run_browser_qa,
    "api_functional_qa": run_api_functional_qa,
    "backend_qa_deep": run_backend_qa_deep,
    "database_integrity": run_database_integrity,
    "business_logic_qa": run_business_logic_qa,
    "workflow_auth_audit": run_workflow_auth_audit,
    "performance_reliability": run_performance_reliability,
    "search_retrieval_qa": run_search_retrieval_qa,
    "boundary_edge_qa": run_boundary_edge_qa,
    "state_transition_qa": run_state_transition_qa,
    "cache_sync_qa": run_cache_sync_qa,
    "datetime_timezone_qa": run_datetime_timezone_qa,
    "data_consistency_qa": run_data_consistency_qa,
    "schema_contract_qa": run_schema_contract_qa,
    "exploratory_negative_qa": run_exploratory_negative_qa,
    "regression_runner_qa": run_regression_runner_qa,
    "js_secret_miner": run_js_secret_miner,
    "tls_security_headers": run_tls_and_headers,
    "cookie_session_flags": run_cookie_hygiene,
    "dns_email_hygiene": run_dns_hygiene,
    "cors_misconfig": run_cors_audit,
    "exposed_files_leak": run_exposed_files,
    "api_health_audit": run_api_health_audit,
}


def subscribe_scan_sse(scan_id: str) -> asyncio.Queue[dict]:
    q: asyncio.Queue[dict] = asyncio.Queue()
    _sse_subscribers.setdefault(scan_id, set()).add(q)
    return q


def unsubscribe_scan_sse(scan_id: str, q: asyncio.Queue[dict]) -> None:
    subs = _sse_subscribers.get(scan_id)
    if subs:
        subs.discard(q)
        if not subs:
            _sse_subscribers.pop(scan_id, None)


def _publish_sse(scan_id: str, payload: dict) -> None:
    for q in list(_sse_subscribers.get(scan_id, set())):
        try:
            q.put_nowait(payload)
        except asyncio.QueueFull:
            pass


def cancel_running_scan(scan_id: str) -> None:
    task = _running_tasks.get(scan_id)
    if task and not task.done():
        task.cancel()


def schedule_scan_execution(scan_id: str) -> None:
    task = asyncio.create_task(run_deterministic_scan(scan_id))
    _running_tasks[scan_id] = task
    task.add_done_callback(lambda _: _running_tasks.pop(scan_id, None))


async def _emit_event(
    scan_id: str, stage: str, level: str, message: str
) -> dict:
    now = datetime.now(timezone.utc)
    ev_id = uid("ev")
    async with AsyncSessionLocal() as db:
        ev = ScanEventModel(
            id=ev_id,
            scan_id=scan_id,
            timestamp=now,
            stage=stage,
            level=level,
            message=message,
        )
        db.add(ev)
        await db.commit()
    payload = {
        "id": ev_id,
        "scanId": scan_id,
        "timestamp": now.isoformat(),
        "stage": stage,
        "level": level,
        "message": message,
    }
    _publish_sse(scan_id, payload)
    return payload


def select_modules_for_profile(
    profile: str,
    enabled_modules: set[str],
    selected_override: list[str] | None = None,
) -> list[str]:
    norm_profile = (profile or "safe").lower()
    if norm_profile == "ai_full":
        norm_profile = "deep"
    elif norm_profile not in ("safe", "standard", "deep"):
        norm_profile = "safe"

    override_set = set(selected_override) if selected_override is not None else None
    selected: list[str] = []
    for mod in ALL_MODULES:
        mid = mod["module_id"]
        if mid == "recon_spa_crawler" or mod.get("category") == "ai" or mid not in MODULE_RUNNERS:
            continue  # Recon runs in Stage 2; AI modules run in Stage 5B
        if override_set is not None:
            if mid not in override_set:
                continue
        elif norm_profile not in mod["profiles"]:
            continue
        if enabled_modules and mid not in enabled_modules:
            continue
        selected.append(mid)
    # Always run regression_runner_qa last so it diffs all test cases from this scan
    if "regression_runner_qa" in selected:
        selected.remove("regression_runner_qa")
        selected.append("regression_runner_qa")
    return selected


async def run_deterministic_scan(scan_id: str) -> None:
    """
    100% Non-AI Deterministic 6-Stage Defensive Backend Security & QA Pipeline:
    1. scope       -> Anti-SSRF DNS/IP & global blocklist validation
    2. recon       -> Redirect-safe HTTP origin probe, tech fingerprint, robots/sitemap, HTML/API/JS discovery
    3. router      -> Profile-aware (safe / standard / deep) deterministic module router
    4. checks      -> Modular defensive audits (JS secrets, TLS/SSL & headers, Cookies, DNS, CORS, Exposed files/GraphQL, API health/stack-traces)
    5. corroborate -> Deduplication, PII/secret auto-redaction, CVSS 3.1 scoring
    6. report      -> Persist final scan score, grade, discovered assets, and target posture
    """
    start_ts = time.monotonic()

    async with AsyncSessionLocal() as db:
        scan = await db.get(ScanModel, scan_id)
        if not scan:
            return
        target = await db.get(TargetModel, scan.target_id)
        blocked_rows = (await db.execute(select(BlockedPatternModel))).scalars().all()
        enabled_modules = {
            m.module_id
            for m in (await db.execute(select(GlobalModuleModel))).scalars().all()
            if m.enabled
        }
        blocked_patterns = [b.pattern for b in blocked_rows]
        org_id = scan.org_id
        root_url = scan.target_url
        domain = scan.target_domain
        profile = scan.profile or "safe"
        scope_rules = (target.scope_rules_json if target else {}) or {}
        selected_override = (scan.summary_stats_json or {}).get("selectedModules")
        target_id = target.id if target else ""

        scan.status = "running"
        scan.current_stage = "scope"
        scan.progress_pct = 8
        await db.commit()

    async def emit(stage: str, level: str, message: str) -> dict:
        return await _emit_event(scan_id, stage, level, message)

    try:
        # STAGE 1: SCOPE & ANTI-SSRF GUARD
        await emit(
            "scope",
            "INFO",
            f"Validating scope boundaries & anti-SSRF egress rules for {domain} (profile: {profile})...",
        )
        try:
            normalized_url, resolved_ips = assert_public_target(
                root_url,
                blocked_patterns=blocked_patterns,
                allow_local_dev=settings.allow_local_dev_targets,
            )
        except ScopeViolationError as exc:
            await emit("scope", "WARN", f"Scope blocked: {exc}")
            async with AsyncSessionLocal() as db:
                sc = await db.get(ScanModel, scan_id)
                if sc:
                    sc.status = "failed"
                    sc.completed_at = datetime.now(timezone.utc)
                    sc.duration_sec = max(1, int(time.monotonic() - start_ts))
                    await db.commit()
            return

        ip_summary = ", ".join(resolved_ips[:3]) if resolved_ips else "unresolved"
        await emit(
            "scope",
            "INFO",
            f"Scope verified ({normalized_url} -> {ip_summary}). Redirect-safe anti-SSRF active.",
        )

        # STAGE 2: PASSIVE RECON & SURFACE DISCOVERY
        async with AsyncSessionLocal() as db:
            sc = await db.get(ScanModel, scan_id)
            if sc:
                sc.current_stage = "recon"
                sc.completed_stages_json = ["scope"]
                sc.progress_pct = 20
                await db.commit()

        out_of_scope = scope_rules.get("outOfScopePatterns") or []
        max_rate = float(scope_rules.get("maxRatePerSec") or 15)

        async with SafeHttpClient(
            user_agent=settings.default_user_agent,
            blocked_patterns=blocked_patterns,
            out_of_scope_patterns=out_of_scope,
            max_rate_per_sec=max_rate,
            allow_local_dev=settings.allow_local_dev_targets,
        ) as http_client:
            ctx = ScanContext(
                scan_id=scan_id,
                org_id=org_id,
                domain=domain,
                root_url=normalized_url,
                profile=profile,
                user_agent=settings.default_user_agent,
                blocked_patterns=blocked_patterns,
                scope_rules=scope_rules,
                allow_local_dev=settings.allow_local_dev_targets,
                emit=emit,
                http=http_client,
            )

            recon_res = await run_recon_discovery(ctx)
            ctx.module_runs.append(recon_res.to_dict())

            # STAGE 3: DETERMINISTIC PROFILE-AWARE RULE ROUTER
            async with AsyncSessionLocal() as db:
                sc = await db.get(ScanModel, scan_id)
                if sc:
                    sc.current_stage = "router"
                    sc.completed_stages_json = ["scope", "recon"]
                    sc.progress_pct = 38
                    await db.commit()

            scheduled = select_modules_for_profile(
                profile, enabled_modules, selected_override=selected_override
            )
            await emit(
                "router",
                "ROUTER",
                f"Deterministic Rule Router ({profile.upper()} profile) scheduled {len(scheduled)} backend audit modules: {', '.join(scheduled) or 'none'}.",
            )

            # STAGE 4: DEFENSIVE BACKEND POSTURE & QA CHECKS
            async with AsyncSessionLocal() as db:
                sc = await db.get(ScanModel, scan_id)
                if sc:
                    sc.current_stage = "checks"
                    sc.completed_stages_json = ["scope", "recon", "router"]
                    sc.progress_pct = 45
                    await db.commit()

            total_mods = max(1, len(scheduled))
            for idx, mod_id in enumerate(scheduled, start=1):
                runner = MODULE_RUNNERS.get(mod_id)
                if not runner:
                    continue
                res = await runner(ctx)
                ctx.module_runs.append(res.to_dict())

                # Update live progress percentage smoothly between 45% and 88%
                pct = 45 + int((idx / total_mods) * 43)
                async with AsyncSessionLocal() as db:
                    sc = await db.get(ScanModel, scan_id)
                    if sc:
                        sc.progress_pct = pct
                        await db.commit()

        # STAGE 5: CORROBORATION, CROSS-MODULE DEDUPLICATION, REDACTION & SCORING
        corroborated_findings, merged_dups = correlate_and_deduplicate_findings(ctx.findings)
        severity_counts = {"critical": 0, "high": 0, "medium": 0, "low": 0, "info": 0}
        for f in corroborated_findings:
            severity_counts[f.severity] = severity_counts.get(f.severity, 0) + 1

        score = compute_risk_score(severity_counts)
        grade = compute_risk_grade(score)
        duration_sec = max(1, int(time.monotonic() - start_ts))

        await emit(
            "corroborate",
            "INFO",
            f"Corroborated {len(corroborated_findings)} unique findings ({merged_dups} duplicate signals merged) across {len(ctx.module_runs)} modules, computed posture score {score}/100 ({grade}).",
        )

        # STAGE 5B: OPTIONAL GOOGLE GEMINI WHOLE-SITE AI FULL AUDIT (ai_full profile)
        ai_audit_result: dict | None = None
        if (profile or "").lower() == "ai_full" and (
            not enabled_modules or "ai_full_audit" in enabled_modules
        ):
            async with AsyncSessionLocal() as db:
                sc = await db.get(ScanModel, scan_id)
                if sc:
                    sc.current_stage = "corroborate"
                    sc.progress_pct = 90
                    await db.commit()

            root_headers = (
                dict(ctx.root_response.headers) if ctx.root_response is not None else {}
            )
            evidence_bundle = build_redacted_evidence_bundle(
                domain=domain,
                root_url=normalized_url,
                profile=profile,
                risk_score=score,
                risk_grade=grade,
                tech_stack=ctx.tech_stack,
                auth_mechanisms=ctx.auth_mechanisms,
                root_headers=root_headers,
                assets=[
                    {
                        "asset_type": a.asset_type,
                        "url": a.url,
                        "method": a.method,
                        "status_code": a.status_code,
                        "source": a.source,
                    }
                    for a in ctx.discovered_assets
                ],
                forms=ctx.discovered_forms,
                findings=[
                    {
                        "id": f.id,
                        "title": f.title,
                        "severity": f.severity,
                        "cvss_score": f.cvss_score,
                        "category": f.category,
                        "affected_endpoint": f.affected_url,
                        "description": f.description,
                        "remediation": f.remediation_md,
                        "cwe": f.cwe_id,
                        "owasp": f.owasp_category,
                    }
                    for f in corroborated_findings
                ],
                performance_summary={
                    "metricsCount": len(ctx.performance_metrics),
                    "avgLatencyMs": (
                        round(
                            sum(p.p50_ms for p in ctx.performance_metrics)
                            / len(ctx.performance_metrics),
                            1,
                        )
                        if ctx.performance_metrics
                        else 0.0
                    ),
                },
                test_summary={
                    "total": len(ctx.test_cases),
                    "passed": sum(1 for tc in ctx.test_cases if tc.status == "passed"),
                    "failed": sum(1 for tc in ctx.test_cases if tc.status == "failed"),
                },
            )
            vision_images = [
                p
                for p in (ctx.desktop_screenshot_path, ctx.mobile_screenshot_path)
                if p
            ]
            ai_audit_result = await run_ai_full_audit_on_bundle(
                evidence_bundle=evidence_bundle,
                image_paths=vision_images,
                emit=emit,
            )
            ctx.module_runs.append(
                {
                    "moduleId": "ai_full_audit",
                    "name": "Gemini Whole-Site AI Security & Reliability Auditor",
                    "category": "framework",
                    "triggerReason": "Full AI Audit profile enabled",
                    "status": "completed"
                    if ai_audit_result.get("status") == "completed"
                    else "skipped",
                    "durationMs": int(ai_audit_result.get("durationMs") or 0),
                    "findingsCount": len(ai_audit_result.get("attackChains") or []),
                }
            )
            duration_sec = max(1, int(time.monotonic() - start_ts))

        # STAGE 6: PERSIST FINAL REPORT & TESTING DEPTH METRICS
        tests_passed = sum(1 for tc in ctx.test_cases if tc.status == "passed")
        tests_failed = sum(1 for tc in ctx.test_cases if tc.status == "failed")
        tests_inconclusive = sum(1 for tc in ctx.test_cases if tc.status == "inconclusive")
        avg_latency = (
            round(
                sum(p.p50_ms for p in ctx.performance_metrics)
                / len(ctx.performance_metrics),
                1,
            )
            if ctx.performance_metrics
            else 0.0
        )

        async with AsyncSessionLocal() as db:
            for a in ctx.discovered_assets:
                db.add(a)
            for f in corroborated_findings:
                db.add(f)
            for cov in ctx.coverage_entries:
                db.add(cov)
            for tc in ctx.test_cases:
                db.add(tc)
            for pm in ctx.performance_metrics:
                db.add(pm)
            sc = await db.get(ScanModel, scan_id)
            if sc:
                sc.status = "completed"
                sc.current_stage = "report"
                sc.completed_stages_json = [
                    "scope",
                    "recon",
                    "router",
                    "checks",
                    "corroborate",
                    "report",
                ]
                sc.progress_pct = 100
                sc.risk_score = score
                sc.risk_grade = grade
                sc.completed_at = datetime.now(timezone.utc)
                sc.duration_sec = duration_sec
                sc.module_runs_json = ctx.module_runs
                sc.summary_stats_json = {
                    "subdomains": 1,
                    "liveHosts": 1 if ctx.root_response is not None else 0,
                    "endpoints": sum(
                        1 for a in ctx.discovered_assets if a.asset_type == "endpoint"
                    ),
                    "jsFiles": sum(
                        1 for a in ctx.discovered_assets if a.asset_type == "js_file"
                    ),
                    "secretsFound": ctx.secrets_found,
                    "modulesExecuted": len(ctx.module_runs),
                    "severityCounts": severity_counts,
                    "techStack": ctx.tech_stack,
                    "totalTests": len(ctx.test_cases),
                    "testsPassed": tests_passed,
                    "testsFailed": tests_failed,
                    "testsInconclusive": tests_inconclusive,
                    "deduplicatedSignals": merged_dups,
                    "pagesExplored": len(ctx.internal_links) + (1 if ctx.root_response is not None else 0),
                    "apisTested": len(ctx.api_endpoints),
                    "businessRulesVerified": sum(1 for tc in ctx.test_cases if tc.category == "business_logic"),
                    "workflowPathsCovered": sum(1 for tc in ctx.test_cases if tc.category in ("workflow", "auth")),
                    "stateTransitionsTested": sum(1 for tc in ctx.test_cases if tc.category in ("state_transition", "idempotency")),
                    "dbEntitiesVerified": sum(1 for tc in ctx.test_cases if tc.category == "database"),
                    "coverageTested": sum(
                        1 for c in ctx.coverage_entries if c.status in ("tested", "passed", "failed")
                    ),
                    "coverageRequiresAccess": sum(
                        1 for c in ctx.coverage_entries if c.status == "requires_access"
                    ),
                    "avgLatencyMs": avg_latency,
                    "formsDiscovered": len(ctx.discovered_forms),
                    "evidenceGallery": ctx.evidence_gallery,
                    "hasVideo": ctx.video_recorded,
                    **({"aiAudit": ai_audit_result} if ai_audit_result is not None else {}),
                }
            tgt = await db.get(TargetModel, target_id)
            if tgt:
                tgt.last_scan_id = scan_id
                tgt.last_risk_score = score
                tgt.last_risk_grade = grade
                tgt.open_findings_count = len(corroborated_findings)
            await db.commit()

        await emit(
            "report",
            "INFO",
            f"Deterministic security posture report packaged cleanly in {duration_sec}s.",
        )

    except asyncio.CancelledError:
        async with AsyncSessionLocal() as db:
            sc = await db.get(ScanModel, scan_id)
            if sc:
                sc.status = "cancelled"
                sc.completed_at = datetime.now(timezone.utc)
                sc.duration_sec = max(1, int(time.monotonic() - start_ts))
                await db.commit()
        await emit("checks", "WARN", "Scan cancelled by operator.")
    except Exception as exc:
        async with AsyncSessionLocal() as db:
            sc = await db.get(ScanModel, scan_id)
            if sc:
                sc.status = "failed"
                sc.completed_at = datetime.now(timezone.utc)
                sc.duration_sec = max(1, int(time.monotonic() - start_ts))
                await db.commit()
        await emit("checks", "WARN", f"Scan aborted: {exc}")
