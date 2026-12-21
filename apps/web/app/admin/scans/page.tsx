"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  CheckCircle2,
  Clock,
  FileBarChart2,
  Radar,
  Search,
  SlidersHorizontal,
  StopCircle,
  Terminal,
  XCircle,
} from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import { AdminEmptyState, AdminKpiCard } from "@/components/admin/admin-ui";
import {
  ProfileBadge,
  RiskGradeBadge,
  ScanStatusBadge,
} from "@/components/ui/badges";
import { apiClient } from "@/lib/api-client";
import { subscribeMockStore } from "@/lib/mock-store";
import type { Scan, ScanProfile, ScanStatus } from "@/lib/types";
import { cn, formatDuration, formatRelativeTime } from "@/lib/utils";

export default function AdminGlobalScansPage() {
  const [scans, setScans] = useState<Scan[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | ScanStatus>("all");
  const [profileFilter, setProfileFilter] = useState<"all" | ScanProfile>("all");

  const load = async () => {
    setScans(await apiClient.listScans());
  };

  useEffect(() => {
    load();
    return subscribeMockStore(() => {
      load();
    });
  }, []);

  const runningCount = scans.filter((s) => s.status === "running").length;
  const completedCount = scans.filter((s) => s.status === "completed").length;
  const failedOrCancelledCount = scans.filter(
    (s) => s.status === "failed" || s.status === "cancelled"
  ).length;
  const avgDurationSec = useMemo(() => {
    const done = scans.filter((s) => s.durationSec > 0);
    if (done.length === 0) return 0;
    return Math.round(
      done.reduce((acc, s) => acc + s.durationSec, 0) / done.length
    );
  }, [scans]);

  const filtered = useMemo(() => {
    return scans.filter((sc) => {
      if (statusFilter !== "all" && sc.status !== statusFilter) return false;
      if (profileFilter !== "all" && sc.profile !== profileFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          sc.targetDomain.toLowerCase().includes(q) ||
          sc.id.toLowerCase().includes(q) ||
          sc.currentStage.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [scans, statusFilter, profileFilter, search]);

  return (
    <AdminShell
      title="Global scan fleet"
      subtitle="Monitor active and completed deterministic scans across all tenant organizations with instant worker kill-switch controls."
      breadcrumb="Global Scans"
      actions={
        <span
          className={cn(
            "inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 font-mono text-xs font-semibold",
            runningCount > 0
              ? "border-[#f2d6cc] bg-[#fcf4f1] text-[#d95d39]"
              : "border-[#e4e6ec] bg-white text-[#15191e]"
          )}
        >
          <span
            className={cn(
              "h-2 w-2 rounded-full",
              runningCount > 0 ? "animate-pulse bg-[#d95d39]" : "bg-[#0e6b45]"
            )}
          />
          Running now: {runningCount}
        </span>
      }
    >
      {/* 1. Fleet KPI Strip */}
      <section className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <AdminKpiCard
          icon={Radar}
          iconBg="#d95d39"
          label="Active workers"
          value={runningCount}
          hint="Live isolated container executions"
          tag={
            runningCount > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#fcf4f1] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#d95d39] ring-1 ring-[#f2d6cc]">
                Live
              </span>
            ) : (
              <span className="rounded-full bg-[#f3f3f7] px-2.5 py-1 text-[11px] font-semibold text-[#60646c]">
                Idle
              </span>
            )
          }
        />
        <AdminKpiCard
          icon={CheckCircle2}
          iconBg="#0e6b45"
          label="Completed scans"
          value={completedCount}
          suffix={`/ ${scans.length}`}
          hint="Verified reports persisted"
        />
        <AdminKpiCard
          icon={XCircle}
          iconBg="#2c323b"
          label="Aborted / failed"
          value={failedOrCancelledCount}
          hint="Killed by admin or timed out"
        />
        <AdminKpiCard
          icon={Clock}
          iconBg="#15191e"
          label="Mean scan duration"
          value={formatDuration(avgDurationSec)}
          hint="Across deterministic worker runs"
        />
      </section>

      {/* 2. Filter Bar */}
      <section className="xz-panel mb-5 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8b8d98]" />
            <input
              type="text"
              placeholder="Search target domain or scan ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="xz-input w-full py-2 pl-9 pr-3 text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-full bg-[var(--surface-sunken)] p-1 text-[11.5px] font-semibold">
              {(["all", "running", "completed", "queued", "failed", "cancelled"] as const).map(
                (st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={cn(
                      "rounded-full px-3 py-1 capitalize transition",
                      statusFilter === st
                        ? "bg-white text-[#15191e] shadow-xs"
                        : "text-[#60646c] hover:text-[#15191e]"
                    )}
                  >
                    {st}
                  </button>
                )
              )}
            </div>

            <div className="inline-flex items-center gap-1.5 rounded-full border border-[#e4e6ec] bg-white px-3 py-1 text-xs">
              <SlidersHorizontal className="h-3 w-3 text-[#8b8d98]" />
              <select
                aria-label="Filter by profile"
                value={profileFilter}
                onChange={(e) =>
                  setProfileFilter(e.target.value as "all" | ScanProfile)
                }
                className="bg-transparent text-xs font-medium text-[#15191e] outline-none"
              >
                <option value="all">All profiles</option>
                <option value="safe">Safe recon</option>
                <option value="standard">Standard</option>
                <option value="deep">Deep scan</option>
                <option value="ai_full">Full AI Audit</option>
              </select>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Global Fleet Table */}
      <section className="xz-panel overflow-hidden">
        {filtered.length === 0 ? (
          <AdminEmptyState
            icon={Activity}
            title="No scans match your filters"
            description="Clear your search query or status filters to inspect the full global scan fleet."
            action={
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setStatusFilter("all");
                  setProfileFilter("all");
                }}
                className="xz-btn-secondary px-4 py-1.5 text-xs"
              >
                Reset filters
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#e4e6ec] bg-[#f9f9fb]">
                  <th className="xz-th px-5 py-3.5">Target &amp; Scan ID</th>
                  <th className="xz-th px-4 py-3.5">Profile</th>
                  <th className="xz-th px-4 py-3.5">Status</th>
                  <th className="xz-th px-4 py-3.5">Pipeline progress</th>
                  <th className="xz-th px-4 py-3.5">Grade</th>
                  <th className="xz-th px-4 py-3.5">Duration</th>
                  <th className="xz-th px-5 py-3.5 text-right">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--divider)]">
                {filtered.map((sc) => (
                  <tr
                    key={sc.id}
                    className="transition-colors hover:bg-[#f9f9fb]"
                  >
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-[#15191e]">
                        {sc.targetDomain}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-[#60646c]">
                        {sc.id} · {formatRelativeTime(sc.startedAt)}
                      </div>
                    </td>

                    <td className="px-4 py-3.5">
                      <ProfileBadge profile={sc.profile} />
                    </td>

                    <td className="px-4 py-3.5">
                      <ScanStatusBadge status={sc.status} />
                    </td>

                    <td className="px-4 py-3.5">
                      <div className="w-36">
                        <div className="flex items-center justify-between font-mono text-[11px]">
                          <span className="capitalize text-[#60646c]">
                            {sc.currentStage}
                          </span>
                          <span className="font-semibold text-[#15191e] tabular-nums">
                            {sc.progressPct}%
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#eceef3]">
                          <div
                            className={cn(
                              "h-full rounded-full transition-all",
                              sc.status === "failed"
                                ? "bg-[#dc2626]"
                                : sc.status === "completed"
                                  ? "bg-[#0e6b45]"
                                  : "bg-[#d95d39]"
                            )}
                            style={{ width: `${Math.min(100, sc.progressPct)}%` }}
                          />
                        </div>
                      </div>
                    </td>

                    <td className="px-4 py-3.5">
                      <RiskGradeBadge
                        grade={sc.status === "completed" ? sc.riskGrade : null}
                      />
                    </td>

                    <td className="px-4 py-3.5 font-mono text-[#60646c] tabular-nums">
                      {formatDuration(sc.durationSec)}
                    </td>

                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        {sc.status === "running" && (
                          <button
                            type="button"
                            onClick={() => apiClient.cancelScan(sc.id)}
                            className="xz-btn-danger inline-flex items-center gap-1 px-3 py-1.5 text-[11.5px]"
                          >
                            <StopCircle className="h-3.5 w-3.5" />
                            Kill
                          </button>
                        )}
                        <Link
                          href={`/scans/${sc.id}`}
                          className="xz-btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-[11.5px]"
                        >
                          <Terminal className="h-3 w-3" />
                          Logs
                        </Link>
                        {sc.status === "completed" && (
                          <Link
                            href={`/scans/${sc.id}/report`}
                            className="xz-btn inline-flex items-center gap-1 px-3 py-1.5 text-[11.5px]"
                          >
                            <FileBarChart2 className="h-3 w-3" />
                            Report
                          </Link>
                        )}
                      </div>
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
