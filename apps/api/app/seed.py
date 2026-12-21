from datetime import datetime, timezone
from sqlalchemy import select
from .config import settings
from .database import AsyncSessionLocal
from .models import (
    AiProviderConfigModel,
    AuditLogModel,
    BillingInvoiceModel,
    BillingPlanModel,
    BillingProfileModel,
    BlockedPatternModel,
    GlobalModuleModel,
    OrganizationModel,
    RbacPolicyModel,
    TeamMemberModel,
    UserModel,
)
from .security import hash_password
from engine.modules import ALL_MODULES


DEFAULT_RBAC_POLICIES: list[dict] = [
    {"id": "perm_org_settings", "capability": "Manage organization & billing settings", "description": "Edit legal name, subscriptions, invoices, and scanner defaults.", "roles_json": {"owner": True, "manager": False, "qa": False, "developer": False, "viewer": False}},
    {"id": "perm_team_manage", "capability": "Invite team members & change roles", "description": "Send invitations and assign Manager, QA, Developer, or Viewer roles.", "roles_json": {"owner": True, "manager": True, "qa": False, "developer": False, "viewer": False}},
    {"id": "perm_domains_verify", "capability": "Add & verify authorized domains", "description": "Register root domains and complete DNS TXT / HTTP verification.", "roles_json": {"owner": True, "manager": True, "qa": False, "developer": False, "viewer": False}},
    {"id": "perm_scans_launch", "capability": "Launch deterministic security scans", "description": "Queue Safe, Standard, or Deep scans on verified targets.", "roles_json": {"owner": True, "manager": True, "qa": True, "developer": False, "viewer": False}},
    {"id": "perm_findings_assign", "capability": "Assign vulnerabilities to Developers & QA", "description": "Route confirmed findings to specific owners for remediation.", "roles_json": {"owner": True, "manager": True, "qa": True, "developer": False, "viewer": False}},
    {"id": "perm_findings_triage", "capability": "Update remediation status & notes", "description": "Mark findings In Review, Resolved, Accepted, or Dismissed.", "roles_json": {"owner": True, "manager": True, "qa": True, "developer": True, "viewer": False}},
    {"id": "perm_reports_export", "capability": "Export PDF, Markdown, SARIF & share links", "description": "Download reports and generate read-only client share snapshots.", "roles_json": {"owner": True, "manager": True, "qa": True, "developer": True, "viewer": True}},
]


async def sync_global_modules(db) -> None:
    """Sync canonical deterministic + AI scanner modules into global_modules while preserving operator enabled toggles."""
    existing_rows = (await db.execute(select(GlobalModuleModel))).scalars().all()
    existing_by_id = {m.module_id: m for m in existing_rows}
    canonical_ids = {mod["module_id"] for mod in ALL_MODULES}

    # Remove obsolete legacy modules not in canonical catalog
    for mid, row in existing_by_id.items():
        if mid not in canonical_ids:
            await db.delete(row)

    for mod in ALL_MODULES:
        mid = mod["module_id"]
        if mid in existing_by_id:
            row = existing_by_id[mid]
            row.name = mod["name"]
            row.category = mod["category"]
            row.version = mod["version"]
            row.avg_duration_ms = mod["avg_duration_ms"]
        else:
            db.add(
                GlobalModuleModel(
                    module_id=mid,
                    name=mod["name"],
                    category=mod["category"],
                    enabled=True,
                    version=mod["version"],
                    avg_duration_ms=mod["avg_duration_ms"],
                    false_positive_rate="0.0%" if mod["category"] != "ai" else "<1.0%",
                )
            )


