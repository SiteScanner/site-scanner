"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  Download,
  FileJson,
  FileSearch,
  List,
  Search,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import {
  AdminDrawer,
  AdminEmptyState,
  AdminKpiCard,
} from "@/components/admin/admin-ui";
import { apiClient } from "@/lib/api-client";
import { subscribeMockStore } from "@/lib/mock-store";
import type { AuditLogEntry } from "@/lib/types";
import { cn, formatRelativeTime } from "@/lib/utils";

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function AdminAuditLogsPage() {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [search, setSearch] = useState("");
  const [sevFilter, setSevFilter] = useState<
    "all" | "info" | "warning" | "critical"
  >("all");
  const [viewMode, setViewMode] = useState<"table" | "timeline">("table");
  const [selectedLog, setSelectedLog] = useState<AuditLogEntry | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const load = async () => {
    setLogs(await apiClient.listAuditLogs());
  };

  useEffect(() => {
    load();
    return subscribeMockStore(() => {
      load();
    });
  }, []);

  const criticalCount = logs.filter((l) => l.severity === "critical").length;
  const warningCount = logs.filter((l) => l.severity === "warning").length;
  const uniqueActors = useMemo(
    () => new Set(logs.map((l) => l.actorEmail)).size,
    [logs]
  );

  const filtered = useMemo(() => {
    return logs.filter((entry) => {
      if (sevFilter !== "all" && entry.severity !== sevFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          entry.action.toLowerCase().includes(q) ||
          entry.actorEmail.toLowerCase().includes(q) ||
          entry.target.toLowerCase().includes(q) ||
          entry.orgName.toLowerCase().includes(q) ||
          entry.ipAddress.includes(q)
        );
      }
      return true;
    });
  }, [logs, sevFilter, search]);

  const handleExportJson = () => {
    triggerDownload(
      `sentinelscan-audit-logs-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(filtered, null, 2),
      "application/json"
    );
  };

  const handleExportCsv = () => {
    const header = [
      "id",
      "timestamp",
      "severity",
      "action",
      "actorEmail",
      "actorRole",
      "orgName",
      "target",
      "ipAddress",
    ];
    const rows = filtered.map((e) =>
      [
        e.id,
        e.timestamp,
        e.severity,
        e.action,
        e.actorEmail,
        e.actorRole,
        e.orgName,
        e.target,
        e.ipAddress,
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(",")
    );
    triggerDownload(
      `sentinelscan-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`,
      [header.join(","), ...rows].join("\n"),
      "text/csv"
    );
  };

  const handleCopyJson = async (entry: AuditLogEntry) => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(entry, null, 2));
      setCopiedId(entry.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <AdminShell
      title="Global audit logs"
      subtitle="Immutable SOC2-ready forensic trail of all Super Admin actions, tenant domain verifications, RBAC mutations, and guardrail triggers."
      breadcrumb="Audit Logs"
      actions={
        <>
          <button
            type="button"
            onClick={handleExportCsv}
            className="xz-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="xz-btn inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
          >
            <FileJson className="h-3.5 w-3.5" />
            Export JSON
          </button>
        </>
      }
    >
      {/* 1. Forensic KPI Strip */}
      <section className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <AdminKpiCard
          icon={FileSearch}
          iconBg="#15191e"
          label="Recorded events"
          value={logs.length}
          hint="Tamper-evident append-only ledger"
          tag={
            <span className="inline-flex items-center gap-1 rounded-full bg-[#ebf9f2] px-2.5 py-1 text-[11px] font-semibold text-[#0e6b45]">
              <ShieldCheck className="h-3 w-3" />
              Immutable
            </span>
          }
        />
        <AdminKpiCard
          icon={ShieldAlert}
          iconBg="#c42300"
          label="Critical alerts"
          value={criticalCount}
          hint="Suspensions, kill-switches & blocks"
        />
        <AdminKpiCard
          icon={AlertTriangle}
          iconBg="#d97706"
          label="Warnings"
          value={warningCount}
          hint="RBAC updates & plan overrides"
        />
        <AdminKpiCard
          icon={Users}
          iconBg="#2c323b"
          label="Distinct actors"
          value={uniqueActors}
          hint="Admins & workspace operators"
        />
      </section>

      {/* 2. Search, Severity Facets & View Mode Toggle */}
      <section className="xz-panel mb-5 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8b8d98]" />
            <input
              type="text"
              placeholder="Search actor, action, org, target, or IP..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="xz-input w-full py-2 pl-9 pr-3 text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex rounded-full bg-[var(--surface-sunken)] p-1 text-[11.5px] font-semibold">
              {(["all", "critical", "warning", "info"] as const).map((sev) => (
                <button
                  key={sev}
                  type="button"
                  onClick={() => setSevFilter(sev)}
                  className={cn(
                    "rounded-full px-3 py-1 capitalize transition",
                    sevFilter === sev
                      ? "bg-white text-[#15191e] shadow-xs"
                      : "text-[#60646c] hover:text-[#15191e]"
                  )}
                >
                  {sev}
                </button>
              ))}
            </div>

            <div className="inline-flex rounded-full border border-[#e4e6ec] bg-white p-0.5 text-[11.5px] font-semibold">
              <button
                type="button"
                onClick={() => setViewMode("table")}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-3 py-1 transition",
                  viewMode === "table"
                    ? "bg-[#15191e] text-white"
                    : "text-[#60646c] hover:text-[#15191e]"
                )}
              >
                <List className="h-3 w-3" />
                Table
              </button>
              <button
                type="button"
                onClick={() => setViewMode("timeline")}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-3 py-1 transition",
                  viewMode === "timeline"
                    ? "bg-[#15191e] text-white"
                    : "text-[#60646c] hover:text-[#15191e]"
                )}
              >
                <Clock className="h-3 w-3" />
                Timeline
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Audit Stream (Table or Timeline) */}
      <section className="xz-panel overflow-hidden">
        {filtered.length === 0 ? (
          <AdminEmptyState
            icon={FileSearch}
            title="No audit events match"
            description="Broaden your search query or reset the severity filter to view all forensic records."
            action={
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setSevFilter("all");
                }}
                className="xz-btn-secondary px-4 py-1.5 text-xs"
              >
                Reset filters
              </button>
            }
          />
        ) : viewMode === "table" ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#e4e6ec] bg-[#f9f9fb]">
                  <th className="xz-th px-5 py-3.5">Timestamp</th>
                  <th className="xz-th px-4 py-3.5">Action</th>
                  <th className="xz-th px-4 py-3.5">Actor</th>
                  <th className="xz-th px-4 py-3.5">Organization</th>
                  <th className="xz-th px-4 py-3.5">Target / Details</th>
                  <th className="xz-th px-5 py-3.5 text-right">IP Address</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--divider)]">
                {filtered.map((entry) => (
                  <tr
                    key={entry.id}
                    onClick={() => setSelectedLog(entry)}
                    className="cursor-pointer transition-colors hover:bg-[#f9f9fb]"
                  >
                    <td className="px-5 py-3.5 font-mono text-[11px] text-[#60646c]">
                      <div className="font-medium text-[#15191e]">
                        {formatRelativeTime(entry.timestamp)}
                      </div>
                      <div className="text-[10.5px] text-[#8b8d98]">
                        {new Date(entry.timestamp).toLocaleTimeString()}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-semibold",
                          entry.severity === "critical"
                            ? "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]"
                            : entry.severity === "warning"
                              ? "border-[#fde68a] bg-[#fffbeb] text-[#b45309]"
                              : "border-[#f2d6cc] bg-[#fcf4f1] text-[#d95d39]"
                        )}
                      >
                        {entry.action}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-[#15191e]">
                        {entry.actorEmail}
                      </div>
                      <div className="text-[10.5px] text-[#60646c]">
                        {entry.actorRole}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 font-medium text-[#2a2f36]">
                      {entry.orgName}
                    </td>
                    <td className="max-w-xs truncate px-4 py-3.5 font-mono text-[11px] text-[#475569]">
                      {entry.target}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono text-[11px] text-[#60646c]">
                      {entry.ipAddress}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-6">
            <div className="relative space-y-4 before:absolute before:bottom-2 before:left-[11px] before:top-2 before:w-px before:bg-[#e4e6ec]">
              {filtered.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => setSelectedLog(entry)}
                  className="relative flex w-full items-start gap-4 rounded-xl border border-transparent p-2.5 text-left transition hover:border-[#e4e6ec] hover:bg-[#f9f9fb]"
                >
                  <span
                    className={cn(
                      "relative z-10 mt-1.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full ring-4 ring-white",
                      entry.severity === "critical"
                        ? "bg-[#dc2626]"
                        : entry.severity === "warning"
                          ? "bg-[#d97706]"
                          : "bg-[#d95d39]"
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md border border-[#e4e6ec] bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-[#15191e]">
                          {entry.action}
                        </span>
                        <span className="text-xs font-semibold text-[#15191e]">
                          {entry.orgName}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-[#60646c]">
                        {new Date(entry.timestamp).toLocaleString()}
                      </span>
                    </div>
                    <p className="mt-1 truncate font-mono text-[11.5px] text-[#475569]">
                      {entry.target}
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-[#8b8d98]">
                      Actor: {entry.actorEmail} ({entry.actorRole}) · IP{" "}
                      {entry.ipAddress}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 4. Forensic Inspector Slide-Over Drawer */}
      <AdminDrawer
        open={Boolean(selectedLog)}
        onClose={() => setSelectedLog(null)}
        title={selectedLog?.action ?? "Audit Record"}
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
              {selectedLog.severity} severity
            </span>
          )
        }
        footer={
          selectedLog && (
            <button
              type="button"
              onClick={() => handleCopyJson(selectedLog)}
              className="xz-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs"
            >
              {copiedId === selectedLog.id ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Copied JSON
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy forensic JSON
                </>
              )}
            </button>
          )
        }
      >
        {selectedLog && (
          <div className="space-y-5 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-[#e4e6ec] bg-[#f9f9fb] p-3.5">
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#8b8d98]">
                  Actor identity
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
                  Tenant &amp; source IP
                </div>
                <div className="mt-1 font-semibold text-[#15191e]">
                  {selectedLog.orgName}
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-[#60646c]">
                  {selectedLog.ipAddress}
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[#e4e6ec] p-4">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#8b8d98]">
                Target resource / details
              </div>
              <div className="mt-1.5 break-all font-mono text-[12px] font-medium text-[#15191e]">
                {selectedLog.target}
              </div>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-[#bbf7d0] bg-[#ebf9f2] px-4 py-3 text-[#0e6b45]">
              <div className="flex items-center gap-2 font-semibold">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                Ledger integrity verified
              </div>
              <span className="font-mono text-[10.5px]">
                id:{selectedLog.id}
              </span>
            </div>

            <div>
              <div className="mb-2 text-[10.5px] font-semibold uppercase tracking-wider text-[#8b8d98]">
                Raw forensic JSON payload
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
