"use client";

import { useEffect, useMemo, useState } from "react";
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
import {
  Activity,
  ArrowRight,
  Cpu,
  Database,
  DollarSign,
  FileSearch,
  Radar,
  Server,
  ShieldBan,
  ShieldCheck,
  Users,
} from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import {
  AdminDrawer,
  AdminHeroBanner,
  AdminKpiCard,
} from "@/components/admin/admin-ui";
import { apiClient } from "@/lib/api-client";
import { subscribeMockStore } from "@/lib/mock-store";
import type { AdminOverview, AuditLogEntry } from "@/lib/types";
import { cn, formatDuration, formatRelativeTime } from "@/lib/utils";

export default function AdminOverviewPage() {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [chartMetric, setChartMetric] = useState<"scans" | "findings">("scans");
  const [selectedLog, setSelectedLog] = useState<AuditLogEntry | null>(null);

  const load = async () => {
    const [ov, aud] = await Promise.all([
      apiClient.getAdminOverview(),
      apiClient.listAuditLogs(),
    ]);
    setOverview(ov);
    setLogs(aud);
  };

  useEffect(() => {
    load();
    return subscribeMockStore(() => {
      load();
    });
  }, []);

  const planBreakdown = useMemo(() => {
    const mix = overview?.planMix ?? { Enterprise: 0, Pro: 0, Starter: 0 };
    const total = Math.max(
      1,
      (mix.Enterprise ?? 0) + (mix.Pro ?? 0) + (mix.Starter ?? 0)
    );
    return [
      {
        tier: "Enterprise",
        count: mix.Enterprise ?? 0,
        pct: Math.round(((mix.Enterprise ?? 0) / total) * 100),
        color: "#15191e",
      },
      {
        tier: "Pro",
        count: mix.Pro ?? 0,
        pct: Math.round(((mix.Pro ?? 0) / total) * 100),
        color: "#d95d39",
      },
      {
        tier: "Starter",
        count: mix.Starter ?? 0,
        pct: Math.round(((mix.Starter ?? 0) / total) * 100),
        color: "#8b8d98",
      },
    ];
  }, [overview]);

  const chartData = useMemo(() => {
    if (!overview?.activitySeries || overview.activitySeries.length === 0) {
      return [{ label: "No scans yet", scans: 0, findings: 0 }];
    }
    return overview.activitySeries;
  }, [overview]);

  return (
    <AdminShell
      title="Platform Command Center"
      subtitle="Live database telemetry across registered user accounts, global scans, deterministic modules, and forensic audit logs."
      breadcrumb="Command Center"
      actions={
        <>
          <Link
            href="/admin/audit-logs"
            className="xz-btn-secondary inline-flex items-center gap-1.5 px-4 py-2 text-xs"
          >
            <FileSearch className="h-3.5 w-3.5" />
            Audit trail
          </Link>
          <Link
            href="/admin/scans"
            className="xz-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs"
          >
            <Radar className="h-3.5 w-3.5" />
            Live scan fleet
          </Link>
        </>
      }
    >
      {/* 1. Signature Brex Editorial Obsidian Hero */}
      <AdminHeroBanner
        badge={
          <>
            <span className="h-2 w-2 rounded-full bg-[#10b981]" />
            {overview?.runtime.status ?? "Online"} ·{" "}
            {overview?.runtime.dbEngine ?? "Database"} · PID{" "}
            {overview?.runtime.pid ?? "—"}
          </>
        }
        title={
          (overview?.runningScans ?? 0) > 0
            ? `${overview?.runningScans} active ${overview?.runningScans === 1 ? "scan" : "scans"} running across ${overview?.activeUsers ?? 0} user accounts`
            : `Control plane healthy · ${overview?.activeUsers ?? 0} active user ${overview?.activeUsers === 1 ? "account" : "accounts"}`
        }
        description="100% live platform telemetry directly from your FastAPI backend — managing user accounts, invited members, scanner modules, abuse guardrails, and immutable audit logs."
        metrics={[
          {
            label: "Live MRR",
            value: `$${(overview?.realMrrUsd ?? 0).toLocaleString()}`,
            tone: "emerald",
          },
          {
            label: "Total members",
            value: overview?.totalMembers ?? 0,
            tone: "vermilion",
          },
          {
            label: "Modules enabled",
            value: `${overview?.enabledModules ?? 0}/${overview?.totalModules ?? 0}`,
            tone: "default",
          },
          ...((overview?.criticalAuditLogs ?? 0) > 0
            ? [
                {
                  label: "Critical events",
                  value: overview?.criticalAuditLogs ?? 0,
                  tone: "crimson" as const,
                },
              ]
            : []),
        ]}
        actions={
          <>
            <Link
              href="/admin/users"
              className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-[13.5px] font-bold text-[#15191e] shadow-lg transition hover:bg-[#f3f3f7]"
            >
              <Users className="h-4 w-4 text-[#d95d39]" />
              Manage users
            </Link>
            <Link
              href="/admin/guardrails"
              className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-[13.5px] font-bold text-white ring-1 ring-white/35 transition hover:bg-white/10"
            >
              <ShieldBan className="h-4 w-4" />
              Guardrails
            </Link>
          </>
        }
      />

      {/* 2. 4-Column Real Enterprise KPI Cards */}
      <section className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <AdminKpiCard
          icon={DollarSign}
          iconBg="#15191e"
          label="Live MRR"
          value={`$${(overview?.realMrrUsd ?? 0).toLocaleString()}`}
          hint="Calculated from active subscriptions"
        />

        <AdminKpiCard
          icon={Users}
          iconBg="#d95d39"
          label="User accounts"
          value={overview?.activeUsers ?? 0}
          suffix={`/ ${overview?.totalUsers ?? 0}`}
          hint={`${overview?.totalMembers ?? 0} total members across accounts`}
          tag={
            (overview?.suspendedUsers ?? 0) > 0 ? (
              <span className="rounded-full bg-[#fef2f2] px-2.5 py-1 text-[11px] font-semibold text-[#b91c1c]">
                {overview?.suspendedUsers} suspended
              </span>
            ) : (
              <span className="rounded-full bg-[#ebf9f2] px-2.5 py-1 text-[11px] font-semibold text-[#0e6b45]">
                All active
              </span>
            )
          }
        />

        <AdminKpiCard
          icon={Activity}
          iconBg="#2c323b"
          label="Global scan fleet"
          value={overview?.totalScans ?? 0}
          hint={`${overview?.completedScans ?? 0} completed · ${overview?.totalTargets ?? 0} targets`}
          tag={
            (overview?.runningScans ?? 0) > 0 ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#fcf4f1] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#d95d39] ring-1 ring-[#f2d6cc]">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#d95d39]" />
                {overview?.runningScans} live
              </span>
            ) : (
              <span className="rounded-full bg-[#f3f3f7] px-2.5 py-1 text-[11px] font-semibold text-[#60646c]">
                Queue idle
              </span>
            )
          }
        />

        <AdminKpiCard
          icon={Cpu}
          iconBg="#0e6b45"
          label="Scanner modules"
          value={overview?.enabledModules ?? 0}
          suffix={`/ ${overview?.totalModules ?? 0}`}
          hint={`${overview?.totalFindings ?? 0} verified findings stored`}
        />
      </section>

      {/* 3. Real Activity Chart + Live Control Plane Runtime */}
      <section className="mb-6 grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="xz-panel flex flex-col xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3 px-6 pb-2 pt-5">
            <div>
              <h2 className="text-[17px] font-extrabold tracking-[-0.02em] text-[var(--text-strong)]">
                Platform scan &amp; findings activity
              </h2>
              <p className="text-[13px] text-[var(--muted)]">
                {chartMetric === "scans"
                  ? "Real deterministic scans executed per day"
                  : "Real verified vulnerabilities detected per day"}
              </p>
            </div>
            <div className="inline-flex rounded-full bg-[var(--surface-sunken)] p-1 text-[12px] font-semibold">
              {(
                [
                  { id: "scans", label: "Scans" },
                  { id: "findings", label: "Findings" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={chartMetric === tab.id}
                  onClick={() => setChartMetric(tab.id)}
                  className={cn(
                    "rounded-full px-3.5 py-1 transition",
                    chartMetric === tab.id
                      ? "bg-white text-[var(--text-strong)] shadow-xs"
                      : "text-[var(--muted)] hover:text-[var(--text-strong)]"
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="h-[255px] w-full px-3 pb-2 pt-4">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={chartData}
                margin={{ top: 8, right: 18, left: -10, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="adminChartFill" x1="0" y1="0" x2="0" y2="1">
                    <stop
                      offset="0%"
                      stopColor={chartMetric === "scans" ? "#d95d39" : "#15191e"}
                      stopOpacity={0.24}
                    />
                    <stop
                      offset="100%"
                      stopColor={chartMetric === "scans" ? "#d95d39" : "#15191e"}
                      stopOpacity={0}
                    />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  stroke="#f3f3f7"
                  strokeDasharray="4 4"
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#60646c", fontSize: 11 }}
                  dy={8}
                />
                <YAxis
                  allowDecimals={false}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#8b8d98", fontSize: 11 }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#15191e",
                    border: "none",
                    borderRadius: "12px",
                    boxShadow: "0 12px 28px -8px rgba(21,25,30,0.45)",
                    fontSize: "12px",
                  }}
                  labelStyle={{
                    fontWeight: 700,
                    color: "#ffffff",
                    marginBottom: "4px",
                  }}
                  itemStyle={{ color: "#f2d6cc" }}
                />
                <Area
                  type="monotone"
                  dataKey={chartMetric}
                  name={chartMetric === "scans" ? "Scans Executed" : "Findings"}
                  stroke={chartMetric === "scans" ? "#d95d39" : "#15191e"}
                  strokeWidth={2.75}
                  fill="url(#adminChartFill)"
                  activeDot={{
                    r: 5,
                    fill: chartMetric === "scans" ? "#d95d39" : "#15191e",
                    stroke: "#fff",
                    strokeWidth: 2,
                  }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          <div className="flex items-center justify-between border-t border-[var(--divider)] px-6 py-3.5 text-xs">
            <span className="text-[var(--muted)]">
              Aggregated live from {overview?.totalScans ?? 0} database scan records
            </span>
            <Link
              href="/admin/scans"
              className="inline-flex items-center gap-1 font-semibold text-[#d95d39] hover:underline"
            >
              Inspect scan fleet
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {/* Real Backend Runtime & Engine Telemetry */}
        <div className="xz-panel flex flex-col overflow-hidden xl:col-span-5">
          <div className="flex items-center justify-between border-b border-[var(--divider)] px-6 py-4">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#f3f3f7] text-[#15191e]">
                <Server className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-[15.5px] font-extrabold tracking-[-0.02em] text-[#15191e]">
                  Control plane runtime
                </h2>
                <p className="text-[12px] text-[#60646c]">
                  Live FastAPI worker &amp; database telemetry
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ebf9f2] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#0e6b45]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#0e6b45]" />
              {overview?.runtime.status ?? "Online"}
            </span>
          </div>

          <div className="flex-1 divide-y divide-[var(--divider)] text-xs">
            <div className="flex items-center justify-between px-6 py-3.5">
              <span className="text-[#60646c]">Host node</span>
              <span className="font-mono font-semibold text-[#15191e]">
                {overview?.runtime.host ?? "—"}
              </span>
            </div>
            <div className="flex items-center justify-between px-6 py-3.5">
              <span className="text-[#60646c]">Operating system</span>
              <span className="font-mono text-[#15191e]">
                {overview?.runtime.os ?? "—"}
              </span>
            </div>
            <div className="flex items-center justify-between px-6 py-3.5">
              <span className="text-[#60646c]">Runtime / PID</span>
              <span className="font-mono text-[#15191e]">
                Python {overview?.runtime.pythonVersion ?? "—"} · PID{" "}
                {overview?.runtime.pid ?? "—"}
              </span>
            </div>
            <div className="flex items-center justify-between px-6 py-3.5">
              <span className="inline-flex items-center gap-1.5 text-[#60646c]">
                <Database className="h-3.5 w-3.5" />
                Database engine
              </span>
              <span className="rounded-md bg-[#f3f3f7] px-2 py-0.5 font-mono font-semibold text-[#15191e]">
                {overview?.runtime.dbEngine ?? "—"}
              </span>
            </div>
            <div className="flex items-center justify-between px-6 py-3.5">
              <span className="text-[#60646c]">Process uptime</span>
              <span className="font-mono font-semibold text-[#0e6b45]">
                {formatDuration(overview?.runtime.uptimeSec ?? 0)}
              </span>
            </div>
            <div className="flex items-center justify-between px-6 py-3.5">
              <span className="text-[#60646c]">Active scan jobs</span>
              <span className="font-mono font-bold text-[#d95d39]">
                {overview?.runtime.activeScanJobs ?? 0} running
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 4. Plan Distribution + Governance Shortcuts */}
      <section className="mb-6 grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="xz-panel p-6 lg:col-span-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[16px] font-extrabold tracking-[-0.02em] text-[#15191e]">
                Account plan mix
              </h2>
              <p className="text-[12.5px] text-[#60646c]">
                Distribution across {overview?.totalUsers ?? 0} user accounts
              </p>
            </div>
            <Link
              href="/admin/users"
              className="text-xs font-semibold text-[#d95d39] hover:underline"
            >
              All users →
            </Link>
          </div>

          <div className="mt-5 flex h-2.5 w-full overflow-hidden rounded-full bg-[#eceef3]">
            {planBreakdown.map((p) => (
              <div
                key={p.tier}
                style={{ width: `${p.pct}%`, backgroundColor: p.color }}
                title={`${p.tier}: ${p.count}`}
              />
            ))}
          </div>

          <div className="mt-4 grid grid-cols-3 gap-3">
            {planBreakdown.map((p) => (
              <div
                key={p.tier}
                className="rounded-xl border border-[#e4e6ec] bg-[#f9f9fb] p-3"
              >
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#60646c]">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: p.color }}
                  />
                  {p.tier}
                </div>
                <div className="mt-1.5 flex items-baseline gap-1 font-mono">
                  <span className="text-[20px] font-extrabold text-[#15191e] tabular-nums">
                    {p.count}
                  </span>
                  <span className="text-[11px] text-[#8b8d98]">({p.pct}%)</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="xz-panel p-6 lg:col-span-7">
          <h2 className="text-[16px] font-extrabold tracking-[-0.02em] text-[#15191e]">
            Governance quick actions
          </h2>
          <p className="text-[12.5px] text-[#60646c]">
            Direct access to platform-wide user, scanner, and compliance controls
          </p>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[
              {
                href: "/admin/users",
                icon: Users,
                title: "Users & Accounts",
                desc: `${overview?.totalUsers ?? 0} accounts · ${overview?.totalMembers ?? 0} total members`,
              },
              {
                href: "/admin/guardrails",
                icon: ShieldBan,
                title: "Blocklist & Guardrails",
                desc: `${overview?.blockedPatternsCount ?? 0} active anti-SSRF & abuse rules`,
              },
              {
                href: "/admin/modules",
                icon: Cpu,
                title: "Scanner Modules",
                desc: `${overview?.enabledModules ?? 0}/${overview?.totalModules ?? 0} deterministic engines active`,
              },
              {
                href: "/admin/audit-logs",
                icon: ShieldCheck,
                title: "Forensic Audit Log",
                desc: `${overview?.totalAuditLogs ?? 0} immutable events recorded`,
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="xz-quick-card group flex items-center justify-between gap-3 p-3.5"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#f3f3f7] text-[#15191e] transition group-hover:bg-[#fcf4f1] group-hover:text-[#d95d39]">
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-bold text-[#15191e]">
                        {item.title}
                      </div>
                      <div className="truncate text-[11.5px] text-[#60646c]">
                        {item.desc}
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-[#8b8d98] transition-transform group-hover:translate-x-0.5 group-hover:text-[#d95d39]" />
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* 5. Recent Platform Audit Stream */}
      <section className="xz-panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--divider)] px-6 py-4">
          <div>
            <h2 className="text-[16px] font-extrabold tracking-[-0.02em] text-[#15191e]">
              Recent platform audit events
            </h2>
            <p className="text-[12.5px] text-[#60646c]">
              Click any event to inspect its forensic payload in a slide-over drawer
            </p>
          </div>
          <Link
            href="/admin/audit-logs"
            className="xz-btn-secondary inline-flex items-center gap-1.5 px-4 py-1.5 text-xs"
          >
            Full audit log
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="divide-y divide-[var(--divider)] text-xs">
          {logs.slice(0, 6).map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => setSelectedLog(entry)}
              className="flex w-full flex-wrap items-center justify-between gap-3 px-6 py-3.5 text-left transition-colors hover:bg-[#f9f9fb]"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={cn(
                    "h-2 w-2 shrink-0 rounded-full",
                    entry.severity === "critical"
                      ? "bg-[#dc2626]"
                      : entry.severity === "warning"
                        ? "bg-[#d97706]"
                        : "bg-[#d95d39]"
                  )}
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md border border-[#e4e6ec] bg-[#f9f9fb] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#15191e]">
                      {entry.action}
                    </span>
                    <span className="truncate font-medium text-[#2a2f36]">
                      {entry.target}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-[#60646c]">
                    {entry.actorEmail} ({entry.actorRole}) · {entry.orgName} ·{" "}
                    {entry.ipAddress}
                  </div>
                </div>
              </div>
              <span className="shrink-0 font-mono text-[11px] text-[#60646c]">
                {formatRelativeTime(entry.timestamp)}
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Forensic Audit Slide-Over Drawer */}
      <AdminDrawer
        open={Boolean(selectedLog)}
        onClose={() => setSelectedLog(null)}
        title={selectedLog?.action ?? "Audit Event"}
        subtitle={
          selectedLog ? `${selectedLog.id} · ${selectedLog.timestamp}` : undefined
        }
        badge={
          selectedLog && (
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10.5px] font-bold uppercase",
                selectedLog.severity === "critical"
                  ? "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]"
                  : selectedLog.severity === "warning"
                    ? "border-[#fde68a] bg-[#fffbeb] text-[#b45309]"
                    : "border-[#f2d6cc] bg-[#fcf4f1] text-[#d95d39]"
              )}
            >
              {selectedLog.severity}
            </span>
          )
        }
        footer={
          <Link
            href="/admin/audit-logs"
            className="xz-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs"
          >
            Open full audit console
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        }
      >
        {selectedLog && (
          <div className="space-y-5 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-[#e4e6ec] bg-[#f9f9fb] p-3.5">
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#8b8d98]">
                  Actor
                </div>
                <div className="mt-1 font-semibold text-[#15191e]">
                  {selectedLog.actorEmail}
                </div>
                <div className="mt-0.5 text-[11px] text-[#60646c]">
                  Role: {selectedLog.actorRole}
                </div>
              </div>
              <div className="rounded-xl border border-[#e4e6ec] bg-[#f9f9fb] p-3.5">
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#8b8d98]">
                  Origin &amp; Account
                </div>
                <div className="mt-1 font-semibold text-[#15191e]">
                  {selectedLog.orgName}
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-[#60646c]">
                  IP: {selectedLog.ipAddress}
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[#e4e6ec] p-4">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#8b8d98]">
                Target resource
              </div>
              <div className="mt-1.5 break-all font-mono text-[12px] font-medium text-[#15191e]">
                {selectedLog.target}
              </div>
            </div>

            <div>
              <div className="mb-2 text-[10.5px] font-semibold uppercase tracking-wider text-[#8b8d98]">
                Immutable JSON record
              </div>
              <pre className="overflow-x-auto rounded-xl border border-[#272c33] bg-[#15191e] p-4 font-mono text-[11.5px] leading-relaxed text-[#e4e6ec]">
                {JSON.stringify(selectedLog, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </AdminDrawer>
    </AdminShell>
  );
}
