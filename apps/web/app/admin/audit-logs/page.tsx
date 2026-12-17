"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import { apiClient } from "@/lib/api-client";
import { subscribeMockStore } from "@/lib/mock-store";
import type { AuditLogEntry } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function AdminAuditLogsPage() {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [search, setSearch] = useState("");
  const [sevFilter, setSevFilter] = useState<
    "all" | "info" | "warning" | "critical"
  >("all");

  const load = async () => {
    setLogs(await apiClient.listAuditLogs());
  };

  useEffect(() => {
    load();
    return subscribeMockStore(() => {
      load();
    });
  }, []);

  const filtered = logs.filter((entry) => {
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

  return (
    <AdminShell
      title="Global audit logs"
      subtitle="Immutable forensic trail of all Super Admin actions, tenant domain verifications, RBAC changes, and guardrail triggers."
      breadcrumb="Audit Logs"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94a3b8]" />
          <input
            type="text"
            placeholder="Search actor, action, org, target, or IP..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="xz-input w-full py-1.5 pl-8 pr-3 text-xs"
          />
        </div>

        <select
          value={sevFilter}
          onChange={(e) =>
            setSevFilter(
              e.target.value as "all" | "info" | "warning" | "critical"
            )
          }
          className="xz-input px-3 py-1.5 text-xs"
        >
          <option value="all">All severities</option>
          <option value="info">Info</option>
          <option value="warning">Warning</option>
          <option value="critical">Critical</option>
        </select>
      </div>

      <div className="xz-panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[11px] font-semibold uppercase tracking-wider text-[#64748b]">
                <th className="px-5 py-3">Timestamp</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Organization</th>
                <th className="px-4 py-3">Target / Details</th>
                <th className="px-5 py-3 text-right">IP Address</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f1f5f9]">
              {filtered.map((entry) => (
                <tr key={entry.id} className="hover:bg-[#f8fafc]">
                  <td className="px-5 py-3 font-mono text-[11px] text-[#64748b]">
                    {new Date(entry.timestamp).toLocaleString()}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-semibold",
                        entry.severity === "critical"
                          ? "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]"
                          : entry.severity === "warning"
                            ? "border-[#fde68a] bg-[#fffbeb] text-[#b45309]"
                            : "border-[#dde5ff] bg-[#eef2ff] text-[#2457ff]"
                      )}
                    >
                      {entry.action}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-[#0a1033]">
                      {entry.actorEmail}
                    </div>
                    <div className="text-[10.5px] text-[#64748b]">
                      {entry.actorRole}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-[#334155]">{entry.orgName}</td>
                  <td className="max-w-xs truncate px-4 py-3 font-mono text-[11px] text-[#475569]">
                    {entry.target}
                  </td>
                  <td className="px-5 py-3 text-right font-mono text-[11px] text-[#64748b]">
                    {entry.ipAddress}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AdminShell>
  );
}
