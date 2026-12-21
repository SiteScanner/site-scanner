from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column
from .database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class UserModel(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    active_org_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    is_super_admin: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class OrganizationModel(Base):
    __tablename__ = "organizations"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    slug: Mapped[str] = mapped_column(String(160), index=True)
    plan_tier: Mapped[str] = mapped_column(String(32), default="Pro")
    status: Mapped[str] = mapped_column(String(32), default="active")
    settings_json: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class TeamMemberModel(Base):
    __tablename__ = "org_members"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    org_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("organizations.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    email: Mapped[str] = mapped_column(String(255), index=True)
    role: Mapped[str] = mapped_column(String(32), default="developer")
    status: Mapped[str] = mapped_column(String(32), default="active")
    department: Mapped[str | None] = mapped_column(String(120), nullable=True)
    invite_token: Mapped[str | None] = mapped_column(String(120), nullable=True)
    invited_by: Mapped[str | None] = mapped_column(String(160), nullable=True)
    joined_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_active_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class BillingProfileModel(Base):
    __tablename__ = "billing_profiles"

    org_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("organizations.id", ondelete="CASCADE"), primary_key=True
    )
    plan_tier: Mapped[str] = mapped_column(String(32), default="Pro")
    billing_cycle: Mapped[str] = mapped_column(String(32), default="monthly")
    status: Mapped[str] = mapped_column(String(32), default="active")
    next_billing_date: Mapped[str] = mapped_column(String(32), default="2026-12-30")
    card_brand: Mapped[str] = mapped_column(String(32), default="Visa")
    card_last4: Mapped[str] = mapped_column(String(8), default="4242")
    card_expiry: Mapped[str] = mapped_column(String(16), default="08/2028")
    billing_email: Mapped[str] = mapped_column(String(255), default="finance@acme.io")
    company_legal_name: Mapped[str] = mapped_column(String(200), default="Acme Security Inc.")
    tax_id: Mapped[str] = mapped_column(String(120), default="")
    monthly_scans_used: Mapped[int] = mapped_column(Integer, default=0)


class BillingInvoiceModel(Base):
    __tablename__ = "billing_invoices"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    org_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("organizations.id", ondelete="CASCADE"), index=True
    )
    number: Mapped[str] = mapped_column(String(64), nullable=False)
    period: Mapped[str] = mapped_column(String(120), nullable=False)
    issued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    plan_tier: Mapped[str] = mapped_column(String(32), default="Pro")
    amount_usd: Mapped[float] = mapped_column(Float, default=0.0)
    status: Mapped[str] = mapped_column(String(32), default="paid")
    stripe_session_id: Mapped[str | None] = mapped_column(String(160), unique=True, index=True, nullable=True)


class TargetModel(Base):
    __tablename__ = "targets"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    org_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("organizations.id", ondelete="CASCADE"), index=True
    )
    root_url: Mapped[str] = mapped_column(String(512), nullable=False)
    domain: Mapped[str] = mapped_column(String(255), index=True)
    label: Mapped[str] = mapped_column(String(200), default="")
    scope_rules_json: Mapped[dict] = mapped_column(JSON, default=dict)
    verification_token: Mapped[str] = mapped_column(String(128), nullable=False)
    verification_method: Mapped[str | None] = mapped_column(String(32), nullable=True)
    is_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_scan_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    last_risk_grade: Mapped[str | None] = mapped_column(String(4), nullable=True)
    last_risk_score: Mapped[int | None] = mapped_column(Integer, nullable=True)
    open_findings_count: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ScanModel(Base):
    __tablename__ = "scans"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    org_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("organizations.id", ondelete="CASCADE"), index=True
    )
    target_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("targets.id", ondelete="CASCADE"), index=True
    )
    target_domain: Mapped[str] = mapped_column(String(255), nullable=False)
    target_url: Mapped[str] = mapped_column(String(512), nullable=False)
    profile: Mapped[str] = mapped_column(String(32), default="safe")
    status: Mapped[str] = mapped_column(String(32), default="queued")
    current_stage: Mapped[str] = mapped_column(String(32), default="scope")
    completed_stages_json: Mapped[list] = mapped_column(JSON, default=list)
    progress_pct: Mapped[int] = mapped_column(Integer, default=0)
    summary_stats_json: Mapped[dict] = mapped_column(JSON, default=dict)
    module_runs_json: Mapped[list] = mapped_column(JSON, default=list)
    risk_score: Mapped[int] = mapped_column(Integer, default=100)
    risk_grade: Mapped[str] = mapped_column(String(4), default="A")
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    duration_sec: Mapped[int] = mapped_column(Integer, default=0)


class ScanEventModel(Base):
    __tablename__ = "scan_events"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    scan_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("scans.id", ondelete="CASCADE"), index=True
    )
    timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    stage: Mapped[str] = mapped_column(String(32), default="scope")
    level: Mapped[str] = mapped_column(String(16), default="INFO")
    message: Mapped[str] = mapped_column(Text, nullable=False)