DEFAULT_PLANS: list[dict] = [
    {
        "id": "plan_starter",
        "name": "Starter",
        "slug": "starter",
        "description": "Solo engineers & small staging audits.",
        "monthly_price_usd": 0.0,
        "annual_price_usd": 0.0,
        "max_domains": 2,
        "max_members": 3,
        "max_scans_per_month": 15,
        "ai_audit_enabled": False,
        "features_json": [
            "Up to 2 verified domains",
            "Up to 3 account members",
            "Core deterministic QA & security checks",
            "PDF & Markdown exports",
        ],
        "is_active": True,
        "is_popular": False,
        "sort_order": 0,
    },
    {
        "id": "plan_pro",
        "name": "Pro",
        "slug": "pro",
        "description": "Growing engineering teams shipping continuously.",
        "monthly_price_usd": 49.0,
        "annual_price_usd": 39.0,
        "max_domains": 15,
        "max_members": 15,
        "max_scans_per_month": 100,
        "ai_audit_enabled": True,
        "features_json": [
            "Up to 15 verified domains + wildcards",
            "Up to 15 account members",
            "Full 24+ Deep QA, Playwright & Security suite",
            "Google Gemini Whole-Site AI Audit & Vision",
            "Expiring share links & SARIF exports",
        ],
        "is_active": True,
        "is_popular": True,
        "sort_order": 1,
    },
    {
        "id": "plan_enterprise",
        "name": "Enterprise",
        "slug": "enterprise",
        "description": "High-volume security audits, dedicated workers & SLA.",
        "monthly_price_usd": 299.0,
        "annual_price_usd": 249.0,
        "max_domains": 100,
        "max_members": 100,
        "max_scans_per_month": 1000,
        "ai_audit_enabled": True,
        "features_json": [
            "Up to 100 verified domains",
            "Up to 100 account members",
            "All 29 deterministic + Gemini AI engines",
            "Priority scan queue & custom rate limits",
            "Dedicated compliance reporting & audit logs",
        ],
        "is_active": True,
        "is_popular": False,
        "sort_order": 2,
    },
]


async def sync_default_plans(db) -> None:
    """Seed canonical Starter/Pro/Enterprise plans if billing_plans table is empty."""
    existing = (await db.execute(select(BillingPlanModel).limit(1))).scalar_one_or_none()
    if existing:
        return
    for p in DEFAULT_PLANS:
        db.add(BillingPlanModel(**p))


DEFAULT_AI_PROVIDERS: list[dict] = [
    {
        "provider": "gemini",
        "display_name": "Google Gemini",
        "api_key": "",
        "default_model": "gemini-2.5-flash",
        "available_models_json": [
            "gemini-2.5-flash",
            "gemini-2.5-pro",
            "gemini-2.0-flash",
            "gemini-3.5-flash-lite",
        ],
        "is_active": True,
        "is_enabled": True,
    },
    {
        "provider": "openai",
        "display_name": "OpenAI",
        "api_key": "",
        "default_model": "gpt-4o-mini",
        "available_models_json": [
            "gpt-4o",
            "gpt-4o-mini",
            "gpt-4.1",
            "gpt-4.1-mini",
            "o3-mini",
        ],
        "is_active": False,
        "is_enabled": True,
    },
    {
        "provider": "claude",
        "display_name": "Anthropic Claude",
        "api_key": "",
        "default_model": "claude-sonnet-4-5-20250929",
        "available_models_json": [
            "claude-sonnet-4-5-20250929",
            "claude-3-7-sonnet-20250219",
            "claude-3-5-sonnet-20241022",
            "claude-3-5-haiku-20241022",
        ],
        "is_active": False,
        "is_enabled": True,
    },
]


async def sync_default_ai_providers(db) -> None:
    """Ensure Gemini, OpenAI, and Claude provider configs exist without overwriting admin keys."""
    existing_ids = {
        p.provider for p in (await db.execute(select(AiProviderConfigModel))).scalars().all()
    }
    for cfg in DEFAULT_AI_PROVIDERS:
        if cfg["provider"] not in existing_ids:
            db.add(AiProviderConfigModel(**cfg))


async def sync_default_super_admin(db) -> None:
    """Ensure a dedicated Super Admin account exists with separate credentials from normal users."""
    admin_email = settings.admin_email.lower().strip()
    existing_admin = (
        await db.execute(select(UserModel).where(UserModel.email == admin_email))
    ).scalar_one_or_none()
    if not existing_admin:
        db.add(
            UserModel(
                id="usr_super_admin",
                name="Platform Super Admin",
                email=admin_email,
                password_hash=hash_password(settings.admin_password),
                active_org_id="org_acme",
                is_super_admin=True,
                created_at=datetime.now(timezone.utc),
            )
        )
    else:
        existing_admin.is_super_admin = True

    # Ensure normal demo user is NOT a super admin
    demo_user = (
        await db.execute(select(UserModel).where(UserModel.email == "operator@acme.io"))
    ).scalar_one_or_none()
    if demo_user and demo_user.email != admin_email:
        demo_user.is_super_admin = False


