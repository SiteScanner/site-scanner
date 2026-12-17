"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  FileBarChart2,
  Globe,
  History,
  Loader2,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { apiClient } from "@/lib/api-client";
import { subscribeMockStore } from "@/lib/mock-store";
import type { Target } from "@/lib/types";
import { cn, formatRelativeTime } from "@/lib/utils";

export default function TargetsPage() {
  const router = useRouter();
  const [targets, setTargets] = useState<Target[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState<"all" | "active" | "pending">(
    "all"
  );
  const [launchingId, setLaunchingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = async () => {
    try {
      setTargets(await apiClient.listTargets());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load targets.");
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

  const activeCount = targets.filter((t) => t.isVerified).length;
  const scannedCount = targets.filter((t) => Boolean(t.lastScanId)).length;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return targets.filter((t) => {
      if (filterStatus === "active" && !t.isVerified) return false;
      if (filterStatus === "pending" && t.isVerified) return false;
      if (q) {
        return (
          t.domain.toLowerCase().includes(q) ||
          t.rootUrl.toLowerCase().includes(q) ||
          (t.label ?? "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [targets, search, filterStatus]);

  const handleStartScan = async (target: Target) => {
    setError("");
    setLaunchingId(target.id);
    try {
      const scan = await apiClient.startScan(target.id, "deep");
      router.push(`/scans/${scan.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to start scan.");
      setLaunchingId(null);
    }
  };

  const handleVerify = async (target: Target) => {
    setError("");
    try {
      await apiClient.verifyTarget(target.id, "dns_txt");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Verification failed.");
    }
  };

  const handleDelete = async (targetId: string) => {
    setError("");
    setDeletingId(targetId);
    try {
      await apiClient.deleteTarget(targetId);
      setConfirmDeleteId(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove target.");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <AppShell
      title="Targets"
      subtitle="Domains you have verified and can scan, with their latest score and open issues."
      breadcrumb="Targets"
      actions={
        <Link
          href="/targets/new"
          className="xz-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs"
        >
          <Plus className="h-3.5 w-3.5" />
          Add target
        </Link>
      }
    >
      {/* Compact 3-Metric Strip */}
      <section className="mb-5 grid grid-cols-1 divide-y divide-[#e2e8f0] overflow-hidden rounded-xl border border-[#e2e8f0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="px-5 py-3.5">
          <div className="text-xs font-medium text-[#64748b]">Total targets</div>
          <div className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-strong)] tabular-nums">
            {targets.length}
          </div>
        </div>
        <div className="px-5 py-3.5">
          <div className="text-xs font-medium text-[#64748b]">Ready to scan</div>
          <div className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-strong)] tabular-nums">
            {activeCount}
          </div>
        </div>
        <div className="px-5 py-3.5">
          <div className="text-xs font-medium text-[#64748b]">With recent scans</div>
          <div className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-strong)] tabular-nums">
            {scannedCount}
          </div>
        </div>
      </section>

      {error && (
        <div className="xz-notice-danger mb-4 px-4 py-2.5 text-xs">{error}</div>
      )}

      {/* Search & Status Toolbar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94a3b8]" />
          <input
            type="text"
            placeholder="Search targets..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="xz-input w-full py-1.5 pl-8 pr-3 text-xs"
          />
        </div>

        <div className="flex items-center gap-3">
          <div className="inline-flex rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-0.5 text-xs font-medium">
            {(
              [
                { id: "all", label: "All" },
                { id: "active", label: "Active" },
                { id: "pending", label: "Needs verification" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterStatus(tab.id)}
                className={cn(
                  "rounded-md px-3 py-1 transition-colors",
                  filterStatus === tab.id
                    ? "bg-white font-semibold text-[#0a1033] shadow-[0_1px_2px_rgba(15,23,42,0.06)]"
                    : "text-[#64748b] hover:text-[#0a1033]"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <span className="font-mono text-xs text-[#64748b]">
            {filtered.length} target{filtered.length === 1 ? "" : "s"}
          </span>
        </div>
      </div>

      {/* Targets table */}
      <div className="overflow-hidden rounded-xl border border-[#e2e8f0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        {loading ? (
          <div className="flex items-center justify-center gap-2 px-6 py-14 text-xs text-[#64748b]">
            <Loader2 className="h-4 w-4 animate-spin text-[#2457ff]" />
            Loading targets...
          </div>
        ) : targets.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <Globe className="mx-auto h-7 w-7 text-[#94a3b8]" />
            <h3 className="mt-3 text-sm font-semibold text-[#0a1033]">
              No targets yet
            </h3>
            <p className="mt-1 text-xs text-[#64748b]">
              Add a domain and verify you own it. Then you can run your first scan.
            </p>
            <Link
              href="/targets/new"
              className="xz-btn mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              Add your first target
            </Link>
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-[#64748b]">
            No targets match your search or filter.
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setFilterStatus("all");
              }}
              className="ml-2 font-semibold text-[#2457ff] hover:underline"
            >
              Clear filters
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[11px] font-semibold uppercase tracking-wider text-[#64748b]">
                  <th className="px-5 py-3">Target</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Latest Score</th>
                  <th className="px-4 py-3">Open Issues</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f1f5f9] text-[13px]">
                {filtered.map((t) => {
                  const isLaunching = launchingId === t.id;
                  const isConfirming = confirmDeleteId === t.id;
                  const isDeleting = deletingId === t.id;
                  const scoreColor =
                    t.lastRiskScore == null
                      ? ""
                      : t.lastRiskScore >= 80
                        ? "border-[#bbf7d0] bg-[#f0fdf4] text-[#15803d]"
                        : t.lastRiskScore >= 55
                          ? "border-[#fde68a] bg-[#fffbeb] text-[#b45309]"
                          : "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]";

                  return (
                    <tr
                      key={t.id}
                      className="transition-colors hover:bg-[#f8fafc]"
                    >
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-[#0a1033]">
                          {t.label && t.label !== t.domain ? t.label : t.domain}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11.5px] text-[#64748b]">
                          <a
                            href={t.rootUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-[#2457ff] hover:underline"
                          >
                            {t.rootUrl}
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                          <span>·</span>
                          <span>Added {formatRelativeTime(t.createdAt)}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        {t.isVerified ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#bbf7d0] bg-[#f0fdf4] px-2.5 py-0.5 text-[11px] font-semibold text-[#15803d]">
                            <CheckCircle2 className="h-3 w-3" />
                            Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#fde68a] bg-[#fffbeb] px-2.5 py-0.5 text-[11px] font-semibold text-[#b45309]">
                            <Clock className="h-3 w-3" />
                            Needs verification
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        {t.lastRiskScore != null && t.lastRiskGrade ? (
                          <span
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-xs font-semibold tabular-nums",
                              scoreColor
                            )}
                          >
                            {t.lastRiskScore}/100 ({t.lastRiskGrade})
                          </span>
                        ) : (
                          <span className="text-xs text-[#94a3b8]">
                            Not scanned yet
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        {!t.lastScanId ? (
                          <span className="text-[#94a3b8]">—</span>
                        ) : t.openFindingsCount === 0 ? (
                          <span className="font-medium text-[#15803d]">
                            0 issues
                          </span>
                        ) : (
                          <span className="font-semibold text-[#0a1033]">
                            {t.openFindingsCount} issue
                            {t.openFindingsCount === 1 ? "" : "s"}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        {isConfirming ? (
                          <div className="inline-flex items-center gap-2 rounded-lg border border-[#fecaca] bg-[#fef2f2] px-2.5 py-1 text-xs">
                            <span className="font-medium text-[#991b1b]">
                              Remove target?
                            </span>
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => handleDelete(t.id)}
                              className="font-semibold text-[#dc2626] hover:underline disabled:opacity-50"
                            >
                              {isDeleting ? "Removing..." : "Yes, remove"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="text-[#64748b] hover:text-[#0a1033]"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-2">
                            {t.isVerified ? (
                              <button
                                type="button"
                                disabled={isLaunching}
                                onClick={() => handleStartScan(t)}
                                className="xz-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                              >
                                {isLaunching ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Play className="h-3.5 w-3.5" />
                                )}
                                Scan
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleVerify(t)}
                                className="xz-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                              >
                                <ShieldCheck className="h-3.5 w-3.5 text-[#16a34a]" />
                                Verify
                              </button>
                            )}

                            {t.lastScanId && (
                              <Link
                                href={`/scans/${t.lastScanId}/report`}
                                className="xz-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs"
                              >
                                <FileBarChart2 className="h-3.5 w-3.5 text-[#64748b]" />
                                Report
                              </Link>
                            )}

                            <Link
                              href={`/scans?q=${encodeURIComponent(t.domain)}`}
                              title="View scan history"
                              className="rounded-md p-1.5 text-[#64748b] transition hover:bg-[#f1f5f9] hover:text-[#0a1033]"
                            >
                              <History className="h-3.5 w-3.5" />
                            </Link>

                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(t.id)}
                              title="Remove target"
                              className="rounded-md p-1.5 text-[#94a3b8] transition hover:bg-[#fef2f2] hover:text-[#dc2626]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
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
