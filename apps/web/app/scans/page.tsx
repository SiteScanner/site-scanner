"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  CheckCircle2,
  FileBarChart2,
  Loader2,
  Plus,
  RotateCw,
  Search,
  StopCircle,
  XCircle,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { apiClient } from "@/lib/api-client";
import { subscribeMockStore } from "@/lib/mock-store";
import type { Scan, ScanStatus } from "@/lib/types";
import { cn, formatDuration, formatRelativeTime } from "@/lib/utils";

type SortMode = "newest" | "oldest" | "score_asc" | "issues_desc";

function totalIssuesForScan(sc: Scan): number {
  const c = sc.summaryStats?.severityCounts;
  if (!c) return 0;
  return (c.critical ?? 0) + (c.high ?? 0) + (c.medium ?? 0) + (c.low ?? 0) + (c.info ?? 0);
}

function StatusPill({ status }: { status: ScanStatus }) {
  if (status === "completed") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#bbf7d0] bg-[#f0fdf4] px-2.5 py-0.5 text-[11px] font-semibold text-[#15803d]">
        <CheckCircle2 className="h-3 w-3" />
        Completed
      </span>
    );
  }
  if (status === "running" || status === "queued") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#ecc5b8] bg-[#fcf4f1] px-2.5 py-0.5 text-[11px] font-semibold text-[#d95d39]">
        <Loader2 className="h-3 w-3 animate-spin" />
        {status === "queued" ? "Queued" : "Running"}
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#fecaca] bg-[#fef2f2] px-2.5 py-0.5 text-[11px] font-semibold text-[#b91c1c]">
        <XCircle className="h-3 w-3" />
        Failed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e4e6ec] bg-[#f9f9fb] px-2.5 py-0.5 text-[11px] font-semibold text-[#60646c]">
      Cancelled
    </span>
  );
}

function ScoreBadge({ scan }: { scan: Scan }) {
  if (scan.status !== "completed") {
    return <span className="text-xs text-[#8b8d98]">—</span>;
  }
  const color =
    scan.riskScore >= 80
      ? "border-[#bbf7d0] bg-[#f0fdf4] text-[#15803d]"
      : scan.riskScore >= 55
        ? "border-[#fde68a] bg-[#fffbeb] text-[#b45309]"
        : "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-xs font-semibold tabular-nums",
        color
      )}
    >
      {scan.riskScore}/100
      <span className="opacity-75">({scan.riskGrade})</span>
    </span>
  );
}

function ScansContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [scans, setScans] = useState<Scan[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(searchParams.get("q") ?? "");
  const [statusFilter, setStatusFilter] = useState<"all" | ScanStatus>("all");
  const [sortBy, setSortBy] = useState<SortMode>("newest");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = async () => {
    try {
      const list = await apiClient.listScans();
      setScans(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load scans.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    return subscribeMockStore(() => {
      load();
    });
  }, []);

  const hasRunning = scans.some((s) => s.status === "running" || s.status === "queued");
  useEffect(() => {
    if (!hasRunning) return;
    const t = window.setInterval(() => {
      load();
    }, 3000);
    return () => window.clearInterval(t);
  }, [hasRunning]);

  const completedCount = scans.filter((s) => s.status === "completed").length;
  const runningCount = scans.filter(
    (s) => s.status === "running" || s.status === "queued"
  ).length;
  const failedCount = scans.filter((s) => s.status === "failed").length;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = scans.filter((sc) => {
      if (statusFilter !== "all") {
        if (statusFilter === "running") {
          if (sc.status !== "running" && sc.status !== "queued") return false;
        } else if (sc.status !== statusFilter) {
          return false;
        }
      }
      if (q) {
        return (
          sc.targetDomain.toLowerCase().includes(q) ||
          sc.targetUrl.toLowerCase().includes(q)
        );
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === "oldest") {
        return new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime();
      }
      if (sortBy === "score_asc") {
        return (a.riskScore ?? 999) - (b.riskScore ?? 999);
      }
      if (sortBy === "issues_desc") {
        return totalIssuesForScan(b) - totalIssuesForScan(a);
      }
      return new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime();
    });
  }, [scans, search, statusFilter, sortBy]);

  const handleRunAgain = async (sc: Scan) => {
    setError("");
    setBusyId(sc.id);
    try {
      const next = await apiClient.startScan(sc.targetId, sc.profile);
      router.push(`/scans/${next.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not restart scan.");
      setBusyId(null);
    }
  };

  const handleCancel = async (sc: Scan) => {
    setError("");
    setBusyId(sc.id);
    try {
      await apiClient.cancelScan(sc.id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not cancel scan.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <AppShell
      title="Scans"
      subtitle="Every scan run in this workspace, with status, score and findings."
      breadcrumb="Scans"
      actions={
        <Link
          href="/targets/new"
          className="xz-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs"
        >
          <Plus className="h-3.5 w-3.5" />
          New scan
        </Link>
      }
    >
      {/* Compact 4-Metric Bar */}
      <section className="mb-5 grid grid-cols-2 divide-y divide-[#e4e6ec] overflow-hidden rounded-xl border border-[#e4e6ec] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="px-5 py-3.5">
          <div className="text-xs font-medium text-[#60646c]">Total scans</div>
          <div className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-strong)] tabular-nums">
            {scans.length}
          </div>
        </div>
        <div className="px-5 py-3.5">
          <div className="text-xs font-medium text-[#60646c]">Completed</div>
          <div className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-strong)] tabular-nums">
            {completedCount}
          </div>
        </div>
        <div className="px-5 py-3.5">
          <div className="text-xs font-medium text-[#60646c]">Running now</div>
          <div className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-strong)] tabular-nums">
            {runningCount}
          </div>
        </div>
        <div className="px-5 py-3.5">
          <div className="text-xs font-medium text-[#60646c]">Failed</div>
          <div
            className={`mt-1 text-2xl font-semibold tracking-tight tabular-nums ${
              failedCount > 0 ? "text-[#b42318]" : "text-[var(--text-strong)]"
            }`}
          >
            {failedCount}
          </div>
        </div>
      </section>

      {error && (
        <div className="xz-notice-danger mb-4 px-4 py-2.5 text-xs">{error}</div>
      )}

      {/* Clean Search, Status & Sort Toolbar */}
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8b8d98]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by domain..."
              className="xz-input w-full py-1.5 pl-8 pr-3 text-xs"
            />
          </div>

          <div className="inline-flex rounded-lg border border-[#e4e6ec] bg-[#f9f9fb] p-0.5 text-xs font-medium">
            {(
              [
                { id: "all", label: "All" },
                { id: "completed", label: "Completed" },
                { id: "running", label: "Running" },
                { id: "failed", label: "Failed" },
                { id: "cancelled", label: "Cancelled" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={cn(
                  "rounded-md px-2.5 py-1 transition-colors",
                  statusFilter === tab.id
                    ? "bg-white font-semibold text-[#15191e] shadow-[0_1px_2px_rgba(15,23,42,0.06)]"
                    : "text-[#60646c] hover:text-[#15191e]"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 sm:justify-end">
          <select
            aria-label="Sort scans"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortMode)}
            className="xz-input px-3 py-1.5 text-xs"
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="score_asc">Lowest score first</option>
            <option value="issues_desc">Most issues first</option>
          </select>
          <span className="font-mono text-xs text-[#60646c]">
            {filtered.length} of {scans.length}
          </span>
        </div>
      </div>

      {/* Scan History Table */}
      <div className="overflow-hidden rounded-xl border border-[#e4e6ec] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        {loading ? (
          <div className="flex items-center justify-center gap-2 px-6 py-14 text-xs text-[#60646c]">
            <Loader2 className="h-4 w-4 animate-spin text-[#d95d39]" />
            Loading scan history...
          </div>
        ) : scans.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <Activity className="mx-auto h-7 w-7 text-[#8b8d98]" />
            <h3 className="mt-3 text-sm font-semibold text-[#15191e]">
              No scans yet
            </h3>
            <p className="mt-1 text-xs text-[#60646c]">
              Add and verify a target, then run your first scan.
            </p>
            <Link
              href="/targets/new"
              className="xz-btn mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              Start your first scan
            </Link>
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-[#60646c]">
            No scans match your current search or filter.
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setStatusFilter("all");
              }}
              className="ml-2 font-semibold text-[#d95d39] hover:underline"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[740px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[#e4e6ec] bg-[#f9f9fb] text-[11px] font-semibold uppercase tracking-wider text-[#60646c]">
                  <th className="px-5 py-3">Target</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Health Score</th>
                  <th className="px-4 py-3">Issues Found</th>
                  <th className="px-4 py-3">Duration</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f3f3f7] text-[13px]">
                {filtered.map((sc) => {
                  const totalIssues = totalIssuesForScan(sc);
                  const urgent =
                    (sc.summaryStats?.severityCounts?.critical ?? 0) +
                    (sc.summaryStats?.severityCounts?.high ?? 0);
                  const isRunning =
                    sc.status === "running" || sc.status === "queued";
                  const isBusy = busyId === sc.id;

                  return (
                    <tr
                      key={sc.id}
                      className="transition-colors hover:bg-[#f9f9fb]"
                    >
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-[#15191e]">
                          {sc.targetDomain}
                        </div>
                        <div className="mt-0.5 text-[11.5px] text-[#60646c]">
                          {new Date(sc.startedAt).toLocaleDateString()} ·{" "}
                          {formatRelativeTime(sc.startedAt)}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusPill status={sc.status} />
                      </td>
                      <td className="px-4 py-3.5">
                        <ScoreBadge scan={sc} />
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        {sc.status !== "completed" ? (
                          <span className="text-[#8b8d98]">—</span>
                        ) : totalIssues === 0 ? (
                          <span className="font-medium text-[#15803d]">
                            0 issues
                          </span>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold text-[#15191e]">
                              {totalIssues} issue{totalIssues === 1 ? "" : "s"}
                            </span>
                            {urgent > 0 && (
                              <span className="rounded bg-[#fef2f2] px-1.5 py-0.5 text-[10.5px] font-semibold text-[#b91c1c]">
                                {urgent} urgent
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-[#60646c]">
                        {formatDuration(sc.durationSec)}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-2">
                          {sc.status === "completed" && (
                            <Link
                              href={`/scans/${sc.id}/report`}
                              className="xz-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                            >
                              <FileBarChart2 className="h-3.5 w-3.5" />
                              View report
                            </Link>
                          )}

                          {isRunning ? (
                            <>
                              <Link
                                href={`/scans/${sc.id}`}
                                className="xz-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                              >
                                Live Progress
                              </Link>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleCancel(sc)}
                                className="xz-btn-danger inline-flex items-center gap-1 px-2.5 py-1.5 text-xs disabled:opacity-50"
                              >
                                <StopCircle className="h-3.5 w-3.5" />
                                Cancel
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleRunAgain(sc)}
                                title="Run this scan again"
                                className="xz-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs disabled:opacity-50"
                              >
                                <RotateCw className={cn("h-3.5 w-3.5 text-[#60646c]", isBusy && "animate-spin")} />
                                Run again
                              </button>
                              <Link
                                href={`/scans/${sc.id}`}
                                className="text-xs font-medium text-[#60646c] hover:text-[#15191e]"
                              >
                                Details
                              </Link>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  );
}

export default function ScansPage() {
  return (
    <Suspense
      fallback={
        <AppShell title="Scans" breadcrumb="Scans">
          <div className="xz-panel p-8 text-xs text-[#60646c]">
            Loading scans...
          </div>
        </AppShell>
      }
    >
      <ScansContent />
    </Suspense>
  );
}
