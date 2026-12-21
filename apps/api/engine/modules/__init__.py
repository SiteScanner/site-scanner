from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Callable, Coroutine
import httpx

from app.models import (
    CoverageEntryModel,
    DiscoveredAssetModel,
    FindingModel,
    PerformanceMetricModel,
    TestCaseResultModel,
)
from app.security import uid
from engine.redactor import redact_http_text


EventEmitter = Callable[[str, str, str], Coroutine[Any, Any, dict]]


@dataclass
class ModuleResult:
    module_id: str
    name: str
    category: str
    trigger_reason: str
    status: str = "completed"
    duration_ms: int = 0
    findings_count: int = 0

    def to_dict(self) -> dict[str, Any]:
        return {
            "moduleId": self.module_id,
            "name": self.name,
            "category": self.category,
            "triggerReason": self.trigger_reason,
            "status": self.status,
            "durationMs": self.duration_ms,
            "findingsCount": self.findings_count,
        }


def generate_pytest_regression(
    title: str, method: str, url: str, expected_status: int = 200
) -> str:
    safe_name = "".join(c if c.isalnum() else "_" for c in title.lower()).strip("_")[:48]
    return (
        "import httpx\n\n"
        f"def test_regression_{safe_name}():\n"
        f'    resp = httpx.request("{method.upper()}", "{url}", timeout=10.0)\n'
        f"    assert resp.status_code == {expected_status}, (\n"
        f'        f"Expected {expected_status}, got {{resp.status_code}}: {{resp.text[:200]}}"\n'
        "    )\n"
    )


