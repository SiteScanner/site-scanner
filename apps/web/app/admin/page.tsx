"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ArrowRight } from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import { apiClient } from "@/lib/api-client";
import { subscribeMockStore } from "@/lib/mock-store";
import type {
  AuditLogEntry,
  BillingProfile,
  GlobalModuleConfig,
  Organization,
  Scan,
  TeamMember,
} from "@/lib/types";
import { cn, formatRelativeTime } from "@/lib/utils";

const PLATFORM_SERIES = [
  { month: "Jun", mrr: 1420, scans: 184 },
  { month: "Jul", mrr: 2180, scans: 262 },
  { month: "Aug", mrr: 2890, scans: 348 },
  { month: "Sep", mrr: 3460, scans: 412 },
  { month: "Oct", mrr: 4120, scans: 518 },
  { month: "Nov", mrr: 4980, scans: 642 },
];

const WORKER_NODES = [
  {
    node: "worker-eu-01",
    region: "eu-central-1",
    status: "Healthy",
    concurrency: "4 / 12",
    cpu: "31%",
    ram: "2.4 / 8 GB",
  },
  {
    node: "worker-us-01",
    region: "us-east-1",
    status: "Healthy",
    concurrency: "6 / 12",
    cpu: "44%",
    ram: "3.1 / 8 GB",
  },
  {
    node: "oob-interactsh-01",
    region: "eu-central-1",
    status: "Online",
    concurrency: "DNS + HTTP",
    cpu: "8%",
    ram: "410 MB / 2 GB",
  },
];

