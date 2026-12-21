from datetime import datetime
from .models import (
    AiProviderConfigModel,
    AuditLogModel,
    BillingCouponModel,
    BillingInvoiceModel,
    BillingPlanModel,
    BillingProfileModel,
    BlockedPatternModel,
    CoverageEntryModel,
    DiscoveredAssetModel,
    FindingModel,
    GlobalModuleModel,
    OrganizationModel,
    PerformanceMetricModel,
    RbacPolicyModel,
    ReportShareModel,
    ScanEventModel,
    ScanModel,
    TargetModel,
    TeamMemberModel,
    TestCaseResultModel,
    UserModel,
)


def _iso(dt: datetime | None) -> str | None:
    return dt.isoformat() if dt else None


def serialize_user(u: UserModel, plan_tier: str = "Pro", account_role: str = "admin") -> dict:
    return {
        "id": u.id,
        "name": u.name,
        "email": u.email,
        "planTier": plan_tier,
        "role": account_role,
        "isSuperAdmin": u.is_super_admin,
    }


def serialize_org(o: OrganizationModel) -> dict:
    return {
        "id": o.id,
        "name": o.name,
        "slug": o.slug,
        "planTier": o.plan_tier,
        "status": o.status,
        "createdAt": _iso(o.created_at),
    }


def serialize_member(m: TeamMemberModel) -> dict:
    return {
        "id": m.id,
        "orgId": m.org_id,
        "name": m.name,
        "email": m.email,
        "role": m.role,
        "status": m.status,
        "department": m.department,
        "inviteToken": m.invite_token,
        "invitedBy": m.invited_by,
        "joinedAt": _iso(m.joined_at),
        "lastActiveAt": _iso(m.last_active_at),
    }


def serialize_billing(b: BillingProfileModel) -> dict:
    return {
        "orgId": b.org_id,
        "planTier": b.plan_tier,
        "billingCycle": b.billing_cycle,
        "status": b.status,
        "nextBillingDate": b.next_billing_date,
        "cardBrand": b.card_brand,
        "cardLast4": b.card_last4,
        "cardExpiry": b.card_expiry,
        "billingEmail": b.billing_email,
        "companyLegalName": b.company_legal_name,
        "taxId": b.tax_id,
        "monthlyScansUsed": b.monthly_scans_used,
    }


def serialize_invoice(inv: BillingInvoiceModel) -> dict:
    return {
        "id": inv.id,
        "orgId": inv.org_id,
        "number": inv.number,
        "period": inv.period,
        "issuedAt": _iso(inv.issued_at),
        "planTier": inv.plan_tier,
        "amountUsd": inv.amount_usd,
        "status": inv.status,
    }


def serialize_target(t: TargetModel) -> dict:
    return {
        "id": t.id,
        "rootUrl": t.root_url,
        "domain": t.domain,
        "label": t.label,
        "scopeRules": t.scope_rules_json,
        "verificationToken": t.verification_token,
        "verificationMethod": t.verification_method,
        "isVerified": t.is_verified,
        "verifiedAt": _iso(t.verified_at),
        "createdAt": _iso(t.created_at),
        "lastScanId": t.last_scan_id,
        "lastRiskGrade": t.last_risk_grade,
        "lastRiskScore": t.last_risk_score,
        "openFindingsCount": t.open_findings_count,
    }


def serialize_scan(s: ScanModel) -> dict:
    return {
        "id": s.id,
        "targetId": s.target_id,
        "targetDomain": s.target_domain,
        "targetUrl": s.target_url,
        "profile": s.profile,
        "status": s.status,
        "currentStage": s.current_stage,
        "completedStages": s.completed_stages_json,
        "progressPct": s.progress_pct,
        "summaryStats": s.summary_stats_json,
        "aiAudit": (s.summary_stats_json or {}).get("aiAudit"),
        "moduleRuns": s.module_runs_json,
        "riskScore": s.risk_score,
        "riskGrade": s.risk_grade,
        "startedAt": _iso(s.started_at),
        "completedAt": _iso(s.completed_at),
        "durationSec": s.duration_sec,
    }


def serialize_event(e: ScanEventModel) -> dict:
    return {
        "id": e.id,
        "scanId": e.scan_id,
        "timestamp": _iso(e.timestamp),
        "stage": e.stage,
        "level": e.level,
        "message": e.message,
    }


def serialize_asset(a: DiscoveredAssetModel) -> dict:
    return {
        "id": a.id,
        "scanId": a.scan_id,
        "assetType": a.asset_type,
        "url": a.url,
        "method": a.method,
        "statusCode": a.status_code,
        "params": a.params_json,
        "techTags": a.tech_tags_json,
        "source": a.source,
    }


