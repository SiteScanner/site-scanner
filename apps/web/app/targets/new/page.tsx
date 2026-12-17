"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Globe,
  Loader2,
  Play,
  Radar,
  ShieldCheck,
  Zap,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { apiClient } from "@/lib/api-client";
import type { ScanProfile, Target } from "@/lib/types";
import { cn } from "@/lib/utils";

const PROFILES: Array<{
  id: ScanProfile;
  title: string;
  desc: string;
  meta: string;
  icon: typeof Zap;
  recommended?: boolean;
}> = [
  {
    id: "deep",
    title: "Full scan",
    desc: "Every security, browser, API and speed check.",
    meta: "~45 sec",
    icon: Zap,
    recommended: true,
  },
  {
    id: "standard",
    title: "Standard scan",
    desc: "Pages, APIs, mobile layout, speed and security.",
    meta: "~25 sec",
    icon: Radar,
  },
  {
    id: "safe",
    title: "Quick check",
    desc: "Fast, non-intrusive check of the homepage and headers.",
    meta: "~10 sec",
    icon: ShieldCheck,
  },
];

// Sensible defaults for settings the form no longer asks about.
const DEFAULT_SKIP_PATHS = ["/logout", "/admin/delete"];
const DEFAULT_RATE_PER_SEC = 15;

/** Accept "example.com" as well as full URLs. */
function normalizeUrl(input: string): string {
  const t = input.trim();
  if (!t) return t;
  return /^https?:\/\//i.test(t) ? t : `https://${t}`;
}

