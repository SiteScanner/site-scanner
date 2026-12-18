import asyncio
from contextlib import asynccontextmanager
import csv
from datetime import datetime, timedelta, timezone
import html as html_lib
import io
import json
import secrets
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, PlainTextResponse, StreamingResponse
import os
from pydantic import BaseModel
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from engine.modules.ai_auditor import (
    build_redacted_evidence_bundle,
    run_ai_full_audit_on_bundle,
)
from engine.pipeline import (
    cancel_running_scan,
    schedule_scan_execution,
    subscribe_scan_sse,
    unsubscribe_scan_sse,
)
from engine.scope import ScopeViolationError, assert_public_target, extract_domain
from engine.verifier import verify_domain_ownership

from .config import settings
from .database import get_db, init_db
from .models import (
    AuditLogModel,
    BillingInvoiceModel,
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
from .security import create_access_token, decode_access_token, uid, verify_password
from .seed import DEFAULT_RBAC_POLICIES, seed_initial_data
from .serializers import (
    serialize_asset,
    serialize_audit,
    serialize_billing,
    serialize_block,
    serialize_coverage,
    serialize_event,
    serialize_finding,
    serialize_invoice,
    serialize_member,
    serialize_module,
    serialize_org,
    serialize_performance,
    serialize_rbac,
    serialize_scan,
    serialize_share,
    serialize_target,
    serialize_test_case,
    serialize_user,
)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    await init_db()
    await seed_initial_data()
    yield


app = FastAPI(title=settings.app_name, version="1.0.0", lifespan=lifespan)

origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


async def get_current_user(
    request: Request, db: AsyncSession = Depends(get_db)
) -> UserModel:
    auth = request.headers.get("Authorization", "")
    token = ""
    if auth.startswith("Bearer "):
        token = auth.split(" ", 1)[1].strip()
    elif request.query_params.get("token"):
        token = request.query_params.get("token", "").strip()

    if not token:
        raise HTTPException(status_code=401, detail="Authentication required")

    try:
        payload = decode_access_token(token)
        user = await db.get(UserModel, payload.get("sub"))
        if user:
            return user
    except Exception:
        pass
    raise HTTPException(status_code=401, detail="Invalid or expired token")


async def require_super_admin(
    user: UserModel = Depends(get_current_user),
) -> UserModel:
    if not user.is_super_admin:
        raise HTTPException(status_code=403, detail="Super Admin privileges required")
    return user


async def _log_audit(
    db: AsyncSession,
    actor_email: str,
    actor_role: str,
    org_name: str,
    action: str,
    target: str,
    severity: str = "info",
) -> None:
    db.add(
        AuditLogModel(
            id=uid("aud"),
            actor_email=actor_email,
            actor_role=actor_role,
            org_name=org_name,
            action=action,
            target=target,
            severity=severity,
        )
    )


# --- Health ---
@app.get("/")
async def root_status():
    return {"status": "ok", "service": settings.app_name, "docs": "/docs"}


@app.get("/health")
async def health():
    return {"status": "ok", "engine": "hybrid-deterministic-ai", "version": "1.0.0"}


# --- Auth ---
class LoginBody(BaseModel):
    email: str
    password: str


@app.post(f"{settings.api_prefix}/auth/login")
async def login(body: LoginBody, db: AsyncSession = Depends(get_db)):
    user = (
        await db.execute(select(UserModel).where(UserModel.email == body.email.lower().strip()))
    ).scalar_one_or_none()
    if not user or not body.password or not verify_password(body.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid credentials")

    token = create_access_token(user.id, user.email, user.is_super_admin)
    org = await db.get(OrganizationModel, user.active_org_id or "org_acme")
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": serialize_user(user, org.plan_tier if org else "Pro"),
    }


@app.get(f"{settings.api_prefix}/auth/me")
async def auth_me(
    user: UserModel = Depends(get_current_user), db: AsyncSession = Depends(get_db)
):
    org = await db.get(OrganizationModel, user.active_org_id or "org_acme")
    return serialize_user(user, org.plan_tier if org else "Pro")


# --- Workspace Settings ---
@app.get(f"{settings.api_prefix}/settings")
async def get_settings(
    user: UserModel = Depends(get_current_user), db: AsyncSession = Depends(get_db)
):
    org = await db.get(OrganizationModel, user.active_org_id or "org_acme")
    if not org:
        raise HTTPException(status_code=404, detail="Organization not found")
    return org.settings_json


@app.patch(f"{settings.api_prefix}/settings")
async def patch_settings(
    patch: dict,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    org = await db.get(OrganizationModel, user.active_org_id or "org_acme")
    if not org:
        raise HTTPException(status_code=404, detail="Organization not found")
    updated = {**(org.settings_json or {}), **patch}
    org.settings_json = updated
    if "workspaceName" in patch and patch["workspaceName"]:
        org.name = str(patch["workspaceName"])
    await db.commit()
    return updated


# --- Organizations (Multi-Tenant) ---
@app.get(f"{settings.api_prefix}/orgs")
async def list_orgs(
    user: UserModel = Depends(get_current_user), db: AsyncSession = Depends(get_db)
):
    rows = (await db.execute(select(OrganizationModel).order_by(desc(OrganizationModel.created_at)))).scalars().all()
    return [serialize_org(o) for o in rows]


@app.get(f"{settings.api_prefix}/orgs/active")
async def get_active_org(
    user: UserModel = Depends(get_current_user), db: AsyncSession = Depends(get_db)
):
    org = await db.get(OrganizationModel, user.active_org_id or "org_acme")
    if not org:
        org = (await db.execute(select(OrganizationModel).limit(1))).scalar_one()
    return serialize_org(org)


class CreateOrgBody(BaseModel):
    name: str
    adminName: str | None = None
    adminEmail: str | None = None


@app.post(f"{settings.api_prefix}/orgs")
async def create_org(
    body: CreateOrgBody,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    clean_name = body.name.strip() or "New Organization"
    slug = "".join(c if c.isalnum() else "-" for c in clean_name.lower()).strip("-") or "org"
    org = OrganizationModel(
        id=uid("org"),
        name=clean_name,
        slug=slug,
        plan_tier="Pro",
        status="active",
        settings_json={
            "workspaceName": clean_name,
            "defaultRateLimit": 15,
            "customUserAgent": settings.default_user_agent,
            "oobServerDomain": "oob.sentinelscan.net",
            "autoRedactPii": True,
            "emailAlerts": True,
        },
    )
    db.add(org)
    db.add(
        TeamMemberModel(
            id=uid("mem"),
            org_id=org.id,
            name=body.adminName or user.name,
            email=body.adminEmail or user.email,
            role="owner",
            status="active",
            department="Security Admin",
            last_active_at=datetime.now(timezone.utc),
        )
    )
    db.add(
        BillingProfileModel(
            org_id=org.id,
            plan_tier="Pro",
            billing_email=body.adminEmail or user.email,
            company_legal_name=clean_name,
        )
    )
    user.active_org_id = org.id
    await _log_audit(db, user.email, "Owner", clean_name, "ORG_CREATED", clean_name)
    await db.commit()
    return serialize_org(org)


@app.post(f"{settings.api_prefix}/orgs/{{org_id}}/switch")
async def switch_org(
    org_id: str,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    org = await db.get(OrganizationModel, org_id)
    if not org:
        raise HTTPException(status_code=404, detail="Organization not found")
    user.active_org_id = org.id
    await db.commit()
    return serialize_org(org)


# --- Team & RBAC ---
@app.get(f"{settings.api_prefix}/team/members")
async def list_team_members(
    org_id: str | None = None,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    target_org = org_id or user.active_org_id or "org_acme"
    rows = (
        await db.execute(
            select(TeamMemberModel).where(TeamMemberModel.org_id == target_org)
        )
    ).scalars().all()
    return [serialize_member(m) for m in rows]


class InviteBody(BaseModel):
    email: str
    name: str | None = None
    role: str = "developer"
    department: str | None = None


@app.post(f"{settings.api_prefix}/team/invitations")
async def invite_member(
    body: InviteBody,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    org_id = user.active_org_id or "org_acme"
    email = body.email.strip().lower()
    existing = (
        await db.execute(
            select(TeamMemberModel).where(
                TeamMemberModel.org_id == org_id, TeamMemberModel.email == email
            )
        )
    ).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=409, detail="Email is already a member or invited.")

    member = TeamMemberModel(
        id=uid("mem"),
        org_id=org_id,
        name=body.name or email.split("@")[0].title(),
        email=email,
        role=body.role,
        status="invited",
        department=body.department,
        invite_token=f"inv_{secrets.token_hex(6)}",
        invited_by=user.name,
    )
    db.add(member)
    await _log_audit(db, user.email, "Owner", org_id, "MEMBER_INVITED", f"{email} ({body.role})")
    await db.commit()
    return serialize_member(member)


class RoleBody(BaseModel):
    role: str


@app.patch(f"{settings.api_prefix}/team/members/{{member_id}}/role")
async def update_member_role(
    member_id: str,
    body: RoleBody,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    member = await db.get(TeamMemberModel, member_id)
    if not member or (not user.is_super_admin and member.org_id != user.active_org_id):
        raise HTTPException(status_code=404, detail="Member not found")
    member.role = body.role
    await db.commit()
    return serialize_member(member)


@app.post(f"{settings.api_prefix}/team/invitations/{{member_id}}/accept")
async def accept_invite(
    member_id: str,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    member = await db.get(TeamMemberModel, member_id)
    if not member or (not user.is_super_admin and member.org_id != user.active_org_id):
        raise HTTPException(status_code=404, detail="Invitation not found")
    member.status = "active"
    member.last_active_at = datetime.now(timezone.utc)
    await db.commit()
    return serialize_member(member)


@app.delete(f"{settings.api_prefix}/team/members/{{member_id}}")
async def delete_member(
    member_id: str,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    member = await db.get(TeamMemberModel, member_id)
    if not member or (not user.is_super_admin and member.org_id != user.active_org_id):
        raise HTTPException(status_code=404, detail="Member not found")
    await db.delete(member)
    await db.commit()
    return {"deleted": True}


# --- Billing & Invoices ---
@app.get(f"{settings.api_prefix}/billing/subscription")
async def get_billing(
    user: UserModel = Depends(get_current_user), db: AsyncSession = Depends(get_db)
):
    org_id = user.active_org_id or "org_acme"
    bp = await db.get(BillingProfileModel, org_id)
    if not bp:
        bp = BillingProfileModel(org_id=org_id)
        db.add(bp)
        await db.commit()
    return serialize_billing(bp)


class PlanUpdateBody(BaseModel):
    planTier: str
    billingCycle: str = "monthly"


@app.patch(f"{settings.api_prefix}/billing/subscription")
async def update_billing_plan(
    body: PlanUpdateBody,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    org_id = user.active_org_id or "org_acme"
    bp = await db.get(BillingProfileModel, org_id)
    org = await db.get(OrganizationModel, org_id)
    if not bp or not org:
        raise HTTPException(status_code=404, detail="Billing profile not found")
    bp.plan_tier = body.planTier
    bp.billing_cycle = body.billingCycle
    org.plan_tier = body.planTier
    amount = 0.0 if body.planTier == "Starter" else (468.0 if body.billingCycle == "annual" else 49.0) if body.planTier == "Pro" else (2990.0 if body.billingCycle == "annual" else 299.0)
    db.add(
        BillingInvoiceModel(
            id=uid("inv"),
            org_id=org_id,
            number=f"INV-2026-{secrets.randbelow(8999) + 1000}",
            period="Plan change cycle",
            plan_tier=body.planTier,
            amount_usd=amount,
            status="paid",
        )
    )
    await db.commit()
    return serialize_billing(bp)


@app.patch(f"{settings.api_prefix}/billing/details")
async def update_billing_details(
    patch: dict,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    org_id = user.active_org_id or "org_acme"
    bp = await db.get(BillingProfileModel, org_id)
    if not bp:
        raise HTTPException(status_code=404, detail="Billing profile not found")
    field_map = {
        "cardBrand": "card_brand",
        "cardLast4": "card_last4",
        "cardExpiry": "card_expiry",
        "billingEmail": "billing_email",
        "companyLegalName": "company_legal_name",
        "taxId": "tax_id",
    }
    for k, attr in field_map.items():
        if k in patch:
            setattr(bp, attr, patch[k])
    await db.commit()
    return serialize_billing(bp)


@app.get(f"{settings.api_prefix}/billing/invoices")
async def list_invoices(
    user: UserModel = Depends(get_current_user), db: AsyncSession = Depends(get_db)
):
    org_id = user.active_org_id or "org_acme"
    rows = (
        await db.execute(
            select(BillingInvoiceModel)
            .where(BillingInvoiceModel.org_id == org_id)
            .order_by(desc(BillingInvoiceModel.issued_at))
        )
    ).scalars().all()
    return [serialize_invoice(i) for i in rows]


# --- Targets & Ownership Verification ---
@app.get(f"{settings.api_prefix}/targets")
async def list_targets(
    user: UserModel = Depends(get_current_user), db: AsyncSession = Depends(get_db)
):
    org_id = user.active_org_id or "org_acme"
    rows = (
        await db.execute(
            select(TargetModel)
            .where(TargetModel.org_id == org_id)
            .order_by(desc(TargetModel.created_at))
        )
    ).scalars().all()
    return [serialize_target(t) for t in rows]


class CreateTargetBody(BaseModel):
    rootUrl: str
    label: str | None = None
    scopeRules: dict


@app.post(f"{settings.api_prefix}/targets")
async def create_target(
    body: CreateTargetBody,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    org_id = user.active_org_id or "org_acme"
    blocked = [b.pattern for b in (await db.execute(select(BlockedPatternModel))).scalars().all()]
    try:
        normalized, _ = assert_public_target(
            body.rootUrl,
            blocked_patterns=blocked,
            allow_local_dev=settings.allow_local_dev_targets,
        )
    except ScopeViolationError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    domain = extract_domain(normalized)
    auto_verified = not settings.require_domain_verification
    target = TargetModel(
        id=uid("tgt"),
        org_id=org_id,
        root_url=normalized,
        domain=domain,
        label=(body.label or domain).strip(),
        scope_rules_json=body.scopeRules,
        verification_token=f"ss_verify_{secrets.token_hex(8)}",
        is_verified=auto_verified,
        verification_method="dev_bypass" if auto_verified else None,
        verified_at=datetime.now(timezone.utc) if auto_verified else None,
    )
    db.add(target)
    await db.commit()
    return serialize_target(target)


class VerifyTargetBody(BaseModel):
    method: str = "dns_txt"


@app.post(f"{settings.api_prefix}/targets/{{target_id}}/verify")
async def verify_target(
    target_id: str,
    body: VerifyTargetBody,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    target = await db.get(TargetModel, target_id)
    if not target:
        raise HTTPException(status_code=404, detail="Target not found")
    ok, msg = await verify_domain_ownership(
        target.domain,
        target.root_url,
        target.verification_token,
        body.method,
        allow_local_dev=settings.allow_local_dev_targets,
    )
    if not ok:
        raise HTTPException(status_code=400, detail=msg)
    target.is_verified = True
    target.verification_method = body.method
    target.verified_at = datetime.now(timezone.utc)
    await _log_audit(db, user.email, "Owner", target.org_id, "DOMAIN_VERIFIED", f"{target.domain} ({body.method})")
    await db.commit()
    return serialize_target(target)


@app.delete(f"{settings.api_prefix}/targets/{{target_id}}")
async def delete_target(
    target_id: str,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    target = await db.get(TargetModel, target_id)
    if not target or (not user.is_super_admin and target.org_id != user.active_org_id):
        raise HTTPException(status_code=404, detail="Target not found")
    await db.delete(target)
    await db.commit()
    return {"deleted": True}


# --- Scans & Live SSE Streaming ---
@app.get(f"{settings.api_prefix}/scans")
async def list_scans(
    user: UserModel = Depends(get_current_user), db: AsyncSession = Depends(get_db)
):
    org_id = user.active_org_id or "org_acme"
    rows = (
        await db.execute(
            select(ScanModel)
            .where(ScanModel.org_id == org_id)
            .order_by(desc(ScanModel.started_at))
        )
    ).scalars().all()
    return [serialize_scan(s) for s in rows]


@app.get(f"{settings.api_prefix}/scans/{{scan_id}}")
async def get_scan(
    scan_id: str,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    sc = await db.get(ScanModel, scan_id)
    if not sc or (not user.is_super_admin and sc.org_id != user.active_org_id):
        raise HTTPException(status_code=404, detail="Scan not found")
    return serialize_scan(sc)


@app.get(f"{settings.api_prefix}/modules")
async def list_available_modules(
    _user: UserModel = Depends(get_current_user), db: AsyncSession = Depends(get_db)
):
    rows = (await db.execute(select(GlobalModuleModel))).scalars().all()
    return [serialize_module(m) for m in rows]


class StartScanBody(BaseModel):
    targetId: str
    profile: str = "safe"
    selectedModules: list[str] | None = None


@app.post(f"{settings.api_prefix}/scans")
async def start_scan(
    body: StartScanBody,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    target = await db.get(TargetModel, body.targetId)
    if not target:
        raise HTTPException(status_code=404, detail="Target not found")
    if settings.require_domain_verification and not target.is_verified and body.profile != "safe":
        raise HTTPException(
            status_code=403,
            detail="Domain ownership verification is required before running Standard or Deep scans.",
        )

    scan = ScanModel(
        id=uid("scan"),
        org_id=target.org_id,
        target_id=target.id,
        target_domain=target.domain,
        target_url=target.root_url,
        profile=body.profile,
        status="queued",
        current_stage="scope",
        completed_stages_json=[],
        progress_pct=2,
        summary_stats_json={
            "subdomains": 0,
            "liveHosts": 0,
            "endpoints": 0,
            "jsFiles": 0,
            "secretsFound": 0,
            "modulesExecuted": 0,
            "severityCounts": {"critical": 0, "high": 0, "medium": 0, "low": 0, "info": 0},
            "techStack": [],
            **({"selectedModules": body.selectedModules} if body.selectedModules is not None else {}),
        },
        module_runs_json=[],
    )
    db.add(scan)
    await _log_audit(db, user.email, "Owner", target.org_id, "SCAN_STARTED", f"{target.domain} ({body.profile})")
    await db.commit()
    schedule_scan_execution(scan.id)
    return serialize_scan(scan)


@app.post(f"{settings.api_prefix}/scans/{{scan_id}}/cancel")
async def cancel_scan(
    scan_id: str,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    sc = await db.get(ScanModel, scan_id)
    if not sc or (not user.is_super_admin and sc.org_id != user.active_org_id):
        raise HTTPException(status_code=404, detail="Scan not found")
    cancel_running_scan(scan_id)
    if sc.status in ("queued", "running"):
        sc.status = "cancelled"
        sc.completed_at = datetime.now(timezone.utc)
        await db.commit()
    return {"cancelled": True}


@app.post(f"{settings.api_prefix}/scans/{{scan_id}}/ai-audit")
async def trigger_scan_ai_audit(
    scan_id: str,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    sc = await db.get(ScanModel, scan_id)
    if not sc or (not user.is_super_admin and sc.org_id != user.active_org_id):
        raise HTTPException(status_code=404, detail="Scan not found")
    if sc.status != "completed":
        raise HTTPException(
            status_code=400,
            detail="Scan must be completed before running an on-demand AI Full Audit.",
        )

    assets = (
        await db.execute(select(DiscoveredAssetModel).where(DiscoveredAssetModel.scan_id == scan_id))
    ).scalars().all()
    findings = (
        await db.execute(select(FindingModel).where(FindingModel.scan_id == scan_id))
    ).scalars().all()
    test_cases = (
        await db.execute(select(TestCaseResultModel).where(TestCaseResultModel.scan_id == scan_id))
    ).scalars().all()
    perf = (
        await db.execute(select(PerformanceMetricModel).where(PerformanceMetricModel.scan_id == scan_id))
    ).scalars().all()

    summary = dict(sc.summary_stats_json or {})
    evidence_bundle = build_redacted_evidence_bundle(
        domain=sc.target_domain,
        root_url=sc.target_url,
        profile=sc.profile,
        risk_score=sc.risk_score,
        risk_grade=sc.risk_grade,
        tech_stack=summary.get("techStack") or [],
        auth_mechanisms=[],
        root_headers={},
        assets=[
            {
                "asset_type": a.asset_type,
                "url": a.url,
                "method": a.method,
                "status_code": a.status_code,
                "source": a.source,
            }
            for a in assets
        ],
        forms=[],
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
            for f in findings
        ],
        performance_summary={
            "metricsCount": len(perf),
            "avgLatencyMs": summary.get("avgLatencyMs", 0.0),
        },
        test_summary={
            "total": len(test_cases),
            "passed": sum(1 for tc in test_cases if tc.status == "passed"),
            "failed": sum(1 for tc in test_cases if tc.status == "failed"),
        },
    )

    screenshots_dir = os.path.join(os.path.dirname(os.path.dirname(__file__)), "screenshots")
    safe_id = "".join(c for c in scan_id if c.isalnum() or c in ("_", "-"))
    vision_images = [
        p
        for p in (
            os.path.join(screenshots_dir, f"{safe_id}_desktop.png"),
            os.path.join(screenshots_dir, f"{safe_id}_mobile.png"),
        )
        if os.path.isfile(p)
    ]
    ai_audit_result = await run_ai_full_audit_on_bundle(
        evidence_bundle=evidence_bundle,
        image_paths=vision_images,
    )
    summary["aiAudit"] = ai_audit_result
    sc.summary_stats_json = summary

    runs = list(sc.module_runs_json or [])
    runs = [r for r in runs if r.get("moduleId") != "ai_full_audit"]
    runs.append(
        {
            "moduleId": "ai_full_audit",
            "name": "Gemini Whole-Site AI Security & Reliability Auditor",
            "category": "framework",
            "triggerReason": "On-demand AI Full Audit",
            "status": "completed" if ai_audit_result.get("status") == "completed" else "skipped",
            "durationMs": int(ai_audit_result.get("durationMs") or 0),
            "findingsCount": len(ai_audit_result.get("attackChains") or []),
        }
    )
    sc.module_runs_json = runs
    await _log_audit(db, user.email, "Owner", sc.org_id, "AI_AUDIT_RUN", f"{sc.target_domain} ({scan_id})")
    await db.commit()
    return serialize_scan(sc)


@app.get(f"{settings.api_prefix}/scans/{{scan_id}}/events")
async def get_scan_events(
    scan_id: str,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    rows = (
        await db.execute(
            select(ScanEventModel)
            .where(ScanEventModel.scan_id == scan_id)
            .order_by(ScanEventModel.timestamp)
        )
    ).scalars().all()
    return [serialize_event(e) for e in rows]


@app.get(f"{settings.api_prefix}/scans/{{scan_id}}/stream")
async def stream_scan_events(
    scan_id: str, user: UserModel = Depends(get_current_user)
):
    async def event_generator():
        q = subscribe_scan_sse(scan_id)
        try:
            while True:
                try:
                    payload = await asyncio.wait_for(q.get(), timeout=15.0)
                    yield f"data: {json.dumps(payload)}\n\n"
                except asyncio.TimeoutError:
                    yield ": keep-alive\n\n"
        finally:
            unsubscribe_scan_sse(scan_id, q)

    return StreamingResponse(event_generator(), media_type="text/event-stream")


@app.get(f"{settings.api_prefix}/scans/{{scan_id}}/assets")
async def get_scan_assets(
    scan_id: str,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    rows = (
        await db.execute(
            select(DiscoveredAssetModel).where(DiscoveredAssetModel.scan_id == scan_id)
        )
    ).scalars().all()
    return [serialize_asset(a) for a in rows]


@app.get(f"{settings.api_prefix}/scans/{{scan_id}}/findings")
async def get_scan_findings(
    scan_id: str,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    rows = (
        await db.execute(
            select(FindingModel).where(FindingModel.scan_id == scan_id)
        )
    ).scalars().all()
    return [serialize_finding(f) for f in rows]


@app.get(f"{settings.api_prefix}/scans/{{scan_id}}/coverage")
async def get_scan_coverage(
    scan_id: str,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    rows = (
        await db.execute(
            select(CoverageEntryModel).where(CoverageEntryModel.scan_id == scan_id)
        )
    ).scalars().all()
    return [serialize_coverage(c) for c in rows]


@app.get(f"{settings.api_prefix}/scans/{{scan_id}}/test-cases")
async def get_scan_test_cases(
    scan_id: str,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    rows = (
        await db.execute(
            select(TestCaseResultModel).where(TestCaseResultModel.scan_id == scan_id)
        )
    ).scalars().all()
    return [serialize_test_case(tc) for tc in rows]


@app.get(f"{settings.api_prefix}/scans/{{scan_id}}/performance")
async def get_scan_performance(
    scan_id: str,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    rows = (
        await db.execute(
            select(PerformanceMetricModel).where(PerformanceMetricModel.scan_id == scan_id)
        )
    ).scalars().all()
    return [serialize_performance(p) for p in rows]


@app.get(f"{settings.api_prefix}/scans/{{scan_id}}/screenshot")
async def get_scan_screenshot(
    scan_id: str,
    viewport: str = "desktop",
    user: UserModel = Depends(get_current_user),
):
    vp = "mobile" if viewport.lower() == "mobile" else "desktop"
    safe_id = "".join(c for c in scan_id if c.isalnum() or c in ("_", "-"))
    screenshots_dir = os.path.join(os.path.dirname(os.path.dirname(__file__)), "screenshots")
    img_path = os.path.join(screenshots_dir, f"{safe_id}_{vp}.png")
    if not os.path.isfile(img_path):
        raise HTTPException(status_code=404, detail="Screenshot not available for this scan")
    return FileResponse(img_path, media_type="image/png")


@app.get(f"{settings.api_prefix}/scans/{{scan_id}}/video")
async def get_scan_video(
    scan_id: str,
    user: UserModel = Depends(get_current_user),
):
    safe_id = "".join(c for c in scan_id if c.isalnum() or c in ("_", "-"))
    artifacts_dir = os.path.join(os.path.dirname(os.path.dirname(__file__)), "artifacts")
    video_path = os.path.join(artifacts_dir, safe_id, "audit-recording.webm")
    if not os.path.isfile(video_path):
        raise HTTPException(status_code=404, detail="Audit recording video not available for this scan")
    return FileResponse(
        video_path,
        media_type="video/webm",
        filename=f"{safe_id}_audit_recording.webm",
    )


@app.get(f"{settings.api_prefix}/scans/{{scan_id}}/evidence/{{filename}}")
async def get_scan_evidence_image(
    scan_id: str,
    filename: str,
    user: UserModel = Depends(get_current_user),
):
    safe_id = "".join(c for c in scan_id if c.isalnum() or c in ("_", "-"))
    safe_name = os.path.basename(filename)
    if not safe_name.endswith(".png") or "/" in filename or "\\" in filename or ".." in filename:
        raise HTTPException(status_code=400, detail="Invalid evidence filename")
    artifacts_dir = os.path.join(os.path.dirname(os.path.dirname(__file__)), "artifacts")
    img_path = os.path.join(artifacts_dir, safe_id, safe_name)
    if not os.path.isfile(img_path):
        raise HTTPException(status_code=404, detail="Evidence screenshot not found")
    return FileResponse(img_path, media_type="image/png")


@app.get(f"{settings.api_prefix}/scans/{{scan_id}}/export")
async def export_scan_report(
    scan_id: str,
    format: str = "json",
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    scan = await db.get(ScanModel, scan_id)
    if not scan or (not user.is_super_admin and scan.org_id != user.active_org_id):
        raise HTTPException(status_code=404, detail="Scan not found")

    findings = (await db.execute(select(FindingModel).where(FindingModel.scan_id == scan_id))).scalars().all()
    assets = (await db.execute(select(DiscoveredAssetModel).where(DiscoveredAssetModel.scan_id == scan_id))).scalars().all()
    coverage = (await db.execute(select(CoverageEntryModel).where(CoverageEntryModel.scan_id == scan_id))).scalars().all()
    test_cases = (await db.execute(select(TestCaseResultModel).where(TestCaseResultModel.scan_id == scan_id))).scalars().all()
    perf = (await db.execute(select(PerformanceMetricModel).where(PerformanceMetricModel.scan_id == scan_id))).scalars().all()

    fmt = format.lower().strip()
    if fmt == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(["ID", "Severity", "Category", "Classification", "Title", "Affected URL", "Expected", "Actual", "Remediation"])
        for f in findings:
            sf = serialize_finding(f)
            writer.writerow([sf["id"], sf["severity"], sf["category"], sf["classification"], sf["title"], sf["affectedUrl"], sf["expectedResult"], sf["actualResult"], sf["remediationMd"]])
        return PlainTextResponse(
            content=buf.getvalue(),
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="deeptest-{scan.target_domain}-{scan.id}.csv"'},
        )

    if fmt == "html":
        rows_html = "".join(
            f"<tr><td>{html_lib.escape(f.severity.upper())}</td><td>{html_lib.escape(f.category)}</td>"
            f"<td><strong>{html_lib.escape(f.title)}</strong><br/><small>{html_lib.escape(f.affected_url)}</small></td>"
            f"<td>{html_lib.escape(f.proof_signal)}</td><td>{html_lib.escape(f.remediation_md)}</td></tr>"
            for f in findings
        )
        cov_html = "".join(
            f"<tr><td>{html_lib.escape(c.category)}</td><td>{html_lib.escape(c.target_ref)}</td>"
            f"<td><strong>{html_lib.escape(c.status)}</strong></td><td>{html_lib.escape(c.reason)}</td></tr>"
            for c in coverage
        )
        perf_html = "".join(
            f"<tr><td>{html_lib.escape(p.endpoint)}</td><td>{p.p50_ms} ms</td><td>{p.p95_ms} ms</td>"
            f"<td>{p.p99_ms} ms</td><td>{p.throughput_rps} req/s</td><td>{p.error_rate_pct}%</td></tr>"
            for p in perf
        )
        doc = (
            "<!doctype html><html><head><meta charset='utf-8'/>"
            f"<title>DeepTest AI QA Report — {html_lib.escape(scan.target_domain)}</title>"
            "<style>body{font-family:system-ui,sans-serif;max-width:1080px;margin:32px auto;color:#0f172a;line-height:1.5}"
            "table{width:100%;border-collapse:collapse;margin:16px 0;font-size:13px}"
            "th,td{border:1px solid #e2e8f0;padding:8px 10px;text-align:left;vertical-align:top}"
            "th{background:#f8fafc;font-weight:600}h1,h2{margin-top:28px}</style></head><body>"
            f"<h1>DeepTest AI — Full-Stack QA &amp; Backend Report</h1>"
            f"<p><strong>Target:</strong> {html_lib.escape(scan.target_url)} | <strong>Profile:</strong> {html_lib.escape(scan.profile)} | "
            f"<strong>Score:</strong> {scan.risk_score}/100 ({scan.risk_grade}) | <strong>Findings:</strong> {len(findings)} | "
            f"<strong>Tests:</strong> {len(test_cases)}</p>"
            f"<h2>1. Confirmed Bugs &amp; Findings ({len(findings)})</h2>"
            f"<table><thead><tr><th>Severity</th><th>Category</th><th>Issue</th><th>Evidence</th><th>Remediation</th></tr></thead><tbody>{rows_html or '<tr><td colspan=5>No issues detected.</td></tr>'}</tbody></table>"
            f"<h2>2. Honest Coverage Matrix ({len(coverage)})</h2>"
            f"<table><thead><tr><th>Category</th><th>Target</th><th>Status</th><th>Details / Access Notes</th></tr></thead><tbody>{cov_html or '<tr><td colspan=4>No coverage entries.</td></tr>'}</tbody></table>"
            f"<h2>3. Performance Percentiles ({len(perf)})</h2>"
            f"<table><thead><tr><th>Endpoint</th><th>P50</th><th>P95</th><th>P99</th><th>Throughput</th><th>Error Rate</th></tr></thead><tbody>{perf_html or '<tr><td colspan=6>Not profiled in this profile.</td></tr>'}</tbody></table>"
            "</body></html>"
        )
        return HTMLResponse(
            content=doc,
            headers={"Content-Disposition": f'attachment; filename="deeptest-{scan.target_domain}-{scan.id}.html"'},
        )

    return {
        "scan": serialize_scan(scan),
        "findings": [serialize_finding(f) for f in findings],
        "assets": [serialize_asset(a) for a in assets],
        "coverage": [serialize_coverage(c) for c in coverage],
        "testCases": [serialize_test_case(tc) for tc in test_cases],
        "performance": [serialize_performance(p) for p in perf],
    }


@app.get(f"{settings.api_prefix}/findings")
async def list_all_findings(
    user: UserModel = Depends(get_current_user), db: AsyncSession = Depends(get_db)
):
    org_id = user.active_org_id or "org_acme"
    rows = (
        await db.execute(
            select(FindingModel)
            .where(FindingModel.org_id == org_id)
            .order_by(desc(FindingModel.detected_at))
        )
    ).scalars().all()
    return [serialize_finding(f) for f in rows]


@app.patch(f"{settings.api_prefix}/findings/{{finding_id}}")
async def update_finding(
    finding_id: str,
    patch: dict,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    f = await db.get(FindingModel, finding_id)
    if not f or (not user.is_super_admin and f.org_id != user.active_org_id):
        raise HTTPException(status_code=404, detail="Finding not found")
    if "status" in patch:
        f.status = patch["status"]
    if "notes" in patch:
        f.notes = patch["notes"]
    if "assigneeId" in patch:
        f.assignee_id = patch["assigneeId"]
    await db.commit()
    return serialize_finding(f)


# --- Public Share Links ---
@app.get(f"{settings.api_prefix}/scans/{{scan_id}}/shares")
async def list_shares(
    scan_id: str,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    rows = (
        await db.execute(
            select(ReportShareModel).where(ReportShareModel.scan_id == scan_id)
        )
    ).scalars().all()
    return [serialize_share(sh) for sh in rows]


class CreateShareBody(BaseModel):
    hideRawEvidence: bool = False
    expiryDays: int | None = 14


@app.post(f"{settings.api_prefix}/scans/{{scan_id}}/shares")
async def create_share(
    scan_id: str,
    body: CreateShareBody,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    share = ReportShareModel(
        id=uid("shr"),
        scan_id=scan_id,
        share_token=secrets.token_urlsafe(12),
        hide_raw_evidence=body.hideRawEvidence,
        is_active=True,
        expires_at=(
            datetime.now(timezone.utc) + timedelta(days=body.expiryDays)
            if body.expiryDays
            else None
        ),
    )
    db.add(share)
    await db.commit()
    return serialize_share(share)


@app.delete(f"{settings.api_prefix}/shares/{{share_id}}")
async def revoke_share(
    share_id: str,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    share = await db.get(ReportShareModel, share_id)
    if not share:
        raise HTTPException(status_code=404, detail="Share not found")
    share.is_active = False
    await db.commit()
    return {"revoked": True}


@app.get(f"{settings.api_prefix}/share/{{token}}")
async def get_public_share(token: str, db: AsyncSession = Depends(get_db)):
    share = (
        await db.execute(
            select(ReportShareModel).where(
                ReportShareModel.share_token == token,
                ReportShareModel.is_active == True,  # noqa: E712
            )
        )
    ).scalar_one_or_none()
    if not share:
        raise HTTPException(status_code=404, detail="Shared report not found or revoked")
    scan = await db.get(ScanModel, share.scan_id)
    if not scan:
        raise HTTPException(status_code=404, detail="Scan not found")
    findings = (
        await db.execute(select(FindingModel).where(FindingModel.scan_id == scan.id))
    ).scalars().all()
    assets = (
        await db.execute(
            select(DiscoveredAssetModel).where(DiscoveredAssetModel.scan_id == scan.id)
        )
    ).scalars().all()
    return {
        "share": serialize_share(share),
        "scan": serialize_scan(scan),
        "findings": [serialize_finding(f, hide_raw=share.hide_raw_evidence) for f in findings],
        "assets": [serialize_asset(a) for a in assets],
    }


# --- Platform Super Admin Controls ---
@app.get(f"{settings.api_prefix}/admin/members")
async def admin_list_members(
    _admin: UserModel = Depends(require_super_admin), db: AsyncSession = Depends(get_db)
):
    rows = (await db.execute(select(TeamMemberModel))).scalars().all()
    return [serialize_member(m) for m in rows]


@app.get(f"{settings.api_prefix}/admin/billing")
async def admin_list_billing(
    _admin: UserModel = Depends(require_super_admin), db: AsyncSession = Depends(get_db)
):
    rows = (await db.execute(select(BillingProfileModel))).scalars().all()
    return [serialize_billing(b) for b in rows]


@app.patch(f"{settings.api_prefix}/admin/orgs/{{org_id}}/status")
async def admin_set_org_status(
    org_id: str,
    body: dict,
    admin: UserModel = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
):
    org = await db.get(OrganizationModel, org_id)
    if not org:
        raise HTTPException(status_code=404, detail="Organization not found")
    org.status = body.get("status", "active")
    await _log_audit(
        db,
        admin.email,
        "Super Admin",
        org.name,
        "ORG_SUSPENDED" if org.status == "suspended" else "ORG_REACTIVATED",
        org.name,
        severity="critical" if org.status == "suspended" else "info",
    )
    await db.commit()
    return serialize_org(org)


@app.patch(f"{settings.api_prefix}/admin/orgs/{{org_id}}/plan")
async def admin_override_plan(
    org_id: str,
    body: dict,
    admin: UserModel = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
):
    org = await db.get(OrganizationModel, org_id)
    if not org:
        raise HTTPException(status_code=404, detail="Organization not found")
    plan = body.get("planTier", "Pro")
    org.plan_tier = plan
    bp = await db.get(BillingProfileModel, org_id)
    if bp:
        bp.plan_tier = plan
    await _log_audit(db, admin.email, "Super Admin", org.name, "PLAN_OVERRIDDEN", f"{org.name} -> {plan}")
    await db.commit()
    return serialize_org(org)


@app.get(f"{settings.api_prefix}/admin/blocklist")
async def admin_list_blocklist(
    _admin: UserModel = Depends(require_super_admin), db: AsyncSession = Depends(get_db)
):
    rows = (await db.execute(select(BlockedPatternModel))).scalars().all()
    return [serialize_block(b) for b in rows]


@app.post(f"{settings.api_prefix}/admin/blocklist")
async def admin_add_blocklist(
    body: dict,
    admin: UserModel = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
):
    item = BlockedPatternModel(
        id=uid("blk"),
        pattern=str(body.get("pattern", "")).strip(),
        type=str(body.get("type", "domain")),
        reason=str(body.get("reason", "Added by Super Admin")),
    )
    db.add(item)
    await _log_audit(db, admin.email, "Super Admin", "Platform", "BLOCKLIST_ADDED", item.pattern, "warning")
    await db.commit()
    return serialize_block(item)


@app.delete(f"{settings.api_prefix}/admin/blocklist/{{item_id}}")
async def admin_delete_blocklist(
    item_id: str,
    admin: UserModel = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
):
    item = await db.get(BlockedPatternModel, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="Blocklist entry not found")
    await db.delete(item)
    await _log_audit(db, admin.email, "Super Admin", "Platform", "BLOCKLIST_REMOVED", item.pattern, "warning")
    await db.commit()
    return {"deleted": True}


@app.get(f"{settings.api_prefix}/admin/modules")
async def admin_list_modules(
    _admin: UserModel = Depends(require_super_admin), db: AsyncSession = Depends(get_db)
):
    rows = (await db.execute(select(GlobalModuleModel))).scalars().all()
    return [serialize_module(m) for m in rows]


@app.patch(f"{settings.api_prefix}/admin/modules/{{module_id}}")
async def admin_toggle_module(
    module_id: str,
    body: dict,
    admin: UserModel = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
):
    mod = await db.get(GlobalModuleModel, module_id)
    if not mod:
        raise HTTPException(status_code=404, detail="Module not found")
    mod.enabled = bool(body.get("enabled", True))
    await _log_audit(
        db,
        admin.email,
        "Super Admin",
        "Platform",
        "MODULE_ENABLED" if mod.enabled else "MODULE_DISABLED",
        mod.name,
        "info" if mod.enabled else "warning",
    )
    await db.commit()
    return serialize_module(mod)


@app.get(f"{settings.api_prefix}/admin/rbac")
async def admin_list_rbac(
    _admin: UserModel = Depends(require_super_admin), db: AsyncSession = Depends(get_db)
):
    rows = (await db.execute(select(RbacPolicyModel))).scalars().all()
    return [serialize_rbac(r) for r in rows]


@app.patch(f"{settings.api_prefix}/admin/rbac/{{policy_id}}")
async def admin_update_rbac(
    policy_id: str,
    body: dict,
    admin: UserModel = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
):
    pol = await db.get(RbacPolicyModel, policy_id)
    if not pol:
        raise HTTPException(status_code=404, detail="Policy not found")
    role = body.get("role")
    allowed = bool(body.get("allowed", False))
    if role and role != "owner":
        pol.roles_json = {**(pol.roles_json or {}), role: allowed}
        await _log_audit(
            db,
            admin.email,
            "Super Admin",
            "Platform",
            "RBAC_POLICY_UPDATED",
            f"{role.upper()} -> {pol.capability} = {'ALLOW' if allowed else 'DENY'}",
            "warning",
        )
        await db.commit()
    rows = (await db.execute(select(RbacPolicyModel))).scalars().all()
    return [serialize_rbac(r) for r in rows]


@app.post(f"{settings.api_prefix}/admin/rbac/reset")
async def admin_reset_rbac(
    admin: UserModel = Depends(require_super_admin), db: AsyncSession = Depends(get_db)
):
    for default_pol in DEFAULT_RBAC_POLICIES:
        pol = await db.get(RbacPolicyModel, default_pol["id"])
        if pol:
            pol.roles_json = dict(default_pol["roles_json"])
        else:
            db.add(RbacPolicyModel(**default_pol))
    await _log_audit(
        db,
        admin.email,
        "Super Admin",
        "Platform",
        "RBAC_POLICY_RESET",
        "Reset all RBAC policies to platform defaults",
        "warning",
    )
    await db.commit()
    rows = (await db.execute(select(RbacPolicyModel))).scalars().all()
    return [serialize_rbac(r) for r in rows]


@app.get(f"{settings.api_prefix}/admin/audit-logs")
async def admin_list_audit_logs(
    _admin: UserModel = Depends(require_super_admin), db: AsyncSession = Depends(get_db)
):
    rows = (
        await db.execute(
            select(AuditLogModel).order_by(desc(AuditLogModel.timestamp)).limit(200)
        )
    ).scalars().all()
    return [serialize_audit(a) for a in rows]
