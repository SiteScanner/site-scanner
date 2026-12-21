"use client";

import { useEffect, useState } from "react";
import {
  Check,
  CheckCircle2,
  CreditCard,
  DollarSign,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Tag,
  TicketPercent,
  Trash2,
  XCircle,
} from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import {
  AdminDrawer,
  AdminEmptyState,
  AdminHeroBanner,
  AdminKpiCard,
} from "@/components/admin/admin-ui";
import { CopyButton } from "@/components/ui/copy-button";
import { apiClient } from "@/lib/api-client";
import type {
  AdminBillingOverview,
  BillingCoupon,
  BillingPlan,
} from "@/lib/types";
import { cn, formatRelativeTime } from "@/lib/utils";

interface PlanFormState {
  id: string | null;
  name: string;
  description: string;
  monthlyPriceUsd: string;
  annualPriceUsd: string;
  maxDomains: string;
  maxMembers: string;
  maxScansPerMonth: string;
  aiAuditEnabled: boolean;
  featuresText: string;
  isActive: boolean;
  isPopular: boolean;
  sortOrder: string;
  syncToStripe: boolean;
}

const EMPTY_PLAN_FORM: PlanFormState = {
  id: null,
  name: "",
  description: "",
  monthlyPriceUsd: "49",
  annualPriceUsd: "39",
  maxDomains: "10",
  maxMembers: "10",
  maxScansPerMonth: "100",
  aiAuditEnabled: true,
  featuresText:
    "Verified domain scanning\nFull deterministic QA & Security suite\nPDF, Markdown & SARIF exports",
  isActive: true,
  isPopular: false,
  sortOrder: "3",
  syncToStripe: true,
};

interface CouponFormState {
  code: string;
  name: string;
  discountType: "percent" | "amount";
  percentOff: string;
  amountOffUsd: string;
  duration: "once" | "repeating" | "forever";
  durationInMonths: string;
  maxRedemptions: string;
  expiresAt: string;
  syncToStripe: boolean;
}

const EMPTY_COUPON_FORM: CouponFormState = {
  code: "",
  name: "",
  discountType: "percent",
  percentOff: "25",
  amountOffUsd: "20",
  duration: "once",
  durationInMonths: "3",
  maxRedemptions: "100",
  expiresAt: "",
  syncToStripe: true,
};

