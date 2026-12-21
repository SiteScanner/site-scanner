"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
} from "lucide-react";
import { SentinelBrand } from "@/components/layout/app-shell";
import { apiClient } from "@/lib/api-client";

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await apiClient.adminLogin({
        email: email.trim(),
        password,
      });
      router.replace("/admin");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Invalid Super Admin credentials"
      );
      setSubmitting(false);
    }
  };

  return (
    <div className="grid min-h-screen bg-[var(--background)] lg:grid-cols-12">
      {/* Left Obsidian Control Plane Brand Panel */}
      <div className="relative hidden flex-col justify-between overflow-hidden bg-[#15191e] p-10 text-white lg:col-span-5 lg:flex xl:p-14">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-25"
          style={{
            backgroundImage:
              "linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.06) 1px, transparent 1px)",
            backgroundSize: "36px 36px",
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-[#d95d39]/20 blur-3xl"
        />

        <div className="relative">
          <SentinelBrand light />
          <div className="mt-10 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.1em] text-[#e27252] ring-1 ring-white/15">
            <ShieldCheck className="h-3.5 w-3.5" />
            Restricted Control Plane
          </div>
          <h1 className="mt-4 text-[32px] font-extrabold leading-tight tracking-[-0.035em] text-white">
            Platform Super Admin Portal
          </h1>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-white/70">
            Dedicated operator authentication isolated from customer sessions.
            Manage user accounts, global scan fleets, billing plans, AI
            providers, and immutable audit logs.
          </p>
        </div>

        <div className="relative space-y-3 border-t border-white/10 pt-6 text-xs text-white/65">
          <div className="flex items-center gap-2.5">
            <Lock className="h-4 w-4 text-[#e27252]" />
            <span>Isolated Admin JWT session (separate from user login)</span>
          </div>
          <div className="flex items-center gap-2.5">
            <KeyRound className="h-4 w-4 text-[#e27252]" />
            <span>Every login attempt is recorded in the immutable audit ledger</span>
          </div>
        </div>
      </div>

      {/* Right Crisp Authentication Form */}
      <div className="flex flex-col items-center justify-center px-6 py-12 lg:col-span-7">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center justify-between lg:hidden">
            <SentinelBrand />
            <span className="rounded-full bg-[#15191e] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white">
              Admin Portal
            </span>
          </div>

          <div className="xz-panel p-7 sm:p-9">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#fcf4f1] px-2.5 py-1 font-mono text-[10.5px] font-bold uppercase tracking-wider text-[#d95d39] ring-1 ring-[#f2d6cc]">
              <Lock className="h-3 w-3" />
              Super Admin Sign In
            </div>

            <h2 className="mt-4 text-[24px] font-extrabold tracking-[-0.03em] text-[#15191e]">
              Authenticate to Control Plane
            </h2>
            <p className="mt-1 text-[13px] text-[#60646c]">
              Enter your dedicated Super Admin operator credentials.
            </p>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="admin-email"
                  className="mb-1.5 block text-xs font-semibold text-[#15191e]"
                >
                  Admin email
                </label>
                <input
                  id="admin-email"
                  type="email"
                  required
                  autoComplete="username"
                  placeholder="admin@sentinelscan.io"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="xz-input w-full px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="admin-password"
                  className="mb-1.5 block text-xs font-semibold text-[#15191e]"
                >
                  Admin password
                </label>
                <div className="relative">
                  <input
                    id="admin-password"
                    type={showPassword ? "text" : "password"}
                    required
                    autoComplete="current-password"
                    placeholder="Enter operator password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="xz-input w-full py-2.5 pl-3.5 pr-10 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label="Toggle password visibility"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8b8d98] hover:text-[#15191e]"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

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
                className="xz-btn flex w-full items-center justify-center gap-2 py-2.5 text-sm"
              >
                {submitting ? "Verifying credentials..." : "Sign in to Control Plane"}
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>

            <div className="mt-6 border-t border-[var(--divider)] pt-4 text-center text-xs text-[#60646c]">
              Looking for the customer portal?{" "}
              <Link
                href="/login"
                className="font-semibold text-[#d95d39] hover:underline"
              >
                Go to User Login
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
