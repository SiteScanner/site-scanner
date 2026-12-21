"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Check,
  CreditCard,
  ShieldCheck,
  Sparkles,
  Tag,
} from "lucide-react";
import { SentinelBrand } from "@/components/layout/app-shell";
import { apiClient } from "@/lib/api-client";
import type { BillingPlan } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function RegisterPage() {
  const router = useRouter();
  const [plans, setPlans] = useState<BillingPlan[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string>("");
  const [billingCycle, setBillingCycle] = useState<"monthly" | "annual">(
    "monthly"
  );
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [couponCode, setCouponCode] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    apiClient
      .listPublicBillingPlans()
      .then((list) => {
        setPlans(list);
        if (list.length > 0) {
          const starter =
            list.find((p) => p.monthlyPriceUsd <= 0) ?? list[0];
          setSelectedPlanId(starter.id);
        }
      })
      .catch(() => {
        // fallback handled gracefully
      });
  }, []);

  const selectedPlan =
    plans.find((p) => p.id === selectedPlanId) ?? plans[0] ?? null;
  const activePrice = selectedPlan
    ? billingCycle === "annual"
      ? selectedPlan.annualPriceUsd
      : selectedPlan.monthlyPriceUsd
    : 0;
  const isPaidPlan = activePrice > 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      if (!selectedPlan) {
        await apiClient.register({
          name: name.trim(),
          email: email.trim(),
          password,
        });
        router.push("/dashboard");
        return;
      }

      const origin =
        typeof window !== "undefined"
          ? window.location.origin
          : "http://localhost:3000";

      const res = await apiClient.registerWithPlanCheckout({
        name: name.trim(),
        email: email.trim(),
        password,
        planId: selectedPlan.id,
        billingCycle,
        couponCode: isPaidPlan && couponCode.trim() ? couponCode.trim() : undefined,
        originUrl: origin,
      });

      if (res.requiresCheckout) {
        if (!res.checkoutUrl) {
          throw new Error("Could not open secure checkout.");
        }
        window.location.href = res.checkoutUrl;
      } else {
        router.push("/dashboard");
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not complete signup"
      );
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--background)] px-4 py-8 sm:px-6 lg:px-10">
      <div className="mx-auto max-w-6xl">
        {/* Top Bar */}
        <div className="mb-8 flex items-center justify-between">
          <Link href="/">
            <SentinelBrand />
          </Link>
          <div className="text-xs text-[var(--muted)]">
            Already have an account?{" "}
            <Link
              href="/login"
              className="font-semibold text-[var(--primary)] hover:underline"
            >
              Log in
            </Link>
          </div>
        </div>

        <div className="grid gap-8 lg:grid-cols-12">
          {/* Left Column: Account Details Form */}
          <div className="xz-panel p-6 sm:p-8 lg:col-span-5">
            <h1 className="text-[24px] font-extrabold tracking-[-0.03em] text-[#15191e]">
              Create your account
            </h1>
            <p className="mt-1.5 text-[13px] text-[#60646c]">
              Start free on Starter (no credit card required), or select a paid
              plan to unlock instant secure checkout.
            </p>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="name"
                  className="mb-1.5 block text-xs font-semibold text-[#15191e]"
                >
                  Full name
                </label>
                <input
                  id="name"
                  required
                  autoComplete="name"
                  placeholder="Alex Mercer"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="xz-input w-full px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="email"
                  className="mb-1.5 block text-xs font-semibold text-[#15191e]"
                >
                  Email address
                </label>
                <input
                  id="email"
                  required
                  type="email"
                  autoComplete="email"
                  placeholder="you@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="xz-input w-full px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="password"
                  className="mb-1.5 block text-xs font-semibold text-[#15191e]"
                >
                  Password
                </label>
                <input
                  id="password"
                  required
                  minLength={6}
                  type="password"
                  autoComplete="new-password"
                  placeholder="Min 6 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="xz-input w-full px-3.5 py-2.5 text-sm"
                />
              </div>

              {isPaidPlan && (
                <div>
                  <label
                    htmlFor="coupon"
                    className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#15191e]"
                  >
                    <Tag className="h-3.5 w-3.5 text-[#d95d39]" />
                    Promo code (optional)
                  </label>
                  <input
                    id="coupon"
                    placeholder="e.g. LAUNCH30"
                    value={couponCode}
                    onChange={(e) =>
                      setCouponCode(e.target.value.toUpperCase())
                    }
                    className="xz-input w-full px-3.5 py-2 font-mono text-xs uppercase"
                  />
                </div>
              )}

              {/* Selected Plan Summary Pill */}
              {selectedPlan && (
                <div className="rounded-xl border border-[#e4e6ec] bg-[#f9f9fb] p-3.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#15191e]">
                      Selected: {selectedPlan.name}
                    </span>
                    <span className="font-mono font-bold text-[#d95d39]">
                      {isPaidPlan
                        ? `$${activePrice}/mo (${billingCycle})`
                        : "$0 · Free Forever"}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-[#60646c]">
                    {isPaidPlan
                      ? "You will be redirected to secure checkout. Your account activates immediately after payment."
                      : "Instant account creation — no credit card required. Upgrade anytime."}
                  </p>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="xz-notice-danger px-3.5 py-2.5 text-xs font-medium"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="xz-btn flex w-full items-center justify-center gap-2 py-3 text-sm"
              >
                {submitting ? (
                  isPaidPlan ? (
                    "Opening secure checkout..."
                  ) : (
                    "Creating account..."
                  )
                ) : isPaidPlan ? (
                  <>
                    <CreditCard className="h-4 w-4" />
                    Continue to Secure Checkout
                    <ArrowRight className="h-4 w-4" />
                  </>
                ) : (
                  <>
                    Create free account
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>

              <p className="flex items-center justify-center gap-1.5 pt-1 text-[11px] text-[#8b8d98]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#0e6b45]" />
                Encrypted checkout &amp; instant plan activation
              </p>
            </form>
          </div>

          {/* Right Column: Live Dynamic Plan Picker */}
          <div className="lg:col-span-7">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[18px] font-extrabold tracking-[-0.02em] text-[#15191e]">
                  Choose your plan
                </h2>
                <p className="text-xs text-[#60646c]">
                  All limits and features activate immediately upon signup.
                </p>
              </div>

              <div className="inline-flex rounded-full bg-[var(--surface-sunken)] p-1 text-xs font-semibold">
                {(["monthly", "annual"] as const).map((cycle) => (
                  <button
                    key={cycle}
                    type="button"
                    onClick={() => setBillingCycle(cycle)}
                    className={cn(
                      "rounded-full px-3.5 py-1 capitalize transition",
                      billingCycle === cycle
                        ? "bg-white text-[#15191e] shadow-xs"
                        : "text-[#60646c] hover:text-[#15191e]"
                    )}
                  >
                    {cycle === "annual" ? "Annual (Save)" : "Monthly"}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {plans.map((p) => {
                const selected = selectedPlan?.id === p.id;
                const price =
                  billingCycle === "annual"
                    ? p.annualPriceUsd
                    : p.monthlyPriceUsd;
                const isFree = price <= 0;

                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedPlanId(p.id)}
                    className={cn(
                      "flex flex-col justify-between rounded-2xl border bg-white p-5 text-left transition-all",
                      selected
                        ? "border-[#d95d39] ring-2 ring-[#d95d39]/25 shadow-[var(--shadow-md)]"
                        : "border-[#e4e6ec] hover:border-[#d1d5df]"
                    )}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[16px] font-extrabold text-[#15191e]">
                          {p.name}
                        </span>
                        {selected ? (
                          <span className="rounded-full bg-[#d95d39] px-2.5 py-0.5 text-[10px] font-bold text-white">
                            Selected
                          </span>
                        ) : p.isPopular ? (
                          <span className="rounded-full bg-[#15191e] px-2.5 py-0.5 text-[10px] font-bold text-white">
                            Popular
                          </span>
                        ) : isFree ? (
                          <span className="rounded-full bg-[#ebf9f2] px-2.5 py-0.5 text-[10px] font-bold text-[#0e6b45]">
                            No card needed
                          </span>
                        ) : null}
                      </div>

                      <div className="mt-3 flex items-baseline gap-1">
                        <span className="font-mono text-[28px] font-extrabold leading-none text-[#15191e] tabular-nums">
                          ${price}
                        </span>
                        <span className="text-xs text-[#60646c]">/ mo</span>
                      </div>

                      <p className="mt-1.5 text-xs text-[#60646c]">
                        {p.description}
                      </p>

                      <div className="mt-3 flex flex-wrap gap-1.5 font-mono text-[10.5px] text-[#475569]">
                        <span className="rounded bg-[#f3f3f7] px-2 py-0.5">
                          {p.maxDomains} domains
                        </span>
                        <span className="rounded bg-[#f3f3f7] px-2 py-0.5">
                          {p.maxMembers} members
                        </span>
                        <span className="rounded bg-[#f3f3f7] px-2 py-0.5">
                          {p.maxScansPerMonth} scans/mo
                        </span>
                      </div>

                      {p.aiAuditEnabled && (
                        <div className="mt-2.5 inline-flex items-center gap-1 rounded-full bg-[#fcf4f1] px-2.5 py-0.5 text-[10.5px] font-semibold text-[#d95d39]">
                          <Sparkles className="h-3 w-3" />
                          AI Full Audit included
                        </div>
                      )}

                      <ul className="mt-4 space-y-1.5 border-t border-[var(--divider)] pt-3 text-xs text-[#2a2f36]">
                        {(p.features || []).slice(0, 4).map((f, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0e6b45]" />
                            <span>{f}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
