from __future__ import annotations

import pytest

from engine.ai_client import AiClientError
from engine.modules.ai_auditor import (
    AiAuditPayload,
    build_redacted_evidence_bundle,
    run_ai_full_audit_on_bundle,
)
from engine.pipeline import select_modules_for_profile


def test_ai_full_profile_schedules_deep_modules():
    deep_mods = select_modules_for_profile("deep", set())
    ai_mods = select_modules_for_profile("ai_full", set())
    assert ai_mods == deep_mods
    assert len(ai_mods) >= 10


def test_evidence_bundle_redacts_sensitive_headers_and_tokens():
    bundle = build_redacted_evidence_bundle(
        domain="example.com",
        root_url="https://example.com",
        profile="ai_full",
        risk_score=78,
        risk_grade="C",
        tech_stack=["Next.js", "Nginx"],
        auth_mechanisms=["JWT"],
        root_headers={
            "Server": "nginx",
            "Authorization": "Bearer super-secret-token-12345",
            "Set-Cookie": "session=secret-cookie-value",
        },
        assets=[{"asset_type": "endpoint", "url": "https://example.com/api/v1/me", "method": "GET"}],
        forms=[],
        findings=[
            {
                "id": "fnd_1",
                "title": "Missing HSTS",
                "severity": "medium",
                "cvss_score": 5.3,
                "category": "misconfig",
                "affected_endpoint": "https://example.com/",
                "description": "Strict-Transport-Security missing",
                "remediation": "Add HSTS header",
            }
        ],
        performance_summary={"metricsCount": 1, "avgLatencyMs": 120.0},
        test_summary={"total": 5, "passed": 4, "failed": 1},
    )
    headers = bundle["target"]["responseHeaders"]
    assert "Authorization" not in headers
    assert "Set-Cookie" not in headers
    assert headers.get("Server") == "nginx"


@pytest.mark.asyncio
async def test_ai_auditor_structured_success(monkeypatch):
    mock_payload = AiAuditPayload(
        executiveSummary="Target has 1 medium header misconfiguration and strong TLS posture.",
        releaseVerdict="fix_before_ship",
        businessRiskNarrative="Moderate exposure to protocol downgrade attacks.",
        topRisks=["Missing HSTS header on root domain"],
        attackChains=[],
        complianceMapping=[],
        deepInsights=[],
        findingPatches=[],
        remediationRoadmap=[],
    )

    async def fake_generate(**kwargs):
        return mock_payload, "gemini-2.5-flash (mock)"

    monkeypatch.setattr(
        "engine.modules.ai_auditor.generate_structured_audit",
        fake_generate,
    )

    res = await run_ai_full_audit_on_bundle(evidence_bundle={"target": {"domain": "example.com"}})
    assert res["status"] == "completed"
    assert res["releaseVerdict"] == "fix_before_ship"
    assert res["model"] == "gemini-2.5-flash (mock)"


@pytest.mark.asyncio
async def test_ai_auditor_graceful_fallback(monkeypatch):
    async def fake_fail(**kwargs):
        raise AiClientError("Simulated provider outage")

    monkeypatch.setattr(
        "engine.modules.ai_auditor.generate_structured_audit",
        fake_fail,
    )

    res = await run_ai_full_audit_on_bundle(evidence_bundle={"target": {"domain": "example.com"}})
    assert res["status"] == "failed"
    assert "Simulated provider outage" in res["error"]