class DiscoveredAssetModel(Base):
    __tablename__ = "discovered_assets"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    scan_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("scans.id", ondelete="CASCADE"), index=True
    )
    asset_type: Mapped[str] = mapped_column(String(32), default="endpoint")
    url: Mapped[str] = mapped_column(String(1024), nullable=False)
    method: Mapped[str | None] = mapped_column(String(16), nullable=True)
    status_code: Mapped[int | None] = mapped_column(Integer, nullable=True)
    params_json: Mapped[list] = mapped_column(JSON, default=list)
    tech_tags_json: Mapped[list] = mapped_column(JSON, default=list)
    source: Mapped[str] = mapped_column(String(64), default="httpx")


class FindingModel(Base):
    __tablename__ = "findings"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    scan_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("scans.id", ondelete="CASCADE"), index=True
    )
    org_id: Mapped[str] = mapped_column(String(64), index=True)
    target_domain: Mapped[str] = mapped_column(String(255), nullable=False)
    module_id: Mapped[str] = mapped_column(String(64), nullable=False)
    category: Mapped[str] = mapped_column(String(64), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    severity: Mapped[str] = mapped_column(String(16), nullable=False)
    confidence: Mapped[str] = mapped_column(String(16), default="confirmed")
    cvss_score: Mapped[float] = mapped_column(Float, default=5.0)
    cvss_vector: Mapped[str] = mapped_column(String(128), default="")
    cwe_id: Mapped[str] = mapped_column(String(32), default="CWE-200")
    owasp_category: Mapped[str] = mapped_column(String(128), default="")
    affected_url: Mapped[str] = mapped_column(String(1024), nullable=False)
    affected_param: Mapped[str | None] = mapped_column(String(128), nullable=True)
    proof_signal: Mapped[str] = mapped_column(Text, default="")
    description: Mapped[str] = mapped_column(Text, default="")
    impact: Mapped[str] = mapped_column(Text, default="")
    evidence_json: Mapped[dict] = mapped_column(JSON, default=dict)
    remediation_md: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(32), default="open")
    assignee_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    notes: Mapped[str] = mapped_column(Text, default="")
    detected_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ReportShareModel(Base):
    __tablename__ = "report_shares"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    scan_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("scans.id", ondelete="CASCADE"), index=True
    )
    share_token: Mapped[str] = mapped_column(String(128), unique=True, index=True)
    hide_raw_evidence: Mapped[bool] = mapped_column(Boolean, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class BlockedPatternModel(Base):
    __tablename__ = "blocked_patterns"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    pattern: Mapped[str] = mapped_column(String(255), nullable=False)
    type: Mapped[str] = mapped_column(String(16), default="domain")
    reason: Mapped[str] = mapped_column(Text, default="")
    added_by: Mapped[str] = mapped_column(String(255), default="founder@sentinelscan.io")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class GlobalModuleModel(Base):
    __tablename__ = "global_modules"

    module_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    category: Mapped[str] = mapped_column(String(32), default="misconfig")
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    version: Mapped[str] = mapped_column(String(64), default="1.0.0")
    avg_duration_ms: Mapped[int] = mapped_column(Integer, default=1200)
    false_positive_rate: Mapped[str] = mapped_column(String(16), default="0.0%")


class RbacPolicyModel(Base):
    __tablename__ = "rbac_policies"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    capability: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    roles_json: Mapped[dict] = mapped_column(JSON, default=dict)


class AuditLogModel(Base):
    __tablename__ = "audit_logs"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    actor_email: Mapped[str] = mapped_column(String(255), nullable=False)
    actor_role: Mapped[str] = mapped_column(String(64), default="Owner")
    org_name: Mapped[str] = mapped_column(String(160), default="Platform")
    action: Mapped[str] = mapped_column(String(64), nullable=False)
    target: Mapped[str] = mapped_column(String(512), default="")
    ip_address: Mapped[str] = mapped_column(String(64), default="127.0.0.1")
    severity: Mapped[str] = mapped_column(String(16), default="info")


class CoverageEntryModel(Base):
    """Honest test coverage tracking: tested | passed | failed | not_accessible | not_discovered | requires_access."""
    __tablename__ = "coverage_entries"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    scan_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("scans.id", ondelete="CASCADE"), index=True
    )
    engine_id: Mapped[str] = mapped_column(String(64), nullable=False)
    category: Mapped[str] = mapped_column(String(64), nullable=False)
    target_ref: Mapped[str] = mapped_column(String(512), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    reason: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class TestCaseResultModel(Base):
    """Individual generated and executed QA test case (functional, API, DB, business logic, workflow, performance)."""
    __tablename__ = "test_case_results"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    scan_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("scans.id", ondelete="CASCADE"), index=True
    )
    engine_id: Mapped[str] = mapped_column(String(64), nullable=False)
    category: Mapped[str] = mapped_column(String(64), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    endpoint: Mapped[str] = mapped_column(String(1024), default="")
    http_method: Mapped[str] = mapped_column(String(16), default="GET")
    status: Mapped[str] = mapped_column(String(24), default="passed")  # passed | failed | skipped | flaky
    expected: Mapped[str] = mapped_column(Text, default="")
    actual: Mapped[str] = mapped_column(Text, default="")
    duration_ms: Mapped[int] = mapped_column(Integer, default=0)
    assertions_json: Mapped[list] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class PerformanceMetricModel(Base):
    """Per-endpoint latency percentiles (P50/P90/P95/P99), throughput, and bottleneck flags."""
    __tablename__ = "performance_metrics"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    scan_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("scans.id", ondelete="CASCADE"), index=True
    )
    endpoint: Mapped[str] = mapped_column(String(1024), nullable=False)
    http_method: Mapped[str] = mapped_column(String(16), default="GET")
    requests_count: Mapped[int] = mapped_column(Integer, default=0)
    failed_count: Mapped[int] = mapped_column(Integer, default=0)
    error_rate_pct: Mapped[float] = mapped_column(Float, default=0.0)
    avg_ms: Mapped[float] = mapped_column(Float, default=0.0)
    p50_ms: Mapped[float] = mapped_column(Float, default=0.0)
    p90_ms: Mapped[float] = mapped_column(Float, default=0.0)
    p95_ms: Mapped[float] = mapped_column(Float, default=0.0)
    p99_ms: Mapped[float] = mapped_column(Float, default=0.0)
    throughput_rps: Mapped[float] = mapped_column(Float, default=0.0)
    is_bottleneck: Mapped[bool] = mapped_column(Boolean, default=False)
    recommendation: Mapped[str] = mapped_column(Text, default="")