export default function NewTargetPage() {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2>(1);
  const [rootUrl, setRootUrl] = useState("");
  const [createdTarget, setCreatedTarget] = useState<Target | null>(null);
  const [selectedProfile, setSelectedProfile] = useState<ScanProfile>("deep");
  const [submitting, setSubmitting] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState("");

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const url = normalizeUrl(rootUrl);
    if (!url) {
      setError("Enter a website address, for example example.com");
      return;
    }

    setSubmitting(true);
    try {
      const target = await apiClient.createTarget({
        rootUrl: url,
        scopeRules: {
          includeWildcard: false,
          inScopePatterns: [url],
          outOfScopePatterns: DEFAULT_SKIP_PATHS,
          maxRatePerSec: DEFAULT_RATE_PER_SEC,
        },
      });
      setCreatedTarget(target);
      // Deeper scans need verified ownership; start unverified targets on the
      // quick check so "Start scan" always works.
      setSelectedProfile(target.isVerified ? "deep" : "safe");
      setStep(2);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to add this website.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleLaunch = async () => {
    if (!createdTarget) return;
    setError("");
    setLaunching(true);
    try {
      const scan = await apiClient.startScan(createdTarget.id, selectedProfile);
      router.push(`/scans/${scan.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to start scan.");
      setLaunching(false);
    }
  };

  return (
    <AppShell breadcrumb="Targets / New scan">
      <div className="mx-auto max-w-2xl pt-4 sm:pt-10">
        {step === 1 && (
          <div className="text-center">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#2457ff] text-white shadow-[0_12px_28px_-10px_rgba(36,87,255,0.8)]">
              <Globe className="h-7 w-7" />
            </span>
            <h2 className="mt-6 text-[30px] font-extrabold leading-tight tracking-[-0.035em] text-[#0a1033] sm:text-[36px]">
              Which website should we scan?
            </h2>
            <p className="mt-2 text-[15.5px] text-[#545f75]">
              Paste the address of a site you own.
            </p>

            <form onSubmit={handleAdd} className="mt-8">
              <label htmlFor="target-url" className="sr-only">
                Website address
              </label>
              <div className="flex flex-col gap-3 rounded-[22px] bg-white p-2.5 shadow-[0_20px_50px_-24px_rgba(10,16,51,0.35)] ring-1 ring-black/5 transition focus-within:ring-2 focus-within:ring-[#2457ff] sm:flex-row sm:items-center">
                <div className="relative flex-1">
                  <Globe className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#8792a5]" />
                  <input
                    id="target-url"
                    type="text"
                    inputMode="url"
                    autoComplete="url"
                    autoFocus
                    spellCheck={false}
                    placeholder="example.com"
                    value={rootUrl}
                    onChange={(e) => setRootUrl(e.target.value)}
                    className="h-14 w-full rounded-2xl bg-transparent pl-12 pr-4 text-[17px] font-medium text-[#0a1033] outline-none placeholder:text-[#a3acbd] focus-visible:shadow-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting || !rootUrl.trim()}
                  className="xz-btn inline-flex h-14 shrink-0 items-center justify-center gap-2 px-8 text-[16px]"
                >
                  {submitting ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <>
                      Continue
                      <ArrowRight className="h-5 w-5" />
                    </>
                  )}
                </button>
              </div>
            </form>

            {error && (
              <div role="alert" className="xz-notice-danger mt-4 px-4 py-3 text-left text-[13.5px]">
                {error}
              </div>
            )}

            <p className="mt-5 text-[13px] text-[#8792a5]">
              You will confirm you own this domain before any active test runs.
            </p>
          </div>
        )}

        {step === 2 && createdTarget && (
          <div>
            <div className="text-center">
              <span className="inline-flex items-center gap-2 rounded-full bg-[#e7f8f5] px-3.5 py-1.5 text-[13px] font-semibold text-[#0b8f83]">
                <Check className="h-4 w-4" strokeWidth={3} />
                <span className="max-w-[280px] truncate font-mono">{createdTarget.rootUrl}</span>
              </span>
              <h2 className="mt-5 text-[30px] font-extrabold leading-tight tracking-[-0.035em] text-[#0a1033] sm:text-[36px]">
                How deep should we go?
              </h2>
              <p className="mt-2 text-[15.5px] text-[#545f75]">
                {createdTarget.isVerified
                  ? "Not sure? Keep the recommended full scan."
                  : "Start with a quick check. Verify you own the domain to unlock deeper scans."}
              </p>
            </div>

            <div className="mt-8 space-y-3" role="radiogroup" aria-label="Scan type">
              {PROFILES.map((p) => {
                const selected = selectedProfile === p.id;
                const locked = !createdTarget.isVerified && p.id !== "safe";
                const Icon = p.icon;
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-disabled={locked}
                    disabled={locked}
                    onClick={() => setSelectedProfile(p.id)}
                    className={cn(
                      "flex w-full items-center gap-4 rounded-2xl border-2 bg-white p-4 text-left transition disabled:cursor-not-allowed disabled:opacity-60",
                      selected
                        ? "border-[#2457ff] shadow-[0_12px_28px_-16px_rgba(36,87,255,0.8)]"
                        : "border-transparent ring-1 ring-black/5 hover:ring-black/10"
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl",
                        selected ? "bg-[#2457ff] text-white" : "bg-[#f1f3f7] text-[#545f75]"
                      )}
                    >
                      <Icon className="h-5 w-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 text-[15.5px] font-bold text-[#0a1033]">
                        {p.title}
                        {locked ? (
                          <span className="rounded-full bg-[#fff4e5] px-2 py-0.5 text-[11px] font-bold text-[#b54708]">
                            Needs verification
                          </span>
                        ) : (
                          p.recommended && (
                            <span className="rounded-full bg-[#eef2ff] px-2 py-0.5 text-[11px] font-bold text-[#2457ff]">
                              Recommended
                            </span>
                          )
                        )}
                      </span>
                      <span className="mt-0.5 block text-[13.5px] text-[#545f75]">{p.desc}</span>
                    </span>
                    <span className="shrink-0 text-[13px] font-semibold text-[#8792a5]">{p.meta}</span>
                  </button>
                );
              })}
            </div>

            {!createdTarget.isVerified && (
              <p className="mt-4 text-center text-[13.5px] text-[#545f75]">
                <Link href="/targets" className="font-semibold text-[#2457ff] hover:underline">
                  Verify ownership
                </Link>{" "}
                on the Targets page to unlock the full and standard scans.
              </p>
            )}

            {error && (
              <div role="alert" className="xz-notice-danger mt-4 px-4 py-3 text-[13.5px]">
                {error}
              </div>
            )}

            <div className="mt-8 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#545f75] hover:text-[#0a1033]"
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </button>
              <button
                type="button"
                disabled={launching}
                onClick={handleLaunch}
                className="xz-btn inline-flex h-12 items-center gap-2 px-7 text-[15px]"
              >
                {launching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4 fill-current" />}
                Start scan
              </button>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
