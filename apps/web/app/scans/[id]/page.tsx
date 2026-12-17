"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Check,
  FileBarChart2,
  FileCode2,
  Loader2,
  Network,
  Radar,
  ShieldAlert,
  ShieldCheck,
  StopCircle,
  Timer,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { SeverityBadge } from "@/components/ui/badges";
import { apiClient } from "@/lib/api-client";
import { subscribeMockStore } from "@/lib/mock-store";
import type {
  Finding,
  PipelineStageId,
  Scan,
  ScanEvent,
} from "@/lib/types";
import { cn, formatDuration, severityOrder } from "@/lib/utils";

const STAGES: {
  id: PipelineStageId;
  label: string;
  desc: string;
  now: string;
}[] = [
  { id: "scope", label: "Safety check", desc: "Confirm scope and guardrails", now: "Checking scope and safety guardrails" },
  { id: "recon", label: "Discovery", desc: "Find subdomains, pages and scripts", now: "Mapping subdomains, pages and JavaScript" },
  { id: "router", label: "Planning", desc: "Pick checks for each endpoint", now: "Choosing the right checks for each endpoint" },
  { id: "checks", label: "Testing", desc: "Run security probes", now: "Running security tests" },
  { id: "corroborate", label: "Proof", desc: "Confirm each issue is real", now: "Proving each issue is real" },
  { id: "report", label: "Report", desc: "Redact secrets, build report", now: "Redacting secrets and writing the report" },
];

