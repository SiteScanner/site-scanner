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
import platform
import time
from pydantic import BaseModel
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from engine.ai_client import test_ai_provider_connection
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
    PendingSignupModel,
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
from .security import create_access_token, decode_access_token, hash_password, uid, verify_password
from .seed import DEFAULT_RBAC_POLICIES, seed_initial_data
from .stripe_service import (
    StripeServiceError,
    archive_stripe_product,
    create_stripe_checkout_session,
    create_stripe_coupon_and_promo,
    delete_stripe_coupon,
    get_stripe_status,
    pull_from_stripe,
    retrieve_stripe_checkout_session,
    set_stripe_promo_active,
    sync_plan_to_stripe,
)
from .serializers import (
    serialize_ai_provider,
    serialize_asset,
    serialize_audit,
    serialize_billing,
    serialize_billing_coupon,
    serialize_billing_plan,
    serialize_block,
    serialize_coverage,
    serialize_event,
    serialize_finding,
    serialize_invoice,
    serialize_member,
    serialize_module,
    serialize_org,
    serialize_performance,
    serialize_public_billing_coupon,
    serialize_public_billing_plan,
    serialize_rbac,
    serialize_scan,
    serialize_share,
    serialize_target,
    serialize_test_case,
    serialize_user,
)


APP_STARTED_AT = time.time()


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
            if not user.is_super_admin and user.active_org_id:
                acc = await db.get(OrganizationModel, user.active_org_id)
                if acc and acc.status == "suspended":
                    raise HTTPException(
                        status_code=403,
                        detail="Your account is suspended. Contact support to reactivate.",
                    )
            return user
    except HTTPException:
        raise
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


async def _resolve_account_plan(
    db: AsyncSession, org_id: str
) -> tuple[OrganizationModel | None, BillingPlanModel]:
    """Resolves the active account and its live BillingPlanModel from DB."""
    acc = await db.get(OrganizationModel, org_id)
    tier_name = acc.plan_tier if acc else "Starter"
    plan = (
        await db.execute(
            select(BillingPlanModel).where(BillingPlanModel.name == tier_name)
        )
    ).scalar_one_or_none()
    if not plan:
        # Fallback to slug match or Starter defaults
        plan = (
            await db.execute(
                select(BillingPlanModel).where(
                    BillingPlanModel.slug == tier_name.lower()
                )
            )
        ).scalar_one_or_none()
    if not plan:
        plan = BillingPlanModel(
            id="plan_fallback",
            name=tier_name,
            slug=tier_name.lower(),
            monthly_price_usd=0.0 if tier_name == "Starter" else 49.0,
            annual_price_usd=0.0 if tier_name == "Starter" else 39.0,
            max_domains=2 if tier_name == "Starter" else 15 if tier_name == "Pro" else 100,
            max_members=3 if tier_name == "Starter" else 15 if tier_name == "Pro" else 100,
            max_scans_per_month=15 if tier_name == "Starter" else 100 if tier_name == "Pro" else 1000,
            ai_audit_enabled=tier_name != "Starter",
            features_json=[],
        )
    return acc, plan


def _assert_account_active(acc: OrganizationModel | None, user: UserModel) -> None:
    if acc and acc.status == "suspended" and not user.is_super_admin:
        raise HTTPException(
            status_code=403,
            detail="Your account is suspended. Contact platform support to reactivate.",
        )


def _sanitize_origin(candidate: str | None) -> str:
    """Restricts checkout redirect origins strictly to configured CORS origins."""
    allowed = [o.strip().rstrip("/") for o in settings.cors_origins.split(",") if o.strip()]
    fallback = allowed[0] if allowed else "http://localhost:3000"
    val = (candidate or "").strip().rstrip("/")
    if val in allowed:
        return val
    return fallback


def _sanitize_redirect_url(candidate: str | None, default_path: str) -> str:
    allowed = [o.strip().rstrip("/") for o in settings.cors_origins.split(",") if o.strip()]
    fallback_origin = allowed[0] if allowed else "http://localhost:3000"
    val = (candidate or "").strip()
    for origin in allowed:
        if val == origin or val.startswith(origin + "/"):
            return val
    return f"{fallback_origin}{default_path}"


async def _get_user_account_role(db: AsyncSession, user: UserModel, org_id: str) -> str:
    if user.is_super_admin:
        return "admin"
    mem = (
        await db.execute(
            select(TeamMemberModel).where(
                TeamMemberModel.org_id == org_id,
                TeamMemberModel.email == user.email.lower().strip(),
            )
        )
    ).scalar_one_or_none()
    if not mem:
        return "admin"
    return "admin" if (mem.role or "").lower() in ("admin", "owner") else "member"


async def _require_account_admin(db: AsyncSession, user: UserModel, org_id: str) -> None:
    role = await _get_user_account_role(db, user, org_id)
    if role != "admin":
        raise HTTPException(
            status_code=403,
            detail="Only Account Admins can perform this action.",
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


class RegisterBody(BaseModel):
    name: str
    email: str
    password: str


def _normalize_account_role(role: str | None) -> str:
    val = (role or "member").strip().lower()
    if val in ("owner", "admin"):
        return "admin"
    return "member"


@app.post(f"{settings.api_prefix}/auth/register")
async def register(body: RegisterBody, db: AsyncSession = Depends(get_db)):
    clean_email = body.email.lower().strip()
    clean_name = body.name.strip() or clean_email.split("@")[0].title()
    if not clean_email or "@" not in clean_email:
        raise HTTPException(status_code=400, detail="Valid email address is required")
    if len(body.password or "") < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")

    existing = (
        await db.execute(select(UserModel).where(UserModel.email == clean_email))
    ).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=409, detail="An account with this email already exists")

    account_id = uid("acc")
    slug = "".join(c if c.isalnum() else "-" for c in clean_name.lower()).strip("-") or "account"
    account = OrganizationModel(
        id=account_id,
        name=f"{clean_name}'s Account",
        slug=slug,
        plan_tier="Starter",
        status="active",
        settings_json={
            "workspaceName": f"{clean_name}'s Account",
            "defaultRateLimit": 15,
            "customUserAgent": settings.default_user_agent,
            "oobServerDomain": "oob.sentinelscan.net",
            "autoRedactPii": True,
            "emailAlerts": True,
        },
    )
    db.add(account)
    await db.flush()

    user = UserModel(
        id=uid("usr"),
        name=clean_name,
        email=clean_email,
        password_hash=hash_password(body.password),
        active_org_id=account_id,
        is_super_admin=False,
    )
    db.add(user)
    db.add(
        TeamMemberModel(
            id=uid("mem"),
            org_id=account_id,
            name=clean_name,
            email=clean_email,
            role="admin",
            status="active",
            last_active_at=datetime.now(timezone.utc),
        )
    )
    db.add(
        BillingProfileModel(
            org_id=account_id,
            plan_tier="Starter",
            billing_email=clean_email,
            company_legal_name=clean_name,
        )
    )
    await _log_audit(db, clean_email, "Admin", clean_name, "USER_REGISTERED", clean_email)
    await db.commit()

    token = create_access_token(user.id, user.email, user.is_super_admin)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": serialize_user(user, account.plan_tier),
    }


class RegisterCheckoutBody(BaseModel):
    name: str
    email: str
    password: str
    planId: str
    billingCycle: str = "monthly"
    couponCode: str | None = None
    originUrl: str = "http://localhost:3000"