def serialize_finding(f: FindingModel, hide_raw: bool = False) -> dict:
    ev = dict(f.evidence_json or {})
    if hide_raw:
        ev["rawRequest"] = "[Hidden by report owner for executive sharing]"
        ev["rawResponse"] = "[Hidden by report owner for executive sharing]"
        ev["curlPoc"] = "# PoC hidden in executive share mode"
    return {
        "id": f.id,
        "scanId": f.scan_id,
        "targetDomain": f.target_domain,
        "moduleId": f.module_id,
        "category": f.category,
        "title": f.title,
        "severity": f.severity,
        "confidence": f.confidence,
        "cvssScore": f.cvss_score,
        "cvssVector": f.cvss_vector,
        "cweId": f.cwe_id,
        "owaspCategory": f.owasp_category,
        "affectedUrl": f.affected_url,
        "affectedParam": f.affected_param,
        "proofSignal": f.proof_signal,
        "description": f.description,
        "impact": f.impact,
        "evidence": ev,
        "remediationMd": f.remediation_md,
        "status": f.status,
        "assigneeId": f.assignee_id,
        "notes": f.notes,
        "detectedAt": _iso(f.detected_at),
        "classification": ev.get("classification", "confirmed_bug"),
        "expectedResult": ev.get("expectedResult", ""),
        "actualResult": ev.get("actualResult", f.proof_signal),
        "stepsToReproduce": ev.get("stepsToReproduce", []),
        "rootCause": ev.get("rootCause", f.description),
        "confidenceScore": ev.get("confidenceScore", 0.95 if f.confidence == "confirmed" else 0.7),
        "reproducibility": ev.get("reproducibility", "always"),
        "regressionTestCode": ev.get("regressionTestCode", ""),
    }


def serialize_share(sh: ReportShareModel) -> dict:
    return {
        "id": sh.id,
        "scanId": sh.scan_id,
        "shareToken": sh.share_token,
        "hideRawEvidence": sh.hide_raw_evidence,
        "isActive": sh.is_active,
        "expiresAt": _iso(sh.expires_at),
        "createdAt": _iso(sh.created_at),
    }


def serialize_block(b: BlockedPatternModel) -> dict:
    return {
        "id": b.id,
        "pattern": b.pattern,
        "type": b.type,
        "reason": b.reason,
        "addedBy": b.added_by,
        "createdAt": _iso(b.created_at),
    }


def serialize_module(m: GlobalModuleModel) -> dict:
    return {
        "moduleId": m.module_id,
        "name": m.name,
        "category": m.category,
        "enabled": m.enabled,
        "version": m.version,
        "avgDurationMs": m.avg_duration_ms,
        "falsePositiveRate": m.false_positive_rate,
    }


def serialize_rbac(r: RbacPolicyModel) -> dict:
    return {
        "id": r.id,
        "capability": r.capability,
        "description": r.description,
        "roles": r.roles_json,
    }


def serialize_audit(a: AuditLogModel) -> dict:
    return {
        "id": a.id,
        "timestamp": _iso(a.timestamp),
        "actorEmail": a.actor_email,
        "actorRole": a.actor_role,
        "orgName": a.org_name,
        "action": a.action,
        "target": a.target,
        "ipAddress": a.ip_address,
        "severity": a.severity,
    }


def serialize_coverage(c: CoverageEntryModel) -> dict:
    return {
        "id": c.id,
        "scanId": c.scan_id,
        "engineId": c.engine_id,
        "category": c.category,
        "targetRef": c.target_ref,
        "status": c.status,
        "reason": c.reason,
        "createdAt": _iso(c.created_at),
    }


def serialize_test_case(tc: TestCaseResultModel) -> dict:
    return {
        "id": tc.id,
        "scanId": tc.scan_id,
        "engineId": tc.engine_id,
        "category": tc.category,
        "name": tc.name,
        "endpoint": tc.endpoint,
        "httpMethod": tc.http_method,
        "status": tc.status,
        "expected": tc.expected,
        "actual": tc.actual,
        "durationMs": tc.duration_ms,
        "assertions": tc.assertions_json,
        "createdAt": _iso(tc.created_at),
    }


def serialize_performance(p: PerformanceMetricModel) -> dict:
    return {
        "id": p.id,
        "scanId": p.scan_id,
        "endpoint": p.endpoint,
        "httpMethod": p.http_method,
        "requestsCount": p.requests_count,
        "failedCount": p.failed_count,
        "errorRatePct": p.error_rate_pct,
        "avgMs": p.avg_ms,
        "p50Ms": p.p50_ms,
        "p90Ms": p.p90_ms,
        "p95Ms": p.p95_ms,
        "p99Ms": p.p99_ms,
        "throughputRps": p.throughput_rps,
        "isBottleneck": p.is_bottleneck,
        "recommendation": p.recommendation,
    }


