"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { StopCircle } from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import {
  ProfileBadge,
  RiskGradeBadge,
  ScanStatusBadge,
} from "@/components/ui/badges";
import { apiClient } from "@/lib/api-client";
import { subscribeMockStore } from "@/lib/mock-store";
import type { Scan } from "@/lib/types";
import { formatDuration, formatRelativeTime } from "@/lib/utils";

export default function AdminGlobalScansPage() {
  const [scans, setScans] = useState<Scan[]>([]);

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

  return (
    <AdminShell
      title="Global scan fleet"
      subtitle="Monitor active and completed deterministic scans across all organizations with emergency kill switch."
      breadcrumb="Global Scans"
      actions={
        <span className="rounded-md border border-[#e2e8f0] bg-white px-3 py-1.5 font-mono text-xs text-[#475569]">
          Running now: <strong className="text-[#2457ff]">{runningCount}</strong>
        </span>
      }
    >
      <div className="xz-panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[11px] font-semibold uppercase tracking-wider text-[#64748b]">
                <th className="px-5 py-3">Target &amp; Scan ID</th>
                <th className="px-4 py-3">Profile</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Progress</th>
                <th className="px-4 py-3">Grade</th>
                <th className="px-4 py-3">Duration</th>
                <th className="px-5 py-3 text-right">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f1f5f9]">
              {scans.map((sc) => (
                <tr key={sc.id} className="hover:bg-[#f8fafc]">
                  <td className="px-5 py-3.5">
                    <div className="font-semibold text-[#0a1033]">
                      {sc.targetDomain}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-[#64748b]">
                      {sc.id} · {formatRelativeTime(sc.startedAt)}
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    <ProfileBadge profile={sc.profile} />
                  </td>
                  <td className="px-4 py-3.5">
                    <ScanStatusBadge status={sc.status} />
                  </td>
                  <td className="px-4 py-3.5 font-mono text-[#334155]">
                    {sc.progressPct}%
                  </td>
                  <td className="px-4 py-3.5">
                    <RiskGradeBadge
                      grade={sc.status === "completed" ? sc.riskGrade : null}
                    />
                  </td>
                  <td className="px-4 py-3.5 font-mono text-[#64748b]">
                    {formatDuration(sc.durationSec)}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <div className="inline-flex items-center gap-2">
                      {sc.status === "running" && (
                        <button
                          type="button"
                          onClick={() => apiClient.cancelScan(sc.id)}
                          className="xz-btn-danger inline-flex items-center gap-1 px-2.5 py-1 text-[11.5px]"
                        >
                          <StopCircle className="h-3.5 w-3.5" />
                          Kill scan
                        </button>
                      )}
                      <Link
                        href={`/scans/${sc.id}`}
                        className="xz-btn-secondary px-2.5 py-1 text-[11.5px]"
                      >
                        Logs
                      </Link>
                      {sc.status === "completed" && (
                        <Link
                          href={`/scans/${sc.id}/report`}
                          className="xz-btn px-2.5 py-1 text-[11.5px]"
                        >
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
      </div>
    </AdminShell>
  );
}
