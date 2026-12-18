"use client";
import { MarkdownText } from "@/components/ui/markdown-text";

import { useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Download,
  ExternalLink,
  Info,
  Layers,
  Link2,
  Lock,
  Printer,
  Search,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { AiAuditPanel } from "./ai-audit-panel";
import { EvidenceMediaSection } from "./evidence-media-section";
import { FindingDrawer } from "./finding-drawer";
import { ShareReportModal } from "./share-modal";
import { apiClient } from "@/lib/api-client";
import {
  downloadTextFile,
  generateMarkdownReport,
  generateSarifReport,
} from "@/lib/export-utils";
import {
  computeHealthPillars,
  getHealthVerdict,
  groupModulesForReport,
  humanizeFinding,
} from "@/lib/report-humanizer";
import type {
  CoverageEntry,
  DiscoveredAsset,
  Finding,
  FindingStatus,
  PerformanceMetric,
  Scan,
  Severity,
  TeamMember,
  TestCaseResult,
} from "@/lib/types";
import { cn, formatDuration, severityOrder } from "@/lib/utils";

const SEVERITY_META: Record<
  Severity,
  { label: string; pill: string; border: string; dot: string }
> = {
  critical: {
    label: "Critical",
    pill: "bg-[#fef2f2] text-[#b91c1c] border-[#fecaca]",
    border: "border-l-[#dc2626]",
    dot: "bg-[#dc2626]",
  },
  high: {
    label: "High Priority",
    pill: "bg-[#fff7ed] text-[#c2410c] border-[#fed7aa]",
    border: "border-l-[#ea580c]",
    dot: "bg-[#ea580c]",
  },
  medium: {
    label: "Medium",
    pill: "bg-[#fffbeb] text-[#b45309] border-[#fde68a]",
    border: "border-l-[#d97706]",
    dot: "bg-[#d97706]",
  },
  low: {
    label: "Low",
    pill: "bg-[#fcf4f1] text-[#d95d39] border-[#ecc5b8]",
    border: "border-l-[#e27252]",
    dot: "bg-[#e27252]",
  },
  info: {
    label: "Informational",
    pill: "bg-[#f9f9fb] text-[#475569] border-[#e4e6ec]",
    border: "border-l-[#8b8d98]",
    dot: "bg-[#8b8d98]",
  },
};

function ScoreRing({ score, grade }: { score: number; grade: string }) {
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const offset =
    circumference - (Math.max(0, Math.min(100, score)) / 100) * circumference;

  return (
    <div className="relative flex h-32 w-32 shrink-0 items-center justify-center text-white print:text-[#d95d39]">
      <svg className="h-32 w-32 -rotate-90" viewBox="0 0 100 100">
        <circle cx="50" cy="50" r={radius} fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="9" />
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-all duration-700"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[36px] font-extrabold leading-none tracking-[-0.04em] tabular-nums">
          {score}
        </span>
        <span className="mt-1 text-[12px] font-semibold opacity-80">
          Grade {grade}
        </span>
      </div>
    </div>
  );
}

export function ReportView({
  scan,
  findings,
  assets,
  coverage = [],
  testCases = [],
  performance = [],
  teamMembers = [],
  initialFindingId,
  initialQuery,
  readOnly = false,
  onUpdateFinding,
}: {
  scan: Scan;
  findings: Finding[];
  assets: DiscoveredAsset[];
  coverage?: CoverageEntry[];
  testCases?: TestCaseResult[];
  performance?: PerformanceMetric[];
  teamMembers?: TeamMember[];
  initialFindingId?: string | null;
  initialQuery?: string | null;
  readOnly?: boolean;
  onUpdateFinding?: (
    id: string,
    patch: { status?: FindingStatus; notes?: string; assigneeId?: string | null }
  ) => Promise<void>;
}) {
  const [section, setSection] = useState<
    "overview" | "ai" | "modules" | "performance" | "technical"
  >("overview");
  const [liveScan, setLiveScan] = useState<Scan>(scan);
  const currentAiAudit =
    liveScan.aiAudit ??
    liveScan.summaryStats?.aiAudit ??
    scan.aiAudit ??
    scan.summaryStats?.aiAudit ??
    null;
  const [search, setSearch] = useState(initialQuery ?? "");
  const [sevFilter, setSevFilter] = useState<"all" | Severity>("all");
  const [catFilter, setCatFilter] = useState<string>("all");
  const [expandedIssueIds, setExpandedIssueIds] = useState<Set<string>>(new Set());
  const [expandedTechIds, setExpandedTechIds] = useState<Set<string>>(new Set());
  const [expandedModuleIds, setExpandedModuleIds] = useState<Set<string>>(new Set());
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(
    initialFindingId ?? null
  );
  const [shareOpen, setShareOpen] = useState(false);
  const [showAllPassed, setShowAllPassed] = useState(false);
  const [desktopShotErr, setDesktopShotErr] = useState(false);
  const [mobileShotErr, setMobileShotErr] = useState(false);

  const toggleSet = (setter: React.Dispatch<React.SetStateAction<Set<string>>>, id: string) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Real counts (zero fabrication)
  const criticalCount = findings.filter((f) => f.severity === "critical").length;
  const highCount = findings.filter((f) => f.severity === "high").length;
  const mediumCount = findings.filter((f) => f.severity === "medium").length;
  const lowCount = findings.filter((f) => f.severity === "low").length;
  const infoCount = findings.filter((f) => f.severity === "info").length;

  const passedTests = useMemo(
    () => testCases.filter((t) => t.status === "passed"),
    [testCases]
  );
  const failedTests = useMemo(
    () => testCases.filter((t) => t.status === "failed"),
    [testCases]
  );
  const requiresAccessEntries = useMemo(
    () => coverage.filter((c) => c.status === "requires_access" || c.status === "not_discovered"),
    [coverage]
  );

  const verdict = getHealthVerdict(scan.riskScore, criticalCount, highCount);
  const pillars = useMemo(
    () => computeHealthPillars(scan, findings, testCases, coverage, performance),
    [scan, findings, testCases, coverage, performance]
  );
  const moduleGroups = useMemo(
    () => groupModulesForReport(scan.moduleRuns, findings, testCases),
    [scan.moduleRuns, findings, testCases]
  );

  const categories = useMemo(
    () => Array.from(new Set(findings.map((f) => f.category))).sort(),
    [findings]
  );

  const filteredFindings = useMemo(() => {
    return [...findings]
      .filter((f) => {
        if (sevFilter !== "all" && f.severity !== sevFilter) return false;
        if (catFilter !== "all" && f.category !== catFilter) return false;
        if (search.trim()) {
          const q = search.toLowerCase();
          const h = humanizeFinding(f);
          return (
            h.plainTitle.toLowerCase().includes(q) ||
            h.whatIsWrong.toLowerCase().includes(q) ||
            f.title.toLowerCase().includes(q) ||
            f.affectedUrl.toLowerCase().includes(q) ||
            f.category.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => severityOrder(a.severity) - severityOrder(b.severity));
  }, [findings, sevFilter, catFilter, search]);

  // Action plan buckets
  const fixImmediately = useMemo(
    () => findings.filter((f) => f.severity === "critical" || f.severity === "high"),
    [findings]
  );
  const fixSoon = useMemo(
    () => findings.filter((f) => f.severity === "medium"),
    [findings]
  );
  const improvements = useMemo(
    () => findings.filter((f) => f.severity === "low" || f.severity === "info"),
    [findings]
  );

  const selectedIndex = filteredFindings.findIndex((f) => f.id === selectedFindingId);
  const selectedFinding =
    findings.find((f) => f.id === selectedFindingId) ?? null;

  const handleNavigateFinding = (direction: "prev" | "next") => {
    if (selectedIndex < 0) return;
    const next = filteredFindings[selectedIndex + (direction === "next" ? 1 : -1)];
    if (next) setSelectedFindingId(next.id);
  };

  const handleExportMd = () => {
    downloadTextFile(
      `${scan.targetDomain}-health-report.md`,
      generateMarkdownReport(scan, findings, assets),
      "text/markdown"
    );
  };

  const handleExportSarif = () => {
    downloadTextFile(
      `${scan.targetDomain}-report.sarif.json`,
      generateSarifReport(scan, findings),
      "application/json"
    );
  };

  return (
    <div className="space-y-6">
      {/* A. VERDICT BANNER: score, plain-language verdict, primary actions */}
      <section className="relative z-20 rounded-[24px] border border-[#272c33] bg-[#15191e] p-6 text-white shadow-[0_16px_36px_-20px_rgba(21,25,30,0.35)] sm:p-8 print:bg-none print:text-[#15191e] print:shadow-none print:ring-1 print:ring-[#d3d8e4]">

        <div className="relative flex flex-col gap-7 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
            <ScoreRing score={scan.riskScore} grade={scan.riskGrade} />

            <div className="min-w-0">
              <span className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-[12.5px] font-bold text-[#15191e] shadow-sm">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{
                    backgroundColor:
                      verdict.tone === "good"
                        ? "#0fb5a6"
                        : verdict.tone === "warn"
                          ? "#f59e0b"
                          : "#f43f5e",
                  }}
                />
                {verdict.label}
              </span>
              <h2 className="mt-3 break-all text-[28px] font-extrabold leading-tight tracking-[-0.03em] sm:text-[32px]">
                {scan.targetDomain}
              </h2>
              <p className="mt-1.5 max-w-2xl text-[15px] leading-relaxed text-white/85 print:text-[#60646c]">
                {verdict.summary}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-white/75 print:text-[#60646c]">
                <a
                  href={scan.targetUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-white underline-offset-2 hover:underline print:text-[#d95d39]"
                >
                  {scan.targetUrl}
                  <ExternalLink className="h-3 w-3" />
                </a>
                <span aria-hidden="true">·</span>
                <span>
                  Checked{" "}
                  {new Date(scan.completedAt ?? scan.startedAt).toLocaleString()}
                </span>
                <span aria-hidden="true">·</span>
                <span>Took {formatDuration(scan.durationSec)}</span>
              </div>
            </div>
          </div>

          {/* Actions: one primary, one secondary, exports grouped */}
          <div className="no-print flex shrink-0 flex-wrap items-center gap-2.5">
            {!readOnly && (
              <button
                type="button"
                onClick={() => setShareOpen(true)}
                className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-[14px] font-bold text-[#d95d39] shadow-lg transition hover:bg-[#fcf4f1]"
              >
                <Link2 className="h-4 w-4" />
                Share report
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-[14px] font-bold text-white ring-1 ring-white/40 transition hover:bg-white/10"
            >
              <Printer className="h-4 w-4" />
              Print / PDF
            </button>
            <details className="group relative">
              <summary className="inline-flex cursor-pointer list-none items-center gap-2 rounded-full px-4 py-2.5 text-[14px] font-bold text-white ring-1 ring-white/40 transition hover:bg-white/10 [&::-webkit-details-marker]:hidden">
                <Download className="h-4 w-4" />
                Export
                <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
              </summary>
              <div className="absolute right-0 z-30 mt-2 w-56 overflow-hidden rounded-2xl bg-white p-1.5 text-[13.5px] text-[#15191e] shadow-[0_20px_40px_-12px_rgba(21,25,30,0.35)] ring-1 ring-black/5">
                {!readOnly &&
                  (
                    [
                      ["html", "HTML report"],
                      ["csv", "CSV spreadsheet"],
                      ["json", "JSON data"],
                    ] as const
                  ).map(([fmt, label]) => (
                    <a
                      key={fmt}
                      href={apiClient.getScanExportUrl(scan.id, fmt)}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between rounded-xl px-3 py-2 font-medium hover:bg-[#f4f6ff]"
                    >
                      {label}
                      <span className="font-mono text-[11px] uppercase text-[#8b8d98]">{fmt}</span>
                    </a>
                  ))}
                <button
                  type="button"
                  onClick={handleExportMd}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left font-medium hover:bg-[#f4f6ff]"
                >
                  Markdown summary
                  <span className="font-mono text-[11px] uppercase text-[#8b8d98]">md</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportSarif}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left font-medium hover:bg-[#f4f6ff]"
                >
                  SARIF for code scanning
                  <span className="font-mono text-[11px] uppercase text-[#8b8d98]">sarif</span>
                </button>
              </div>
            </details>
          </div>
        </div>
      </section>

      {/* KEY NUMBERS, each with a plain explanation */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            icon: CheckCircle2,
            color: "#0fb5a6",
            label: "Checks passed",
            value: passedTests.length,
            suffix: `of ${testCases.length}`,
            hint:
              testCases.length === 0
                ? "No individual checks recorded for this scan"
                : failedTests.length > 0
                  ? `${failedTests.length} check${failedTests.length === 1 ? "" : "s"} failed`
                  : "Every check that ran passed",
          },
          {
            icon: AlertTriangle,
            color: "#f43f5e",
            label: "Issues to fix",
            value: findings.length,
            suffix: undefined,
            hint:
              criticalCount + highCount > 0
                ? `${criticalCount + highCount} urgent, fix these first`
                : "None are urgent",
          },
          {
            icon: Layers,
            color: "#2c323b",
            label: "Test modules run",
            value: scan.moduleRuns.length,
            suffix: undefined,
            hint: "Security and quality test suites",
          },
          {
            icon: Lock,
            color: "#8b8d98",
            label: "Not covered",
            value: requiresAccessEntries.length,
            suffix: requiresAccessEntries.length === 1 ? "area" : "areas",
            hint: "Behind a login or database, so not tested",
          },
        ].map((k) => (
          <div key={k.label} className="xz-panel relative overflow-hidden p-5">
            <span
              className="relative flex h-10 w-10 items-center justify-center rounded-xl text-white"
              style={{ backgroundColor: k.color }}
            >
              <k.icon className="h-5 w-5" />
            </span>
            <p className="relative mt-4 text-[13px] font-medium text-[#60646c]">{k.label}</p>
            <p className="relative mt-1 flex items-baseline gap-1.5">
              <span className="text-[30px] font-extrabold leading-none tracking-[-0.04em] text-[#15191e] tabular-nums">
                {k.value}
              </span>
              {k.suffix && (
                <span className="text-[14px] font-semibold text-[#8b8d98]">{k.suffix}</span>
              )}
            </p>
            <p className="relative mt-2 text-[12.5px] text-[#60646c]">{k.hint}</p>
          </div>
        ))}
      </section>

      {/* SECTION TABS */}
      <nav
        aria-label="Report sections"
        className="no-print flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-full bg-white p-1.5 shadow-[var(--shadow-sm)] ring-1 ring-[#e4e6ec]"
      >
        {[
          { id: "overview" as const, label: "Summary" },
          {
            id: "ai" as const,
            label:
              currentAiAudit?.status === "completed"
                ? "AI Full Audit"
                : "AI Audit",
          },
          { id: "modules" as const, label: `Test modules (${scan.moduleRuns.length})` },
          { id: "performance" as const, label: "Speed & screenshots" },
          { id: "technical" as const, label: "Technical evidence" },
        ].map((tab) => {
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={active}
              onClick={() => setSection(tab.id)}
              className={cn(
                "shrink-0 rounded-full px-4 py-2 text-[13.5px] font-semibold transition",
                active
                  ? "bg-[#d95d39] text-white shadow-[0_6px_14px_-6px_rgba(21,25,30,0.8)]"
                  : "text-[#60646c] hover:bg-[#f4f6ff] hover:text-[#15191e]"
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* ================================================================= */}
      {/* SECTION AI: GOOGLE GEMINI WHOLE-SITE AI FULL AUDIT                */}
      {/* ================================================================= */}
      {section === "ai" && (
        <AiAuditPanel
          scan={liveScan}
          readOnly={readOnly}
          onAuditComplete={(updated) => setLiveScan(updated)}
        />
      )}

      {/* ================================================================= */}
      {/* SECTION 1: EXECUTIVE HEALTH SUMMARY, ISSUES, WORKING WELL & FIXES */}
      {/* ================================================================= */}
      {section === "overview" && (
        <div className="space-y-8">
          {/* 1. WHAT TO DO FIRST: the priority plan, before any detail */}
          <section>
            <div className="mb-4">
              <h3 className="text-[20px] font-extrabold tracking-[-0.025em] text-[#15191e]">
                What to fix first
              </h3>
              <p className="mt-0.5 text-[13.5px] text-[#60646c]">
                Your issues grouped by urgency. Work left to right.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {[
                {
                  title: "Fix now",
                  subtitle: "Critical and high-risk issues",
                  items: fixImmediately,
                  color: "#f43f5e",
                  soft: "#fff1f3",
                },
                {
                  title: "Fix soon",
                  subtitle: "Medium-risk weaknesses",
                  items: fixSoon,
                  color: "#f59e0b",
                  soft: "#fff8eb",
                },
                {
                  title: "Nice to have",
                  subtitle: "Low-risk hardening and best practice",
                  items: improvements,
                  color: "#d95d39",
                  soft: "#fcf4f1",
                },
              ].map((bucket, i) => (
                <div
                  key={bucket.title}
                  className="xz-panel flex flex-col overflow-hidden"
                >
                  <div
                    className="flex items-center justify-between px-5 py-4"
                    style={{ backgroundColor: bucket.soft }}
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-[14px] font-extrabold text-white"
                        style={{ backgroundColor: bucket.color }}
                      >
                        {i + 1}
                      </span>
                      <div>
                        <div className="text-[15px] font-extrabold text-[#15191e]">
                          {bucket.title}
                        </div>
                        <div className="text-[12px] text-[#60646c]">{bucket.subtitle}</div>
                      </div>
                    </div>
                    <span
                      className="rounded-full bg-white px-2.5 py-0.5 text-[13px] font-extrabold tabular-nums"
                      style={{ color: bucket.color }}
                    >
                      {bucket.items.length}
                    </span>
                  </div>

                  {bucket.items.length === 0 ? (
                    <div className="flex flex-1 items-center gap-2 px-5 py-5 text-[13px] font-medium text-[#0b8f83]">
                      <CheckCircle2 className="h-4 w-4" />
                      Nothing here. Nice work.
                    </div>
                  ) : (
                    <ul className="flex-1 divide-y divide-[#f3f3f7]">
                      {bucket.items.slice(0, 4).map((f) => {
                        const h = humanizeFinding(f);
                        return (
                          <li key={f.id}>
                            <button
                              type="button"
                              onClick={() => setSelectedFindingId(f.id)}
                              className="group flex w-full items-start gap-3 px-5 py-3.5 text-left transition hover:bg-[#f8f9ff]"
                            >
                              <span
                                className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: bucket.color }}
                              />
                              <span className="min-w-0 flex-1">
                                <span className="block text-[13.5px] font-bold text-[#15191e] group-hover:text-[#d95d39]">
                                  {h.plainTitle}
                                </span>
                                <span className="mt-0.5 block truncate font-mono text-[11.5px] text-[#8b8d98]">
                                  {h.affectedArea}
                                </span>
                              </span>
                              <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-[#b4bccb] transition group-hover:translate-x-0.5 group-hover:text-[#d95d39]" />
                            </button>
                          </li>
                        );
                      })}
                      {bucket.items.length > 4 && (
                        <li className="px-5 py-3 text-[12.5px] font-semibold text-[#60646c]">
                          +{bucket.items.length - 4} more in the list below
                        </li>
                      )}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* 2. ALL ISSUES, plain language first */}
          <section className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h3 className="text-[20px] font-extrabold tracking-[-0.025em] text-[#15191e]">
                  All issues ({filteredFindings.length})
                </h3>
                <p className="mt-0.5 text-[13.5px] text-[#60646c]">
                  Most urgent first. Open an issue for what is wrong, why it matters and how to fix it.
                </p>
              </div>

              {/* Severity Quick Filter Pills */}
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: "all" as const, label: `All (${findings.length})` },
                    { id: "critical" as const, label: `Critical (${criticalCount})` },
                    { id: "high" as const, label: `High (${highCount})` },
                    { id: "medium" as const, label: `Medium (${mediumCount})` },
                    { id: "low" as const, label: `Low (${lowCount})` },
                    { id: "info" as const, label: `Info (${infoCount})` },
                  ]
                ).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setSevFilter(pill.id)}
                    className={cn(
                      "rounded-full border px-3 py-1.5 text-[12px] font-semibold transition",
                      sevFilter === pill.id
                        ? "border-[#d95d39] bg-[#d95d39] text-white shadow-[0_6px_14px_-6px_rgba(21,25,30,0.8)]"
                        : "border-[#e4e6ec] bg-white text-[#60646c] hover:border-[#d3d8e4] hover:text-[#15191e]"
                    )}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Search & Category Filter */}
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8b8d98]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search issues by keyword, page, or category..."
                  className="xz-input h-11 w-full rounded-xl pl-9 pr-3 text-[13.5px]"
                />
              </div>
              {categories.length > 1 && (
                <select
                  aria-label="Filter by category"
                  value={catFilter}
                  onChange={(e) => setCatFilter(e.target.value)}
                  className="xz-input h-11 rounded-xl px-3 text-[13.5px] sm:w-56"
                >
                  <option value="all">All categories</option>
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {filteredFindings.length === 0 ? (
              <div className="rounded-xl border border-[#bbf7d0] bg-[#f0fdf4] p-8 text-center">
                <CheckCircle2 className="mx-auto h-7 w-7 text-[#16a34a]" />
                <div className="mt-2 text-sm font-semibold text-[#166534]">
                  {findings.length === 0
                    ? "No issues were detected in this scan."
                    : "No issues match your current filter."}
                </div>
                <p className="mt-1 text-xs text-[#15803d]">
                  {findings.length === 0
                    ? "All executed automated checks completed cleanly."
                    : "Try clearing the search box or selecting 'All' severities."}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredFindings.map((f) => {
                  const h = humanizeFinding(f);
                  const meta = SEVERITY_META[f.severity];
                  const isOpen =
                    expandedIssueIds.has(f.id) ||
                    f.severity === "critical" ||
                    f.severity === "high";
                  const showTech = expandedTechIds.has(f.id);

                  return (
                    <div
                      key={f.id}
                      className={cn(
                        "overflow-hidden rounded-2xl border border-[#e4e6ec] border-l-4 bg-white shadow-[var(--shadow-xs)] transition hover:shadow-[var(--shadow-sm)]",
                        meta.border
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => toggleSet(setExpandedIssueIds, f.id)}
                        className="flex w-full items-start justify-between gap-4 px-5 py-4 text-left hover:bg-[#f9f9fb]"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={cn(
                                "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold",
                                meta.pill
                              )}
                            >
                              <span className={cn("h-1.5 w-1.5 rounded-full", meta.dot)} />
                              {meta.label}
                            </span>
                            <span className="text-[11px] font-medium text-[#60646c]">
                              {f.category}
                            </span>
                            <span className="text-[#d1d5df]">·</span>
                            <span className="truncate font-mono text-[11px] text-[#475569]">
                              {h.affectedArea}
                            </span>
                          </div>
                          <div className="text-[15.5px] font-bold text-[#15191e]">
                            {h.plainTitle}
                          </div>
                        </div>
                        <span className="mt-1 shrink-0 text-[#8b8d98]">
                          {isOpen ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </span>
                      </button>

                      {isOpen && (
                        <div className="space-y-4 border-t border-[#f3f3f7] px-5 py-4">
                          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                            <div>
                              <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#60646c]">
                                What is wrong
                              </div>
                              <p className="mt-1 text-[13px] leading-relaxed text-[#334155]">
                                {h.whatIsWrong}
                              </p>
                            </div>
                            <div>
                              <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#60646c]">
                                Why it matters
                              </div>
                              <p className="mt-1 text-[13px] leading-relaxed text-[#334155]">
                                {h.whyItMatters}
                              </p>
                            </div>
                            <div className="rounded-lg bg-[#f9f9fb] p-3">
                              <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#d95d39]">
                                Recommended action
                              </div>
                              <MarkdownText
                                text={h.recommendedAction}
                                className="mt-1 text-[13px] leading-relaxed text-[#15191e]"
                              />
                            </div>
                          </div>

                          {/* Expandable Technical Details */}
                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#f3f3f7] pt-3">
                            <button
                              type="button"
                              onClick={() => toggleSet(setExpandedTechIds, f.id)}
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475569] hover:text-[#15191e]"
                            >
                              <Code2 className="h-3.5 w-3.5" />
                              {showTech ? "Hide technical details" : "Show technical details"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedFindingId(f.id)}
                              className="text-xs font-semibold text-[#d95d39] hover:underline"
                            >
                              View full evidence →
                            </button>
                          </div>

                          {showTech && (
                            <div className="space-y-2.5 rounded-lg border border-[#e4e6ec] bg-[#f9f9fb] p-4 font-mono text-[11.5px] text-[#334155]">
                              <div>
                                <strong className="text-[#15191e]">Technical Title:</strong>{" "}
                                {f.title}
                              </div>
                              <div>
                                <strong className="text-[#15191e]">Affected URL:</strong>{" "}
                                {f.affectedUrl}
                              </div>
                              <div>
                                <strong className="text-[#15191e]">Proof Signal:</strong>{" "}
                                {f.proofSignal}
                              </div>
                              {f.expectedResult && (
                                <div>
                                  <strong className="text-[#15803d]">Expected:</strong>{" "}
                                  {f.expectedResult} |{" "}
                                  <strong className="text-[#b91c1c]">Actual:</strong>{" "}
                                  {f.actualResult}
                                </div>
                              )}
                              <div>
                                <strong className="text-[#15191e]">Reference:</strong>{" "}
                                {f.cweId} · CVSS {f.cvssScore.toFixed(1)} · Module:{" "}
                                {f.moduleId}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 3. HOW EACH AREA SCORED */}
          <section>
            <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
              <div>
                <h3 className="text-[20px] font-extrabold tracking-[-0.025em] text-[#15191e]">
                  How each area scored
                </h3>
                <p className="mt-0.5 text-[13.5px] text-[#60646c]">
                  Scores only count areas that were actually tested. Untested areas are labelled.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {pillars.map((p) => {
                const badgeStyle =
                  p.status === "healthy"
                    ? "bg-[#f0fdf4] text-[#15803d] border-[#bbf7d0]"
                    : p.status === "needs_attention"
                      ? "bg-[#fffbeb] text-[#b45309] border-[#fde68a]"
                      : p.status === "critical"
                        ? "bg-[#fef2f2] text-[#b91c1c] border-[#fecaca]"
                        : "bg-[#f9f9fb] text-[#60646c] border-[#e4e6ec]";
                const statusLabel =
                  p.status === "healthy"
                    ? "Healthy"
                    : p.status === "needs_attention"
                      ? "Needs attention"
                      : p.status === "critical"
                        ? "Urgent issues"
                        : p.status === "access_required"
                          ? "Access required"
                          : "Not tested";
                const barColor =
                  p.status === "healthy"
                    ? "bg-[#0fb5a6]"
                    : p.status === "needs_attention"
                      ? "bg-[#f59e0b]"
                      : p.status === "critical"
                        ? "bg-[#f43f5e]"
                        : "bg-[#d1d5df]";

                return (
                  <div
                    key={p.id}
                    className="xz-panel p-5 transition hover:shadow-[var(--shadow-md)]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[15px] font-extrabold text-[#15191e]">
                          {p.label}
                        </div>
                        <div className="mt-0.5 text-[11.5px] text-[#60646c]">
                          {p.description}
                        </div>
                      </div>
                      <span
                        className={cn(
                          "shrink-0 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold",
                          badgeStyle
                        )}
                      >
                        {statusLabel}
                      </span>
                    </div>

                    <div className="mt-4">
                      <div className="mb-1.5 flex items-center justify-between text-xs">
                        <span className="text-[#475569]">{p.note}</span>
                        <span className="font-mono font-semibold text-[#15191e]">
                          {p.score !== null ? `${p.score}/100` : "—"}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[#f3f3f7]">
                        <div
                          className={cn("h-full rounded-full transition-all", barColor)}
                          style={{ width: `${p.score ?? 0}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 4. WHAT PASSED: reassurance, kept compact */}
          <section className="xz-panel overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-5">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#e7f8f5] text-[#0fb5a6]">
                  <ShieldCheck className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-[17px] font-extrabold tracking-[-0.02em] text-[#15191e]">
                    What passed ({passedTests.length})
                  </h3>
                  <p className="text-[13px] text-[#60646c]">
                    Areas that behaved correctly during testing.
                  </p>
                </div>
              </div>
              {passedTests.length > 6 && (
                <button
                  type="button"
                  onClick={() => setShowAllPassed((v) => !v)}
                  className="xz-btn-secondary px-4 py-2 text-[13px]"
                >
                  {showAllPassed ? "Show fewer" : `Show all ${passedTests.length}`}
                </button>
              )}
            </div>
            {passedTests.length === 0 ? (
              <p className="border-t border-[#f3f3f7] px-6 py-5 text-[13px] text-[#60646c]">
                Run a Standard or Deep scan to see individual passed checks.
              </p>
            ) : (
              <ul className="grid grid-cols-1 gap-x-6 border-t border-[#f3f3f7] px-6 py-3 md:grid-cols-2">
                {(showAllPassed ? passedTests : passedTests.slice(0, 6)).map((tc) => (
                  <li key={tc.id} className="flex items-start gap-2.5 py-2.5">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0fb5a6]" />
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-semibold text-[#15191e]">{tc.name}</div>
                      <div className="truncate font-mono text-[11.5px] text-[#8b8d98]">{tc.actual}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* ================================================================= */}
      {/* SECTION 2: TESTING MODULES & RESULTS (Grouped Collapsible View)   */}
      {/* ================================================================= */}
      {section === "modules" && (
        <div className="space-y-5">
          {moduleGroups.map((grp) => (
            <div
              key={grp.id}
              className="overflow-hidden rounded-xl border border-[#e4e6ec] bg-white"
            >
              <div className="border-b border-[#e4e6ec] bg-[#f9f9fb] px-5 py-3.5">
                <h3 className="text-[14px] font-bold text-[#15191e]">
                  {grp.label}
                </h3>
                <p className="text-xs text-[#60646c]">{grp.description}</p>
              </div>
              <div className="divide-y divide-[#f3f3f7]">
                {grp.modules.map((m) => {
                  const open = expandedModuleIds.has(m.run.moduleId);
                  const hasIssues = m.findings.length > 0 || m.testsFailed > 0;
                  return (
                    <div key={m.run.moduleId}>
                      <button
                        type="button"
                        onClick={() => toggleSet(setExpandedModuleIds, m.run.moduleId)}
                        className="flex w-full flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-left hover:bg-[#f9f9fb]"
                      >
                        <div className="flex items-start gap-3">
                          {hasIssues ? (
                            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#d97706]" />
                          ) : (
                            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#16a34a]" />
                          )}
                          <div>
                            <div className="text-[13.5px] font-semibold text-[#15191e]">
                              {m.plainName}
                            </div>
                            <div className="text-xs text-[#60646c]">
                              {m.plainDesc}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 text-xs">
                          {m.testsTotal > 0 && (
                            <span className="font-mono text-[#475569]">
                              {m.testsPassed}/{m.testsTotal} passed
                            </span>
                          )}
                          <span
                            className={cn(
                              "rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                              m.findings.length > 0
                                ? "border-[#fde68a] bg-[#fffbeb] text-[#b45309]"
                                : "border-[#bbf7d0] bg-[#f0fdf4] text-[#15803d]"
                            )}
                          >
                            {m.findings.length > 0
                              ? `${m.findings.length} issue(s)`
                              : "Passed"}
                          </span>
                          <span className="font-mono text-[11px] text-[#8b8d98]">
                            {(m.run.durationMs / 1000).toFixed(1)}s
                          </span>
                          {open ? (
                            <ChevronDown className="h-4 w-4 text-[#8b8d98]" />
                          ) : (
                            <ChevronRight className="h-4 w-4 text-[#8b8d98]" />
                          )}
                        </div>
                      </button>

                      {open && (
                        <div className="border-t border-[#f3f3f7] bg-[#f9f9fb] px-5 py-3.5 text-xs">
                          {m.findings.length === 0 ? (
                            <div className="text-[#15803d]">
                              ✓ Completed cleanly ({m.run.triggerReason}). No issues found.
                            </div>
                          ) : (
                            <div className="space-y-2">
                              {m.findings.map((f) => {
                                const h = humanizeFinding(f);
                                return (
                                  <div
                                    key={f.id}
                                    className="flex items-center justify-between gap-3 rounded-lg border border-[#e4e6ec] bg-white px-3.5 py-2.5"
                                  >
                                    <div>
                                      <div className="font-semibold text-[#15191e]">
                                        {h.plainTitle}
                                      </div>
                                      <div className="text-[11px] text-[#60646c]">
                                        {h.whatIsWrong}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setSelectedFindingId(f.id)}
                                      className="shrink-0 font-semibold text-[#d95d39] hover:underline"
                                    >
                                      Inspect
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ================================================================= */}
      {/* SECTION 3: SPEED & BROWSER SCREENSHOTS                            */}
      {/* ================================================================= */}
      {section === "performance" && (
        <div className="space-y-6">
          {/* Speed Table */}
          <div className="overflow-hidden rounded-xl border border-[#e4e6ec] bg-white">
            <div className="border-b border-[#e4e6ec] bg-[#f9f9fb] px-5 py-3.5">
              <h3 className="text-[14px] font-bold text-[#15191e]">
                Page &amp; Server Response Speed
              </h3>
              <p className="text-xs text-[#60646c]">
                Measured under real concurrent requests. Faster P95 times mean snappier page loads for visitors.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#e4e6ec] bg-[#f9f9fb] text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#60646c]">
                    <th className="px-5 py-3">Page / Endpoint</th>
                    <th className="px-4 py-3 text-right">Typical (P50)</th>
                    <th className="px-4 py-3 text-right">Slowest 5% (P95)</th>
                    <th className="px-4 py-3 text-right">Peak (P99)</th>
                    <th className="px-4 py-3 text-right">Throughput</th>
                    <th className="px-5 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f3f3f7]">
                  {performance.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-8 text-center text-[#60646c]">
                        Speed profiling runs on Standard &amp; Deep scans.
                      </td>
                    </tr>
                  ) : (
                    performance.map((p) => (
                      <tr key={p.id} className="hover:bg-[#f9f9fb]">
                        <td className="px-5 py-3 font-mono text-[#15191e]">{p.endpoint}</td>
                        <td className="px-4 py-3 text-right font-mono">{p.p50Ms}ms</td>
                        <td className="px-4 py-3 text-right font-mono font-semibold text-[#15191e]">
                          {p.p95Ms}ms
                        </td>
                        <td className="px-4 py-3 text-right font-mono">{p.p99Ms}ms</td>
                        <td className="px-4 py-3 text-right font-mono">{p.throughputRps} req/s</td>
                        <td className="px-5 py-3">
                          {p.isBottleneck ? (
                            <span className="font-medium text-[#b91c1c]">Needs optimization</span>
                          ) : (
                            <span className="font-medium text-[#15803d]">Healthy</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Desktop & Mobile Screenshots */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="overflow-hidden rounded-xl border border-[#e4e6ec] bg-white lg:col-span-8">
              <div className="border-b border-[#e4e6ec] bg-[#f9f9fb] px-4 py-2.5 text-xs font-semibold text-[#15191e]">
                Desktop View Capture (1440×900)
              </div>
              <div className="p-4">
                {desktopShotErr ? (
                  <div className="rounded-lg border border-dashed border-[#d1d5df] bg-[#f9f9fb] p-8 text-center text-xs text-[#60646c]">
                    Desktop screenshot not available for this scan. Run a new Standard or Deep scan to capture live browser screenshots.
                  </div>
                ) : (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={apiClient.getScanScreenshotUrl(scan.id, "desktop")}
                    alt="Desktop Browser Capture"
                    onError={() => setDesktopShotErr(true)}
                    className="w-full rounded-lg border border-[#e4e6ec] object-cover"
                  />
                )}
              </div>
            </div>
            <div className="overflow-hidden rounded-xl border border-[#e4e6ec] bg-white lg:col-span-4">
              <div className="border-b border-[#e4e6ec] bg-[#f9f9fb] px-4 py-2.5 text-xs font-semibold text-[#15191e]">
                Mobile View Capture (390×844)
              </div>
              <div className="p-4">
                {mobileShotErr ? (
                  <div className="rounded-lg border border-dashed border-[#d1d5df] bg-[#f9f9fb] p-8 text-center text-xs text-[#60646c]">
                    Mobile screenshot not available for this scan.
                  </div>
                ) : (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={apiClient.getScanScreenshotUrl(scan.id, "mobile")}
                    alt="Mobile Browser Capture"
                    onError={() => setMobileShotErr(true)}
                    className="mx-auto max-h-[540px] rounded-lg border border-[#e4e6ec] object-contain"
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SECTION 4: DETAILED TECHNICAL EVIDENCE (For Developers)           */}
      {/* ================================================================= */}
      {section === "technical" && (
        <div className="space-y-6">
          {/* Honest Coverage Matrix */}
          <div className="overflow-hidden rounded-xl border border-[#e4e6ec] bg-white">
            <div className="flex items-center gap-2 border-b border-[#e4e6ec] bg-[#f9f9fb] px-5 py-3.5">
              <Lock className="h-4 w-4 text-[#60646c]" />
              <div>
                <h3 className="text-[14px] font-bold text-[#15191e]">
                  Testing Coverage &amp; Access Transparency ({coverage.length})
                </h3>
                <p className="text-xs text-[#60646c]">
                  Exact record of what was tested versus what requires optional login, API docs, or staging DB access.
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#e4e6ec] bg-[#f9f9fb] text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#60646c]">
                    <th className="px-5 py-3">Status</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Target</th>
                    <th className="px-5 py-3">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f3f3f7]">
                  {coverage.map((c) => (
                    <tr key={c.id} className="hover:bg-[#f9f9fb]">
                      <td className="px-5 py-3 font-mono font-semibold">
                        <span
                          className={cn(
                            "rounded px-2 py-0.5 text-[10.5px]",
                            c.status === "tested" || c.status === "passed"
                              ? "bg-[#dcfce7] text-[#166534]"
                              : c.status === "failed"
                                ? "bg-[#fee2e2] text-[#b91c1c]"
                                : "bg-[#f3f3f7] text-[#475569]"
                          )}
                        >
                          {c.status.replace("_", " ").toUpperCase()}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-[#475569]">{c.category}</td>
                      <td className="px-4 py-3 font-mono text-[#15191e]">{c.targetRef}</td>
                      <td className="px-5 py-3 text-[#334155]">{c.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* All Test Cases */}
          <div className="overflow-hidden rounded-xl border border-[#e4e6ec] bg-white">
            <div className="border-b border-[#e4e6ec] bg-[#f9f9fb] px-5 py-3.5">
              <h3 className="text-[14px] font-bold text-[#15191e]">
                Automated Test Assertions ({testCases.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#e4e6ec] bg-[#f9f9fb] text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#60646c]">
                    <th className="px-5 py-3">Result</th>
                    <th className="px-4 py-3">Test Case</th>
                    <th className="px-4 py-3">Expected</th>
                    <th className="px-4 py-3">Actual</th>
                    <th className="px-5 py-3 text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f3f3f7]">
                  {testCases.map((tc) => (
                    <tr key={tc.id} className="hover:bg-[#f9f9fb]">
                      <td className="px-5 py-3 font-mono font-semibold">
                        <span
                          className={
                            tc.status === "passed"
                              ? "rounded bg-[#dcfce7] px-2 py-0.5 text-[#166534]"
                              : "rounded bg-[#fee2e2] px-2 py-0.5 text-[#b91c1c]"
                          }
                        >
                          {tc.status.toUpperCase()}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#15191e]">{tc.name}</div>
                        <div className="font-mono text-[11px] text-[#60646c]">
                          {tc.httpMethod} {tc.endpoint}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-[#334155]">{tc.expected}</td>
                      <td className="px-4 py-3 font-mono text-[#334155]">{tc.actual}</td>
                      <td className="px-5 py-3 text-right font-mono text-[#60646c]">
                        {tc.durationMs}ms
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Discovered Surface */}
          <div className="overflow-hidden rounded-xl border border-[#e4e6ec] bg-white">
            <div className="flex items-center gap-2 border-b border-[#e4e6ec] bg-[#f9f9fb] px-5 py-3.5">
              <Info className="h-4 w-4 text-[#60646c]" />
              <h3 className="text-[14px] font-bold text-[#15191e]">
                Discovered Pages, Scripts &amp; APIs ({assets.length})
              </h3>
            </div>
            <div className="max-h-80 overflow-auto">
              <table className="w-full text-left text-xs">
                <tbody className="divide-y divide-[#f3f3f7]">
                  {assets.map((a) => (
                    <tr key={a.id} className="hover:bg-[#f9f9fb]">
                      <td className="px-5 py-2.5 font-mono text-[11px] uppercase text-[#60646c]">
                        {a.assetType}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[#15191e]">{a.url}</td>
                      <td className="px-5 py-2.5 text-right font-mono text-[#60646c]">
                        {a.source}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* End-of-Report Visual Evidence Screenshots & Recorded Audit Video */}
      <EvidenceMediaSection scan={liveScan} />

      {/* Full Technical Evidence & Regression Drawer */}
      <FindingDrawer
        finding={selectedFinding}
        aiPatch={
          selectedFinding && currentAiAudit?.findingPatches
            ? currentAiAudit.findingPatches.find((p) => p.findingId === selectedFinding.id) ?? null
            : null
        }
        findingIndex={selectedIndex >= 0 ? selectedIndex : undefined}
        totalFindings={filteredFindings.length}
        teamMembers={teamMembers}
        readOnly={readOnly}
        onClose={() => setSelectedFindingId(null)}
        onNavigate={handleNavigateFinding}
        onUpdate={onUpdateFinding}
      />

      {!readOnly && (
        <ShareReportModal
          scanId={scan.id}
          open={shareOpen}
          onClose={() => setShareOpen(false)}
        />
      )}
    </div>
  );
}
