from __future__ import annotations

from datetime import datetime, timezone
import time
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.config import settings
from engine.ai_client import AiClientError, generate_structured_audit, safe_json_dumps
from engine.redactor import redact_http_text


class AiAttackChain(BaseModel):
    title: str = Field(description="Concise name of the multi-step attack chain")
    severity: Literal["critical", "high", "medium", "low"]
    likelihood: Literal["high", "medium", "low"]
    steps: list[str] = Field(description="Ordered 2-5 concrete attacker steps grounded in scan evidence")
    businessImpact: str = Field(description="Concrete business/data impact if exploited")
    relatedFindingIds: list[str] = Field(default_factory=list)


class AiComplianceItem(BaseModel):
    framework: str = Field(description="e.g. OWASP Top 10, SOC 2, ISO 27001, PCI-DSS")
    control: str = Field(description="Specific control or category, e.g. A05:2021 Security Misconfiguration")
    status: Literal["pass", "at_risk", "fail"]
    summary: str = Field(description="1-sentence evidence-based assessment")


class AiLogicInsight(BaseModel):
    area: str = Field(description="e.g. Authentication, API Design, Client-Side Security, Performance & UX")
    severity: Literal["critical", "high", "medium", "low", "info"]
    observation: str = Field(description="What was observed in discovered endpoints, forms, headers, or DOM")
    recommendation: str = Field(description="Concrete architectural fix")


class AiFindingPatch(BaseModel):
    findingId: str = Field(description="Exact ID of the corroborated finding from input evidence")
    triageConfidence: Literal["confirmed", "needs_manual_check", "informational"]
    rootCause: str = Field(description="Concise technical root cause")
    stack: str = Field(description="Target technology stack, e.g. Next.js, Nginx, FastAPI, Cloudflare")
    codePatch: str = Field(description="Copy-paste ready config/code patch tailored to the detected tech stack")
    verificationStep: str = Field(description="Exact curl or test command to verify the fix")


class AiRoadmapItem(BaseModel):
    horizon: Literal["24h", "7d", "30d"]
    priority: Literal["P0", "P1", "P2"]
    title: str
    owner: Literal["Backend", "Frontend", "DevOps", "Security"]
    effort: Literal["Quick Win (<2h)", "Half Day", "1-2 Days", "Sprint"]
    impact: str


class AiAuditPayload(BaseModel):
    executiveSummary: str = Field(description="3-4 sentence CISO/founder-level executive audit summary")
    releaseVerdict: Literal["ship", "fix_before_ship", "block_release"]
    businessRiskNarrative: str = Field(description="Clear explanation of overall business and reputational exposure")
    topRisks: list[str] = Field(description="Top 3-5 highest-priority risks in plain English")
    attackChains: list[AiAttackChain] = Field(default_factory=list)
    complianceMapping: list[AiComplianceItem] = Field(default_factory=list)
    deepInsights: list[AiLogicInsight] = Field(default_factory=list)
    visualAuditNotes: list[str] = Field(
        default_factory=list,
        description="Concrete visual UX, layout, responsive, accessibility, or trust-signal observations from the attached Desktop and Mobile screenshots",
    )
    findingPatches: list[AiFindingPatch] = Field(default_factory=list)
    remediationRoadmap: list[AiRoadmapItem] = Field(default_factory=list)


SYSTEM_INSTRUCTION = """You are a Principal Enterprise Application Security & Site Reliability Auditor (CISO-level).
You are performing a Whole-Site AI Audit for SentinelScan using ONLY real, corroborated evidence collected by deterministic security, API, and Playwright real-browser scanners.

Strict rules:
1. NEVER hallucinate vulnerabilities, endpoints, or technologies that are not supported by the supplied evidence.
2. When generating attackChains, link real finding IDs and real discovered endpoints/headers from the evidence.
3. For complianceMapping, include concise assessments across OWASP Top 10 (2021), SOC 2, ISO 27001, and PCI-DSS grounded in the evidence.
4. For findingPatches, provide copy-paste-ready fixes tailored to the detected techStack (e.g. Nginx, Next.js, FastAPI, Express, Cloudflare, generic HTTP) using the exact findingId from the evidence (up to the top 10 highest-severity findings).
5. When Desktop and Mobile screenshots are attached, inspect them visually and populate visualAuditNotes with 2-5 concrete observations (broken layout, contrast/readability, mobile overflow, missing trust/privacy/cookie signals, or visual polish).
6. Keep all text crisp, authoritative, and enterprise-ready. Output strictly valid JSON matching the schema."""


def _redact(text: str | None, limit: int = 400) -> str:
    if not text:
        return ""
    cleaned, _ = redact_http_text(str(text))
    return cleaned[:limit]


