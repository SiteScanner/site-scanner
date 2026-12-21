"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  FlaskConical,
  Globe,
  Network,
  Plus,
  Search,
  ShieldAlert,
  ShieldBan,
  Trash2,
} from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import { AdminEmptyState, AdminKpiCard } from "@/components/admin/admin-ui";
import { apiClient } from "@/lib/api-client";
import { subscribeMockStore } from "@/lib/mock-store";
import type { BlockedPattern } from "@/lib/types";
import { cn, formatRelativeTime } from "@/lib/utils";

const QUICK_PRESETS: {
  pattern: string;
  type: "domain" | "cidr" | "tld";
  reason: string;
  label: string;
}[] = [
  {
    label: "AWS Metadata",
    pattern: "169.254.169.254/32",
    type: "cidr",
    reason: "Cloud IMDS SSRF protection",
  },
  {
    label: "RFC1918 10/8",
    pattern: "10.0.0.0/8",
    type: "cidr",
    reason: "Internal private network guardrail",
  },
  {
    label: "*.gov TLD",
    pattern: "*.gov",
    type: "tld",
    reason: "Government domain regulatory restriction",
  },
  {
    label: "*.mil TLD",
    pattern: "*.mil",
    type: "tld",
    reason: "Military domain regulatory restriction",
  },
];

function matchesPattern(input: string, p: BlockedPattern): boolean {
  const val = input.trim().toLowerCase();
  const pat = p.pattern.trim().toLowerCase();
  if (!val || !pat) return false;
  if (pat.startsWith("*.")) {
    const suffix = pat.slice(1); // e.g. ".gov"
    return val.endsWith(suffix) || val === pat.slice(2);
  }
  if (pat.includes("/")) {
    const prefix = pat.split("/")[0].split(".").slice(0, 2).join(".");
    return val === pat.split("/")[0] || val.startsWith(prefix + ".");
  }
  return val === pat || val.endsWith("." + pat);
}

