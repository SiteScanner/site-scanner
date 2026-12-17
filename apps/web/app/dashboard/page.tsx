"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { motion } from "framer-motion";
import {
  ArrowRight,
  FileText,
  Gauge,
  Globe,
  Network,
  Play,
  Plus,
  Radar,
  ShieldAlert,
  ShieldCheck,
  TriangleAlert,
  Zap,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import {
  RiskGradeBadge,
  ScanStatusBadge,
  SeverityBadge,
  VerificationBadge,
} from "@/components/ui/badges";
import { apiClient } from "@/lib/api-client";
import { subscribeMockStore } from "@/lib/mock-store";
import type { Finding, Scan, ScanProfile, Target } from "@/lib/types";
import {
  cn,
  computeRiskGrade,
  formatDuration,
  formatRelativeTime,
  severityOrder,
} from "@/lib/utils";

const PROFILE_OPTIONS: {
  id: ScanProfile;
  label: string;
  meta: string;
  icon: typeof ShieldCheck;
}[] = [
  { id: "safe", label: "Safe", meta: "7 QA checks", icon: ShieldCheck },
  { id: "standard", label: "Standard", meta: "14 engines", icon: Radar },
  { id: "deep", label: "Deep", meta: "15 engines + browser", icon: Zap },
];

const EASE = [0.22, 1, 0.36, 1] as const;

const SEV = {
  critical: { label: "Critical", color: "#f43f5e" },
  high: { label: "High", color: "#f59e0b" },
  medium: { label: "Medium", color: "#7c5cff" },
  low: { label: "Low", color: "#2457ff" },
} as const;

/** Animated score ring for the posture hero. */
function ScoreRing({
  score,
  grade,
}: {
  score: number | null;
  grade: string | null;
}) {
  const r = 54;
  const c = 2 * Math.PI * r;
  const pct = score === null ? 0 : Math.max(0, Math.min(100, score)) / 100;
  return (
    <div className="relative h-[140px] w-[140px] shrink-0">
      <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90">
        <circle
          cx="70"
          cy="70"
          r={r}
          fill="none"
          stroke="rgba(255,255,255,0.18)"
          strokeWidth="12"
        />
        <motion.circle
          cx="70"
          cy="70"
          r={r}
          fill="none"
          stroke="#ffffff"
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c * (1 - pct) }}
          transition={{ duration: 1.2, ease: EASE }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-white">
        <span className="text-[38px] font-extrabold leading-none tracking-[-0.04em] tabular-nums">
          {score === null ? "—" : score}
        </span>
        <span className="mt-1 text-[12px] font-semibold text-white/75">
          {grade ? `Grade ${grade}` : "No score yet"}
        </span>
      </div>
    </div>
  );
}

function KpiCard({
  icon: Icon,
  color,
  label,
  value,
  suffix,
  hint,
  tag,
}: {
  icon: typeof Globe;
  color: string;
  label: string;
  value: React.ReactNode;
  suffix?: React.ReactNode;
  hint: React.ReactNode;
  tag?: React.ReactNode;
}) {
  return (
    <div className="xz-panel relative overflow-hidden p-5 transition-shadow hover:shadow-[var(--shadow-md)]">
      <div
        aria-hidden="true"
        className="absolute -right-10 -top-10 h-28 w-28 rounded-full opacity-[0.12] blur-2xl"
        style={{ backgroundColor: color }}
      />
      <div className="relative flex items-start justify-between">
        <span
          className="flex h-10 w-10 items-center justify-center rounded-xl text-white"
          style={{ backgroundColor: color, boxShadow: `0 8px 18px -8px ${color}` }}
        >
          <Icon className="h-5 w-5" />
        </span>
        {tag}
      </div>
      <p className="relative mt-4 text-[13px] font-medium text-[var(--muted)]">
        {label}
      </p>
      <p className="relative mt-1 flex items-baseline gap-1.5">
        <span className="text-[30px] font-extrabold leading-none tracking-[-0.04em] text-[var(--text-strong)] tabular-nums">
          {value}
        </span>
        {suffix && (
          <span className="text-[14px] font-semibold text-[var(--subtle)]">
            {suffix}
          </span>
        )}
      </p>
      <div className="relative mt-2 text-[12.5px] text-[var(--muted)]">{hint}</div>
    </div>
  );
}

