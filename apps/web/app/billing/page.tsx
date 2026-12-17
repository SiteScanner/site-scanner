"use client";

import { useEffect, useState } from "react";
import {
  Check,
  Download,
  FileText,
  Pencil,
  X,
} from "lucide-react";
import { CreditCard3D, detectCardBrand } from "@/components/billing/credit-card-3d";
import { AppShell } from "@/components/layout/app-shell";
import { apiClient } from "@/lib/api-client";
import { downloadTextFile } from "@/lib/export-utils";
import { subscribeMockStore } from "@/lib/mock-store";
import type {
  BillingInvoice,
  BillingProfile,
  Organization,
  PlanTier,
} from "@/lib/types";
import { cn } from "@/lib/utils";

const PLAN_SPECS: Record<
  PlanTier,
  {
    monthlyUsd: number;
    annualUsd: number;
    maxDomains: number;
    maxSeats: number;
    maxScans: number;
    summary: string;
    features: string[];
  }
> = {
  Starter: {
    monthlyUsd: 0,
    annualUsd: 0,
    maxDomains: 2,
    maxSeats: 3,
    maxScans: 15,
    summary: "Solo engineers & small staging audits.",
    features: [
      "Up to 2 verified domains",
      "Up to 3 team members",
      "16 standard deterministic checks",
      "PDF & Markdown exports",
    ],
  },
  Pro: {
    monthlyUsd: 49,
    annualUsd: 39,
    maxDomains: 15,
    maxSeats: 15,
    maxScans: 100,
    summary: "Growing engineering teams shipping continuously.",
    features: [
      "Up to 15 verified domains + wildcards",
      "Up to 15 seats (Managers, QA, Devs)",
      "Full 30+ Deep DAST + Playwright + OOB",
      "Expiring client share links & SARIF",
    ],
  },
  Enterprise: {
    monthlyUsd: 299,
    annualUsd: 249,
    maxDomains: 100,
    maxSeats: 100,
    maxScans: 1000,
    summary: "Dedicated isolated workers, SSO, and SLA.",
    features: [
      "Up to 100 verified domains",
      "Up to 100 seats with full RBAC",
      "Dedicated single-tenant scan runners",
      "Authenticated access-control checks",
    ],
  },
};