def build_redacted_evidence_bundle(
    *,
    domain: str,
    root_url: str,
    profile: str,
    risk_score: int,
    risk_grade: str,
    tech_stack: list[str],
    auth_mechanisms: list[str],
    root_headers: dict[str, str],
    assets: list[dict[str, Any]],
    forms: list[dict[str, Any]],
    findings: list[dict[str, Any]],
    performance_summary: dict[str, Any],
    test_summary: dict[str, Any],
) -> dict[str, Any]:
    safe_headers = {
        k: _redact(v, 180)
        for k, v in list(root_headers.items())[:30]
        if k.lower() not in ("set-cookie", "authorization", "cookie")
    }
    safe_assets = [
        {
            "type": a.get("assetType") or a.get("asset_type"),
            "method": a.get("method", "GET"),
            "url": _redact(a.get("url"), 180),
            "status": a.get("statusCode") or a.get("status_code"),
            "source": a.get("source"),
        }
        for a in assets[:40]
    ]
    safe_findings = [
        {
            "id": f.get("id"),
            "title": _redact(f.get("title"), 160),
            "severity": f.get("severity"),
            "cvssScore": f.get("cvssScore") or f.get("cvss_score"),
            "category": f.get("category"),
            "endpoint": _redact(f.get("affectedEndpoint") or f.get("affected_endpoint"), 180),
            "description": _redact(f.get("description"), 280),
            "remediation": _redact(f.get("remediation"), 220),
            "cwe": f.get("cwe"),
            "owasp": f.get("owasp"),
        }
        for f in findings[:25]
    ]
    return {
        "target": {
            "domain": domain,
            "rootUrl": root_url,
            "profile": profile,
            "deterministicRiskScore": risk_score,
            "deterministicRiskGrade": risk_grade,
            "techStack": tech_stack[:15],
            "authMechanisms": auth_mechanisms[:10],
            "responseHeaders": safe_headers,
        },
        "surfaceSummary": {
            "totalAssets": len(assets),
            "sampleAssets": safe_assets,
            "formsDiscovered": len(forms),
            "sampleForms": [
                {
                    "action": _redact(str(fm.get("action", "")), 120),
                    "method": fm.get("method", "POST"),
                    "inputs": (fm.get("inputs") or [])[:10],
                }
                for fm in forms[:10]
            ],
        },
        "qaSummary": {
            "performance": performance_summary,
            "tests": test_summary,
        },
        "corroboratedFindings": safe_findings,
    }


async def run_ai_full_audit_on_bundle(
    *,
    evidence_bundle: dict[str, Any],
    image_paths: list[str] | None = None,
    emit=None,
) -> dict[str, Any]:
    """
    Execute the Gemini Whole-Site AI Audit (text + optional Vision screenshots) on a pre-redacted evidence bundle.
    Returns a JSON-serializable dict suitable for persisting on ScanModel.summary_stats_json['aiAudit'].
    """
    import os

    valid_images = [p for p in (image_paths or []) if p and os.path.isfile(p)]
    started = time.monotonic()
    if emit:
        vision_note = f" + {len(valid_images)} evidence screenshot(s) for Vision audit" if valid_images else ""
        await emit(
            "corroborate",
            "INFO",
            f"[AI AUDIT] Redacting evidence & sending whole-site context{vision_note} to Google Gemini...",
        )

    max_chars = max(12000, int(settings.ai_max_evidence_chars or 45000))
    evidence_json = safe_json_dumps(evidence_bundle, max_chars=max_chars)
    user_prompt = (
        "Perform a comprehensive enterprise Whole-Site Security, Compliance, Visual UX, and Reliability Audit "
        "based strictly on the following redacted SentinelScan telemetry JSON"
        + (" and the attached Desktop/Mobile screenshots:\n\n" if valid_images else ":\n\n")
        + f"{evidence_json}"
    )

    try:
        parsed, model_used = await generate_structured_audit(
            system_instruction=SYSTEM_INSTRUCTION,
            user_prompt=user_prompt,
            response_model=AiAuditPayload,
            image_paths=valid_images,
        )
        duration_ms = int((time.monotonic() - started) * 1000)
        if emit:
            await emit(
                "corroborate",
                "INFO",
                f"[AI AUDIT] Completed via {model_used} in {duration_ms}ms — "
                f"{len(parsed.attackChains)} attack chains, "
                f"{len(parsed.complianceMapping)} compliance checks, "
                f"{len(parsed.findingPatches)} code patches"
                + (f", {len(parsed.visualAuditNotes)} visual insights." if valid_images else "."),
            )
        result = parsed.model_dump()
        result.update(
            {
                "status": "completed",
                "provider": "google_gemini",
                "model": model_used,
                "visionAnalyzed": bool(valid_images),
                "generatedAt": datetime.now(timezone.utc).isoformat(),
                "durationMs": duration_ms,
                "error": None,
            }
        )
        return result
    except AiClientError as exc:
        duration_ms = int((time.monotonic() - started) * 1000)
        if emit:
            await emit(
                "corroborate",
                "WARN",
                f"[AI AUDIT] Skipped/Fallback ({exc}). Deterministic report remains complete.",
            )
        return {
            "status": "failed",
            "provider": "google_gemini",
            "model": settings.ai_model,
            "visionAnalyzed": False,
            "generatedAt": datetime.now(timezone.utc).isoformat(),
            "durationMs": duration_ms,
            "error": str(exc),
            "executiveSummary": "",
            "releaseVerdict": "fix_before_ship",
            "businessRiskNarrative": "",
            "topRisks": [],
            "attackChains": [],
            "complianceMapping": [],
            "deepInsights": [],
            "visualAuditNotes": [],
            "findingPatches": [],
            "remediationRoadmap": [],
        }