export default function AdminBillingPage() {
  const [data, setData] = useState<AdminBillingOverview | null>(null);
  const [activeTab, setActiveTab] = useState<
    "plans" | "coupons" | "subscriptions"
  >("plans");
  const [error, setError] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  // Plan Drawer
  const [planDrawerOpen, setPlanDrawerOpen] = useState(false);
  const [planForm, setPlanForm] = useState<PlanFormState>(EMPTY_PLAN_FORM);
  const [savingPlan, setSavingPlan] = useState(false);

  // Coupon Drawer
  const [couponDrawerOpen, setCouponDrawerOpen] = useState(false);
  const [couponForm, setCouponForm] =
    useState<CouponFormState>(EMPTY_COUPON_FORM);
  const [savingCoupon, setSavingCoupon] = useState(false);

  const flashToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((c) => (c === msg ? null : c));
    }, 3200);
  };

  const load = async () => {
    try {
      const ov = await apiClient.getAdminBillingOverview();
      setData(ov);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not load billing data"
      );
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openCreatePlan = () => {
    setError("");
    setPlanForm({
      ...EMPTY_PLAN_FORM,
      sortOrder: String((data?.plans.length ?? 0) + 1),
    });
    setPlanDrawerOpen(true);
  };

  const openEditPlan = (plan: BillingPlan) => {
    setError("");
    setPlanForm({
      id: plan.id,
      name: plan.name,
      description: plan.description,
      monthlyPriceUsd: String(plan.monthlyPriceUsd),
      annualPriceUsd: String(plan.annualPriceUsd),
      maxDomains: String(plan.maxDomains),
      maxMembers: String(plan.maxMembers),
      maxScansPerMonth: String(plan.maxScansPerMonth),
      aiAuditEnabled: plan.aiAuditEnabled,
      featuresText: (plan.features || []).join("\n"),
      isActive: plan.isActive,
      isPopular: plan.isPopular,
      sortOrder: String(plan.sortOrder),
      syncToStripe: true,
    });
    setPlanDrawerOpen(true);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSavingPlan(true);
    try {
      const payload = {
        name: planForm.name.trim(),
        description: planForm.description.trim(),
        monthlyPriceUsd: parseFloat(planForm.monthlyPriceUsd) || 0,
        annualPriceUsd: parseFloat(planForm.annualPriceUsd) || 0,
        maxDomains: parseInt(planForm.maxDomains, 10) || 1,
        maxMembers: parseInt(planForm.maxMembers, 10) || 1,
        maxScansPerMonth: parseInt(planForm.maxScansPerMonth, 10) || 10,
        aiAuditEnabled: planForm.aiAuditEnabled,
        features: planForm.featuresText
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean),
        isActive: planForm.isActive,
        isPopular: planForm.isPopular,
        sortOrder: parseInt(planForm.sortOrder, 10) || 0,
        syncToStripe: planForm.syncToStripe,
      };
      if (planForm.id) {
        await apiClient.updateAdminBillingPlan(planForm.id, payload);
        flashToast(`Updated "${payload.name}" and synced with Stripe`);
      } else {
        await apiClient.createAdminBillingPlan(payload);
        flashToast(`Created "${payload.name}" in DB & Stripe`);
      }
      setPlanDrawerOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save plan");
    } finally {
      setSavingPlan(false);
    }
  };

  const handleDeletePlan = async (plan: BillingPlan) => {
    setError("");
    try {
      await apiClient.deleteAdminBillingPlan(plan.id);
      flashToast(`Archived "${plan.name}" in Stripe and removed locally`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete plan");
    }
  };

  const openCreateCoupon = () => {
    setError("");
    setCouponForm(EMPTY_COUPON_FORM);
    setCouponDrawerOpen(true);
  };

  const handleGenerateCode = () => {
    const prefixes = ["SENTINEL", "LAUNCH", "SECOPS", "PRO", "VIP"];
    const p = prefixes[Math.floor(Math.random() * prefixes.length)];
    const num = Math.floor(10 + Math.random() * 89);
    setCouponForm((prev) => ({ ...prev, code: `${p}${num}` }));
  };

  const handleSaveCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSavingCoupon(true);
    try {
      const created = await apiClient.createAdminBillingCoupon({
        code: couponForm.code.trim().toUpperCase(),
        name: couponForm.name.trim() || couponForm.code.trim().toUpperCase(),
        discountType: couponForm.discountType,
        percentOff:
          couponForm.discountType === "percent"
            ? parseFloat(couponForm.percentOff) || 10
            : null,
        amountOffUsd:
          couponForm.discountType === "amount"
            ? parseFloat(couponForm.amountOffUsd) || 10
            : null,
        duration: couponForm.duration,
        durationInMonths:
          couponForm.duration === "repeating"
            ? parseInt(couponForm.durationInMonths, 10) || 3
            : null,
        maxRedemptions: couponForm.maxRedemptions
          ? parseInt(couponForm.maxRedemptions, 10)
          : null,
        expiresAt: couponForm.expiresAt
          ? new Date(couponForm.expiresAt).toISOString()
          : null,
        syncToStripe: couponForm.syncToStripe,
      });
      flashToast(`Created promo code ${created.code} in Stripe & DB`);
      setCouponDrawerOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create coupon");
    } finally {
      setSavingCoupon(false);
    }
  };

  const handleToggleCoupon = async (coupon: BillingCoupon) => {
    setError("");
    try {
      await apiClient.toggleAdminBillingCoupon(coupon.id, !coupon.isActive);
      flashToast(
        `${!coupon.isActive ? "Activated" : "Deactivated"} ${coupon.code} in Stripe`
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not toggle coupon");
    }
  };

  const handleDeleteCoupon = async (coupon: BillingCoupon) => {
    setError("");
    try {
      await apiClient.deleteAdminBillingCoupon(coupon.id);
      flashToast(`Deleted coupon ${coupon.code} from Stripe & DB`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete coupon");
    }
  };

  const handleStripeSync = async () => {
    setError("");
    setSyncing(true);
    try {
      const res = await apiClient.syncStripeCatalog();
      flashToast(
        `Stripe Sync complete: pushed ${res.pushedPlans} plans, pulled ${res.pulledPlans} plans & ${res.pulledCoupons} coupons.`
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Stripe sync failed");
    } finally {
      setSyncing(false);
    }
  };

  const stripeInfo = data?.stripe;

  return (
    <AdminShell
      title="Billing, Plans & Stripe Control"
      subtitle="Create, edit, and archive subscription plans, pricing tiers, and promotional coupons directly — synced 2-way with your Stripe account."
      breadcrumb="Billing & Plans"
      actions={
        <>
          <button
            type="button"
            disabled={syncing}
            onClick={handleStripeSync}
            className="xz-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
          >
            <RefreshCw
              className={cn("h-3.5 w-3.5", syncing && "animate-spin")}
            />
            {syncing ? "Syncing Stripe..." : "Sync with Stripe"}
          </button>
          <button
            type="button"
            onClick={openCreateCoupon}
            className="xz-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
          >
            <TicketPercent className="h-3.5 w-3.5" />
            New coupon
          </button>
          <button
            type="button"
            onClick={openCreatePlan}
            className="xz-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            New plan
          </button>
        </>
      }
    >
      {/* 1. Obsidian Stripe Connection Hero */}
      <AdminHeroBanner
        badge={
          stripeInfo?.connected ? (
            <>
              <span className="h-2 w-2 rounded-full bg-[#10b981]" />
              Stripe Connected · {stripeInfo.mode.toUpperCase()} MODE ·{" "}
              {stripeInfo.accountId ?? "Active"}
            </>
          ) : (
            <>
              <span className="h-2 w-2 rounded-full bg-[#f59e0b]" />
              {stripeInfo?.error
                ? `Stripe Error: ${stripeInfo.error}`
                : "Checking Stripe connection..."}
            </>
          )
        }
        title={
          stripeInfo?.connected
            ? `${stripeInfo.businessName ?? "Stripe Billing"} — Zero-dashboard catalog control`
            : "Stripe Billing Control Plane"
        }
        description="Every plan, monthly/annual price, and promo code created or edited here automatically creates, updates, or archives the corresponding Stripe Product, Price, Coupon, and Promotion Code."
        metrics={[
          {
            label: "Live MRR",
            value: `$${(data?.realMrrUsd ?? 0).toLocaleString()}`,
            tone: "emerald",
          },
          {
            label: "Active plans",
            value: `${data?.activePlansCount ?? 0}/${data?.totalPlansCount ?? 0}`,
            tone: "vermilion",
          },
          {
            label: "Active coupons",
            value: data?.activeCouponsCount ?? 0,
            tone: "default",
          },
          {
            label: "Currency",
            value: stripeInfo?.currency ?? "USD",
            tone: "default",
          },
        ]}
        actions={
          <button
            type="button"
            onClick={openCreatePlan}
            className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-[13.5px] font-bold text-[#15191e] shadow-lg transition hover:bg-[#f3f3f7]"
          >
            <Plus className="h-4 w-4 text-[#d95d39]" />
            Create plan in Stripe
          </button>
        }
      />

      {/* 2. KPI Strip */}
      <section className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <AdminKpiCard
          icon={DollarSign}
          iconBg="#15191e"
          label="Live MRR"
          value={`$${(data?.realMrrUsd ?? 0).toLocaleString()}`}
          hint="Calculated from active subscriptions"
        />
        <AdminKpiCard
          icon={Layers}
          iconBg="#d95d39"
          label="Active plans"
          value={data?.activePlansCount ?? 0}
          suffix={`/ ${data?.totalPlansCount ?? 0}`}
          hint="Synced with Stripe Products & Prices"
        />
        <AdminKpiCard
          icon={TicketPercent}
          iconBg="#0e6b45"
          label="Active promo codes"
          value={data?.activeCouponsCount ?? 0}
          suffix={`/ ${data?.totalCouponsCount ?? 0}`}
          hint="Redeemable at Stripe Checkout"
        />
        <AdminKpiCard
          icon={Tag}
          iconBg="#2c323b"
          label="Coupon redemptions"
          value={data?.totalRedemptions ?? 0}
          hint="Tracked across Stripe & local DB"
        />
      </section>

      {error && (
        <div
          role="alert"
          className="xz-notice-danger mb-4 flex items-center gap-2 px-4 py-3 text-xs font-medium"
        >
          <XCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {toast && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-[#bbf7d0] bg-[#ebf9f2] px-4 py-2.5 text-xs font-medium text-[#0e6b45]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* 3. Section Tabs */}
      <div className="mb-5 flex items-center gap-6 border-b border-[#e4e6ec]">
        {[
          {
            id: "plans" as const,
            label: "Plans & Pricing",
            count: data?.plans.length ?? 0,
          },
          {
            id: "coupons" as const,
            label: "Coupons & Promo Codes",
            count: data?.coupons.length ?? 0,
          },
          {
            id: "subscriptions" as const,
            label: "Subscriptions & Invoices",
            count: data?.subscriptions.length ?? 0,
          },
        ].map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "relative inline-flex items-center gap-2 pb-3 text-[13.5px] font-medium transition-colors",
                active
                  ? "font-semibold text-[#15191e] after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-[#d95d39]"
                  : "text-[#60646c] hover:text-[#15191e]"
              )}
            >
              <span>{tab.label}</span>
              <span
                className={cn(
                  "rounded px-1.5 py-0.5 font-mono text-[10.5px]",
                  active
                    ? "bg-[#fcf4f1] font-semibold text-[#d95d39]"
                    : "bg-[#f3f3f7] text-[#60646c]"
                )}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: PLANS & PRICING */}
      {activeTab === "plans" && (
        <section>
          {!data || data.plans.length === 0 ? (
            <div className="xz-panel">
              <AdminEmptyState
                icon={Layers}
                title="No billing plans yet"
                description="Create your first subscription plan or sync existing products from Stripe."
                action={
                  <button
                    type="button"
                    onClick={openCreatePlan}
                    className="xz-btn px-4 py-2 text-xs"
                  >
                    Create first plan
                  </button>
                }
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
              {data.plans.map((plan) => (
                <div
                  key={plan.id}
                  className={cn(
                    "xz-panel flex flex-col justify-between p-6 transition-all hover:border-[#d1d5df] hover:shadow-[var(--shadow-md)]",
                    plan.isPopular && "ring-1 ring-[#d95d39]/40",
                    !plan.isActive && "opacity-70"
                  )}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-[18px] font-extrabold tracking-[-0.025em] text-[#15191e]">
                            {plan.name}
                          </h3>
                          {plan.isPopular && (
                            <span className="rounded-full bg-[#fcf4f1] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[#d95d39] ring-1 ring-[#f2d6cc]">
                              Popular
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-[#60646c]">
                          {plan.description || "Subscription plan"}
                        </p>
                      </div>
                      <span
                        className={cn(
                          "shrink-0 rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold",
                          plan.isActive
                            ? "border-[#bbf7d0] bg-[#ebf9f2] text-[#0e6b45]"
                            : "border-[#e4e6ec] bg-[#f3f3f7] text-[#60646c]"
                        )}
                      >
                        {plan.isActive ? "Active" : "Archived"}
                      </span>
                    </div>

                    {/* Pricing */}
                    <div className="mt-5 flex items-baseline gap-2 border-y border-[var(--divider)] py-4">
                      <span className="text-[32px] font-extrabold leading-none tracking-[-0.04em] text-[#15191e] tabular-nums">
                        ${plan.monthlyPriceUsd}
                      </span>
                      <span className="text-xs font-medium text-[#60646c]">
                        / month
                      </span>
                      <span className="ml-auto rounded-md bg-[#f3f3f7] px-2 py-1 font-mono text-[11px] font-semibold text-[#2a2f36]">
                        ${plan.annualPriceUsd}/mo billed yearly
                      </span>
                    </div>

                    {/* Quotas */}
                    <div className="mt-4 grid grid-cols-3 gap-2 text-center text-[11px]">
                      <div className="rounded-xl border border-[#e4e6ec] bg-[#f9f9fb] p-2">
                        <div className="font-mono text-sm font-extrabold text-[#15191e]">
                          {plan.maxDomains}
                        </div>
                        <div className="text-[#60646c]">Domains</div>
                      </div>
                      <div className="rounded-xl border border-[#e4e6ec] bg-[#f9f9fb] p-2">
                        <div className="font-mono text-sm font-extrabold text-[#15191e]">
                          {plan.maxMembers}
                        </div>
                        <div className="text-[#60646c]">Members</div>
                      </div>
                      <div className="rounded-xl border border-[#e4e6ec] bg-[#f9f9fb] p-2">
                        <div className="font-mono text-sm font-extrabold text-[#15191e]">
                          {plan.maxScansPerMonth}
                        </div>
                        <div className="text-[#60646c]">Scans/mo</div>
                      </div>
                    </div>

                    {plan.aiAuditEnabled && (
                      <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#fcf4f1] px-2.5 py-1 text-[11px] font-semibold text-[#d95d39] ring-1 ring-[#f2d6cc]">
                        <Sparkles className="h-3 w-3" />
                        Gemini AI Audit &amp; Vision included
                      </div>
                    )}

                    {/* Features */}
                    <ul className="mt-4 space-y-1.5 text-xs text-[#2a2f36]">
                      {(plan.features || []).slice(0, 5).map((feat, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0e6b45]" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>

                    {/* Stripe IDs */}
                    <div className="mt-4 rounded-xl border border-[#e4e6ec] bg-[#f9f9fb] p-3 font-mono text-[10.5px] text-[#60646c]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate">
                          Stripe:{" "}
                          <strong className="text-[#15191e]">
                            {plan.stripeProductId ?? "Not synced yet"}
                          </strong>
                        </span>
                        {plan.stripeProductId && (
                          <CopyButton text={plan.stripeProductId} label="Copy" />
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Card Actions */}
                  <div className="mt-5 flex items-center justify-between gap-2 border-t border-[var(--divider)] pt-4">
                    <button
                      type="button"
                      onClick={() => openEditPlan(plan)}
                      className="xz-btn-secondary inline-flex flex-1 items-center justify-center gap-1.5 py-2 text-xs"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit plan
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeletePlan(plan)}
                      title="Archive in Stripe & delete"
                      className="inline-flex items-center justify-center rounded-full border border-[#e4e6ec] p-2 text-[#60646c] transition hover:border-[#fecaca] hover:bg-[#fef2f2] hover:text-[#b91c1c]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 2: COUPONS & PROMO CODES */}
      {activeTab === "coupons" && (
        <section className="xz-panel overflow-hidden">
          {!data || data.coupons.length === 0 ? (
            <AdminEmptyState
              icon={TicketPercent}
              title="No promotional coupons yet"
              description="Create a discount coupon & customer promo code (e.g. LAUNCH30) synced directly to Stripe."
              action={
                <button
                  type="button"
                  onClick={openCreateCoupon}
                  className="xz-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create coupon
                </button>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#e4e6ec] bg-[#f9f9fb]">
                    <th className="xz-th px-5 py-3.5">Promo code</th>
                    <th className="xz-th px-4 py-3.5">Discount</th>
                    <th className="xz-th px-4 py-3.5">Duration</th>
                    <th className="xz-th px-4 py-3.5 text-right">Redemptions</th>
                    <th className="xz-th px-4 py-3.5">Stripe ID</th>
                    <th className="xz-th px-5 py-3.5 text-right">Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--divider)]">
                  {data.coupons.map((c) => (
                    <tr
                      key={c.id}
                      className={cn(
                        "transition-colors hover:bg-[#f9f9fb]",
                        !c.isActive && "opacity-60"
                      )}
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="rounded-md border border-[#f2d6cc] bg-[#fcf4f1] px-2.5 py-0.5 font-mono text-xs font-bold text-[#d95d39]">
                            {c.code}
                          </span>
                          <CopyButton text={c.code} label="" />
                        </div>
                        <div className="mt-1 text-[11px] text-[#60646c]">
                          {c.name}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 font-mono font-bold text-[#15191e]">
                        {c.discountType === "amount"
                          ? `$${c.amountOffUsd} OFF`
                          : `${c.percentOff}% OFF`}
                      </td>

                      <td className="px-4 py-3.5 capitalize text-[#475569]">
                        {c.duration === "repeating"
                          ? `${c.durationInMonths ?? 3} months`
                          : c.duration}
                      </td>

                      <td className="px-4 py-3.5 text-right font-mono text-[#15191e] tabular-nums">
                        {c.timesRedeemed}
                        {c.maxRedemptions ? ` / ${c.maxRedemptions}` : " / ∞"}
                      </td>

                      <td className="px-4 py-3.5 font-mono text-[11px] text-[#60646c]">
                        {c.stripePromoCodeId || c.stripeCouponId || "Local"}
                      </td>

                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={c.isActive}
                            aria-label={`Toggle ${c.code}`}
                            onClick={() => handleToggleCoupon(c)}
                            className={cn(
                              "relative inline-flex h-5 w-9 cursor-pointer items-center rounded-full p-0.5 transition-colors",
                              c.isActive ? "bg-[#d95d39]" : "bg-[#d1d5df]"
                            )}
                          >
                            <span
                              className={cn(
                                "h-4 w-4 rounded-full bg-white shadow-xs transition-transform",
                                c.isActive ? "translate-x-4" : "translate-x-0"
                              )}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCoupon(c)}
                            title="Delete coupon in Stripe"
                            className="rounded-lg p-1.5 text-[#8b8d98] transition hover:bg-[#fef2f2] hover:text-[#b91c1c]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* TAB 3: SUBSCRIPTIONS & INVOICES */}
      {activeTab === "subscriptions" && (
        <div className="space-y-6">
          <section className="xz-panel overflow-hidden">
            <div className="border-b border-[var(--divider)] px-6 py-4">
              <h2 className="text-[15.5px] font-extrabold text-[#15191e]">
                Active account subscriptions
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#e4e6ec] bg-[#f9f9fb]">
                    <th className="xz-th px-5 py-3">Account / Billing email</th>
                    <th className="xz-th px-4 py-3">Plan</th>
                    <th className="xz-th px-4 py-3">Cycle</th>
                    <th className="xz-th px-4 py-3">Status</th>
                    <th className="xz-th px-4 py-3 text-right">Scans used</th>
                    <th className="xz-th px-5 py-3 text-right">Next billing</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--divider)]">
                  {(data?.subscriptions ?? []).map((sub) => (
                    <tr key={sub.orgId} className="hover:bg-[#f9f9fb]">
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-[#15191e]">
                          {sub.companyLegalName}
                        </div>
                        <div className="font-mono text-[11px] text-[#60646c]">
                          {sub.billingEmail}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-semibold text-[#d95d39]">
                        {sub.planTier}
                      </td>
                      <td className="px-4 py-3.5 capitalize text-[#475569]">
                        {sub.billingCycle}
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="rounded-full border border-[#bbf7d0] bg-[#ebf9f2] px-2.5 py-0.5 text-[10.5px] font-semibold capitalize text-[#0e6b45]">
                          {sub.status}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-semibold text-[#15191e]">
                        {sub.monthlyScansUsed}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono text-[#60646c]">
                        {sub.nextBillingDate}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="xz-panel overflow-hidden">
            <div className="border-b border-[var(--divider)] px-6 py-4">
              <h2 className="text-[15.5px] font-extrabold text-[#15191e]">
                Recent invoices
              </h2>
            </div>
            {(data?.invoices ?? []).length === 0 ? (
              <AdminEmptyState
                icon={CreditCard}
                title="No invoices recorded yet"
                description="Completed subscription charges will appear here."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#e4e6ec] bg-[#f9f9fb]">
                      <th className="xz-th px-5 py-3">Invoice #</th>
                      <th className="xz-th px-4 py-3">Plan</th>
                      <th className="xz-th px-4 py-3">Period</th>
                      <th className="xz-th px-4 py-3 text-right">Amount</th>
                      <th className="xz-th px-5 py-3 text-right">Issued</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--divider)]">
                    {(data?.invoices ?? []).map((inv) => (
                      <tr key={inv.id} className="hover:bg-[#f9f9fb]">
                        <td className="px-5 py-3 font-mono font-semibold text-[#15191e]">
                          {inv.number}
                        </td>
                        <td className="px-4 py-3 text-[#475569]">
                          {inv.planTier}
                        </td>
                        <td className="px-4 py-3 text-[#60646c]">
                          {inv.period}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-[#15191e]">
                          ${inv.amountUsd.toFixed(2)}
                        </td>
                        <td className="px-5 py-3 text-right font-mono text-[11px] text-[#60646c]">
                          {formatRelativeTime(inv.issuedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* CREATE / EDIT PLAN DRAWER */}
      <AdminDrawer
        open={planDrawerOpen}
        onClose={() => setPlanDrawerOpen(false)}
        title={planForm.id ? `Edit ${planForm.name}` : "Create Stripe Plan"}
        subtitle="Automatically creates or updates Product + Monthly & Annual Prices in Stripe"
        footer={
          <>
            <button
              type="button"
              onClick={() => setPlanDrawerOpen(false)}
              className="xz-btn-secondary px-4 py-2 text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="admin-plan-form"
              disabled={savingPlan}
              className="xz-btn px-5 py-2 text-xs"
            >
              {savingPlan
                ? "Syncing with Stripe..."
                : planForm.id
                  ? "Save & Sync Stripe"
                  : "Create & Sync Stripe"}
            </button>
          </>
        }
      >
        <form
          id="admin-plan-form"
          onSubmit={handleSavePlan}
          className="space-y-4 text-xs"
        >
          <div>
            <label className="mb-1 block font-semibold text-[#15191e]">
              Plan name
            </label>
            <input
              required
              placeholder="e.g. Growth, Pro, Agency"
              value={planForm.name}
              onChange={(e) =>
                setPlanForm((p) => ({ ...p, name: e.target.value }))
              }
              className="xz-input w-full px-3 py-2 text-xs"
            />
          </div>

          <div>
            <label className="mb-1 block font-semibold text-[#15191e]">
              Short description
            </label>
            <input
              placeholder="e.g. For teams shipping daily with AI audits"
              value={planForm.description}
              onChange={(e) =>
                setPlanForm((p) => ({ ...p, description: e.target.value }))
              }
              className="xz-input w-full px-3 py-2 text-xs"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-semibold text-[#15191e]">
                Monthly price (USD)
              </label>
              <input
                required
                type="number"
                min="0"
                step="0.01"
                value={planForm.monthlyPriceUsd}
                onChange={(e) =>
                  setPlanForm((p) => ({
                    ...p,
                    monthlyPriceUsd: e.target.value,
                  }))
                }
                className="xz-input w-full px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-[#15191e]">
                Annual price (USD / mo)
              </label>
              <input
                required
                type="number"
                min="0"
                step="0.01"
                value={planForm.annualPriceUsd}
                onChange={(e) =>
                  setPlanForm((p) => ({ ...p, annualPriceUsd: e.target.value }))
                }
                className="xz-input w-full px-3 py-2 font-mono text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block font-semibold text-[#15191e]">
                Max domains
              </label>
              <input
                type="number"
                min="1"
                value={planForm.maxDomains}
                onChange={(e) =>
                  setPlanForm((p) => ({ ...p, maxDomains: e.target.value }))
                }
                className="xz-input w-full px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-[#15191e]">
                Max members
              </label>
              <input
                type="number"
                min="1"
                value={planForm.maxMembers}
                onChange={(e) =>
                  setPlanForm((p) => ({ ...p, maxMembers: e.target.value }))
                }
                className="xz-input w-full px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-[#15191e]">
                Scans / mo
              </label>
              <input
                type="number"
                min="1"
                value={planForm.maxScansPerMonth}
                onChange={(e) =>
                  setPlanForm((p) => ({
                    ...p,
                    maxScansPerMonth: e.target.value,
                  }))
                }
                className="xz-input w-full px-3 py-2 font-mono text-xs"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block font-semibold text-[#15191e]">
              Included features (one per line)
            </label>
            <textarea
              rows={4}
              value={planForm.featuresText}
              onChange={(e) =>
                setPlanForm((p) => ({ ...p, featuresText: e.target.value }))
              }
              className="xz-input w-full px-3 py-2 text-xs leading-relaxed"
            />
          </div>

          <div className="space-y-2.5 rounded-xl border border-[#e4e6ec] bg-[#f9f9fb] p-3.5">
            <label className="flex items-center justify-between">
              <span className="font-semibold text-[#15191e]">
                Include Gemini AI Audit &amp; Vision
              </span>
              <input
                type="checkbox"
                checked={planForm.aiAuditEnabled}
                onChange={(e) =>
                  setPlanForm((p) => ({
                    ...p,
                    aiAuditEnabled: e.target.checked,
                  }))
                }
              />
            </label>
            <label className="flex items-center justify-between">
              <span className="font-semibold text-[#15191e]">
                Highlight as &ldquo;Popular&rdquo;
              </span>
              <input
                type="checkbox"
                checked={planForm.isPopular}
                onChange={(e) =>
                  setPlanForm((p) => ({ ...p, isPopular: e.target.checked }))
                }
              />
            </label>
            <label className="flex items-center justify-between">
              <span className="font-semibold text-[#15191e]">
                Active (visible to customers)
              </span>
              <input
                type="checkbox"
                checked={planForm.isActive}
                onChange={(e) =>
                  setPlanForm((p) => ({ ...p, isActive: e.target.checked }))
                }
              />
            </label>
            <label className="flex items-center justify-between">
              <span className="font-semibold text-[#d95d39]">
                Sync directly to Stripe Products &amp; Prices
              </span>
              <input
                type="checkbox"
                checked={planForm.syncToStripe}
                onChange={(e) =>
                  setPlanForm((p) => ({ ...p, syncToStripe: e.target.checked }))
                }
              />
            </label>
          </div>
        </form>
      </AdminDrawer>

      {/* CREATE COUPON DRAWER */}
      <AdminDrawer
        open={couponDrawerOpen}
        onClose={() => setCouponDrawerOpen(false)}
        title="Create Stripe Coupon & Promo Code"
        subtitle="Generates both a Stripe Coupon and customer-facing Promotion Code"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCouponDrawerOpen(false)}
              className="xz-btn-secondary px-4 py-2 text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="admin-coupon-form"
              disabled={savingCoupon}
              className="xz-btn px-5 py-2 text-xs"
            >
              {savingCoupon
                ? "Creating in Stripe..."
                : "Create Coupon in Stripe"}
            </button>
          </>
        }
      >
        <form
          id="admin-coupon-form"
          onSubmit={handleSaveCoupon}
          className="space-y-4 text-xs"
        >
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="font-semibold text-[#15191e]">
                Customer promo code
              </label>
              <button
                type="button"
                onClick={handleGenerateCode}
                className="font-semibold text-[#d95d39] hover:underline"
              >
                Auto-generate
              </button>
            </div>
            <input
              required
              placeholder="e.g. LAUNCH30"
              value={couponForm.code}
              onChange={(e) =>
                setCouponForm((c) => ({
                  ...c,
                  code: e.target.value.toUpperCase(),
                }))
              }
              className="xz-input w-full px-3 py-2 font-mono text-xs uppercase"
            />
          </div>

          <div>
            <label className="mb-1 block font-semibold text-[#15191e]">
              Internal campaign name
            </label>
            <input
              placeholder="e.g. Launch Week 30% Off"
              value={couponForm.name}
              onChange={(e) =>
                setCouponForm((c) => ({ ...c, name: e.target.value }))
              }
              className="xz-input w-full px-3 py-2 text-xs"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-semibold text-[#15191e]">
                Discount type
              </label>
              <select
                value={couponForm.discountType}
                onChange={(e) =>
                  setCouponForm((c) => ({
                    ...c,
                    discountType: e.target.value as "percent" | "amount",
                  }))
                }
                className="xz-input w-full px-3 py-2 text-xs"
              >
                <option value="percent">Percentage (%)</option>
                <option value="amount">Fixed amount ($ USD)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold text-[#15191e]">
                {couponForm.discountType === "percent"
                  ? "Percent off (%)"
                  : "Amount off (USD)"}
              </label>
              {couponForm.discountType === "percent" ? (
                <input
                  required
                  type="number"
                  min="1"
                  max="100"
                  value={couponForm.percentOff}
                  onChange={(e) =>
                    setCouponForm((c) => ({ ...c, percentOff: e.target.value }))
                  }
                  className="xz-input w-full px-3 py-2 font-mono text-xs"
                />
              ) : (
                <input
                  required
                  type="number"
                  min="1"
                  step="0.01"
                  value={couponForm.amountOffUsd}
                  onChange={(e) =>
                    setCouponForm((c) => ({
                      ...c,
                      amountOffUsd: e.target.value,
                    }))
                  }
                  className="xz-input w-full px-3 py-2 font-mono text-xs"
                />
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-semibold text-[#15191e]">
                Duration
              </label>
              <select
                value={couponForm.duration}
                onChange={(e) =>
                  setCouponForm((c) => ({
                    ...c,
                    duration: e.target.value as "once" | "repeating" | "forever",
                  }))
                }
                className="xz-input w-full px-3 py-2 text-xs"
              >
                <option value="once">Once (first invoice)</option>
                <option value="repeating">Repeating (N months)</option>
                <option value="forever">Forever</option>
              </select>
            </div>
            {couponForm.duration === "repeating" ? (
              <div>
                <label className="mb-1 block font-semibold text-[#15191e]">
                  Months
                </label>
                <input
                  type="number"
                  min="1"
                  value={couponForm.durationInMonths}
                  onChange={(e) =>
                    setCouponForm((c) => ({
                      ...c,
                      durationInMonths: e.target.value,
                    }))
                  }
                  className="xz-input w-full px-3 py-2 font-mono text-xs"
                />
              </div>
            ) : (
              <div>
                <label className="mb-1 block font-semibold text-[#15191e]">
                  Max redemptions
                </label>
                <input
                  type="number"
                  min="1"
                  placeholder="Unlimited"
                  value={couponForm.maxRedemptions}
                  onChange={(e) =>
                    setCouponForm((c) => ({
                      ...c,
                      maxRedemptions: e.target.value,
                    }))
                  }
                  className="xz-input w-full px-3 py-2 font-mono text-xs"
                />
              </div>
            )}
          </div>

          <div>
            <label className="mb-1 block font-semibold text-[#15191e]">
              Expiry date (optional)
            </label>
            <input
              type="date"
              value={couponForm.expiresAt}
              onChange={(e) =>
                setCouponForm((c) => ({ ...c, expiresAt: e.target.value }))
              }
              className="xz-input w-full px-3 py-2 font-mono text-xs"
            />
          </div>

          <label className="flex items-center justify-between rounded-xl border border-[#e4e6ec] bg-[#f9f9fb] p-3.5">
            <span className="font-semibold text-[#d95d39]">
              Create live in Stripe Coupons &amp; Promo Codes
            </span>
            <input
              type="checkbox"
              checked={couponForm.syncToStripe}
              onChange={(e) =>
                setCouponForm((c) => ({ ...c, syncToStripe: e.target.checked }))
              }
            />
          </label>
        </form>
      </AdminDrawer>
    </AdminShell>
  );
}