export default function AdminOverviewPage() {
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [scans, setScans] = useState<Scan[]>([]);
  const [billingProfiles, setBillingProfiles] = useState<BillingProfile[]>([]);
  const [modules, setModules] = useState<GlobalModuleConfig[]>([]);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);

  const load = async () => {
    const [o, m, s, b, mod, aud] = await Promise.all([
      apiClient.listOrganizations(),
      apiClient.listAllMembers(),
      apiClient.listScans(),
      apiClient.listAllBillingProfiles(),
      apiClient.listGlobalModules(),
      apiClient.listAuditLogs(),
    ]);
    setOrgs(o);
    setMembers(m);
    setScans(s);
    setBillingProfiles(b);
    setModules(mod);
    setLogs(aud);
  };

  useEffect(() => {
    load();
    return subscribeMockStore(() => {
      load();
    });
  }, []);

  const activeOrgs = orgs.filter((o) => o.status !== "suspended").length;
  const runningScans = scans.filter((s) => s.status === "running").length;
  const enabledModules = modules.filter((m) => m.enabled).length;
  const estimatedMrr = billingProfiles.reduce((acc, b) => {
    if (b.planTier === "Enterprise") return acc + 299;
    if (b.planTier === "Pro") return acc + 49;
    return acc;
  }, 4632); // baseline platform MRR + active sandbox orgs

  return (
    <AdminShell
      title="Platform Command Center"
      subtitle="Global tenant health, MRR telemetry, isolated worker infrastructure, and audit activity."
      breadcrumb="Command Center"
    >
      {/* 4-Column Platform KPI Strip */}
      <section className="mb-6 grid grid-cols-1 divide-y divide-[#e2e8f0] overflow-hidden rounded-[10px] border border-[#e2e8f0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
        <div className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#64748b]">
            <span>Platform MRR</span>
            <span className="font-mono text-[11px] font-medium text-[#059669]">
              +20.8% MoM
            </span>
          </div>
          <div className="mt-2 font-mono text-[26px] font-bold leading-none tracking-tight text-[#0a1033] tabular-nums">
            ${estimatedMrr.toLocaleString()}
          </div>
          <div className="mt-2 text-[11.5px] text-[#64748b]">
            Stripe active subscriptions
          </div>
        </div>

        <div className="border-t border-[#e2e8f0] p-5 sm:border-l sm:border-t-0 lg:border-l-0">
          <div className="flex items-center justify-between text-xs font-medium text-[#64748b]">
            <span>Active organizations</span>
            <span className="font-mono text-[11px] text-[#2457ff]">
              {members.length} users
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="font-mono text-[26px] font-bold leading-none tracking-tight text-[#0a1033] tabular-nums">
              {activeOrgs}
            </span>
            <span className="text-xs text-[#94a3b8]">/ {orgs.length} total</span>
          </div>
          <div className="mt-2 text-[11.5px] text-[#64748b]">
            Multi-tenant isolated workspaces
          </div>
        </div>

        <div className="border-t border-[#e2e8f0] p-5 lg:border-t-0">
          <div className="flex items-center justify-between text-xs font-medium text-[#64748b]">
            <span>Global scan fleet</span>
            <span className="font-mono text-[11px] font-medium text-[#2457ff]">
              {runningScans} running
            </span>
          </div>
          <div className="mt-2 font-mono text-[26px] font-bold leading-none tracking-tight text-[#0a1033] tabular-nums">
            {scans.length}
          </div>
          <div className="mt-2 text-[11.5px] text-[#64748b]">
            Redis/ARQ queue healthy (0 stuck)
          </div>
        </div>

        <div className="border-t border-[#e2e8f0] p-5 sm:border-l lg:border-l-0 lg:border-t-0">
          <div className="flex items-center justify-between text-xs font-medium text-[#64748b]">
            <span>Scanner modules</span>
            <span className="font-mono text-[11px] font-medium text-[#059669]">
              All healthy
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="font-mono text-[26px] font-bold leading-none tracking-tight text-[#0a1033] tabular-nums">
              {enabledModules}
            </span>
            <span className="text-xs text-[#94a3b8]">
              / {modules.length} enabled
            </span>
          </div>
          <div className="mt-2 text-[11.5px] text-[#64748b]">
            Deterministic engine · 0 LLM calls
          </div>
        </div>
      </section>

      {/* Revenue & Scan Throughput Chart + Worker Infrastructure */}
      <section className="mb-6 grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="xz-panel flex flex-col xl:col-span-7">
          <div className="flex items-center justify-between border-b border-[#e2e8f0] px-5 py-3.5">
            <div>
              <h2 className="text-[14px] font-semibold text-[#0a1033]">
                Platform MRR &amp; scan volume
              </h2>
              <p className="text-xs text-[#64748b]">
                6-month subscription revenue (USD) vs. executed scans
              </p>
            </div>
            <Link
              href="/admin/organizations"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#2457ff] hover:underline"
            >
              View tenants
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="h-[235px] w-full px-3 pb-3 pt-5">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={PLATFORM_SERIES}
                margin={{ top: 6, right: 16, left: -12, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="mrrFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2457ff" stopOpacity={0.16} />
                    <stop offset="95%" stopColor="#2457ff" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  stroke="#f1f5f9"
                  strokeDasharray="3 3"
                  vertical={false}
                />
                <XAxis
                  dataKey="month"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#64748b", fontSize: 11 }}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#94a3b8", fontSize: 11 }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#ffffff",
                    border: "1px solid #e2e8f0",
                    borderRadius: "8px",
                    fontSize: "12px",
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="mrr"
                  name="MRR ($)"
                  stroke="#2457ff"
                  strokeWidth={2}
                  fill="url(#mrrFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="xz-panel overflow-hidden xl:col-span-5">
          <div className="flex items-center justify-between border-b border-[#e2e8f0] px-5 py-3.5">
            <div>
              <h2 className="text-[14px] font-semibold text-[#0a1033]">
                Worker nodes &amp; OOB fleet
              </h2>
              <p className="text-xs text-[#64748b]">
                Isolated Docker scanner runners &amp; Interactsh listener
              </p>
            </div>
            <span className="font-mono text-[11px] font-medium text-[#059669]">
              ● 3 / 3 Online
            </span>
          </div>
          <div className="divide-y divide-[#f1f5f9]">
            {WORKER_NODES.map((w) => (
              <div
                key={w.node}
                className="flex items-center justify-between gap-4 px-5 py-3.5 text-xs"
              >
                <div>
                  <div className="font-mono font-semibold text-[#0a1033]">
                    {w.node}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#64748b]">
                    {w.region} · Slots: {w.concurrency}
                  </div>
                </div>
                <div className="text-right font-mono text-[11px]">
                  <div className="font-semibold text-[#059669]">{w.status}</div>
                  <div className="mt-0.5 text-[#64748b]">
                    CPU {w.cpu} · {w.ram}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Recent Global Audit Activity */}
      <section className="xz-panel overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#e2e8f0] px-5 py-3.5">
          <h2 className="text-[14px] font-semibold text-[#0a1033]">
            Recent platform audit events
          </h2>
          <Link
            href="/admin/audit-logs"
            className="text-xs font-medium text-[#2457ff] hover:underline"
          >
            Full audit log →
          </Link>
        </div>
        <div className="divide-y divide-[#f1f5f9] text-xs">
          {logs.slice(0, 5).map((entry) => (
            <div
              key={entry.id}
              className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 hover:bg-[#f8fafc]"
            >
              <div className="flex items-center gap-3">
                <span
                  className={cn(
                    "h-2 w-2 shrink-0 rounded-full",
                    entry.severity === "critical"
                      ? "bg-[#dc2626]"
                      : entry.severity === "warning"
                        ? "bg-[#d97706]"
                        : "bg-[#3b6bff]"
                  )}
                />
                <div>
                  <span className="font-mono font-semibold text-[#0a1033]">
                    {entry.action}
                  </span>{" "}
                  <span className="text-[#475569]">— {entry.target}</span>
                  <div className="mt-0.5 font-mono text-[11px] text-[#64748b]">
                    {entry.actorEmail} ({entry.actorRole}) · {entry.orgName} ·{" "}
                    {entry.ipAddress}
                  </div>
                </div>
              </div>
              <span className="font-mono text-[11px] text-[#64748b]">
                {formatRelativeTime(entry.timestamp)}
              </span>
            </div>
          ))}
        </div>
      </section>
    </AdminShell>
  );
}
