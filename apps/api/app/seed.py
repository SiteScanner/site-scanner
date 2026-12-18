from datetime import datetime, timezone
from sqlalchemy import select
from .database import AsyncSessionLocal
from .models import (
    AuditLogModel,
    BillingInvoiceModel,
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
    """Ensure all canonical scanner modules exist in global_modules without overwriting operator toggles."""
    existing_ids = {
        m.module_id for m in (await db.execute(select(GlobalModuleModel))).scalars().all()
    }
    for mod in ALL_MODULES:
        if mod["module_id"] not in existing_ids:
            db.add(
                GlobalModuleModel(
                    module_id=mod["module_id"],
                    name=mod["name"],
                    category=mod["category"],
                    enabled=True,
                    version=mod["version"],
                    avg_duration_ms=mod["avg_duration_ms"],
                    false_positive_rate="0.0%",
                )
            )


async def seed_initial_data() -> None:
    """Idempotently bootstraps default Super Admin, initial Organization, RBAC matrix, modules, and blocklist."""
    async with AsyncSessionLocal() as db:
        existing_org = (await db.execute(select(OrganizationModel).limit(1))).scalar_one_or_none()
        if existing_org:
            await sync_global_modules(db)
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
            is_super_admin=True,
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
                    role="owner",
                    status="active",
                    department="AppSec",
                    joined_at=now,
                    last_active_at=now,
                ),
                TeamMemberModel(
                    id="mem_mgr",
                    org_id=org.id,
                    name="Bilal Ahmed",
                    email="bilal@acme.io",
                    role="manager",
                    status="active",
                    department="Engineering Management",
                    joined_at=now,
                    last_active_at=now,
                ),
                TeamMemberModel(
                    id="mem_qa",
                    org_id=org.id,
                    name="Hamza Raza",
                    email="hamza.qa@acme.io",
                    role="qa",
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
                    role="developer",
                    status="active",
                    department="Backend & Payments",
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