@app.post(f"{settings.api_prefix}/auth/register-checkout")
async def register_with_plan_checkout(
    body: RegisterCheckoutBody, db: AsyncSession = Depends(get_db)
):
    """
    Smart Signup Flow:
    - If selected plan is $0 (free, e.g. Starter): creates account immediately, skips Stripe.
    - If selected plan is paid (> $0): validates signup, creates PendingSignupModel + Stripe Checkout Session,
      and returns checkoutUrl. Account is only created after Stripe payment succeeds.
    """
    clean_email = body.email.lower().strip()
    clean_name = body.name.strip() or clean_email.split("@")[0].title()
    if not clean_email or "@" not in clean_email:
        raise HTTPException(status_code=400, detail="Valid email address is required")
    if len(body.password or "") < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")

    existing = (
        await db.execute(select(UserModel).where(UserModel.email == clean_email))
    ).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=409, detail="An account with this email already exists")

    plan = await db.get(BillingPlanModel, body.planId)
    if not plan or not plan.is_active:
        raise HTTPException(status_code=404, detail="Selected plan not found or inactive")

    cycle = "annual" if body.billingCycle == "annual" else "monthly"
    effective_price = plan.annual_price_usd if cycle == "annual" else plan.monthly_price_usd

    # FREE $0 PLAN -> Instant account creation, NO Stripe checkout!
    if effective_price <= 0:
        account_id = uid("acc")
        slug = "".join(c if c.isalnum() else "-" for c in clean_name.lower()).strip("-") or "account"
        account = OrganizationModel(
            id=account_id,
            name=f"{clean_name}'s Account",
            slug=slug,
            plan_tier=plan.name,
            status="active",
            settings_json={
                "workspaceName": f"{clean_name}'s Account",
                "defaultRateLimit": 15,
                "customUserAgent": settings.default_user_agent,
                "oobServerDomain": "oob.sentinelscan.net",
                "autoRedactPii": True,
                "emailAlerts": True,
            },
        )
        db.add(account)
        await db.flush()
        user = UserModel(
            id=uid("usr"),
            name=clean_name,
            email=clean_email,
            password_hash=hash_password(body.password),
            active_org_id=account_id,
            is_super_admin=False,
        )
        db.add(user)
        db.add(
            TeamMemberModel(
                id=uid("mem"),
                org_id=account_id,
                name=clean_name,
                email=clean_email,
                role="admin",
                status="active",
                last_active_at=datetime.now(timezone.utc),
            )
        )
        db.add(
            BillingProfileModel(
                org_id=account_id,
                plan_tier=plan.name,
                billing_cycle=cycle,
                billing_email=clean_email,
                company_legal_name=clean_name,
            )
        )
        await _log_audit(db, clean_email, "Admin", clean_name, "USER_REGISTERED", f"{clean_email} ({plan.name})")
        await db.commit()
        token = create_access_token(user.id, user.email, user.is_super_admin)
        return {
            "requiresCheckout": False,
            "access_token": token,
            "token_type": "bearer",
            "user": serialize_user(user, plan.name),
        }

    # PAID PLAN -> Sync plan to Stripe if needed & launch Stripe Checkout
    if not plan.stripe_monthly_price_id or not plan.stripe_annual_price_id:
        try:
            synced = sync_plan_to_stripe(
                name=plan.name,
                description=plan.description,
                monthly_price_usd=plan.monthly_price_usd,
                annual_price_usd=plan.annual_price_usd,
                is_active=plan.is_active,
                existing_product_id=plan.stripe_product_id,
                existing_monthly_price_id=plan.stripe_monthly_price_id,
                existing_annual_price_id=plan.stripe_annual_price_id,
            )
            plan.stripe_product_id = synced["product_id"]
            plan.stripe_monthly_price_id = synced["monthly_price_id"]
            plan.stripe_annual_price_id = synced["annual_price_id"]
            await db.flush()
        except StripeServiceError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    price_id = plan.stripe_annual_price_id if cycle == "annual" else plan.stripe_monthly_price_id
    if not price_id:
        raise HTTPException(status_code=400, detail="Stripe Price ID not configured for this plan")

    promo_id: str | None = None
    clean_coupon = (body.couponCode or "").strip().upper() or None
    if clean_coupon:
        cpn = (
            await db.execute(
                select(BillingCouponModel).where(
                    BillingCouponModel.code == clean_coupon,
                    BillingCouponModel.is_active == True,  # noqa: E712
                )
            )
        ).scalar_one_or_none()
        if cpn and cpn.stripe_promo_code_id:
            promo_id = cpn.stripe_promo_code_id

    pending = PendingSignupModel(
        id=uid("psig"),
        name=clean_name,
        email=clean_email,
        password_hash=hash_password(body.password),
        plan_id=plan.id,
        plan_name=plan.name,
        billing_cycle=cycle,
        coupon_code=clean_coupon,
    )
    origin = _sanitize_origin(body.originUrl)
    try:
        session = create_stripe_checkout_session(
            price_id=price_id,
            customer_email=clean_email,
            success_url=f"{origin}/register/complete?session_id={{CHECKOUT_SESSION_ID}}",
            cancel_url=f"{origin}/register?cancelled=1",
            promo_code_id=promo_id,
            metadata={"pending_signup_id": pending.id, "plan_id": plan.id, "plan_name": plan.name},
        )
    except StripeServiceError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    pending.stripe_session_id = session["sessionId"]
    db.add(pending)
    await db.commit()
    return {
        "requiresCheckout": True,
        "sessionId": session["sessionId"],
        "checkoutUrl": session["checkoutUrl"],
    }


class CompleteSignupBody(BaseModel):
    sessionId: str


@app.post(f"{settings.api_prefix}/auth/register-complete")
async def complete_paid_registration(
    body: CompleteSignupBody, db: AsyncSession = Depends(get_db)
):
    """Verifies Stripe Checkout payment, creates the paid user account, and returns JWT."""
    session_id = (body.sessionId or "").strip()
    if not session_id:
        raise HTTPException(status_code=400, detail="Missing Stripe session_id")

    pending = (
        await db.execute(
            select(PendingSignupModel).where(PendingSignupModel.stripe_session_id == session_id)
        )
    ).scalar_one_or_none()
    if not pending:
        raise HTTPException(status_code=404, detail="Pending signup session not found")

    # Strictly one-time consumption: never mint another JWT from an already-completed session_id
    if pending.completed:
        raise HTTPException(
            status_code=409,
            detail="This signup session has already been activated. Please log in with your email and password.",
        )
    existing_user = (
        await db.execute(select(UserModel).where(UserModel.email == pending.email))
    ).scalar_one_or_none()
    if existing_user:
        pending.completed = True
        await db.commit()
        raise HTTPException(
            status_code=409,
            detail="This account is already registered. Please log in.",
        )

    try:
        verified = retrieve_stripe_checkout_session(session_id)
    except StripeServiceError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    if not verified["paid"]:
        raise HTTPException(
            status_code=402,
            detail="Payment has not been completed yet on Stripe Checkout.",
        )

    now = datetime.now(timezone.utc)
    account_id = uid("acc")
    slug = "".join(c if c.isalnum() else "-" for c in pending.name.lower()).strip("-") or "account"
    account = OrganizationModel(
        id=account_id,
        name=f"{pending.name}'s Account",
        slug=slug,
        plan_tier=pending.plan_name,
        status="active",
        settings_json={
            "workspaceName": f"{pending.name}'s Account",
            "defaultRateLimit": 15,
            "customUserAgent": settings.default_user_agent,
            "oobServerDomain": "oob.sentinelscan.net",
            "autoRedactPii": True,
            "emailAlerts": True,
        },
    )
    db.add(account)
    await db.flush()

    user = UserModel(
        id=uid("usr"),
        name=pending.name,
        email=pending.email,
        password_hash=pending.password_hash,
        active_org_id=account_id,
        is_super_admin=False,
    )
    db.add(user)
    db.add(
        TeamMemberModel(
            id=uid("mem"),
            org_id=account_id,
            name=pending.name,
            email=pending.email,
            role="admin",
            status="active",
            last_active_at=now,
        )
    )
    db.add(
        BillingProfileModel(
            org_id=account_id,
            plan_tier=pending.plan_name,
            billing_cycle=pending.billing_cycle,
            status="active",
            billing_email=pending.email,
            company_legal_name=pending.name,
        )
    )
    db.add(
        BillingInvoiceModel(
            id=uid("inv"),
            org_id=account_id,
            number=f"INV-{now.strftime('%Y%m')}-{secrets.token_hex(2).upper()}",
            period=f"{now.strftime('%b %Y')} ({pending.billing_cycle})",
            issued_at=now,
            plan_tier=pending.plan_name,
            amount_usd=verified["amountTotalUsd"],
            status="paid",
            stripe_session_id=session_id,
        )
    )
    if pending.coupon_code:
        cpn = (
            await db.execute(
                select(BillingCouponModel).where(BillingCouponModel.code == pending.coupon_code)
            )
        ).scalar_one_or_none()
        if cpn:
            cpn.times_redeemed = (cpn.times_redeemed or 0) + 1

    pending.completed = True
    await _log_audit(
        db,
        pending.email,
        "Admin",
        pending.name,
        "USER_REGISTERED_PAID",
        f"{pending.email} subscribed to {pending.plan_name} (${verified['amountTotalUsd']})",
    )
    await db.commit()

    token = create_access_token(user.id, user.email, user.is_super_admin)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": serialize_user(user, pending.plan_name),
        "planName": pending.plan_name,
    }