@dataclass
class ScanContext:
    scan_id: str
    org_id: str
    domain: str
    root_url: str
    profile: str
    user_agent: str
    blocked_patterns: list[str]
    scope_rules: dict[str, Any]
    allow_local_dev: bool
    emit: EventEmitter
    http: Any  # SafeHttpClient
    root_response: httpx.Response | None = None
    tech_stack: list[str] = field(default_factory=list)
    auth_mechanisms: list[str] = field(default_factory=list)
    discovered_assets: list[DiscoveredAssetModel] = field(default_factory=list)
    discovered_forms: list[dict[str, Any]] = field(default_factory=list)
    openapi_endpoints: list[dict[str, Any]] = field(default_factory=list)
    js_urls: list[str] = field(default_factory=list)
    api_endpoints: list[str] = field(default_factory=list)
    internal_links: list[str] = field(default_factory=list)
    findings: list[FindingModel] = field(default_factory=list)
    coverage_entries: list[CoverageEntryModel] = field(default_factory=list)
    test_cases: list[TestCaseResultModel] = field(default_factory=list)
    performance_metrics: list[PerformanceMetricModel] = field(default_factory=list)
    module_runs: list[dict[str, Any]] = field(default_factory=list)
    evidence_gallery: list[dict[str, Any]] = field(default_factory=list)
    video_recorded: bool = False
    desktop_screenshot_path: str | None = None
    mobile_screenshot_path: str | None = None
    secrets_found: int = 0
    _seen_finding_keys: set[tuple[str, str, str]] = field(default_factory=set)
    _seen_asset_urls: set[str] = field(default_factory=set)
    _seen_coverage_keys: set[tuple[str, str]] = field(default_factory=set)

    @property
    def integration_config(self) -> dict[str, Any]:
        return (self.scope_rules or {}).get("integrationConfig") or {}

    @property
    def is_staging_mode(self) -> bool:
        return bool(self.integration_config.get("stagingMode", False))

    def add_asset(
        self,
        *,
        asset_type: str,
        url: str,
        method: str = "GET",
        status_code: int | None = None,
        params: list[str] | None = None,
        tech_tags: list[str] | None = None,
        source: str = "httpx",
    ) -> None:
        key = f"{asset_type}:{method}:{url}"
        if key in self._seen_asset_urls:
            return
        self._seen_asset_urls.add(key)
        self.discovered_assets.append(
            DiscoveredAssetModel(
                id=uid("ast"),
                scan_id=self.scan_id,
                asset_type=asset_type,
                url=url[:1024],
                method=method,
                status_code=status_code,
                params_json=params or [],
                tech_tags_json=tech_tags or [],
                source=source,
            )
        )

    def add_coverage(
        self,
        *,
        engine_id: str,
        category: str,
        target_ref: str,
        status: str,
        reason: str = "",
    ) -> None:
        key = (engine_id, target_ref)
        if key in self._seen_coverage_keys:
            return
        self._seen_coverage_keys.add(key)
        self.coverage_entries.append(
            CoverageEntryModel(
                id=uid("cov"),
                scan_id=self.scan_id,
                engine_id=engine_id,
                category=category,
                target_ref=target_ref[:512],
                status=status,
                reason=reason,
            )
        )

    def add_test_case(
        self,
        *,
        engine_id: str,
        category: str,
        name: str,
        endpoint: str,
        http_method: str = "GET",
        status: str = "passed",
        expected: str = "",
        actual: str = "",
        duration_ms: int = 0,
        assertions: list[str] | None = None,
    ) -> None:
        self.test_cases.append(
            TestCaseResultModel(
                id=uid("tc"),
                scan_id=self.scan_id,
                engine_id=engine_id,
                category=category,
                name=name[:255],
                endpoint=endpoint[:1024],
                http_method=http_method,
                status=status,
                expected=expected,
                actual=actual,
                duration_ms=duration_ms,
                assertions_json=assertions or [],
            )
        )

    def add_performance_metric(
        self,
        *,
        endpoint: str,
        http_method: str,
        requests_count: int,
        failed_count: int,
        avg_ms: float,
        p50_ms: float,
        p90_ms: float,
        p95_ms: float,
        p99_ms: float,
        throughput_rps: float,
        is_bottleneck: bool,
        recommendation: str = "",
    ) -> None:
        err_rate = round((failed_count / max(1, requests_count)) * 100.0, 2)
        self.performance_metrics.append(
            PerformanceMetricModel(
                id=uid("perf"),
                scan_id=self.scan_id,
                endpoint=endpoint[:1024],
                http_method=http_method,
                requests_count=requests_count,
                failed_count=failed_count,
                error_rate_pct=err_rate,
                avg_ms=round(avg_ms, 2),
                p50_ms=round(p50_ms, 2),
                p90_ms=round(p90_ms, 2),
                p95_ms=round(p95_ms, 2),
                p99_ms=round(p99_ms, 2),
                throughput_rps=round(throughput_rps, 2),
                is_bottleneck=is_bottleneck,
                recommendation=recommendation,
            )
        )

    def add_finding(
        self,
        *,
        module_id: str,
        category: str,
        title: str,
        severity: str,
        cvss_score: float,
        cvss_vector: str,
        cwe_id: str,
        owasp_category: str,
        affected_url: str,
        proof_signal: str,
        description: str,
        impact: str,
        remediation_md: str,
        raw_request: str,
        raw_response: str,
        curl_poc: str,
        affected_param: str | None = None,
        confidence: str = "confirmed",
        classification: str = "confirmed_bug",
        expected_result: str = "",
        actual_result: str = "",
        steps_to_reproduce: list[str] | None = None,
        root_cause: str = "",
        confidence_score: float = 0.95,
        reproducibility: str = "always",
        http_method: str = "GET",
        regression_test_code: str = "",
    ) -> bool:
        dedup_key = (module_id, title, affected_url)
        if dedup_key in self._seen_finding_keys:
            return False
        self._seen_finding_keys.add(dedup_key)

        redacted_req, req_fields = redact_http_text(raw_request)
        redacted_resp, resp_fields = redact_http_text(raw_response)
        redacted_all = sorted(set(req_fields + resp_fields))

        reg_code = regression_test_code or generate_pytest_regression(
            title, http_method, affected_url
        )

        self.findings.append(
            FindingModel(
                id=uid("fnd"),
                scan_id=self.scan_id,
                org_id=self.org_id,
                target_domain=self.domain,
                module_id=module_id,
                category=category,
                title=title,
                severity=severity,
                confidence=confidence,
                cvss_score=cvss_score,
                cvss_vector=cvss_vector,
                cwe_id=cwe_id,
                owasp_category=owasp_category,
                affected_url=affected_url[:1024],
                affected_param=affected_param[:128] if affected_param else None,
                proof_signal=proof_signal,
                description=description,
                impact=impact,
                evidence_json={
                    "rawRequest": redacted_req[:4000],
                    "rawResponse": redacted_resp[:4000],
                    "curlPoc": curl_poc[:1000],
                    "redactedFields": redacted_all,
                    "classification": classification,
                    "expectedResult": expected_result or "Endpoint behaves according to contract without errors.",
                    "actualResult": actual_result or proof_signal,
                    "stepsToReproduce": steps_to_reproduce
                    or [
                        f"Send {http_method} request to {affected_url}",
                        f"Observe response signal: {proof_signal}",
                    ],
                    "rootCause": root_cause or description,
                    "confidenceScore": confidence_score,
                    "reproducibility": reproducibility,
                    "regressionTestCode": reg_code,
                },
                remediation_md=remediation_md,
                status="open",
                notes="",
            )
        )
        return True