export default function BillingPage() {
  const [org, setOrg] = useState<Organization | null>(null);
  const [billing, setBilling] = useState<BillingProfile | null>(null);
  const [invoices, setInvoices] = useState<BillingInvoice[]>([]);
  const [domainsUsed, setDomainsUsed] = useState(0);
  const [seatsUsed, setSeatsUsed] = useState(0);

  // Plan modal
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [selectedCycle, setSelectedCycle] = useState<"monthly" | "annual">(
    "monthly"
  );

  // Payment card edit
  const [editingCard, setEditingCard] = useState(false);
  const [cardBrand, setCardBrand] = useState("Visa");
  const [cardNumberInput, setCardNumberInput] = useState("");
  const [cardLast4, setCardLast4] = useState("4242");
  const [cardExpiry, setCardExpiry] = useState("08/2028");

  // Billing details form
  const [billingEmail, setBillingEmail] = useState("");
  const [legalName, setLegalName] = useState("");
  const [taxId, setTaxId] = useState("");
  const [savedDetails, setSavedDetails] = useState(false);

  const load = async () => {
    const [activeOrg, profile, invList, targets, members] = await Promise.all([
      apiClient.getActiveOrganization(),
      apiClient.getBillingProfile(),
      apiClient.listInvoices(),
      apiClient.listTargets(),
      apiClient.listTeamMembers(),
    ]);
    setOrg(activeOrg);
    setBilling(profile);
    setInvoices(invList);
    setDomainsUsed(targets.length);
    setSeatsUsed(members.filter((m) => m.status === "active").length);
    setSelectedCycle(profile.billingCycle);
    setCardBrand(profile.cardBrand);
    setCardLast4(profile.cardLast4);
    setCardExpiry(profile.cardExpiry);
    setBillingEmail(profile.billingEmail);
    setLegalName(profile.companyLegalName);
    setTaxId(profile.taxId);
  };

  useEffect(() => {
    load();
    return subscribeMockStore(() => {
      load();
    });
  }, []);

  if (!billing || !org) return null;

  const spec = PLAN_SPECS[billing.planTier];
  const currentPrice =
    billing.billingCycle === "annual" ? spec.annualUsd : spec.monthlyUsd;

  const handlePlanSelect = async (tier: PlanTier) => {
    await apiClient.updateBillingPlan({
      planTier: tier,
      billingCycle: selectedCycle,
    });
    setPlanModalOpen(false);
  };

  const handleSaveCard = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = cardNumberInput.replace(/\D/g, "");
    const cleanedLast4 =
      digits.length >= 4
        ? digits.slice(-4)
        : cardLast4.replace(/\D/g, "").slice(-4) || "4242";
    const resolvedBrand =
      digits.length > 0 ? detectCardBrand(digits, cardBrand) : cardBrand;
    await apiClient.updateBillingDetails({
      cardBrand: resolvedBrand,
      cardLast4: cleanedLast4,
      cardExpiry: cardExpiry.trim() || "08/2028",
      billingEmail,
      companyLegalName: legalName,
      taxId,
    });
    setCardNumberInput("");
    setEditingCard(false);
    setSavedDetails(true);
    setTimeout(() => setSavedDetails(false), 2200);
  };

  const handleDownloadInvoice = (inv: BillingInvoice) => {
    const receipt = [
      `SENTINELSCAN — OFFICIAL BILLING INVOICE`,
      `========================================`,
      `Invoice Number : ${inv.number}`,
      `Status         : ${inv.status.toUpperCase()}`,
      `Issued Date    : ${new Date(inv.issuedAt).toLocaleDateString()}`,
      `Billing Period : ${inv.period}`,
      ``,
      `Billed To:`,
      `  ${billing.companyLegalName}`,
      `  ${billing.billingEmail}`,
      billing.taxId ? `  Tax ID: ${billing.taxId}` : "",
      ``,
      `Line Item:`,
      `  SentinelScan ${inv.planTier} Plan (${inv.period}) ........ $${inv.amountUsd.toFixed(2)} USD`,
      ``,
      `Total Paid     : $${inv.amountUsd.toFixed(2)} USD`,
      `Payment Method : ${billing.cardBrand} ending in ${billing.cardLast4}`,
    ]
      .filter(Boolean)
      .join("\n");

    downloadTextFile(`${inv.number}.txt`, receipt, "text/plain");
  };

  const usageRows = [
    {
      label: "Verified domains",
      used: domainsUsed,
      limit: spec.maxDomains,
    },
    {
      label: "Active team seats",
      used: seatsUsed,
      limit: spec.maxSeats,
    },
    {
      label: "Monthly scans",
      used: billing.monthlyScansUsed,
      limit: spec.maxScans,
    },
  ];

  return (
    <AppShell
      title="Billing & subscriptions"
      subtitle={`Manage subscription plan, seat & domain quotas, payment method, and invoices for ${org.name}.`}
      breadcrumb="Billing"
      actions={
        <button
          type="button"
          onClick={() => setPlanModalOpen(true)}
          className="xz-btn px-3.5 py-1.5 text-xs"
        >
          Change plan
        </button>
      }
    >
      <div className="space-y-6">
        {/* 1. CURRENT SUBSCRIPTION & QUOTAS */}
        <section className="xz-panel overflow-hidden">
          <div className="flex flex-wrap items-start justify-between gap-5 p-6">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-xs font-medium uppercase tracking-wider text-[#64748b]">
                  Current plan
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-md border border-[#bbf7d0] bg-[#f0fdf4] px-2 py-0.5 text-[11px] font-semibold text-[#15803d]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#16a34a]" />
                  Active
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-baseline gap-2.5">
                <h2 className="text-2xl font-bold tracking-tight text-[#0a1033]">
                  SentinelScan {billing.planTier}
                </h2>
                <span className="font-mono text-sm font-semibold text-[#2457ff]">
                  ${currentPrice}
                  <span className="text-xs font-normal text-[#64748b]">
                    / month ({billing.billingCycle})
                  </span>
                </span>
              </div>
              <p className="mt-1 text-xs text-[#64748b]">
                Next renewal on{" "}
                <strong className="font-mono text-[#0a1033]">
                  {billing.nextBillingDate}
                </strong>{" "}
                · Billed to {billing.cardBrand} ending in {billing.cardLast4}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setPlanModalOpen(true)}
              className="xz-btn-secondary px-3.5 py-2 text-xs"
            >
              Compare &amp; switch plans
            </button>
          </div>

          {/* Live Usage & Quotas Strip */}
          <div className="grid grid-cols-1 divide-y divide-[#e2e8f0] border-t border-[#e2e8f0] bg-[#f8fafc]/60 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            {usageRows.map((u) => {
              const pct = Math.min(100, Math.round((u.used / u.limit) * 100));
              return (
                <div key={u.label} className="px-6 py-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#475569]">
                      {u.label}
                    </span>
                    <span className="font-mono font-semibold text-[#0a1033] tabular-nums">
                      {u.used}{" "}
                      <span className="font-normal text-[#94a3b8]">
                        / {u.limit}
                      </span>
                    </span>
                  </div>
                  <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#e2e8f0]">
                    <div
                      style={{ width: `${pct}%` }}
                      className={cn(
                        "h-full rounded-full transition-all",
                        pct >= 85 ? "bg-[#dc2626]" : "bg-[#2457ff]"
                      )}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* 2. UNIFIED PAYMENT METHOD & BILLING SUMMARY PANEL */}
        <section className="xz-panel overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e8f0] px-6 py-4">
            <div className="flex items-center gap-2">
              <h2 className="text-[14px] font-semibold text-[#0a1033]">
                Payment method &amp; billing details
              </h2>
              <span className="rounded border border-[#e2e8f0] bg-[#f8fafc] px-1.5 py-0.5 text-[10px] font-medium text-[#64748b]">
                Default
              </span>
              {savedDetails && (
                <span className="inline-flex items-center gap-1 rounded-md bg-[#f0fdf4] px-2 py-0.5 text-[11px] font-medium text-[#15803d]">
                  <Check className="h-3 w-3" />
                  Updated
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setEditingCard(true)}
              className="xz-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
            >
              <Pencil className="h-3 w-3 text-[#64748b]" />
              Update card &amp; billing
            </button>
          </div>

          <div className="grid gap-8 p-6 lg:grid-cols-12 lg:items-center">
            {/* Left: Interactive 3D Bank Card */}
            <div className="lg:col-span-5">
              <CreditCard3D
                brand={billing.cardBrand}
                last4={billing.cardLast4}
                expiry={billing.cardExpiry}
                holderName={billing.companyLegalName}
              />
            </div>

            {/* Right: Clean Read-Only Billing & Tax Summary */}
            <dl className="grid gap-5 sm:grid-cols-2 lg:col-span-7 lg:border-l lg:border-[#e2e8f0] lg:pl-8">
              <div>
                <dt className="text-[11px] font-medium uppercase tracking-wider text-[#64748b]">
                  Company legal name
                </dt>
                <dd className="mt-1 text-sm font-semibold text-[#0a1033]">
                  {billing.companyLegalName || "—"}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium uppercase tracking-wider text-[#64748b]">
                  Invoice email
                </dt>
                <dd className="mt-1 font-mono text-xs font-medium text-[#0a1033]">
                  {billing.billingEmail || "—"}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium uppercase tracking-wider text-[#64748b]">
                  Tax ID / VAT / EIN
                </dt>
                <dd className="mt-1 font-mono text-xs font-medium text-[#0a1033]">
                  {billing.taxId || "Not provided"}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium uppercase tracking-wider text-[#64748b]">
                  Card on file
                </dt>
                <dd className="mt-1 font-mono text-xs font-medium text-[#0a1033]">
                  {billing.cardBrand} •••• {billing.cardLast4} · Exp{" "}
                  {billing.cardExpiry}
                </dd>
              </div>
            </dl>
          </div>
        </section>

        {/* 3. INVOICES & PAYMENT HISTORY */}
        <section className="xz-panel overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#e2e8f0] px-6 py-4">
            <div>
              <h2 className="text-[14px] font-semibold text-[#0a1033]">
                Invoices &amp; payment history
              </h2>
              <p className="mt-0.5 text-xs text-[#64748b]">
                Download receipts for accounting and compliance records.
              </p>
            </div>
            <span className="font-mono text-xs text-[#64748b]">
              {invoices.length} invoice{invoices.length === 1 ? "" : "s"}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[11px] font-semibold uppercase tracking-wider text-[#64748b]">
                  <th className="px-6 py-3">Invoice</th>
                  <th className="px-4 py-3">Billing period</th>
                  <th className="px-4 py-3">Plan</th>
                  <th className="px-4 py-3">Issued</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-6 py-3 text-right">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f1f5f9]">
                {invoices.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-6 py-10 text-center text-xs text-[#64748b]"
                    >
                      No invoices issued yet for this organization.
                    </td>
                  </tr>
                ) : (
                  invoices.map((inv) => (
                    <tr
                      key={inv.id}
                      className="transition-colors hover:bg-[#f8fafc]"
                    >
                      <td className="px-6 py-3.5 font-mono font-semibold text-[#0a1033]">
                        <span className="inline-flex items-center gap-2">
                          <FileText className="h-3.5 w-3.5 text-[#94a3b8]" />
                          {inv.number}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-[#334155]">
                        {inv.period}
                      </td>
                      <td className="px-4 py-3.5 font-medium text-[#0a1033]">
                        {inv.planTier}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-[#64748b]">
                        {new Date(inv.issuedAt).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-semibold text-[#0a1033] tabular-nums">
                        ${inv.amountUsd.toFixed(2)}
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="inline-flex items-center gap-1 rounded-md border border-[#bbf7d0] bg-[#f0fdf4] px-2 py-0.5 text-[11px] font-medium capitalize text-[#15803d]">
                          <Check className="h-3 w-3 stroke-[2.5]" />
                          {inv.status}
                        </span>
                      </td>
                      <td className="px-6 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => handleDownloadInvoice(inv)}
                          className="xz-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1 text-[11.5px]"
                        >
                          <Download className="h-3 w-3" />
                          Download
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* UPDATE PAYMENT METHOD MODAL (Live 3D Card + Stripe PCI-Safe Form) */}
      {editingCard && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#0a1033]/45 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="update-card-title"
        >
          <div
            className="fixed inset-0"
            onClick={() => {
              setCardNumberInput("");
              setEditingCard(false);
            }}
            aria-hidden="true"
          />
          <form
            onSubmit={handleSaveCard}
            className="xz-panel relative z-10 w-full max-w-3xl overflow-hidden bg-white"
          >
            <div className="flex items-center justify-between border-b border-[#e2e8f0] px-6 py-4">
              <div>
                <h2
                  id="update-card-title"
                  className="text-sm font-semibold text-[#0a1033]"
                >
                  Update payment method
                </h2>
                <p className="mt-0.5 text-xs text-[#64748b]">
                  Changes reflect live on your corporate card preview below.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCardNumberInput("");
                  setEditingCard(false);
                }}
                className="rounded-md p-1 text-[#64748b] hover:bg-[#f1f5f9]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid gap-6 p-6 md:grid-cols-12 md:items-center">
              {/* Left: Live Animated 3D Bank Card */}
              <div className="md:col-span-6">
                <CreditCard3D
                  brand={
                    cardNumberInput
                      ? detectCardBrand(cardNumberInput, cardBrand)
                      : cardBrand
                  }
                  last4={
                    cardNumberInput.replace(/\D/g, "").length >= 4
                      ? cardNumberInput.replace(/\D/g, "").slice(-4)
                      : billing.cardLast4
                  }
                  expiry={cardExpiry}
                  holderName={legalName || billing.companyLegalName}
                />
              </div>

              {/* Right: Stripe Tokenized Card + Billing Details Form */}
              <div className="space-y-3.5 md:col-span-6">
                <div className="rounded-lg border border-[#dde5ff] bg-[#eef2ff] px-3.5 py-2.5 text-[11px] leading-relaxed text-[#1e3a8a]">
                  Tokenized directly via <strong>Stripe (PCI-DSS Level 1)</strong>.
                  Full card numbers &amp; CVV are never stored in SentinelScan
                  databases.
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-[#334155]">
                    Card number (auto-detects Visa / Mastercard / Amex)
                  </label>
                  <input
                    autoFocus
                    placeholder="4532 8910 2241 4242 or 5412 ..."
                    maxLength={19}
                    value={cardNumberInput}
                    onChange={(e) => {
                      const raw = e.target.value.replace(/\D/g, "").slice(0, 16);
                      const spaced = raw.replace(/(.{4})/g, "$1 ").trim();
                      setCardNumberInput(spaced);
                      if (raw.length > 0) {
                        setCardBrand(detectCardBrand(raw, cardBrand));
                      }
                    }}
                    className="xz-input w-full px-3 py-2 font-mono text-xs"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#334155]">
                      Network
                    </label>
                    <select
                      value={cardBrand}
                      onChange={(e) => setCardBrand(e.target.value)}
                      className="xz-input w-full px-3 py-2 text-xs"
                    >
                      <option value="Visa">Visa</option>
                      <option value="Mastercard">Mastercard</option>
                      <option value="Amex">Amex</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#334155]">
                      Expiry (MM/YYYY)
                    </label>
                    <input
                      value={cardExpiry}
                      onChange={(e) => setCardExpiry(e.target.value)}
                      placeholder="08/2028"
                      className="xz-input w-full px-3 py-2 font-mono text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 border-t border-[#f1f5f9] pt-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#334155]">
                      Company legal name
                    </label>
                    <input
                      value={legalName}
                      onChange={(e) => setLegalName(e.target.value)}
                      className="xz-input w-full px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#334155]">
                      Invoice email
                    </label>
                    <input
                      type="email"
                      value={billingEmail}
                      onChange={(e) => setBillingEmail(e.target.value)}
                      className="xz-input w-full px-3 py-2 text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-[#334155]">
                    Tax ID / VAT / EIN (appears on invoices)
                  </label>
                  <input
                    value={taxId}
                    onChange={(e) => setTaxId(e.target.value)}
                    placeholder="e.g. US-EIN 84-2910482"
                    className="xz-input w-full px-3 py-2 font-mono text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[#e2e8f0] bg-[#f8fafc] px-6 py-3.5">
              <button
                type="button"
                onClick={() => {
                  setCardNumberInput("");
                  setEditingCard(false);
                }}
                className="xz-btn-secondary px-3.5 py-1.5 text-xs"
              >
                Cancel
              </button>
              <button type="submit" className="xz-btn px-4 py-1.5 text-xs">
                Save payment method
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CHANGE PLAN MODAL */}
      {planModalOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#0a1033]/40 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
        >
          <div
            className="fixed inset-0"
            onClick={() => setPlanModalOpen(false)}
            aria-hidden="true"
          />
          <div className="xz-panel relative z-10 w-full max-w-3xl bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e8f0] px-6 py-4">
              <div>
                <h2 className="text-sm font-semibold text-[#0a1033]">
                  Choose subscription plan
                </h2>
                <p className="mt-0.5 text-xs text-[#64748b]">
                  Switch plans anytime — quotas and seats update immediately.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <div className="inline-flex rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-0.5 text-xs font-medium">
                  {(["monthly", "annual"] as const).map((cycle) => (
                    <button
                      key={cycle}
                      type="button"
                      onClick={() => setSelectedCycle(cycle)}
                      className={cn(
                        "rounded-md px-3 py-1 capitalize transition-colors",
                        selectedCycle === cycle
                          ? "bg-white font-semibold text-[#0a1033] shadow-xs"
                          : "text-[#64748b]"
                      )}
                    >
                      {cycle === "annual" ? "Annual (-20%)" : "Monthly"}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setPlanModalOpen(false)}
                  className="rounded-md p-1 text-[#64748b] hover:bg-[#f1f5f9]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="grid gap-4 p-6 md:grid-cols-3">
              {(["Starter", "Pro", "Enterprise"] as const).map((tier) => {
                const p = PLAN_SPECS[tier];
                const isCurrent =
                  billing.planTier === tier &&
                  billing.billingCycle === selectedCycle;
                const price =
                  selectedCycle === "annual" ? p.annualUsd : p.monthlyUsd;
                return (
                  <div
                    key={tier}
                    className={cn(
                      "flex flex-col justify-between rounded-xl border p-5",
                      isCurrent
                        ? "border-[#2457ff] bg-[#eef2ff]/40"
                        : "border-[#e2e8f0] bg-white"
                    )}
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-bold text-[#0a1033]">
                          {tier}
                        </h3>
                        {isCurrent && (
                          <span className="rounded bg-[#dde5ff] px-2 py-0.5 text-[10px] font-semibold text-[#2457ff]">
                            Current
                          </span>
                        )}
                      </div>
                      <div className="mt-3 flex items-baseline gap-1">
                        <span className="font-mono text-2xl font-bold text-[#0a1033]">
                          ${price}
                        </span>
                        <span className="text-xs text-[#64748b]">/ mo</span>
                      </div>
                      <p className="mt-1.5 text-[11.5px] text-[#64748b]">
                        {p.summary}
                      </p>
                      <ul className="mt-4 space-y-2 border-t border-[#e2e8f0] pt-4 text-xs text-[#334155]">
                        {p.features.map((feat) => (
                          <li key={feat} className="flex items-start gap-2">
                            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2457ff]" />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <button
                      type="button"
                      disabled={isCurrent}
                      onClick={() => handlePlanSelect(tier)}
                      className={cn(
                        "mt-6 w-full py-2 text-xs",
                        isCurrent
                          ? "xz-btn-secondary cursor-default opacity-60"
                          : "xz-btn"
                      )}
                    >
                      {isCurrent ? "Current plan" : `Switch to ${tier}`}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