@app.post(f"{settings.api_prefix}/auth/login")
async def login(body: LoginBody, db: AsyncSession = Depends(get_db)):
    user = (
        await db.execute(select(UserModel).where(UserModel.email == body.email.lower().strip()))
    ).scalar_one_or_none()
    if not user or not body.password or not verify_password(body.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid credentials")

    org = await db.get(OrganizationModel, user.active_org_id or "org_acme")
    if org and org.status == "suspended" and not user.is_super_admin:
        raise HTTPException(
            status_code=403,
            detail="Your account is suspended. Contact support to reactivate.",
        )
    acc_role = await _get_user_account_role(db, user, user.active_org_id or "org_acme")
    token = create_access_token(user.id, user.email, user.is_super_admin)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": serialize_user(user, org.plan_tier if org else "Pro", account_role=acc_role),
    }


@app.get(f"{settings.api_prefix}/auth/me")
async def auth_me(
    user: UserModel = Depends(get_current_user), db: AsyncSession = Depends(get_db)
):
    org = await db.get(OrganizationModel, user.active_org_id or "org_acme")
    acc_role = await _get_user_account_role(db, user, user.active_org_id or "org_acme")
    return serialize_user(user, org.plan_tier if org else "Pro", account_role=acc_role)


# --- Dedicated Platform Super Admin Authentication ---
@app.post(f"{settings.api_prefix}/admin/auth/login")
async def admin_login(body: LoginBody, db: AsyncSession = Depends(get_db)):
    clean_email = body.email.lower().strip()
    user = (
        await db.execute(select(UserModel).where(UserModel.email == clean_email))
    ).scalar_one_or_none()
    if not user or not body.password or not verify_password(body.password, user.password_hash):
        await _log_audit(
            db,
            clean_email or "unknown",
            "Anonymous",
            "Control Plane",
            "ADMIN_LOGIN_FAILED",
            f"Invalid credentials for {clean_email or 'unknown'}",
            "warning",
        )
        await db.commit()
        raise HTTPException(status_code=401, detail="Invalid Super Admin credentials")

    if not user.is_super_admin:
        await _log_audit(
            db,
            user.email,
            "User",
            "Control Plane",
            "ADMIN_LOGIN_DENIED",
            f"Non-admin user attempted /admin/login: {user.email}",
            "critical",
        )
        await db.commit()
        raise HTTPException(
            status_code=403,
            detail="Access denied. This portal is restricted to Platform Super Admins.",
        )

    token = create_access_token(user.id, user.email, True)
    await _log_audit(
        db,
        user.email,
        "Super Admin",
        "Control Plane",
        "ADMIN_LOGIN_SUCCESS",
        f"Super Admin authenticated: {user.email}",
        "info",
    )
    await db.commit()
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": serialize_user(user, "Enterprise", account_role="admin"),
    }


@app.get(f"{settings.api_prefix}/admin/auth/me")
async def admin_me(admin: UserModel = Depends(require_super_admin)):
    return serialize_user(admin, "Enterprise", account_role="admin")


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
    org_id = user.active_org_id or "org_acme"
    await _require_account_admin(db, user, org_id)
    org = await db.get(OrganizationModel, org_id)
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
    if user.is_super_admin:
        rows = (await db.execute(select(OrganizationModel).order_by(desc(OrganizationModel.created_at)))).scalars().all()
        return [serialize_org(o) for o in rows]
    org = await db.get(OrganizationModel, user.active_org_id or "")
    return [serialize_org(org)] if org else []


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
    user: UserModel = Depends(require_super_admin),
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
    user: UserModel = Depends(require_super_admin),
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
    # Prevent cross-tenant IDOR: non-Super-Admins can only query their own account
    target_org = (org_id if user.is_super_admin and org_id else None) or user.active_org_id or "org_acme"
    rows = (
        await db.execute(
            select(TeamMemberModel).where(TeamMemberModel.org_id == target_org)
        )
    ).scalars().all()
    return [serialize_member(m) for m in rows]


class InviteBody(BaseModel):
    email: str
    name: str | None = None
    role: str = "member"
    department: str | None = None


@app.post(f"{settings.api_prefix}/team/invitations")
async def invite_member(
    body: InviteBody,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    org_id = user.active_org_id or "org_acme"
    acc, plan = await _resolve_account_plan(db, org_id)
    _assert_account_active(acc, user)
    await _require_account_admin(db, user, org_id)

    current_members = (
        await db.execute(select(TeamMemberModel).where(TeamMemberModel.org_id == org_id))
    ).scalars().all()
    if len(current_members) >= plan.max_members:
        raise HTTPException(
            status_code=403,
            detail=f"Member limit reached ({len(current_members)}/{plan.max_members} on {plan.name} plan). Upgrade your plan in Billing to add more members.",
        )

    email = body.email.strip().lower()
    normalized_role = _normalize_account_role(body.role)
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
        role=normalized_role,
        status="invited",
        department=body.department,
        invite_token=f"inv_{secrets.token_hex(6)}",
        invited_by=user.name,
    )
    db.add(member)
    await _log_audit(db, user.email, "Admin", user.name, "MEMBER_ADDED", f"{email} ({normalized_role})")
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
    await _require_account_admin(db, user, member.org_id)
    member.role = _normalize_account_role(body.role)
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
    await _require_account_admin(db, user, member.org_id)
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
    await _require_account_admin(db, user, org_id)
    bp = await db.get(BillingProfileModel, org_id)
    org = await db.get(OrganizationModel, org_id)
    if not bp or not org:
        raise HTTPException(status_code=404, detail="Billing profile not found")

    # Prevent payment bypass: normal users may only switch directly to $0 free plans
    target_plan = (
        await db.execute(select(BillingPlanModel).where(BillingPlanModel.name == body.planTier))
    ).scalar_one_or_none()
    price_usd = (
        (target_plan.annual_price_usd if body.billingCycle == "annual" else target_plan.monthly_price_usd)
        if target_plan
        else (0.0 if body.planTier == "Starter" else 49.0)
    )
    if price_usd > 0 and not user.is_super_admin:
        raise HTTPException(
            status_code=402,
            detail="Paid plans require verified checkout before activation.",
        )

    bp.plan_tier = body.planTier
    bp.billing_cycle = body.billingCycle
    org.plan_tier = body.planTier
    await db.commit()
    return serialize_billing(bp)


