"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Activity, ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { ReportView } from "@/components/report/report-view";
import { apiClient } from "@/lib/api-client";
import { subscribeMockStore } from "@/lib/mock-store";
import type {
  CoverageEntry,
  DiscoveredAsset,
  Finding,
  FindingStatus,
  PerformanceMetric,
  Scan,
  TeamMember,
  TestCaseResult,
} from "@/lib/types";

function ScanReportContent() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const scanId = params?.id ?? "scan_acme_001";

  const [scan, setScan] = useState<Scan | null | undefined>(undefined);
  const [allCompletedScans, setAllCompletedScans] = useState<Scan[]>([]);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [assets, setAssets] = useState<DiscoveredAsset[]>([]);
  const [coverage, setCoverage] = useState<CoverageEntry[]>([]);
  const [testCases, setTestCases] = useState<TestCaseResult[]>([]);
  const [performance, setPerformance] = useState<PerformanceMetric[]>([]);
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);

  const load = async () => {
    try {
      const [allScans, m] = await Promise.all([
        apiClient.listScans(),
        apiClient.listTeamMembers(),
      ]);
      const completed = allScans.filter((x) => x.status === "completed");
      setAllCompletedScans(completed);
      setTeamMembers(m);

      let sc = await apiClient.getScan(scanId);
      if (!sc && (scanId === "latest" || scanId === "scan_acme_001")) {
        const fallback = completed[0] ?? allScans[0];
        if (fallback) {
          const qs = searchParams.toString();
          router.replace(
            `/scans/${fallback.id}/report${qs ? `?${qs}` : ""}`
          );
          return;
        }
      }
      if (!sc) {
        setScan(null);
        setFindings([]);
        setAssets([]);
        return;
      }

      const [f, a, cov, tcs, perf] = await Promise.all([
        apiClient.getScanFindings(sc.id),
        apiClient.getScanAssets(sc.id),
        apiClient.getScanCoverage(sc.id).catch(() => []),
        apiClient.getScanTestCases(sc.id).catch(() => []),
        apiClient.getScanPerformance(sc.id).catch(() => []),
      ]);
      setScan(sc);
      setFindings(f);
      setAssets(a);
      setCoverage(cov);
      setTestCases(tcs);
      setPerformance(perf);
    } catch {
      setScan(null);
      setFindings([]);
      setAssets([]);
    }
  };

  useEffect(() => {
    load();
    return subscribeMockStore(() => {
      load();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanId]);

  const handleUpdateFinding = async (
    id: string,
    patch: { status?: FindingStatus; notes?: string; assigneeId?: string | null }
  ) => {
    await apiClient.updateFinding(id, patch);
    await load();
  };

  if (scan === undefined) {
    return (
      <AppShell title="Security report" breadcrumb="Reports">
        <div className="xz-panel p-8 text-xs text-[#60646c]">
          Loading security report...
        </div>
      </AppShell>
    );
  }

  if (scan === null) {
    return (
      <AppShell title="Report not found" breadcrumb="Reports">
        <div className="xz-panel space-y-4 p-8">
          <p className="text-sm text-[#475569]">
            We could not locate scan{" "}
            <code className="font-mono">{scanId}</code>.
          </p>
          <Link
            href="/scans"
            className="xz-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to scans
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell
      title="Security report"
      subtitle={`Findings for ${scan.targetDomain}, ranked by priority with fixes for each.`}
      breadcrumb="Reports"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {allCompletedScans.length > 1 && (
            <select
              aria-label="Switch security report"
              value={scan.id}
              onChange={(e) => router.push(`/scans/${e.target.value}/report`)}
              className="xz-input px-3 py-1.5 font-mono text-xs"
            >
              {allCompletedScans.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.targetDomain} ({s.riskGrade})
                </option>
              ))}
            </select>
          )}
          <Link
            href={`/scans/${scan.id}`}
            className="xz-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
          >
            <Activity className="h-3.5 w-3.5 text-[#60646c]" />
            Logs
          </Link>
          <Link
            href="/scans"
            className="xz-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
          >
            <ArrowLeft className="h-3.5 w-3.5 text-[#60646c]" />
            All scans
          </Link>
        </div>
      }
    >
      <ReportView
        scan={scan}
        findings={findings}
        assets={assets}
        coverage={coverage}
        testCases={testCases}
        performance={performance}
        teamMembers={teamMembers}
        initialFindingId={searchParams.get("finding")}
        initialQuery={searchParams.get("q")}
        onUpdateFinding={handleUpdateFinding}
      />
    </AppShell>
  );
}

export default function ScanReportPage() {
  return (
    <Suspense
      fallback={
        <AppShell title="Security report" breadcrumb="Reports">
          <div className="xz-panel p-8 text-xs text-[#60646c]">
            Loading report...
          </div>
        </AppShell>
      }
    >
      <ScanReportContent />
    </Suspense>
  );
}