export default function ScanDetailPage() {
  const params = useParams<{ id: string }>();
  const scanId = params?.id ?? "scan_acme_001";

  const [scan, setScan] = useState<Scan | null | undefined>(undefined);
  const [events, setEvents] = useState<ScanEvent[]>([]);
  const [findings, setFindings] = useState<Finding[]>([]);
  const logRef = useRef<HTMLDivElement>(null);

  // Keep the newest log line in view while events stream in.
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [events.length]);

  const load = async () => {
    try {
      const sc = await apiClient.getScan(scanId);
      if (!sc) {
        setScan(null);
        setEvents([]);
        setFindings([]);
        return;
      }
      const [ev, f] = await Promise.all([
        apiClient.getScanEvents(scanId),
        apiClient.getScanFindings(scanId),
      ]);
      setScan(sc);
      setEvents(ev);
      setFindings(f);
    } catch {
      setScan(null);
      setEvents([]);
      setFindings([]);
    }
  };

  const refreshStatusAndFindings = async () => {
    try {
      const [sc, f] = await Promise.all([
        apiClient.getScan(scanId),
        apiClient.getScanFindings(scanId),
      ]);
      if (sc) setScan(sc);
      setFindings(f);
    } catch {
      // ignore transient network glitches during live polling
    }
  };

  useEffect(() => {
    load();
    const unsubMock = subscribeMockStore(() => {
      load();
    });
    const unsubSse = apiClient.subscribeScanStream(scanId, (ev) => {
      setEvents((prev) =>
        prev.some((existing) => existing.id === ev.id) ? prev : [...prev, ev]
      );
      refreshStatusAndFindings();
    });
    return () => {
      unsubMock();
      unsubSse();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanId]);

  const isRunningStatus =
    scan?.status === "running" || scan?.status === "queued";

  useEffect(() => {
    if (!isRunningStatus) return;
    const timer = window.setInterval(() => {
      load();
    }, 1500);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanId, isRunningStatus]);

  if (scan === undefined) {
    return (
      <AppShell title="Scan execution" breadcrumb="Scan">
        <div className="xz-panel p-8 text-xs text-[#64748b]">
          Loading scan execution telemetry...
        </div>
      </AppShell>
    );
  }

  if (scan === null) {
    return (
      <AppShell title="Scan not found" breadcrumb="Scan">
        <div className="xz-panel space-y-4 p-8">
          <p className="text-sm text-[#475569]">
            Scan <code className="font-mono">{scanId}</code> was not found.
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

  const isRunning = scan.status === "running" || scan.status === "queued";
  const currentStage = STAGES.find((s) => s.id === scan.currentStage);
  const statusMeta = STATUS_META[scan.status];
  const pct = Math.max(0, Math.min(100, scan.progressPct));

  const headline = isRunning
    ? scan.status === "queued"
      ? "Waiting for a free worker"
      : currentStage
        ? currentStage.now
        : "Scanning"
    : scan.status === "completed"
      ? findings.length > 0
        ? `Scan complete. ${findings.length} verified ${findings.length === 1 ? "issue" : "issues"} found.`
        : "Scan complete. No issues found."
      : scan.status === "cancelled"
        ? "This scan was cancelled."
        : "This scan stopped with an error.";

  return (
    <AppShell breadcrumb="Scan">
      {/* 1. Live banner */}
      <section
        className="relative mb-6 overflow-hidden rounded-[24px] p-6 text-white shadow-[0_24px_50px_-24px_rgba(36,87,255,0.65)] sm:p-8"
        style={{ background: statusMeta.gradient }}
      >
        <div aria-hidden="true" className="absolute -right-16 -top-20 h-72 w-72 rounded-full bg-white/15 blur-3xl" />
        <div aria-hidden="true" className="absolute -bottom-24 left-1/3 h-64 w-64 rounded-full bg-[#f43f5e]/25 blur-3xl" />

        <div className="relative flex flex-col gap-7 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
            <ProgressRing pct={pct} running={isRunning} />
            <div className="min-w-0">
              <span className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-[12.5px] font-bold text-[#0a1033] shadow-sm">
                <span className="relative flex h-2 w-2">
                  {isRunning && (
                    <span
                      className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-70"
                      style={{ backgroundColor: statusMeta.dot }}
                    />
                  )}
                  <span
                    className="relative inline-flex h-2 w-2 rounded-full"
                    style={{ backgroundColor: statusMeta.dot }}
                  />
                </span>
                {statusMeta.label}
                <span className="font-medium text-[#8792a5]">
                  · {PROFILE_LABEL[scan.profile]}
                </span>
              </span>
              <h1 className="mt-3 break-all text-[28px] font-extrabold leading-tight tracking-[-0.03em] sm:text-[34px]">
                {scan.targetDomain}
              </h1>
              <p className="mt-1.5 text-[15.5px] font-medium text-white/90">
                {headline}
              </p>
              <p className="mt-1 font-mono text-[12px] text-white/60">
                {scan.id}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            {scan.status === "completed" && (
              <Link
                href={`/scans/${scan.id}/report`}
                className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-[14px] font-bold text-[#2457ff] shadow-lg transition hover:bg-[#eef2ff]"
              >
                <FileBarChart2 className="h-4 w-4" />
                View report
              </Link>
            )}
            {isRunning && (
              <button
                type="button"
                onClick={async () => {
                  await apiClient.cancelScan(scan.id);
                  await load();
                }}
                className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-[14px] font-bold text-[#e11d48] shadow-lg transition hover:bg-[#fff1f3]"
              >
                <StopCircle className="h-4 w-4" />
                Cancel scan
              </button>
            )}
            <Link
              href="/scans"
              className="inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-[14px] font-bold text-white ring-1 ring-white/40 transition hover:bg-white/10"
            >
              <ArrowLeft className="h-4 w-4" />
              All scans
            </Link>
          </div>
        </div>
      </section>

      {/* 2. Live numbers */}
      <section className="mb-6 grid grid-cols-2 gap-4 xl:grid-cols-4">
        {[
          { icon: Network, color: "#2457ff", label: "Endpoints found", value: scan.summaryStats.endpoints },
          { icon: FileCode2, color: "#7c5cff", label: "JavaScript files", value: scan.summaryStats.jsFiles },
          {
            icon: ShieldAlert,
            color: findings.length > 0 ? "#f43f5e" : "#0fb5a6",
            label: "Verified findings",
            value: findings.length,
          },
          { icon: Timer, color: "#f59e0b", label: "Time elapsed", value: formatDuration(scan.durationSec) },
        ].map((k) => (
          <div key={k.label} className="xz-panel flex items-center gap-4 p-5">
            <span
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white"
              style={{ backgroundColor: k.color, boxShadow: `0 8px 18px -8px ${k.color}` }}
            >
              <k.icon className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-[#545f75]">{k.label}</p>
              <p className="text-[26px] font-extrabold leading-tight tracking-[-0.035em] text-[#0a1033] tabular-nums">
                {k.value}
              </p>
            </div>
          </div>
        ))}
      </section>

      {/* 3. Pipeline */}
      <section className="xz-panel mb-6 p-6">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[17px] font-extrabold tracking-[-0.02em] text-[#0a1033]">
            Scan progress
          </h2>
          <span className="text-[13px] font-semibold text-[#545f75]">
            {scan.completedStages.length} of {STAGES.length} stages done
          </span>
        </div>
        <ol className="relative grid grid-cols-1 gap-5 sm:grid-cols-3 lg:grid-cols-6 lg:gap-3">
          <div
            aria-hidden="true"
            className="absolute left-[18px] top-[17px] hidden h-[3px] rounded-full bg-[#eff1f6] lg:block"
            style={{ width: "calc((100% - 60px) * 5 / 6 + 60px)" }}
          />
          <div
            aria-hidden="true"
            className="absolute left-[18px] top-[17px] hidden h-[3px] rounded-full bg-gradient-to-r from-[#0fb5a6] to-[#2457ff] transition-all duration-700 lg:block"
            style={{
              width: `calc(((100% - 60px) * 5 / 6 + 60px) * ${Math.min(scan.completedStages.length, STAGES.length - 1) / (STAGES.length - 1)})`,
            }}
          />
          {STAGES.map((st, i) => {
            const done = scan.completedStages.includes(st.id);
            const active = isRunning && scan.currentStage === st.id;
            return (
              <li key={st.id} className="relative flex gap-3 lg:flex-col lg:gap-3">
                <span
                  className={cn(
                    "relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[13px] font-extrabold",
                    done
                      ? "bg-[#0fb5a6] text-white"
                      : active
                        ? "bg-[#2457ff] text-white shadow-[0_0_0_6px_rgba(36,87,255,0.15)]"
                        : "bg-[#eff1f6] text-[#8792a5]"
                  )}
                >
                  {done ? (
                    <Check className="h-4 w-4" strokeWidth={3} />
                  ) : active ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    i + 1
                  )}
                </span>
                <div>
                  <div
                    className={cn(
                      "text-[14px] font-bold",
                      done || active ? "text-[#0a1033]" : "text-[#8792a5]"
                    )}
                  >
                    {st.label}
                  </div>
                  <div className="mt-0.5 text-[12.5px] leading-snug text-[#545f75]">
                    {st.desc}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {/* 4. Log + findings */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="overflow-hidden rounded-[var(--radius)] bg-[#0b1033] shadow-[var(--shadow-md)] lg:col-span-7">
          <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
            <div className="flex items-center gap-3">
              <div className="flex gap-1.5" aria-hidden="true">
                <span className="h-2.5 w-2.5 rounded-full bg-[#f43f5e]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#f59e0b]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#0fb5a6]" />
              </div>
              <h2 className="text-[14px] font-bold text-white">Live activity</h2>
            </div>
            <span className="text-[12px] font-medium text-[#8792a5]">
              {events.length} {events.length === 1 ? "event" : "events"}
            </span>
          </div>
          <div
            ref={logRef}
            role="log"
            aria-live="polite"
            className="h-[420px] overflow-y-auto px-2 py-3 font-mono text-[12px] leading-relaxed"
          >
            {events.length === 0 ? (
              <div className="px-3 py-2 text-[#8792a5]">Waiting for the worker to start...</div>
            ) : (
              events.map((ev) => (
                <div key={ev.id} className="flex items-start gap-3 rounded-lg px-3 py-1.5 hover:bg-white/[0.04]">
                  <span className="shrink-0 text-[#5b6685]">
                    {new Date(ev.timestamp).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                    })}
                  </span>
                  <span className={cn("w-[72px] shrink-0 font-bold", LEVEL_COLOR[ev.level] ?? "text-[#8fb0ff]")}>
                    {ev.level}
                  </span>
                  <span className="min-w-0 break-words text-[#d6deff]">{ev.message}</span>
                </div>
              ))
            )}
            {isRunning && (
              <div className="px-3 py-1.5 text-[#8fb0ff]">
                <span className="inline-block h-4 w-2 animate-pulse bg-[#8fb0ff] align-middle" />
              </div>
            )}
          </div>
        </div>

        <div className="xz-panel flex flex-col overflow-hidden lg:col-span-5">
          <div className="flex items-center justify-between px-5 py-4">
            <h2 className="text-[17px] font-extrabold tracking-[-0.02em] text-[#0a1033]">
              Verified findings
            </h2>
            <span className="rounded-full bg-[#f1f3f7] px-2.5 py-0.5 text-[12.5px] font-bold text-[#0a1033] tabular-nums">
              {findings.length}
            </span>
          </div>
          <div className="max-h-[420px] flex-1 space-y-2.5 overflow-y-auto px-4 pb-4">
            {findings.length === 0 ? (
              <div className="flex h-full min-h-[260px] flex-col items-center justify-center px-6 text-center">
                <span
                  className={cn(
                    "flex h-14 w-14 items-center justify-center rounded-2xl",
                    isRunning ? "bg-[#eef2ff] text-[#2457ff]" : "bg-[#e7f8f5] text-[#0fb5a6]"
                  )}
                >
                  {isRunning ? <Radar className="h-7 w-7 animate-pulse" /> : <ShieldCheck className="h-7 w-7" />}
                </span>
                <p className="mt-4 text-[15px] font-bold text-[#0a1033]">
                  {isRunning ? "Looking for issues..." : "No issues found"}
                </p>
                <p className="mt-1 text-[13px] text-[#545f75]">
                  {isRunning
                    ? "Issues appear here as soon as they are proven."
                    : "Nothing could be confirmed by execution in this scan."}
                </p>
              </div>
            ) : (
              [...findings]
                .sort((a, b) => severityOrder(a.severity) - severityOrder(b.severity))
                .map((f) => (
                <Link
                  key={f.id}
                  href={`/scans/${scan.id}/report?finding=${f.id}`}
                  className="group relative block overflow-hidden rounded-2xl bg-[#f8f9fc] py-3 pl-5 pr-4 ring-1 ring-black/[0.04] transition hover:bg-white hover:shadow-[var(--shadow-sm)]"
                >
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-0 left-0 w-1"
                    style={{ backgroundColor: SEV_COLOR[f.severity] ?? "#8792a5" }}
                  />
                  <div className="flex items-center justify-between gap-2">
                    <SeverityBadge severity={f.severity} />
                    <span className="text-[13px] font-extrabold tabular-nums" style={{ color: SEV_COLOR[f.severity] ?? "#8792a5" }}>
                      {f.cvssScore.toFixed(1)}
                    </span>
                  </div>
                  <div className="mt-1.5 text-[13.5px] font-bold leading-snug text-[#0a1033] group-hover:text-[#2457ff]">
                    {f.title}
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[11.5px] text-[#8792a5]">
                    {f.affectedUrl}
                  </div>
                </Link>
              ))
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

const PROFILE_LABEL: Record<string, string> = {
  safe: "Quick check",
  standard: "Standard scan",
  deep: "Full scan",
};

const STATUS_META: Record<
  string,
  { label: string; dot: string; gradient: string }
> = {
  queued: {
    label: "Queued",
    dot: "#f59e0b",
    gradient: "linear-gradient(125deg, #2457ff 0%, #4a3cff 55%, #7c5cff 100%)",
  },
  running: {
    label: "Scanning live",
    dot: "#0fb5a6",
    gradient: "linear-gradient(125deg, #2457ff 0%, #4a3cff 55%, #7c5cff 100%)",
  },
  completed: {
    label: "Completed",
    dot: "#0fb5a6",
    gradient: "linear-gradient(125deg, #2457ff 0%, #4a3cff 55%, #7c5cff 100%)",
  },
  cancelled: {
    label: "Cancelled",
    dot: "#8792a5",
    gradient: "linear-gradient(125deg, #3b4556 0%, #545f75 100%)",
  },
  failed: {
    label: "Failed",
    dot: "#f43f5e",
    gradient: "linear-gradient(125deg, #be123c 0%, #e11d48 60%, #f43f5e 100%)",
  },
};

const LEVEL_COLOR: Record<string, string> = {
  INFO: "text-[#8fb0ff]",
  SURFACE: "text-[#5eead4]",
  ROUTER: "text-[#c4b5fd]",
  MODULE: "text-[#93c5fd]",
  FINDING: "text-[#fda4af]",
  WARN: "text-[#fcd34d]",
};

const SEV_COLOR: Record<string, string> = {
  critical: "#f43f5e",
  high: "#f59e0b",
  medium: "#7c5cff",
  low: "#2457ff",
  info: "#8792a5",
};

function ProgressRing({ pct, running }: { pct: number; running: boolean }) {
  const r = 54;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative h-[140px] w-[140px] shrink-0">
      {running && (
        <span aria-hidden="true" className="absolute inset-2 animate-ping rounded-full bg-white/10 [animation-duration:2.4s]" />
      )}
      <svg viewBox="0 0 140 140" className="relative h-full w-full -rotate-90">
        <circle cx="70" cy="70" r={r} fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth="12" />
        <circle
          cx="70"
          cy="70"
          r={r}
          fill="none"
          stroke="#ffffff"
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct / 100)}
          className="transition-[stroke-dashoffset] duration-700 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span
          className={cn(
            "font-extrabold leading-none tracking-[-0.04em] tabular-nums",
            pct >= 100 ? "text-[28px]" : "text-[34px]"
          )}
        >
          {pct}%
        </span>
        <span className="mt-1 text-[12px] font-semibold text-white/75">
          {running ? "in progress" : "done"}
        </span>
      </div>
    </div>
  );
}