def format_http_response(resp: httpx.Response, include_body_snippet: bool = False) -> str:
    hdrs = "\n".join(f"{k}: {v}" for k, v in resp.headers.items())
    base = f"HTTP/1.1 {resp.status_code}\n{hdrs}"
    if include_body_snippet and resp.text:
        snippet = resp.text[:600].strip()
        if snippet:
            return f"{base}\n\n{snippet}"
    return base


# Canonical DeepTest AI module catalog (Functional QA + API + DB + Logic + Perf + Security)
ALL_MODULES: list[dict[str, Any]] = [
    {
        "module_id": "recon_spa_crawler",
        "name": "Phase 1: Application Discovery, Routes, Forms & OpenAPI Mapper",
        "category": "discovery",
        "version": "dt-2.0",
        "avg_duration_ms": 1800,
        "profiles": ("safe", "standard", "deep"),
    },
    {
        "module_id": "browser_functional_qa",
        "name": "Playwright Real-Browser QA (Console, Network, DOM & Mobile)",
        "category": "functional",
        "version": "pw-1.0",
        "avg_duration_ms": 4200,
        "profiles": ("standard", "deep"),
    },
    {
        "module_id": "api_functional_qa",
        "name": "Phase 2: API Contract, Validation, Pagination & Search QA Engine",
        "category": "functional",
        "version": "dt-2.0",
        "avg_duration_ms": 2100,
        "profiles": ("safe", "standard", "deep"),
    },
    {
        "module_id": "backend_qa_deep",
        "name": "Deep Backend QA: 404s, Broken Assets, Gzip, Caching & CMS Hygiene",
        "category": "functional",
        "version": "dt-1.0",
        "avg_duration_ms": 1300,
        "profiles": ("safe", "standard", "deep"),
    },
    {
        "module_id": "database_integrity",
        "name": "Phase 3: Database Schema, Indexes & Integrity Analyzer",
        "category": "database",
        "version": "dt-1.0",
        "avg_duration_ms": 900,
        "profiles": ("standard", "deep"),
    },
    {
        "module_id": "business_logic_qa",
        "name": "Phase 3: Business Logic, Calculations & Workflow Invariant Engine",
        "category": "business_logic",
        "version": "dt-1.0",
        "avg_duration_ms": 1200,
        "profiles": ("standard", "deep"),
    },
    {
        "module_id": "workflow_auth_audit",
        "name": "Phase 4: Workflow Redirects, Auth Boundaries & Staging CRUD",
        "category": "workflow",
        "version": "dt-1.0",
        "avg_duration_ms": 1100,
        "profiles": ("standard", "deep"),
    },
    {
        "module_id": "performance_reliability",
        "name": "Phase 5: Performance Percentiles (P50-P99) & Reliability Engine",
        "category": "performance",
        "version": "dt-1.0",
        "avg_duration_ms": 2400,
        "profiles": ("standard", "deep"),
    },
    {
        "module_id": "search_retrieval_qa",
        "name": "Search, Filtering, Sorting & Pagination Overlap QA",
        "category": "functional",
        "version": "dt-1.0",
        "avg_duration_ms": 1100,
        "profiles": ("standard", "deep"),
    },
    {
        "module_id": "boundary_edge_qa",
        "name": "Boundary Value & Edge-Case Input QA",
        "category": "functional",
        "version": "dt-1.0",
        "avg_duration_ms": 1200,
        "profiles": ("standard", "deep"),
    },
    {
        "module_id": "state_transition_qa",
        "name": "State Transition & API Idempotency QA",
        "category": "functional",
        "version": "dt-1.0",
        "avg_duration_ms": 950,
        "profiles": ("standard", "deep"),
    },
    {
        "module_id": "cache_sync_qa",
        "name": "Cache Invalidation, ETag (304) & Vary Synchronization QA",
        "category": "performance",
        "version": "dt-1.0",
        "avg_duration_ms": 650,
        "profiles": ("safe", "standard", "deep"),
    },
    {
        "module_id": "datetime_timezone_qa",
        "name": "Time, Date & Timezone Consistency QA",
        "category": "functional",
        "version": "dt-1.0",
        "avg_duration_ms": 750,
        "profiles": ("standard", "deep"),
    },
    {
        "module_id": "data_consistency_qa",
        "name": "Data Consistency, Analytics & UI-to-Backend QA",
        "category": "functional",
        "version": "dt-1.0",
        "avg_duration_ms": 800,
        "profiles": ("safe", "standard", "deep"),
    },
    {
        "module_id": "schema_contract_qa",
        "name": "API Contract & Schema Drift QA",
        "category": "api",
        "version": "dt-1.0",
        "avg_duration_ms": 900,
        "profiles": ("standard", "deep"),
    },
    {
        "module_id": "exploratory_negative_qa",
        "name": "Exploratory & Negative HTTP Workflow QA",
        "category": "functional",
        "version": "dt-1.0",
        "avg_duration_ms": 850,
        "profiles": ("deep",),
    },
    {
        "module_id": "regression_runner_qa",
        "name": "Automated Historical Regression Engine",
        "category": "functional",
        "version": "dt-1.0",
        "avg_duration_ms": 400,
        "profiles": ("safe", "standard", "deep"),
    },
    {
        "module_id": "js_secret_miner",
        "name": "Frontend JS Bundle Endpoint & Secret Miner",
        "category": "discovery",
        "version": "core-2.0",
        "avg_duration_ms": 1400,
        "profiles": ("safe", "standard", "deep"),
    },
    {
        "module_id": "api_health_audit",
        "name": "Backend API Health, 5xx Crashes & Stack-Trace Audit",
        "category": "api",
        "version": "api-1.1",
        "avg_duration_ms": 1500,
        "profiles": ("safe", "standard", "deep"),
    },
    {
        "module_id": "tls_security_headers",
        "name": "Phase 6: TLS Certificate, HTTPS Redirect & Security Headers",
        "category": "security",
        "version": "tls-2.0",
        "avg_duration_ms": 750,
        "profiles": ("safe", "standard", "deep"),
    },
    {
        "module_id": "cookie_session_flags",
        "name": "Phase 6: Cookie & Session Hygiene",
        "category": "security",
        "version": "auth-2.0",
        "avg_duration_ms": 260,
        "profiles": ("safe", "standard", "deep"),
    },
    {
        "module_id": "cors_misconfig",
        "name": "Phase 6: CORS Policy Analyzer",
        "category": "security",
        "version": "core-2.0",
        "avg_duration_ms": 650,
        "profiles": ("standard", "deep"),
    },
    {
        "module_id": "exposed_files_leak",
        "name": "Phase 6: Exposed Config, API Docs & GraphQL Introspection",
        "category": "security",
        "version": "core-2.0",
        "avg_duration_ms": 1400,
        "profiles": ("standard", "deep"),
    },
    {
        "module_id": "dns_email_hygiene",
        "name": "Phase 6: DNS, SPF, DMARC & CAA Posture",
        "category": "security",
        "version": "dns-1.0",
        "avg_duration_ms": 480,
        "profiles": ("deep",),
    },
    # Phase 7: Google Gemini Hybrid AI Audit Suite
    {
        "module_id": "ai_full_audit",
        "name": "Phase 7: Gemini Whole-Site AI Security & Reliability Auditor",
        "category": "ai",
        "version": "gemini-2.5",
        "avg_duration_ms": 6800,
        "profiles": ("ai_full",),
    },
    {
        "module_id": "ai_vision_ux_audit",
        "name": "AI Multimodal Vision UX, Layout & Responsive Auditor",
        "category": "ai",
        "version": "gemini-2.5-vision",
        "avg_duration_ms": 3400,
        "profiles": ("ai_full",),
    },
    {
        "module_id": "ai_attack_chain_correlator",
        "name": "AI Multi-Step Attack Chain & Threat Correlator",
        "category": "ai",
        "version": "gemini-2.5",
        "avg_duration_ms": 2600,
        "profiles": ("ai_full",),
    },
    {
        "module_id": "ai_compliance_mapper",
        "name": "AI Compliance Mapper (OWASP Top 10, SOC 2, ISO 27001, PCI-DSS)",
        "category": "ai",
        "version": "gemini-2.5",
        "avg_duration_ms": 1900,
        "profiles": ("ai_full",),
    },
    {
        "module_id": "ai_patch_synthesizer",
        "name": "AI Stack-Aware Code Patch & Remediation Synthesizer",
        "category": "ai",
        "version": "gemini-2.5",
        "avg_duration_ms": 2900,
        "profiles": ("ai_full",),
    },
]