def serialize_public_billing_plan(p: BillingPlanModel) -> dict:
    """Customer-safe plan serializer: strips all internal Stripe product/price IDs."""
    return {
        "id": p.id,
        "name": p.name,
        "slug": p.slug,
        "description": p.description,
        "monthlyPriceUsd": p.monthly_price_usd,
        "annualPriceUsd": p.annual_price_usd,
        "maxDomains": p.max_domains,
        "maxMembers": p.max_members,
        "maxScansPerMonth": p.max_scans_per_month,
        "aiAuditEnabled": p.ai_audit_enabled,
        "features": p.features_json or [],
        "stripeProductId": None,
        "stripeMonthlyPriceId": None,
        "stripeAnnualPriceId": None,
        "isActive": p.is_active,
        "isPopular": p.is_popular,
        "sortOrder": p.sort_order,
        "createdAt": None,
        "updatedAt": None,
    }


def serialize_public_billing_coupon(c: BillingCouponModel) -> dict:
    """Customer-safe coupon serializer: strips internal Stripe IDs and redemption stats."""
    return {
        "id": c.id,
        "code": c.code,
        "name": c.name,
        "discountType": c.discount_type,
        "percentOff": c.percent_off,
        "amountOffUsd": c.amount_off_usd,
        "duration": c.duration,
        "durationInMonths": c.duration_in_months,
        "maxRedemptions": None,
        "timesRedeemed": 0,
        "expiresAt": _iso(c.expires_at),
        "stripeCouponId": None,
        "stripePromoCodeId": None,
        "isActive": c.is_active,
        "createdAt": None,
    }


def serialize_billing_plan(p: BillingPlanModel) -> dict:
    return {
        "id": p.id,
        "name": p.name,
        "slug": p.slug,
        "description": p.description,
        "monthlyPriceUsd": p.monthly_price_usd,
        "annualPriceUsd": p.annual_price_usd,
        "maxDomains": p.max_domains,
        "maxMembers": p.max_members,
        "maxScansPerMonth": p.max_scans_per_month,
        "aiAuditEnabled": p.ai_audit_enabled,
        "features": p.features_json or [],
        "stripeProductId": p.stripe_product_id,
        "stripeMonthlyPriceId": p.stripe_monthly_price_id,
        "stripeAnnualPriceId": p.stripe_annual_price_id,
        "isActive": p.is_active,
        "isPopular": p.is_popular,
        "sortOrder": p.sort_order,
        "createdAt": _iso(p.created_at),
        "updatedAt": _iso(p.updated_at),
    }


def serialize_billing_coupon(c: BillingCouponModel) -> dict:
    return {
        "id": c.id,
        "code": c.code,
        "name": c.name,
        "discountType": c.discount_type,
        "percentOff": c.percent_off,
        "amountOffUsd": c.amount_off_usd,
        "duration": c.duration,
        "durationInMonths": c.duration_in_months,
        "maxRedemptions": c.max_redemptions,
        "timesRedeemed": c.times_redeemed,
        "expiresAt": _iso(c.expires_at),
        "stripeCouponId": c.stripe_coupon_id,
        "stripePromoCodeId": c.stripe_promo_code_id,
        "isActive": c.is_active,
        "createdAt": _iso(c.created_at),
    }


def _mask_secret(secret: str | None) -> str | None:
    s = (secret or "").strip()
    if not s:
        return None
    if len(s) <= 8:
        return "•" * len(s)
    return f"{s[:6]}••••••{s[-4:]}"


def serialize_ai_provider(p: AiProviderConfigModel, env_fallback_key: str = "") -> dict:
    effective_key = (p.api_key or "").strip() or (env_fallback_key or "").strip()
    source = "admin_db" if (p.api_key or "").strip() else ("env" if (env_fallback_key or "").strip() else "none")
    return {
        "provider": p.provider,
        "displayName": p.display_name,
        "isConfigured": bool(effective_key),
        "keySource": source,
        "maskedApiKey": _mask_secret(effective_key),
        "defaultModel": p.default_model,
        "availableModels": p.available_models_json or [],
        "isActive": p.is_active,
        "isEnabled": p.is_enabled,
        "lastTestedAt": _iso(p.last_tested_at),
        "lastTestStatus": p.last_test_status,
        "lastTestMessage": p.last_test_message,
        "updatedAt": _iso(p.updated_at),
    }