export default function AdminGuardrailsPage() {
  const [patterns, setPatterns] = useState<BlockedPattern[]>([]);
  const [pattern, setPattern] = useState("");
  const [type, setType] = useState<"domain" | "cidr" | "tld">("domain");
  const [reason, setReason] = useState("");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | "domain" | "cidr" | "tld">("all");
  const [testTarget, setTestTarget] = useState("");

  const load = async () => {
    setPatterns(await apiClient.listBlockedPatterns());
  };

  useEffect(() => {
    load();
    return subscribeMockStore(() => {
      load();
    });
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pattern.trim()) return;
    await apiClient.addBlockedPattern({
      pattern: pattern.trim(),
      type,
      reason: reason.trim() || "Platform abuse guardrail",
    });
    setPattern("");
    setReason("");
  };

  const domainCount = patterns.filter((p) => p.type === "domain").length;
  const tldCount = patterns.filter((p) => p.type === "tld").length;
  const cidrCount = patterns.filter((p) => p.type === "cidr").length;

  const filtered = useMemo(() => {
    return patterns.filter((p) => {
      if (typeFilter !== "all" && p.type !== typeFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          p.pattern.toLowerCase().includes(q) ||
          p.reason.toLowerCase().includes(q) ||
          p.addedBy.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [patterns, typeFilter, search]);

  const matchedRule = useMemo(() => {
    if (!testTarget.trim()) return null;
    return patterns.find((p) => matchesPattern(testTarget, p)) ?? null;
  }, [testTarget, patterns]);

  return (
    <AdminShell
      title="Global blocklist & abuse guardrails"
      subtitle="Hard-block restricted TLDs, internal RFC1918 CIDRs, cloud metadata IPs, or abuse-reported domains before any worker dispatches a packet."
      breadcrumb="Blocklist & Abuse"
      actions={
        <span className="inline-flex items-center gap-2 rounded-full border border-[#fecaca] bg-[#fef2f2] px-3.5 py-1.5 font-mono text-xs font-semibold text-[#b91c1c]">
          <ShieldBan className="h-3.5 w-3.5" />
          {patterns.length} active rules
        </span>
      }
    >
      {/* 1. Guardrail KPI Strip */}
      <section className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <AdminKpiCard
          icon={ShieldBan}
          iconBg="#c42300"
          label="Total guardrail rules"
          value={patterns.length}
          hint="Enforced at API & worker egress"
        />
        <AdminKpiCard
          icon={Globe}
          iconBg="#15191e"
          label="Blocked domains"
          value={domainCount}
          hint="Abuse-reported or opt-out hosts"
        />
        <AdminKpiCard
          icon={ShieldAlert}
          iconBg="#d95d39"
          label="Restricted TLDs"
          value={tldCount}
          hint="Regulatory & sovereign namespaces"
        />
        <AdminKpiCard
          icon={Network}
          iconBg="#2c323b"
          label="Blocked IP / CIDRs"
          value={cidrCount}
          hint="SSRF & internal subnet protection"
        />
      </section>

      {/* 2. Add Rule Form + Live Guardrail Simulator */}
      <section className="mb-6 grid grid-cols-1 gap-5 xl:grid-cols-12">
        <form onSubmit={handleAdd} className="xz-panel p-6 xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[16px] font-extrabold tracking-[-0.02em] text-[#15191e]">
                Add global blocklist rule
              </h2>
              <p className="text-[12.5px] text-[#60646c]">
                Rules propagate immediately to all scanner workers and emit an audit entry
              </p>
            </div>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-12">
            <div className="sm:col-span-4">
              <label className="mb-1 block text-[11px] font-semibold text-[#475569]">
                Pattern
              </label>
              <input
                required
                placeholder="e.g. *.gov or 172.16.0.0/12"
                value={pattern}
                onChange={(e) => setPattern(e.target.value)}
                className="xz-input w-full px-3 py-2 font-mono text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] font-semibold text-[#475569]">
                Rule type
              </label>
              <select
                value={type}
                onChange={(e) =>
                  setType(e.target.value as "domain" | "cidr" | "tld")
                }
                className="xz-input w-full px-2.5 py-2 text-xs"
              >
                <option value="domain">Domain</option>
                <option value="tld">TLD</option>
                <option value="cidr">IP / CIDR</option>
              </select>
            </div>
            <div className="sm:col-span-4">
              <label className="mb-1 block text-[11px] font-semibold text-[#475569]">
                Reason / ticket
              </label>
              <input
                placeholder="e.g. Abuse ticket #104"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="xz-input w-full px-3 py-2 text-xs"
              />
            </div>
            <div className="flex items-end sm:col-span-2">
              <button
                type="submit"
                className="xz-btn flex h-[34px] w-full items-center justify-center gap-1.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                Block
              </button>
            </div>
          </div>

          {/* Quick-fill Enterprise Presets */}
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--divider)] pt-3.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8b8d98]">
              Quick presets:
            </span>
            {QUICK_PRESETS.map((preset) => (
              <button
                key={preset.pattern}
                type="button"
                onClick={() => {
                  setPattern(preset.pattern);
                  setType(preset.type);
                  setReason(preset.reason);
                }}
                className="rounded-full border border-[#e4e6ec] bg-[#f9f9fb] px-2.5 py-1 font-mono text-[11px] font-medium text-[#475569] transition hover:border-[#d95d39] hover:bg-[#fcf4f1] hover:text-[#d95d39]"
              >
                + {preset.label}
              </button>
            ))}
          </div>
        </form>

        {/* Live Guardrail Simulator */}
        <div className="xz-panel flex flex-col justify-between p-6 xl:col-span-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#15191e] text-white">
                <FlaskConical className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-[15px] font-extrabold tracking-[-0.02em] text-[#15191e]">
                  Rule simulator
                </h2>
                <p className="text-[11.5px] text-[#60646c]">
                  Test a host or IP against active rules
                </p>
              </div>
            </div>

            <div className="mt-4">
              <input
                type="text"
                value={testTarget}
                onChange={(e) => setTestTarget(e.target.value)}
                placeholder="Try: portal.agency.gov or 169.254.169.254"
                className="xz-input w-full px-3 py-2 font-mono text-xs"
              />
            </div>
          </div>

          <div className="mt-4">
            {!testTarget.trim() ? (
              <div className="rounded-xl border border-dashed border-[#d1d5df] bg-[#f9f9fb] px-3.5 py-3 text-[11.5px] text-[#60646c]">
                Enter any domain or IPv4 address above to preview egress enforcement.
              </div>
            ) : matchedRule ? (
              <div className="flex items-start gap-2.5 rounded-xl border border-[#fecaca] bg-[#fef2f2] px-3.5 py-3 text-xs text-[#912018]">
                <ShieldBan className="mt-0.5 h-4 w-4 shrink-0 text-[#dc2626]" />
                <div className="min-w-0">
                  <div className="font-bold">BLOCKED by {matchedRule.pattern}</div>
                  <div className="mt-0.5 truncate text-[11px] opacity-85">
                    {matchedRule.reason}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-2.5 rounded-xl border border-[#bbf7d0] bg-[#ebf9f2] px-3.5 py-3 text-xs text-[#0e6b45]">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <div className="font-bold">ALLOWED (no guardrail match)</div>
                  <div className="mt-0.5 text-[11px] opacity-85">
                    Target still requires domain ownership verification.
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 3. Filter Bar + Blocklist Table */}
      <section className="xz-panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--divider)] px-5 py-3.5">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8b8d98]" />
            <input
              type="text"
              placeholder="Filter patterns or reasons..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="xz-input w-full py-1.5 pl-8 pr-3 text-xs"
            />
          </div>

          <div className="inline-flex rounded-full bg-[var(--surface-sunken)] p-1 text-[11.5px] font-semibold">
            {(["all", "domain", "tld", "cidr"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={cn(
                  "rounded-full px-3 py-1 uppercase transition",
                  typeFilter === t
                    ? "bg-white text-[#15191e] shadow-xs"
                    : "text-[#60646c] hover:text-[#15191e]"
                )}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <AdminEmptyState
            icon={ShieldBan}
            title="No blocklist rules match"
            description="Add a new guardrail rule above or clear your active filters."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#e4e6ec] bg-[#f9f9fb]">
                  <th className="xz-th px-5 py-3.5">Pattern</th>
                  <th className="xz-th px-4 py-3.5">Type</th>
                  <th className="xz-th px-4 py-3.5">Reason</th>
                  <th className="xz-th px-4 py-3.5">Added by</th>
                  <th className="xz-th px-5 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--divider)]">
                {filtered.map((p) => (
                  <tr
                    key={p.id}
                    className="transition-colors hover:bg-[#f9f9fb]"
                  >
                    <td className="px-5 py-3.5">
                      <span className="rounded-md border border-[#fecaca] bg-[#fef2f2] px-2 py-0.5 font-mono font-semibold text-[#b91c1c]">
                        {p.pattern}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <span className="rounded-md border border-[#e4e6ec] bg-[#f9f9fb] px-2 py-0.5 font-mono text-[10.5px] font-semibold uppercase text-[#475569]">
                        {p.type}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-[#2a2f36]">{p.reason}</td>
                    <td className="px-4 py-3.5 font-mono text-[11px] text-[#60646c]">
                      {p.addedBy} · {formatRelativeTime(p.createdAt)}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => apiClient.removeBlockedPattern(p.id)}
                        title="Remove rule"
                        className="inline-flex items-center gap-1 rounded-lg border border-transparent px-2.5 py-1 text-[11.5px] font-medium text-[#60646c] transition hover:border-[#fecaca] hover:bg-[#fef2f2] hover:text-[#b91c1c]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AdminShell>
  );
}