async def seed_initial_data() -> None:
    """Idempotently bootstraps default Super Admin, initial Organization, RBAC matrix, modules, plans, AI providers, and blocklist."""
    async with AsyncSessionLocal() as db:
        existing_org = (await db.execute(select(OrganizationModel).limit(1))).scalar_one_or_none()
        if existing_org:
            await sync_global_modules(db)
            await sync_default_plans(db)
            await sync_default_ai_providers(db)
            await sync_default_super_admin(db)
            await db.commit()
            return

        now = datetime.now(timezone.utc)
        org = OrganizationModel(
            id="org_acme",
            name="Acme Security",
            slug="acme-security",
            plan_tier="Pro",
            status="active",
            settings_json={
                "workspaceName": "Acme Security",
                "defaultRateLimit": 15,
                "customUserAgent": "SentinelScan-Authorized-Audit/1.0 (+https://sentinelscan.io/bot)",
                "oobServerDomain": "oob.sentinelscan.net",
                "autoRedactPii": True,
                "emailAlerts": True,
            },
            created_at=now,
        )
        db.add(org)
        await db.flush()

        user = UserModel(
            id="usr_owner",
            name="Security Ops",
            email="operator@acme.io",
            password_hash=hash_password("sentinelscan123"),
            active_org_id=org.id,
            is_super_admin=False,
            created_at=now,
        )
        db.add(user)

        db.add_all(
            [
                TeamMemberModel(
                    id="mem_owner",
                    org_id=org.id,
                    name="Security Ops",
                    email="operator@acme.io",
                    role="admin",
                    status="active",
                    department="Account Owner",
                    joined_at=now,
                    last_active_at=now,
                ),
                TeamMemberModel(
                    id="mem_mgr",
                    org_id=org.id,
                    name="Bilal Ahmed",
                    email="bilal@acme.io",
                    role="member",
                    status="active",
                    department="Engineering",
                    joined_at=now,
                    last_active_at=now,
                ),
                TeamMemberModel(
                    id="mem_qa",
                    org_id=org.id,
                    name="Hamza Raza",
                    email="hamza.qa@acme.io",
                    role="member",
                    status="active",
                    department="QA & Release",
                    joined_at=now,
                    last_active_at=now,
                ),
                TeamMemberModel(
                    id="mem_dev1",
                    org_id=org.id,
                    name="Zainab Tariq",
                    email="zainab@acme.io",
                    role="member",
                    status="active",
                    department="Backend",
                    joined_at=now,
                    last_active_at=now,
                ),
            ]
        )

        db.add(
            BillingProfileModel(
                org_id=org.id,
                plan_tier="Pro",
                billing_cycle="monthly",
                status="active",
                next_billing_date="2026-12-30",
                card_brand="Visa",
                card_last4="4242",
                card_expiry="08/2028",
                billing_email="finance@acme.io",
                company_legal_name="Acme Security Inc.",
                tax_id="US-EIN 84-2910482",
                monthly_scans_used=0,
            )
        )
        db.add(
            BillingInvoiceModel(
                id="inv_acme_01",
                org_id=org.id,
                number="INV-2026-1104",
                period="Nov 1 – Nov 30, 2026",
                issued_at=now,
                plan_tier="Pro",
                amount_usd=49.0,
                status="paid",
            )
        )

        db.add_all(
            [
                BlockedPatternModel(id="blk_1", pattern="*.gov", type="tld", reason="Government domains restricted globally", added_by="system@sentinelscan.io"),
                BlockedPatternModel(id="blk_2", pattern="*.mil", type="tld", reason="Defense infrastructure restricted globally", added_by="system@sentinelscan.io"),
                BlockedPatternModel(id="blk_3", pattern="169.254.169.254/32", type="cidr", reason="Cloud instance metadata anti-SSRF guardrail", added_by="system@sentinelscan.io"),
                BlockedPatternModel(id="blk_4", pattern="10.0.0.0/8", type="cidr", reason="RFC1918 private network range", added_by="system@sentinelscan.io"),
            ]
        )

        await sync_global_modules(db)
        await sync_default_plans(db)
        await sync_default_ai_providers(db)
        await sync_default_super_admin(db)

        db.add_all([RbacPolicyModel(**pol) for pol in DEFAULT_RBAC_POLICIES])

        db.add(
            AuditLogModel(
                id="aud_init",
                actor_email="system@sentinelscan.io",
                actor_role="System",
                org_name="Platform",
                action="PLATFORM_INITIALIZED",
                target="SentinelScan Control Plane booted with anti-SSRF & RBAC defaults",
                ip_address="127.0.0.1",
                severity="info",
            )
        )
        await db.commit()