@app.patch(f"{settings.api_prefix}/billing/details")
async def update_billing_details(
    patch: dict,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    org_id = user.active_org_id or "org_acme"
    await _require_account_admin(db, user, org_id)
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
    acc, plan = await _resolve_account_plan(db, org_id)
    _assert_account_active(acc, user)
    await _require_account_admin(db, user, org_id)

    existing_targets = (
        await db.execute(select(TargetModel).where(TargetModel.org_id == org_id))
    ).scalars().all()
    if len(existing_targets) >= plan.max_domains:
        raise HTTPException(
            status_code=403,
            detail=f"Domain limit reached ({len(existing_targets)}/{plan.max_domains} on {plan.name} plan). Upgrade your plan in Billing to add more domains.",
        )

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
    if not target or (not user.is_super_admin and target.org_id != user.active_org_id):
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
    if not target or (not user.is_super_admin and target.org_id != user.active_org_id):
        raise HTTPException(status_code=404, detail="Target not found")

    acc, plan = await _resolve_account_plan(db, target.org_id)
    _assert_account_active(acc, user)

    if (body.profile or "").lower() == "ai_full" and not plan.ai_audit_enabled:
        raise HTTPException(
            status_code=403,
            detail=f"Full AI Audit is not included in your {plan.name} plan. Upgrade in Billing to unlock AI audits.",
        )

    month_start = datetime.now(timezone.utc).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    monthly_scans = (
        await db.execute(
            select(ScanModel).where(
                ScanModel.org_id == target.org_id,
                ScanModel.started_at >= month_start,
            )
        )
    ).scalars().all()
    if len(monthly_scans) >= plan.max_scans_per_month:
        raise HTTPException(
            status_code=403,
            detail=f"Monthly scan quota reached ({len(monthly_scans)}/{plan.max_scans_per_month} on {plan.name} plan). Upgrade in Billing for more scans.",
        )

    if settings.require_domain_verification and not target.is_verified and body.profile != "safe":
        raise HTTPException(
            status_code=403,
            detail="Domain ownership verification is required before running Standard or Deep scans.",
        )

    bp = await db.get(BillingProfileModel, target.org_id)
    if bp:
        bp.monthly_scans_used = len(monthly_scans) + 1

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

    acc, plan = await _resolve_account_plan(db, sc.org_id)
    _assert_account_active(acc, user)
    if not plan.ai_audit_enabled:
        raise HTTPException(
            status_code=403,
            detail=f"Full AI Audit is not included in your {plan.name} plan. Upgrade in Billing to unlock AI audits.",
        )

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


@app.get(f"{settings.api_prefix}/admin/overview")
async def admin_overview(
    _admin: UserModel = Depends(require_super_admin), db: AsyncSession = Depends(get_db)
):
    users = (await db.execute(select(UserModel).order_by(desc(UserModel.created_at)))).scalars().all()
    orgs = (await db.execute(select(OrganizationModel))).scalars().all()
    members = (await db.execute(select(TeamMemberModel))).scalars().all()
    scans = (await db.execute(select(ScanModel).order_by(desc(ScanModel.started_at)))).scalars().all()
    targets = (await db.execute(select(TargetModel))).scalars().all()
    findings = (await db.execute(select(FindingModel))).scalars().all()
    billing_profiles = (await db.execute(select(BillingProfileModel))).scalars().all()
    modules = (await db.execute(select(GlobalModuleModel))).scalars().all()
    blocklist = (await db.execute(select(BlockedPatternModel))).scalars().all()
    audit_logs = (await db.execute(select(AuditLogModel))).scalars().all()

    org_by_id = {o.id: o for o in orgs}
    active_users = 0
    suspended_users = 0
    plan_counts = {"Starter": 0, "Pro": 0, "Enterprise": 0}
    for u in users:
        acc = org_by_id.get(u.active_org_id or "")
        st = acc.status if acc else "active"
        if st == "suspended":
            suspended_users += 1
        else:
            active_users += 1
        tier = acc.plan_tier if acc else "Starter"
        plan_counts[tier] = plan_counts.get(tier, 0) + 1

    # Real MRR from active billing profiles (zero fake baseline)
    plan_prices = {"Enterprise": 299, "Pro": 49, "Starter": 0}
    real_mrr = sum(
        plan_prices.get(bp.plan_tier, 0)
        for bp in billing_profiles
        if (org_by_id.get(bp.org_id) and org_by_id[bp.org_id].status != "suspended")
    )

    # Real scan activity series grouped by date (last 10 distinct days with scans, or recent scans)
    by_day: dict[str, dict] = {}
    for sc in reversed(scans):
        day_label = sc.started_at.strftime("%b %d") if sc.started_at else "Unknown"
        bucket = by_day.setdefault(day_label, {"label": day_label, "scans": 0, "findings": 0})
        bucket["scans"] += 1
        sev = (sc.summary_stats_json or {}).get("severityCounts") or {}
        bucket["findings"] += (
            int(sev.get("critical", 0))
            + int(sev.get("high", 0))
            + int(sev.get("medium", 0))
            + int(sev.get("low", 0))
        )
    activity_series = list(by_day.values())[-12:]

    running_scans = sum(1 for s in scans if s.status == "running")
    completed_scans = sum(1 for s in scans if s.status == "completed")
    failed_scans = sum(1 for s in scans if s.status in ("failed", "cancelled"))
    enabled_modules = sum(1 for m in modules if m.enabled)
    critical_audits = sum(1 for a in audit_logs if a.severity == "critical")

    return {
        "totalUsers": len(users),
        "activeUsers": active_users,
        "suspendedUsers": suspended_users,
        "totalMembers": len(members),
        "totalTargets": len(targets),
        "totalFindings": len(findings),
        "totalScans": len(scans),
        "runningScans": running_scans,
        "completedScans": completed_scans,
        "failedScans": failed_scans,
        "enabledModules": enabled_modules,
        "totalModules": len(modules),
        "blockedPatternsCount": len(blocklist),
        "totalAuditLogs": len(audit_logs),
        "criticalAuditLogs": critical_audits,
        "realMrrUsd": real_mrr,
        "planMix": plan_counts,
        "activitySeries": activity_series,
        "runtime": {
            "host": platform.node() or "local-control-plane",
            "os": f"{platform.system()} {platform.release()}",
            "pythonVersion": platform.python_version(),
            "pid": os.getpid(),
            "uptimeSec": int(time.time() - APP_STARTED_AT),
            "activeScanJobs": running_scans,
            "dbEngine": "PostgreSQL" if "postgres" in settings.database_url else "SQLite",
            "status": "Online",
        },
    }


@app.get(f"{settings.api_prefix}/admin/users")
async def admin_list_users(
    _admin: UserModel = Depends(require_super_admin), db: AsyncSession = Depends(get_db)
):
    users = (await db.execute(select(UserModel).order_by(desc(UserModel.created_at)))).scalars().all()
    orgs = (await db.execute(select(OrganizationModel))).scalars().all()
    members = (await db.execute(select(TeamMemberModel))).scalars().all()
    scans = (await db.execute(select(ScanModel))).scalars().all()
    targets = (await db.execute(select(TargetModel))).scalars().all()

    org_by_id = {o.id: o for o in orgs}
    members_by_org: dict[str, list[dict]] = {}
    for m in members:
        members_by_org.setdefault(m.org_id, []).append(serialize_member(m))

    scans_count_by_org: dict[str, int] = {}
    for s in scans:
        scans_count_by_org[s.org_id] = scans_count_by_org.get(s.org_id, 0) + 1

    targets_count_by_org: dict[str, int] = {}
    for t in targets:
        targets_count_by_org[t.org_id] = targets_count_by_org.get(t.org_id, 0) + 1

    result = []
    for u in users:
        acc = org_by_id.get(u.active_org_id or "")
        acc_id = acc.id if acc else (u.active_org_id or "")
        acc_members = members_by_org.get(acc_id, [])
        result.append(
            {
                "id": u.id,
                "name": u.name,
                "email": u.email,
                "accountId": acc_id,
                "planTier": acc.plan_tier if acc else "Starter",
                "status": acc.status if acc else "active",
                "isSuperAdmin": u.is_super_admin,
                "membersCount": len(acc_members),
                "members": acc_members,
                "targetsCount": targets_count_by_org.get(acc_id, 0),
                "scansCount": scans_count_by_org.get(acc_id, 0),
                "createdAt": u.created_at.isoformat() if u.created_at else None,
            }
        )
    return result


@app.patch(f"{settings.api_prefix}/admin/users/{{user_id}}/status")
async def admin_set_user_status(
    user_id: str,
    body: dict,
    admin: UserModel = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
):
    target_user = await db.get(UserModel, user_id)
    if not target_user:
        raise HTTPException(status_code=404, detail="User not found")
    if target_user.id == admin.id and body.get("status") == "suspended":
        raise HTTPException(status_code=400, detail="You cannot suspend your own Super Admin account")

    acc = await db.get(OrganizationModel, target_user.active_org_id or "")
    if not acc:
        raise HTTPException(status_code=404, detail="Backing account not found")
    next_status = "suspended" if body.get("status") == "suspended" else "active"
    acc.status = next_status
    await _log_audit(
        db,
        admin.email,
        "Super Admin",
        target_user.name,
        "USER_SUSPENDED" if next_status == "suspended" else "USER_REACTIVATED",
        target_user.email,
        severity="critical" if next_status == "suspended" else "info",
    )
    await db.commit()
    return {"id": target_user.id, "status": acc.status}


@app.patch(f"{settings.api_prefix}/admin/users/{{user_id}}/plan")
async def admin_set_user_plan(
    user_id: str,
    body: dict,
    admin: UserModel = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
):
    target_user = await db.get(UserModel, user_id)
    if not target_user:
        raise HTTPException(status_code=404, detail="User not found")
    acc = await db.get(OrganizationModel, target_user.active_org_id or "")
    if not acc:
        raise HTTPException(status_code=404, detail="Backing account not found")
    plan = str(body.get("planTier", "Pro"))
    if plan not in ("Starter", "Pro", "Enterprise"):
        raise HTTPException(status_code=400, detail="Invalid plan tier")
    acc.plan_tier = plan
    bp = await db.get(BillingProfileModel, acc.id)
    if bp:
        bp.plan_tier = plan
    await _log_audit(
        db,
        admin.email,
        "Super Admin",
        target_user.name,
        "USER_PLAN_OVERRIDDEN",
        f"{target_user.email} -> {plan}",
        severity="warning",
    )
    await db.commit()
    return {"id": target_user.id, "planTier": acc.plan_tier}


@app.patch(f"{settings.api_prefix}/admin/users/{{user_id}}/super-admin")
async def admin_toggle_super_admin(
    user_id: str,
    body: dict,
    admin: UserModel = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
):
    target_user = await db.get(UserModel, user_id)
    if not target_user:
        raise HTTPException(status_code=404, detail="User not found")
    if target_user.id == admin.id:
        raise HTTPException(status_code=400, detail="You cannot change your own Super Admin privilege")
    next_flag = bool(body.get("isSuperAdmin", False))
    target_user.is_super_admin = next_flag
    await _log_audit(
        db,
        admin.email,
        "Super Admin",
        "Platform",
        "SUPER_ADMIN_GRANTED" if next_flag else "SUPER_ADMIN_REVOKED",
        target_user.email,
        severity="warning",
    )
    await db.commit()
    return {"id": target_user.id, "isSuperAdmin": target_user.is_super_admin}


# --- Public / User Dynamic Billing Plans, Promo Validation & Stripe Checkout ---
@app.get(f"{settings.api_prefix}/billing/plans")
async def list_public_billing_plans(db: AsyncSession = Depends(get_db)):
    rows = (
        await db.execute(
            select(BillingPlanModel)
            .where(BillingPlanModel.is_active == True)  # noqa: E712
            .order_by(BillingPlanModel.sort_order, BillingPlanModel.monthly_price_usd)
        )
    ).scalars().all()
    return [serialize_public_billing_plan(p) for p in rows]


class ValidateCouponBody(BaseModel):
    code: str
    amountUsd: float | None = None


@app.post(f"{settings.api_prefix}/billing/coupons/validate")
async def validate_billing_coupon(
    body: ValidateCouponBody,
    _user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    code = body.code.strip().upper()
    if not code:
        raise HTTPException(status_code=400, detail="Enter a promo code")
    coupon = (
        await db.execute(
            select(BillingCouponModel).where(BillingCouponModel.code == code)
        )
    ).scalar_one_or_none()
    if not coupon or not coupon.is_active:
        raise HTTPException(status_code=404, detail="Promo code is invalid or inactive")
    now = datetime.now(timezone.utc)
    if coupon.expires_at:
        exp = coupon.expires_at if coupon.expires_at.tzinfo else coupon.expires_at.replace(tzinfo=timezone.utc)
        if exp < now:
            raise HTTPException(status_code=400, detail="Promo code has expired")
    if coupon.max_redemptions and coupon.times_redeemed >= coupon.max_redemptions:
        raise HTTPException(status_code=400, detail="Promo code redemption limit reached")

    discount_usd = 0.0
    if body.amountUsd is not None and body.amountUsd > 0:
        if coupon.discount_type == "amount" and coupon.amount_off_usd:
            discount_usd = min(body.amountUsd, float(coupon.amount_off_usd))
        elif coupon.percent_off:
            discount_usd = round(body.amountUsd * (float(coupon.percent_off) / 100.0), 2)

    return {
        "valid": True,
        "coupon": serialize_public_billing_coupon(coupon),
        "discountUsd": round(discount_usd, 2),
        "finalAmountUsd": round(max(0.0, (body.amountUsd or 0.0) - discount_usd), 2),
    }


class CheckoutBody(BaseModel):
    planId: str
    billingCycle: str = "monthly"
    couponCode: str | None = None
    successUrl: str = "http://localhost:3000/billing?checkout=success"
    cancelUrl: str = "http://localhost:3000/billing?checkout=cancelled"


@app.post(f"{settings.api_prefix}/billing/checkout")
async def create_billing_checkout(
    body: CheckoutBody,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    plan = await db.get(BillingPlanModel, body.planId)
    if not plan or not plan.is_active:
        raise HTTPException(status_code=404, detail="Plan not found or inactive")

    # Ensure plan is synced to Stripe so we have a real Price ID
    if not plan.stripe_monthly_price_id or not plan.stripe_annual_price_id:
        try:
            synced = sync_plan_to_stripe(
                name=plan.name,
                description=plan.description,
                monthly_price_usd=plan.monthly_price_usd,
                annual_price_usd=plan.annual_price_usd,
                is_active=plan.is_active,
                existing_product_id=plan.stripe_product_id,
                existing_monthly_price_id=plan.stripe_monthly_price_id,
                existing_annual_price_id=plan.stripe_annual_price_id,
            )
            plan.stripe_product_id = synced["product_id"]
            plan.stripe_monthly_price_id = synced["monthly_price_id"]
            plan.stripe_annual_price_id = synced["annual_price_id"]
            await db.commit()
        except StripeServiceError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    price_id = (
        plan.stripe_annual_price_id
        if body.billingCycle == "annual"
        else plan.stripe_monthly_price_id
    )
    if not price_id:
        raise HTTPException(status_code=400, detail="Stripe price ID missing for this plan")

    promo_id: str | None = None
    if body.couponCode and body.couponCode.strip():
        coupon = (
            await db.execute(
                select(BillingCouponModel).where(
                    BillingCouponModel.code == body.couponCode.strip().upper(),
                    BillingCouponModel.is_active == True,  # noqa: E712
                )
            )
        ).scalar_one_or_none()
        if coupon and coupon.stripe_promo_code_id:
            promo_id = coupon.stripe_promo_code_id

    safe_success = _sanitize_redirect_url(body.successUrl, "/billing?checkout=success")
    safe_cancel = _sanitize_redirect_url(body.cancelUrl, "/billing?checkout=cancelled")
    sep = "&" if "?" in safe_success else "?"
    success_with_session = (
        safe_success
        if "{CHECKOUT_SESSION_ID}" in safe_success
        else f"{safe_success}{sep}session_id={{CHECKOUT_SESSION_ID}}"
    )
    try:
        session = create_stripe_checkout_session(
            price_id=price_id,
            customer_email=user.email,
            success_url=success_with_session,
            cancel_url=safe_cancel,
            promo_code_id=promo_id,
            metadata={
                "user_id": user.id,
                "org_id": user.active_org_id or "",
                "plan_id": plan.id,
                "plan_name": plan.name,
                "billing_cycle": body.billingCycle,
                "coupon_code": (body.couponCode or "").strip().upper(),
            },
        )
        return session
    except StripeServiceError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post(f"{settings.api_prefix}/billing/checkout/confirm")
async def confirm_billing_checkout(
    body: CompleteSignupBody,
    user: UserModel = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Confirms a Stripe Checkout upgrade for an existing logged-in user (one-time & owner-verified)."""
    session_id = body.sessionId.strip()
    if not session_id:
        raise HTTPException(status_code=400, detail="Missing checkout session ID")

    # Prevent replay: check if this checkout session was already redeemed
    already = (
        await db.execute(
            select(BillingInvoiceModel).where(BillingInvoiceModel.stripe_session_id == session_id)
        )
    ).scalar_one_or_none()
    if already:
        return {
            "confirmed": True,
            "alreadyConfirmed": True,
            "planTier": already.plan_tier,
            "billingCycle": "monthly",
            "amountUsd": already.amount_usd,
        }

    try:
        verified = retrieve_stripe_checkout_session(session_id)
    except StripeServiceError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    if not verified["paid"]:
        raise HTTPException(status_code=402, detail="Checkout payment is not completed yet.")

    meta = verified["metadata"]
    if meta.get("user_id") and meta.get("user_id") != user.id and not user.is_super_admin:
        raise HTTPException(status_code=403, detail="This checkout session does not belong to your account.")

    plan_name = meta.get("plan_name") or "Pro"
    cycle = meta.get("billing_cycle") or "monthly"
    coupon_code = (meta.get("coupon_code") or "").strip().upper()
    org_id = user.active_org_id or meta.get("org_id") or "org_acme"

    acc = await db.get(OrganizationModel, org_id)
    if acc:
        acc.plan_tier = plan_name
    bp = await db.get(BillingProfileModel, org_id)
    if bp:
        bp.plan_tier = plan_name
        bp.billing_cycle = cycle
        bp.status = "active"
    now = datetime.now(timezone.utc)
    db.add(
        BillingInvoiceModel(
            id=uid("inv"),
            org_id=org_id,
            number=f"INV-{now.strftime('%Y%m')}-{secrets.token_hex(2).upper()}",
            period=f"{now.strftime('%b %Y')} ({cycle})",
            issued_at=now,
            plan_tier=plan_name,
            amount_usd=verified["amountTotalUsd"],
            status="paid",
            stripe_session_id=session_id,
        )
    )
    if coupon_code:
        cpn = (
            await db.execute(
                select(BillingCouponModel).where(BillingCouponModel.code == coupon_code)
            )
        ).scalar_one_or_none()
        if cpn:
            cpn.times_redeemed = (cpn.times_redeemed or 0) + 1

    await _log_audit(
        db,
        user.email,
        "Admin",
        user.name,
        "PLAN_UPGRADED_STRIPE",
        f"{user.email} upgraded to {plan_name} (${verified['amountTotalUsd']})",
    )
    await db.commit()
    return {
        "confirmed": True,
        "planTier": plan_name,
        "billingCycle": cycle,
        "amountUsd": verified["amountTotalUsd"],
    }


# --- Super Admin Stripe Billing & Coupon Control Plane ---
@app.get(f"{settings.api_prefix}/admin/billing/overview")
async def admin_billing_overview(
    _admin: UserModel = Depends(require_super_admin), db: AsyncSession = Depends(get_db)
):
    plans = (
        await db.execute(
            select(BillingPlanModel).order_by(BillingPlanModel.sort_order, BillingPlanModel.monthly_price_usd)
        )
    ).scalars().all()
    coupons = (
        await db.execute(select(BillingCouponModel).order_by(desc(BillingCouponModel.created_at)))
    ).scalars().all()
    profiles = (await db.execute(select(BillingProfileModel))).scalars().all()
    invoices = (
        await db.execute(select(BillingInvoiceModel).order_by(desc(BillingInvoiceModel.issued_at)).limit(50))
    ).scalars().all()
    orgs = (await db.execute(select(OrganizationModel))).scalars().all()
    org_by_id = {o.id: o for o in orgs}

    price_by_name = {p.name: p.monthly_price_usd for p in plans}
    real_mrr = sum(
        price_by_name.get(bp.plan_tier, 299.0 if bp.plan_tier == "Enterprise" else 49.0 if bp.plan_tier == "Pro" else 0.0)
        for bp in profiles
        if (org_by_id.get(bp.org_id) and org_by_id[bp.org_id].status != "suspended")
    )

    return {
        "stripe": get_stripe_status(),
        "realMrrUsd": round(real_mrr, 2),
        "activePlansCount": sum(1 for p in plans if p.is_active),
        "totalPlansCount": len(plans),
        "activeCouponsCount": sum(1 for c in coupons if c.is_active),
        "totalCouponsCount": len(coupons),
        "totalRedemptions": sum(c.times_redeemed for c in coupons),
        "plans": [serialize_billing_plan(p) for p in plans],
        "coupons": [serialize_billing_coupon(c) for c in coupons],
        "subscriptions": [serialize_billing(b) for b in profiles],
        "invoices": [serialize_invoice(i) for i in invoices],
    }


class BillingPlanPayload(BaseModel):
    name: str
    description: str = ""
    monthlyPriceUsd: float = 0.0
    annualPriceUsd: float = 0.0
    maxDomains: int = 5
    maxMembers: int = 5
    maxScansPerMonth: int = 50
    aiAuditEnabled: bool = False
    features: list[str] = []
    isActive: bool = True
    isPopular: bool = False
    sortOrder: int = 0
    syncToStripe: bool = True


@app.post(f"{settings.api_prefix}/admin/billing/plans")
async def admin_create_billing_plan(
    body: BillingPlanPayload,
    admin: UserModel = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
):
    clean_name = body.name.strip()
    if not clean_name:
        raise HTTPException(status_code=400, detail="Plan name is required")
    slug = "".join(c if c.isalnum() else "-" for c in clean_name.lower()).strip("-") or uid("plan")
    existing = (
        await db.execute(select(BillingPlanModel).where(BillingPlanModel.slug == slug))
    ).scalar_one_or_none()
    if existing:
        slug = f"{slug}-{secrets.token_hex(2)}"

    stripe_ids: dict[str, str | None] = {
        "product_id": None,
        "monthly_price_id": None,
        "annual_price_id": None,
    }
    if body.syncToStripe:
        try:
            stripe_ids = sync_plan_to_stripe(
                name=clean_name,
                description=body.description,
                monthly_price_usd=body.monthlyPriceUsd,
                annual_price_usd=body.annualPriceUsd,
                is_active=body.isActive,
            )
        except StripeServiceError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    plan = BillingPlanModel(
        id=uid("plan"),
        name=clean_name,
        slug=slug,
        description=body.description.strip(),
        monthly_price_usd=float(body.monthlyPriceUsd),
        annual_price_usd=float(body.annualPriceUsd),
        max_domains=int(body.maxDomains),
        max_members=int(body.maxMembers),
        max_scans_per_month=int(body.maxScansPerMonth),
        ai_audit_enabled=bool(body.aiAuditEnabled),
        features_json=[f.strip() for f in body.features if f.strip()],
        stripe_product_id=stripe_ids["product_id"],
        stripe_monthly_price_id=stripe_ids["monthly_price_id"],
        stripe_annual_price_id=stripe_ids["annual_price_id"],
        is_active=bool(body.isActive),
        is_popular=bool(body.isPopular),
        sort_order=int(body.sortOrder),
    )
    db.add(plan)
    await _log_audit(
        db,
        admin.email,
        "Super Admin",
        "Billing",
        "BILLING_PLAN_CREATED",
        f"{plan.name} (${plan.monthly_price_usd}/mo) · Stripe: {plan.stripe_product_id or 'local'}",
    )
    await db.commit()
    return serialize_billing_plan(plan)


@app.patch(f"{settings.api_prefix}/admin/billing/plans/{{plan_id}}")
async def admin_update_billing_plan(
    plan_id: str,
    body: BillingPlanPayload,
    admin: UserModel = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
):
    plan = await db.get(BillingPlanModel, plan_id)
    if not plan:
        raise HTTPException(status_code=404, detail="Plan not found")

    old_monthly = plan.monthly_price_usd
    old_annual = plan.annual_price_usd

    if body.syncToStripe:
        try:
            synced = sync_plan_to_stripe(
                name=body.name.strip() or plan.name,
                description=body.description.strip(),
                monthly_price_usd=float(body.monthlyPriceUsd),
                annual_price_usd=float(body.annualPriceUsd),
                is_active=bool(body.isActive),
                existing_product_id=plan.stripe_product_id,
                existing_monthly_price_id=plan.stripe_monthly_price_id,
                existing_annual_price_id=plan.stripe_annual_price_id,
                old_monthly_price_usd=old_monthly,
                old_annual_price_usd=old_annual,
            )
            plan.stripe_product_id = synced["product_id"]
            plan.stripe_monthly_price_id = synced["monthly_price_id"]
            plan.stripe_annual_price_id = synced["annual_price_id"]
        except StripeServiceError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    plan.name = body.name.strip() or plan.name
    plan.description = body.description.strip()
    plan.monthly_price_usd = float(body.monthlyPriceUsd)
    plan.annual_price_usd = float(body.annualPriceUsd)
    plan.max_domains = int(body.maxDomains)
    plan.max_members = int(body.maxMembers)
    plan.max_scans_per_month = int(body.maxScansPerMonth)
    plan.ai_audit_enabled = bool(body.aiAuditEnabled)
    plan.features_json = [f.strip() for f in body.features if f.strip()]
    plan.is_active = bool(body.isActive)
    plan.is_popular = bool(body.isPopular)
    plan.sort_order = int(body.sortOrder)
    plan.updated_at = datetime.now(timezone.utc)

    await _log_audit(
        db,
        admin.email,
        "Super Admin",
        "Billing",
        "BILLING_PLAN_UPDATED",
        f"{plan.name} (${plan.monthly_price_usd}/mo)",
        "warning",
    )
    await db.commit()
    return serialize_billing_plan(plan)


@app.delete(f"{settings.api_prefix}/admin/billing/plans/{{plan_id}}")
async def admin_delete_billing_plan(
    plan_id: str,
    admin: UserModel = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
):
    plan = await db.get(BillingPlanModel, plan_id)
    if not plan:
        raise HTTPException(status_code=404, detail="Plan not found")
    if plan.stripe_product_id:
        try:
            archive_stripe_product(plan.stripe_product_id)
        except StripeServiceError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
    name = plan.name
    await db.delete(plan)
    await _log_audit(
        db,
        admin.email,
        "Super Admin",
        "Billing",
        "BILLING_PLAN_DELETED",
        f"Archived in Stripe & deleted plan: {name}",
        "critical",
    )
    await db.commit()
    return {"deleted": True}


class BillingCouponPayload(BaseModel):
    code: str
    name: str = ""
    discountType: str = "percent"  # percent | amount
    percentOff: float | None = 20.0
    amountOffUsd: float | None = None
    duration: str = "once"  # once | repeating | forever
    durationInMonths: int | None = 3
    maxRedemptions: int | None = None
    expiresAt: str | None = None
    syncToStripe: bool = True


@app.post(f"{settings.api_prefix}/admin/billing/coupons")
async def admin_create_billing_coupon(
    body: BillingCouponPayload,
    admin: UserModel = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
):
    clean_code = "".join(c for c in body.code.strip().upper() if c.isalnum() or c in ("-", "_"))
    if not clean_code:
        raise HTTPException(status_code=400, detail="Valid promo code is required (e.g. LAUNCH30)")
    existing = (
        await db.execute(select(BillingCouponModel).where(BillingCouponModel.code == clean_code))
    ).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=409, detail=f"Promo code {clean_code} already exists")

    parsed_exp: datetime | None = None
    if body.expiresAt:
        try:
            parsed_exp = datetime.fromisoformat(body.expiresAt.replace("Z", "+00:00"))
            if not parsed_exp.tzinfo:
                parsed_exp = parsed_exp.replace(tzinfo=timezone.utc)
        except Exception:
            parsed_exp = None

    stripe_ids: dict[str, str | None] = {"coupon_id": None, "promo_code_id": None}
    if body.syncToStripe:
        try:
            stripe_ids = create_stripe_coupon_and_promo(
                code=clean_code,
                name=body.name.strip() or clean_code,
                discount_type=body.discountType,
                percent_off=body.percentOff,
                amount_off_usd=body.amountOffUsd,
                duration=body.duration,
                duration_in_months=body.durationInMonths,
                max_redemptions=body.maxRedemptions,
                expires_at=parsed_exp,
            )
        except StripeServiceError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    coupon = BillingCouponModel(
        id=uid("cpn"),
        code=clean_code,
        name=body.name.strip() or clean_code,
        discount_type="amount" if body.discountType == "amount" else "percent",
        percent_off=float(body.percentOff) if body.discountType != "amount" and body.percentOff else None,
        amount_off_usd=float(body.amountOffUsd) if body.discountType == "amount" and body.amountOffUsd else None,
        duration=body.duration if body.duration in ("once", "repeating", "forever") else "once",
        duration_in_months=int(body.durationInMonths) if body.duration == "repeating" and body.durationInMonths else None,
        max_redemptions=int(body.maxRedemptions) if body.maxRedemptions and body.maxRedemptions > 0 else None,
        expires_at=parsed_exp,
        stripe_coupon_id=stripe_ids["coupon_id"],
        stripe_promo_code_id=stripe_ids["promo_code_id"],
        is_active=True,
    )
    db.add(coupon)
    await _log_audit(
        db,
        admin.email,
        "Super Admin",
        "Billing",
        "COUPON_CREATED",
        f"{coupon.code} · Stripe: {coupon.stripe_promo_code_id or coupon.stripe_coupon_id or 'local'}",
    )
    await db.commit()
    return serialize_billing_coupon(coupon)


@app.patch(f"{settings.api_prefix}/admin/billing/coupons/{{coupon_id}}")
async def admin_toggle_billing_coupon(
    coupon_id: str,
    body: dict,
    admin: UserModel = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
):
    coupon = await db.get(BillingCouponModel, coupon_id)
    if not coupon:
        raise HTTPException(status_code=404, detail="Coupon not found")
    next_active = bool(body.get("isActive", not coupon.is_active))
    if coupon.stripe_promo_code_id:
        try:
            set_stripe_promo_active(coupon.stripe_promo_code_id, next_active)
        except StripeServiceError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
    coupon.is_active = next_active
    await _log_audit(
        db,
        admin.email,
        "Super Admin",
        "Billing",
        "COUPON_ENABLED" if next_active else "COUPON_DISABLED",
        coupon.code,
        "warning",
    )
    await db.commit()
    return serialize_billing_coupon(coupon)


@app.delete(f"{settings.api_prefix}/admin/billing/coupons/{{coupon_id}}")
async def admin_delete_billing_coupon(
    coupon_id: str,
    admin: UserModel = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
):
    coupon = await db.get(BillingCouponModel, coupon_id)
    if not coupon:
        raise HTTPException(status_code=404, detail="Coupon not found")
    if coupon.stripe_coupon_id or coupon.stripe_promo_code_id:
        try:
            delete_stripe_coupon(coupon.stripe_coupon_id, coupon.stripe_promo_code_id)
        except StripeServiceError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
    code = coupon.code
    await db.delete(coupon)
    await _log_audit(
        db,
        admin.email,
        "Super Admin",
        "Billing",
        "COUPON_DELETED",
        f"Deleted in Stripe & local DB: {code}",
        "critical",
    )
    await db.commit()
    return {"deleted": True}


@app.post(f"{settings.api_prefix}/admin/billing/sync")
async def admin_sync_stripe_catalog(
    admin: UserModel = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
):
    """2-way sync: pushes any unsynced local plans to Stripe, then pulls Stripe Products & Coupons."""
    pushed_plans = 0
    pulled_plans = 0
    pulled_coupons = 0

    local_plans = (await db.execute(select(BillingPlanModel))).scalars().all()
    for p in local_plans:
        if not p.stripe_product_id:
            try:
                synced = sync_plan_to_stripe(
                    name=p.name,
                    description=p.description,
                    monthly_price_usd=p.monthly_price_usd,
                    annual_price_usd=p.annual_price_usd,
                    is_active=p.is_active,
                )
                p.stripe_product_id = synced["product_id"]
                p.stripe_monthly_price_id = synced["monthly_price_id"]
                p.stripe_annual_price_id = synced["annual_price_id"]
                pushed_plans += 1
            except StripeServiceError as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc

    try:
        pulled = pull_from_stripe()
    except StripeServiceError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    by_stripe_prod = {p.stripe_product_id: p for p in local_plans if p.stripe_product_id}
    for sp in pulled["plans"]:
        if sp["stripe_product_id"] in by_stripe_prod:
            existing = by_stripe_prod[sp["stripe_product_id"]]
            existing.is_active = sp["is_active"]
            if sp["stripe_monthly_price_id"]:
                existing.stripe_monthly_price_id = sp["stripe_monthly_price_id"]
                existing.monthly_price_usd = sp["monthly_price_usd"]
            if sp["stripe_annual_price_id"]:
                existing.stripe_annual_price_id = sp["stripe_annual_price_id"]
                existing.annual_price_usd = sp["annual_price_usd"]
        else:
            slug = "".join(c if c.isalnum() else "-" for c in sp["name"].lower()).strip("-") or uid("plan")
            slug_exists = (
                await db.execute(select(BillingPlanModel).where(BillingPlanModel.slug == slug))
            ).scalar_one_or_none()
            if slug_exists:
                slug = f"{slug}-{secrets.token_hex(2)}"
            db.add(
                BillingPlanModel(
                    id=uid("plan"),
                    name=sp["name"],
                    slug=slug,
                    description=sp["description"],
                    monthly_price_usd=sp["monthly_price_usd"],
                    annual_price_usd=sp["annual_price_usd"],
                    stripe_product_id=sp["stripe_product_id"],
                    stripe_monthly_price_id=sp["stripe_monthly_price_id"],
                    stripe_annual_price_id=sp["stripe_annual_price_id"],
                    is_active=sp["is_active"],
                    features_json=["Synced from Stripe"],
                )
            )
            pulled_plans += 1

    local_coupons = (await db.execute(select(BillingCouponModel))).scalars().all()
    by_stripe_coupon = {c.stripe_coupon_id: c for c in local_coupons if c.stripe_coupon_id}
    by_code = {c.code: c for c in local_coupons}
    for sc in pulled["coupons"]:
        if sc["stripe_coupon_id"] in by_stripe_coupon:
            existing_c = by_stripe_coupon[sc["stripe_coupon_id"]]
            existing_c.times_redeemed = sc["times_redeemed"]
            existing_c.is_active = sc["is_active"]
        elif sc["code"] not in by_code:
            db.add(
                BillingCouponModel(
                    id=uid("cpn"),
                    code=sc["code"],
                    name=sc["name"],
                    discount_type=sc["discount_type"],
                    percent_off=sc["percent_off"],
                    amount_off_usd=sc["amount_off_usd"],
                    duration=sc["duration"],
                    duration_in_months=sc["duration_in_months"],
                    max_redemptions=sc["max_redemptions"],
                    times_redeemed=sc["times_redeemed"],
                    stripe_coupon_id=sc["stripe_coupon_id"],
                    stripe_promo_code_id=sc["stripe_promo_code_id"],
                    is_active=sc["is_active"],
                )
            )
            pulled_coupons += 1

    await _log_audit(
        db,
        admin.email,
        "Super Admin",
        "Billing",
        "STRIPE_CATALOG_SYNCED",
        f"Pushed {pushed_plans} plans, pulled {pulled_plans} plans & {pulled_coupons} coupons",
    )
    await db.commit()
    return {
        "pushedPlans": pushed_plans,
        "pulledPlans": pulled_plans,
        "pulledCoupons": pulled_coupons,
    }


# --- Super Admin AI Provider Integrations (Gemini, OpenAI, Claude) ---
@app.get(f"{settings.api_prefix}/admin/ai-providers")
async def admin_list_ai_providers(
    _admin: UserModel = Depends(require_super_admin), db: AsyncSession = Depends(get_db)
):
    rows = (await db.execute(select(AiProviderConfigModel))).scalars().all()
    order = {"gemini": 0, "openai": 1, "claude": 2}
    rows_sorted = sorted(rows, key=lambda r: order.get(r.provider, 99))
    return [
        serialize_ai_provider(
            r, env_fallback_key=settings.gemini_api_key if r.provider == "gemini" else ""
        )
        for r in rows_sorted
    ]


class UpdateAiProviderBody(BaseModel):
    apiKey: str | None = None
    defaultModel: str | None = None
    isEnabled: bool | None = None
    setActive: bool = False


@app.patch(f"{settings.api_prefix}/admin/ai-providers/{{provider}}")
async def admin_update_ai_provider(
    provider: str,
    body: UpdateAiProviderBody,
    admin: UserModel = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
):
    row = await db.get(AiProviderConfigModel, provider.lower().strip())
    if not row:
        raise HTTPException(status_code=404, detail="AI provider not found")

    if body.apiKey is not None and body.apiKey.strip():
        row.api_key = body.apiKey.strip()
    if body.defaultModel and body.defaultModel.strip():
        row.default_model = body.defaultModel.strip()
    if body.isEnabled is not None:
        row.is_enabled = bool(body.isEnabled)

    if body.setActive:
        all_rows = (await db.execute(select(AiProviderConfigModel))).scalars().all()
        for r in all_rows:
            r.is_active = r.provider == row.provider

    row.updated_at = datetime.now(timezone.utc)
    await _log_audit(
        db,
        admin.email,
        "Super Admin",
        "AI Integrations",
        "AI_PROVIDER_UPDATED",
        f"{row.display_name} ({row.default_model})",
    )
    await db.commit()
    return serialize_ai_provider(
        row, env_fallback_key=settings.gemini_api_key if row.provider == "gemini" else ""
    )


@app.post(f"{settings.api_prefix}/admin/ai-providers/{{provider}}/test")
async def admin_test_ai_provider(
    provider: str,
    body: dict | None = None,
    admin: UserModel = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
):
    row = await db.get(AiProviderConfigModel, provider.lower().strip())
    if not row:
        raise HTTPException(status_code=404, detail="AI provider not found")

    override_key = ((body or {}).get("apiKey") or "").strip()
    override_model = ((body or {}).get("defaultModel") or "").strip()
    env_key = settings.gemini_api_key if row.provider == "gemini" else ""
    eff_key = override_key or (row.api_key or "").strip() or (env_key or "").strip()
    eff_model = override_model or row.default_model

    ok, msg = await test_ai_provider_connection(
        provider=row.provider, api_key=eff_key, model_name=eff_model
    )
    row.last_tested_at = datetime.now(timezone.utc)
    row.last_test_status = "ok" if ok else "error"
    row.last_test_message = msg
    await _log_audit(
        db,
        admin.email,
        "Super Admin",
        "AI Integrations",
        "AI_PROVIDER_TESTED",
        f"{row.display_name} -> {'OK' if ok else 'ERROR'}",
        "info" if ok else "warning",
    )
    await db.commit()
    return {
        "ok": ok,
        "message": msg,
        "provider": serialize_ai_provider(row, env_fallback_key=env_key),
    }


@app.post(f"{settings.api_prefix}/admin/ai-providers/{{provider}}/activate")
async def admin_activate_ai_provider(
    provider: str,
    admin: UserModel = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
):
    row = await db.get(AiProviderConfigModel, provider.lower().strip())
    if not row:
        raise HTTPException(status_code=404, detail="AI provider not found")
    env_key = settings.gemini_api_key if row.provider == "gemini" else ""
    if not ((row.api_key or "").strip() or (env_key or "").strip()):
        raise HTTPException(
            status_code=400,
            detail=f"Connect an API key for {row.display_name} before setting it as active.",
        )

    all_rows = (await db.execute(select(AiProviderConfigModel))).scalars().all()
    for r in all_rows:
        r.is_active = r.provider == row.provider
    row.is_enabled = True
    row.updated_at = datetime.now(timezone.utc)
    await _log_audit(
        db,
        admin.email,
        "Super Admin",
        "AI Integrations",
        "AI_PROVIDER_ACTIVATED",
        f"{row.display_name} ({row.default_model}) set as active engine",
    )
    await db.commit()
    return serialize_ai_provider(row, env_fallback_key=env_key)


@app.delete(f"{settings.api_prefix}/admin/ai-providers/{{provider}}/key")
async def admin_disconnect_ai_provider(
    provider: str,
    admin: UserModel = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
):
    row = await db.get(AiProviderConfigModel, provider.lower().strip())
    if not row:
        raise HTTPException(status_code=404, detail="AI provider not found")
    row.api_key = ""
    row.is_active = False
    row.last_test_status = None
    row.last_test_message = ""
    row.updated_at = datetime.now(timezone.utc)
    await _log_audit(
        db,
        admin.email,
        "Super Admin",
        "AI Integrations",
        "AI_PROVIDER_DISCONNECTED",
        row.display_name,
        "warning",
    )
    await db.commit()
    env_key = settings.gemini_api_key if row.provider == "gemini" else ""
    return serialize_ai_provider(row, env_fallback_key=env_key)