class BillingPlanModel(Base):
    """Stripe-synced subscription plan managed directly from Admin Panel."""
    __tablename__ = "billing_plans"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    slug: Mapped[str] = mapped_column(String(120), unique=True, index=True)
    description: Mapped[str] = mapped_column(Text, default="")
    monthly_price_usd: Mapped[float] = mapped_column(Float, default=0.0)
    annual_price_usd: Mapped[float] = mapped_column(Float, default=0.0)
    max_domains: Mapped[int] = mapped_column(Integer, default=2)
    max_members: Mapped[int] = mapped_column(Integer, default=3)
    max_scans_per_month: Mapped[int] = mapped_column(Integer, default=15)
    ai_audit_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    features_json: Mapped[list] = mapped_column(JSON, default=list)
    stripe_product_id: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True)
    stripe_monthly_price_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    stripe_annual_price_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    is_popular: Mapped[bool] = mapped_column(Boolean, default=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class BillingCouponModel(Base):
    """Stripe-synced coupon & customer promotion code managed from Admin Panel."""
    __tablename__ = "billing_coupons"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    code: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    discount_type: Mapped[str] = mapped_column(String(16), default="percent")  # percent | amount
    percent_off: Mapped[float | None] = mapped_column(Float, nullable=True)
    amount_off_usd: Mapped[float | None] = mapped_column(Float, nullable=True)
    duration: Mapped[str] = mapped_column(String(16), default="once")  # once | repeating | forever
    duration_in_months: Mapped[int | None] = mapped_column(Integer, nullable=True)
    max_redemptions: Mapped[int | None] = mapped_column(Integer, nullable=True)
    times_redeemed: Mapped[int] = mapped_column(Integer, default=0)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    stripe_coupon_id: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True)
    stripe_promo_code_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AiProviderConfigModel(Base):
    """Multi-provider AI integration configuration (Gemini, OpenAI, Claude)."""
    __tablename__ = "ai_provider_configs"

    provider: Mapped[str] = mapped_column(String(32), primary_key=True)  # gemini | openai | claude
    display_name: Mapped[str] = mapped_column(String(120), nullable=False)
    api_key: Mapped[str] = mapped_column(Text, default="")
    default_model: Mapped[str] = mapped_column(String(120), nullable=False)
    available_models_json: Mapped[list] = mapped_column(JSON, default=list)
    is_active: Mapped[bool] = mapped_column(Boolean, default=False)
    is_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    last_tested_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_test_status: Mapped[str | None] = mapped_column(String(32), nullable=True)  # ok | error
    last_test_message: Mapped[str] = mapped_column(Text, default="")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class PendingSignupModel(Base):
    """Holds a paid-plan signup until Stripe Checkout completes and is verified."""
    __tablename__ = "pending_signups"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    email: Mapped[str] = mapped_column(String(255), index=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    plan_id: Mapped[str] = mapped_column(String(64), nullable=False)
    plan_name: Mapped[str] = mapped_column(String(120), nullable=False)
    billing_cycle: Mapped[str] = mapped_column(String(16), default="monthly")
    coupon_code: Mapped[str | None] = mapped_column(String(64), nullable=True)
    stripe_session_id: Mapped[str | None] = mapped_column(String(160), unique=True, index=True, nullable=True)
    completed: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