export default function DashboardPage() {
  const router = useRouter();
  const [targets, setTargets] = useState<Target[]>([]);
  const [scans, setScans] = useState<Scan[]>([]);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [quickTargetId, setQuickTargetId] = useState("");
  const [quickProfile, setQuickProfile] = useState<ScanProfile>("deep");
  const [chartRange, setChartRange] = useState<"7d" | "30d">("7d");
  const [launchError, setLaunchError] = useState("");
  const [launching, setLaunching] = useState(false);

  const loadData = async () => {
    const [t, s, f] = await Promise.all([
      apiClient.listTargets(),
      apiClient.listScans(),
      apiClient.listAllFindings(),
    ]);
    setTargets(t);
    setScans(s);
    setFindings(f);
    if (!quickTargetId && t.length > 0) {
      const firstVerified = t.find((x) => x.isVerified) ?? t[0];
      setQuickTargetId(firstVerified.id);
    }
  };

  useEffect(() => {
    loadData();
    return subscribeMockStore(() => {
      loadData();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const verifiedCount = targets.filter((t) => t.isVerified).length;
  const openFindings = useMemo(
    () =>
      findings.filter(
        (f) => f.status === "open" || f.status === "in_progress"
      ),
    [findings]
  );
  const criticalCount = openFindings.filter(
    (f) => f.severity === "critical"
  ).length;
  const highCount = openFindings.filter((f) => f.severity === "high").length;
  const mediumCount = openFindings.filter((f) => f.severity === "medium").length;
  const lowCount = openFindings.filter((f) => f.severity === "low").length;
  const totalEndpoints = scans.reduce(
    (acc, sc) => acc + sc.summaryStats.endpoints,
    0
  );
  // Score and report links come from the latest *completed* scan, so a
  // running or failed newest scan doesn't hide the current posture.
  const primaryScan =
    scans.find((sc) => sc.status === "completed") ?? scans[0];
  const hasScore = primaryScan?.status === "completed";
  const score = primaryScan?.riskScore ?? null;
  const grade = hasScore && score !== null
    ? (primaryScan?.riskGrade ?? computeRiskGrade(score))
    : null;

  const topFindings = useMemo(
    () =>
      [...openFindings]
        .sort((a, b) => severityOrder(a.severity) - severityOrder(b.severity))
        .slice(0, 6),
    [openFindings]
  );

  // 100% real chart data derived from actual scan runs (zero hardcoded metrics)
  const chartData = useMemo(() => {
    const limit = chartRange === "7d" ? 7 : 20;
    const recent = [...scans].slice(0, limit).reverse();
    if (recent.length === 0) {
      return [{ label: "No scans yet", endpoints: 0, signals: 0 }];
    }
    return recent.map((sc, idx) => {
      const counts = sc.summaryStats?.severityCounts;
      const totalBugs = counts
        ? counts.critical + counts.high + counts.medium + counts.low + counts.info
        : 0;
      return {
        label: `#${idx + 1} ${sc.targetDomain.slice(0, 12)}`,
        endpoints: sc.summaryStats?.endpoints ?? 0,
        signals: totalBugs,
      };
    });
  }, [scans, chartRange]);
  const selectedTarget = targets.find((t) => t.id === quickTargetId);

  const handleQuickScan = async (e: React.FormEvent) => {
    e.preventDefault();
    setLaunchError("");
    if (!quickTargetId) return;
    setLaunching(true);
    try {
      const sc = await apiClient.startScan(quickTargetId, quickProfile);
      router.push(`/scans/${sc.id}`);
    } catch (err) {
      setLaunchError(
        err instanceof Error ? err.message : "Could not launch scan"
      );
      setLaunching(false);
    }
  };

  const sevCounts = {
    critical: criticalCount,
    high: highCount,
    medium: mediumCount,
    low: lowCount,
  };
  const sevKeys = Object.keys(SEV) as (keyof typeof SEV)[];
  const urgent = criticalCount + highCount;

  return (
    <AppShell
      title="Overview"
      subtitle="Your attack surface, open findings and recent scans at a glance."
      breadcrumb="Overview"
    >
      {/* 1. Posture hero */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: EASE }}
        className="relative mb-6 overflow-hidden rounded-[24px] p-6 text-white shadow-[0_24px_50px_-24px_rgba(36,87,255,0.65)] sm:p-8"
        style={{
          background:
            "linear-gradient(125deg, #2457ff 0%, #4a3cff 55%, #7c5cff 100%)",
        }}
      >
        <div
          aria-hidden="true"
          className="absolute -right-16 -top-20 h-72 w-72 rounded-full bg-white/15 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="absolute -bottom-24 left-1/3 h-64 w-64 rounded-full bg-[#f43f5e]/30 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 opacity-40"
          style={{
            backgroundImage:
              "linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.06) 1px, transparent 1px)",
            backgroundSize: "36px 36px",
            maskImage: "linear-gradient(to left, #000, transparent 70%)",
            WebkitMaskImage: "linear-gradient(to left, #000, transparent 70%)",
          }}
        />

        <div className="relative flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
            <ScoreRing score={hasScore ? score : null} grade={grade} />
            <div>
              <p className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-[12px] font-semibold">
                <Gauge className="h-3.5 w-3.5" />
                Security posture
              </p>
              <h2 className="mt-3 text-[26px] font-extrabold leading-tight tracking-[-0.03em] sm:text-[30px]">
                {hasScore
                  ? urgent > 0
                    ? `${urgent} urgent ${urgent === 1 ? "issue needs" : "issues need"} attention`
                    : "No urgent issues open"
                  : "Run your first scan to get a score"}
              </h2>
              <p className="mt-1.5 text-[14px] text-white/80">
                {primaryScan
                  ? `${primaryScan.targetDomain} · last scan ${formatRelativeTime(primaryScan.startedAt)}`
                  : "Add and verify a domain, then launch a scan below."}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                {sevKeys.map((k) => (
                  <span
                    key={k}
                    className="inline-flex items-center gap-2 rounded-full bg-white/[0.12] px-3 py-1.5 text-[12.5px] font-semibold ring-1 ring-white/20"
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: SEV[k].color }}
                    />
                    {sevCounts[k]} {SEV[k].label}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap gap-3">
            <Link
              href="/targets/new"
              className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-[14px] font-bold text-[#2457ff] shadow-lg transition hover:bg-[#eef2ff]"
            >
              <Plus className="h-4 w-4" />
              New scan
            </Link>
            {primaryScan && (
              <Link
                href={`/scans/${primaryScan.id}/report`}
                className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-[14px] font-bold text-white ring-1 ring-white/40 transition hover:bg-white/10"
              >
                <FileText className="h-4 w-4" />
                Latest report
              </Link>
            )}
          </div>
        </div>
      </motion.section>

      {/* 2. KPI cards */}
      <section className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          icon={Globe}
          color="#2457ff"
          label="Verified targets"
          value={verifiedCount}
          suffix={`/ ${targets.length}`}
          hint="DNS TXT and HTTP verified"
          tag={
            targets.length > verifiedCount ? (
              <span className="rounded-full bg-[#fff4e5] px-2.5 py-1 text-[11.5px] font-semibold text-[#b54708]">
                {targets.length - verifiedCount} pending
              </span>
            ) : undefined
          }
        />
        <KpiCard
          icon={Network}
          color="#7c5cff"
          label="Endpoints mapped"
          value={totalEndpoints}
          hint={`Across ${scans.length} ${scans.length === 1 ? "scan" : "scans"}`}
        />
        <KpiCard
          icon={TriangleAlert}
          color="#f43f5e"
          label="Open findings"
          value={openFindings.length}
          hint={
            <span className="mt-1 flex h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-sunken)]">
              {sevKeys.map((k) => (
                <span
                  key={k}
                  style={{
                    width: `${openFindings.length ? (sevCounts[k] / openFindings.length) * 100 : 0}%`,
                    backgroundColor: SEV[k].color,
                  }}
                />
              ))}
            </span>
          }
          tag={
            urgent > 0 ? (
              <span className="rounded-full bg-[#fff1f3] px-2.5 py-1 text-[11.5px] font-semibold text-[#e11d48]">
                {urgent} urgent
              </span>
            ) : undefined
          }
        />
        <KpiCard
          icon={ShieldCheck}
          color="#0fb5a6"
          label="Scans completed"
          value={scans.filter((x) => x.status === "completed").length}
          suffix={`/ ${scans.length}`}
          hint="Deterministic engine · 0 LLM calls"
        />
      </section>

      {/* 3. Chart + launcher */}
      <section className="mb-6 grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="xz-panel flex flex-col xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3 px-6 pb-2 pt-5">
            <div>
              <h2 className="text-[17px] font-extrabold tracking-[-0.02em] text-[var(--text-strong)]">
                Surface and signals
              </h2>
              <p className="text-[13px] text-[var(--muted)]">
                Endpoints mapped vs. verified findings per scan
              </p>
            </div>
            <div className="inline-flex rounded-full bg-[var(--surface-sunken)] p-1 text-[12px] font-semibold">
              {(["7d", "30d"] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={chartRange === r}
                  onClick={() => setChartRange(r)}
                  className={cn(
                    "rounded-full px-3.5 py-1 uppercase transition",
                    chartRange === r
                      ? "bg-white text-[var(--text-strong)] shadow-sm"
                      : "text-[var(--muted)] hover:text-[var(--text-strong)]"
                  )}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          <div className="h-[260px] w-full px-3 pb-2 pt-3">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={chartData}
                margin={{ top: 8, right: 18, left: -14, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="epFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#2457ff" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="#2457ff" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="sigFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#f43f5e" stopOpacity={0.24} />
                    <stop offset="100%" stopColor="#f43f5e" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="epStroke" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#2457ff" />
                    <stop offset="100%" stopColor="#7c5cff" />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  stroke="#eff1f6"
                  strokeDasharray="4 4"
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#545f75", fontSize: 11 }}
                  dy={8}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#8792a5", fontSize: 11 }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0a1033",
                    border: "none",
                    borderRadius: "12px",
                    boxShadow: "0 12px 28px -8px rgba(10,16,51,0.45)",
                    fontSize: "12px",
                  }}
                  labelStyle={{
                    fontWeight: 700,
                    color: "#ffffff",
                    marginBottom: "4px",
                  }}
                  itemStyle={{ color: "#dfe5ff" }}
                />
                <Area
                  type="monotone"
                  dataKey="endpoints"
                  name="Endpoints mapped"
                  stroke="url(#epStroke)"
                  strokeWidth={3}
                  fill="url(#epFill)"
                  activeDot={{ r: 5, fill: "#2457ff", stroke: "#fff", strokeWidth: 2 }}
                />
                <Area
                  type="monotone"
                  dataKey="signals"
                  name="Verified findings"
                  stroke="#f43f5e"
                  strokeWidth={2.5}
                  fill="url(#sigFill)"
                  activeDot={{ r: 5, fill: "#f43f5e", stroke: "#fff", strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          <div className="flex items-center gap-5 px-6 pb-5 text-[12.5px] font-medium text-[var(--muted)]">
            <span className="inline-flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-gradient-to-r from-[#2457ff] to-[#7c5cff]" />
              Endpoints mapped
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-[#f43f5e]" />
              Verified findings
            </span>
          </div>
        </div>

        {/* Launcher */}
        <div className="xz-panel flex flex-col xl:col-span-4">
          <div className="px-6 pb-1 pt-5">
            <h2 className="text-[17px] font-extrabold tracking-[-0.02em] text-[var(--text-strong)]">
              Launch a scan
            </h2>
            <p className="text-[13px] text-[var(--muted)]">
              Runs in an isolated worker against a verified domain
            </p>
          </div>

          <form
            onSubmit={handleQuickScan}
            className="flex flex-1 flex-col justify-between gap-5 p-6 pt-4"
          >
            <div className="space-y-5">
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label
                    htmlFor="quick-target"
                    className="text-[13px] font-semibold text-[var(--text)]"
                  >
                    Target
                  </label>
                  {selectedTarget && (
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold",
                        selectedTarget.isVerified
                          ? "bg-[#e7f8f5] text-[#0b8f83]"
                          : "bg-[#fff4e5] text-[#b54708]"
                      )}
                    >
                      {selectedTarget.isVerified
                        ? "Verified"
                        : "Needs verification"}
                    </span>
                  )}
                </div>
                {targets.length === 0 && (
                  <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-muted)] px-4 py-3.5 text-[13px] text-[var(--muted)]">
                    No domains yet.{" "}
                    <Link
                      href="/targets/new"
                      className="font-semibold text-[var(--primary)] hover:underline"
                    >
                      Add and verify a domain
                    </Link>{" "}
                    to start scanning.
                  </div>
                )}
                <select
                  id="quick-target"
                  hidden={targets.length === 0}
                  value={quickTargetId}
                  onChange={(e) => setQuickTargetId(e.target.value)}
                  className="xz-input h-11 w-full rounded-xl px-3.5 font-mono text-[13px]"
                >
                  {targets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.domain} {t.isVerified ? "" : "(unverified)"}
                    </option>
                  ))}
                </select>
              </div>

              <fieldset>
                <legend className="mb-2 text-[13px] font-semibold text-[var(--text)]">
                  Profile
                </legend>
                <div className="grid grid-cols-3 gap-2">
                  {PROFILE_OPTIONS.map((p) => {
                    const active = quickProfile === p.id;
                    const Icon = p.icon;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setQuickProfile(p.id)}
                        className={cn(
                          "flex flex-col items-start gap-2 rounded-2xl border p-3 text-left transition",
                          active
                            ? "border-[#2457ff] bg-[#eef2ff] shadow-[0_6px_16px_-10px_rgba(36,87,255,0.8)]"
                            : "border-[var(--border)] bg-white hover:border-[var(--border-strong)]"
                        )}
                      >
                        <span
                          className={cn(
                            "flex h-8 w-8 items-center justify-center rounded-lg",
                            active
                              ? "bg-[#2457ff] text-white"
                              : "bg-[var(--surface-sunken)] text-[var(--muted)]"
                          )}
                        >
                          <Icon className="h-4 w-4" />
                        </span>
                        <span>
                          <span
                            className={cn(
                              "block text-[13px] font-bold",
                              active ? "text-[#2457ff]" : "text-[var(--text-strong)]"
                            )}
                          >
                            {p.label}
                          </span>
                          <span className="block text-[11px] leading-tight text-[var(--muted)]">
                            {p.meta}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              {launchError && (
                <div
                  role="alert"
                  className="xz-notice-danger px-3.5 py-2.5 text-[13px]"
                >
                  {launchError}
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={launching || !quickTargetId}
              className="xz-btn flex h-12 w-full items-center justify-center gap-2 text-[14.5px]"
            >
              <Play className="h-4 w-4 fill-current" />
              {launching ? "Queueing worker..." : "Start scan"}
            </button>
          </form>
        </div>
      </section>

      {/* 4. Priority findings */}
      <section className="xz-panel mb-6 overflow-hidden">
        <div className="flex items-center justify-between px-6 pb-4 pt-5">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#fff1f3] text-[#f43f5e]">
              <ShieldAlert className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-[17px] font-extrabold tracking-[-0.02em] text-[var(--text-strong)]">
                Priority findings
              </h2>
              <p className="text-[13px] text-[var(--muted)]">
                Open, proof-verified issues ranked by CVSS
              </p>
            </div>
          </div>
          {primaryScan && (
            <Link
              href={`/scans/${primaryScan.id}/report`}
              className="xz-btn-secondary inline-flex items-center gap-1.5 px-4 py-2 text-[13px]"
            >
              View all {openFindings.length}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>

        {topFindings.length === 0 ? (
          <div className="border-t border-[var(--divider)] px-6 py-12 text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#e7f8f5] text-[#0fb5a6]">
              <ShieldCheck className="h-6 w-6" />
            </span>
            <p className="mt-3 text-[15px] font-bold text-[var(--text-strong)]">
              No open findings
            </p>
            <p className="mt-1 text-[13px] text-[var(--muted)]">
              Verified issues from your scans will appear here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left">
              <thead>
                <tr className="border-y border-[var(--divider)] bg-[var(--surface-muted)]">
                  <th className="xz-th px-6 py-3">Severity</th>
                  <th className="xz-th px-4 py-3">Vulnerability</th>
                  <th className="xz-th px-4 py-3">Module</th>
                  <th className="xz-th px-4 py-3 text-right">CVSS</th>
                  <th className="xz-th px-6 py-3 text-right">
                    <span className="sr-only">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody className="text-[13.5px]">
                {topFindings.map((f) => {
                  const sevColor =
                    SEV[f.severity as keyof typeof SEV]?.color ?? "#8792a5";
                  return (
                    <tr
                      key={f.id}
                      className="group border-b border-[var(--divider)] transition-colors last:border-b-0 hover:bg-[#f8f9ff]"
                    >
                      <td className="relative px-6 py-3.5">
                        <span
                          aria-hidden="true"
                          className="absolute inset-y-2 left-0 w-1 rounded-r-full"
                          style={{ backgroundColor: sevColor }}
                        />
                        <SeverityBadge severity={f.severity} />
                      </td>
                      <td className="max-w-md px-4 py-3.5">
                        <Link
                          href={`/scans/${f.scanId}/report?finding=${f.id}`}
                          className="block truncate font-semibold text-[var(--text-strong)] hover:text-[#2457ff]"
                        >
                          {f.title}
                        </Link>
                        <div className="mt-0.5 truncate font-mono text-[11.5px] text-[var(--muted)]">
                          {f.affectedUrl}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="rounded-md bg-[var(--surface-sunken)] px-2 py-1 font-mono text-[11.5px] text-[var(--text)]">
                          {f.moduleId}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <span
                          className="text-[15px] font-extrabold tabular-nums"
                          style={{ color: sevColor }}
                        >
                          {f.cvssScore.toFixed(1)}
                        </span>
                      </td>
                      <td className="px-6 py-3.5 text-right">
                        <Link
                          href={`/scans/${f.scanId}/report?finding=${f.id}`}
                          className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[12.5px] font-semibold text-[#2457ff] transition hover:bg-[#eef2ff]"
                        >
                          Inspect
                          <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 5. Recent scans + targets */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="xz-panel overflow-hidden">
          <div className="flex items-center justify-between px-6 pb-3 pt-5">
            <h2 className="text-[17px] font-extrabold tracking-[-0.02em] text-[var(--text-strong)]">
              Recent scans
            </h2>
            <Link
              href="/scans"
              className="inline-flex items-center gap-1 text-[13px] font-semibold text-[#2457ff] hover:underline"
            >
              All scans <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="px-3 pb-3">
            {scans.length === 0 && (
              <p className="px-3 py-6 text-center text-[13px] text-[var(--muted)]">
                No scans yet.
              </p>
            )}
            {scans.slice(0, 4).map((sc) => {
              const c = sc.summaryStats.severityCounts;
              return (
                <Link
                  key={sc.id}
                  href={
                    sc.status === "completed"
                      ? `/scans/${sc.id}/report`
                      : `/scans/${sc.id}`
                  }
                  className="flex items-center gap-4 rounded-2xl px-3 py-3 transition-colors hover:bg-[var(--surface-muted)]"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#2457ff] to-[#7c5cff] text-white shadow-[0_6px_14px_-6px_rgba(36,87,255,0.8)]">
                    <Radar className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14px] font-bold text-[var(--text-strong)]">
                      {sc.targetDomain}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] text-[var(--muted)]">
                      <span className="font-semibold text-[#e11d48]">
                        {c.critical} crit
                      </span>
                      <span className="font-semibold text-[#d97706]">
                        {c.high} high
                      </span>
                      <span>{c.medium} med</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDuration(sc.durationSec)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatRelativeTime(sc.startedAt)}</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <ScanStatusBadge status={sc.status} />
                    <RiskGradeBadge
                      grade={sc.status === "completed" ? sc.riskGrade : null}
                    />
                  </div>
                </Link>
              );
            })}
          </div>
        </div>

        <div className="xz-panel overflow-hidden">
          <div className="flex items-center justify-between px-6 pb-3 pt-5">
            <h2 className="text-[17px] font-extrabold tracking-[-0.02em] text-[var(--text-strong)]">
              Targets
            </h2>
            <div className="flex items-center gap-4">
              <Link
                href="/targets/new"
                className="inline-flex items-center gap-1 text-[13px] font-semibold text-[#2457ff] hover:underline"
              >
                <Plus className="h-3.5 w-3.5" /> Add
              </Link>
              <Link
                href="/targets"
                className="inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--muted)] hover:text-[var(--text-strong)]"
              >
                Manage <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
          <div className="px-3 pb-3">
            {targets.length === 0 && (
              <p className="px-3 py-6 text-center text-[13px] text-[var(--muted)]">
                No targets yet.
              </p>
            )}
            {targets.map((t) => (
              <div
                key={t.id}
                className="flex items-center gap-4 rounded-2xl px-3 py-3 transition-colors hover:bg-[var(--surface-muted)]"
              >
                <span
                  className={cn(
                    "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[14px] font-extrabold uppercase",
                    t.isVerified
                      ? "bg-[#e7f8f5] text-[#0b8f83]"
                      : "bg-[#fff4e5] text-[#b54708]"
                  )}
                >
                  {(t.label || t.domain).slice(0, 1)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[14px] font-bold text-[var(--text-strong)]">
                    {t.label || t.domain}
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[11.5px] text-[var(--muted)]">
                    {t.scopeRules.includeWildcard ? `*.${t.domain}` : t.domain}{" "}
                    · {t.scopeRules.maxRatePerSec} req/s
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2.5">
                  <VerificationBadge verified={t.isVerified} />
                  {t.lastScanId ? (
                    <Link
                      href={`/scans/${t.lastScanId}/report`}
                      className="rounded-full px-3 py-1.5 text-[12.5px] font-semibold text-[#2457ff] transition hover:bg-[#eef2ff]"
                    >
                      Report
                    </Link>
                  ) : (
                    <Link
                      href="/targets"
                      className="rounded-full px-3 py-1.5 text-[12.5px] font-semibold text-[var(--muted)] transition hover:bg-[var(--surface-sunken)]"
                    >
                      Verify
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </AppShell>
  );
}
