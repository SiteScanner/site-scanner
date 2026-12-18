"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  GitBranch,
  Layers,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
} from "lucide-react";
import { CopyButton } from "@/components/ui/copy-button";
import { SeverityBadge } from "@/components/ui/badges";
import { apiClient } from "@/lib/api-client";
import type { AiAuditReport, Scan } from "@/lib/types";
import { cn } from "@/lib/utils";

const VERDICT_META = {
  ship: {
    label: "Ready to Ship",
    bg: "bg-[#ebf9f2]",
    border: "border-[#bbf7d0]",
    text: "text-[#0e6b45]",
    icon: ShieldCheck,
  },
  fix_before_ship: {
    label: "Fix Before Ship",
    bg: "bg-[#fff6e8]",
    border: "border-[#fde68a]",
    text: "text-[#a65300]",
    icon: AlertTriangle,
  },
  block_release: {
    label: "Block Release",
    bg: "bg-[#fcf4f1]",
    border: "border-[#f2d6cc]",
    text: "text-[#c42300]",
    icon: ShieldAlert,
  },
} as const;

const COMPLIANCE_STYLE = {
  pass: { label: "Pass", cls: "border-[#bbf7d0] bg-[#ebf9f2] text-[#0e6b45]" },
  at_risk: { label: "At Risk", cls: "border-[#fde68a] bg-[#fff6e8] text-[#a65300]" },
  fail: { label: "Fail", cls: "border-[#f2d6cc] bg-[#fcf4f1] text-[#c42300]" },
} as const;

export function AiAuditPanel({
  scan,
  readOnly = false,
  onAuditComplete,
}: {
  scan: Scan;
  readOnly?: boolean;
  onAuditComplete?: (updated: Scan) => void;
}) {
  const [running, setRunning] = useState(false);
  const [err, setErr] = useState("");
  const [localAudit, setLocalAudit] = useState<AiAuditReport | null>(
    scan.aiAudit ?? scan.summaryStats?.aiAudit ?? null
  );

  const audit = localAudit ?? scan.aiAudit ?? scan.summaryStats?.aiAudit ?? null;

  const handleRun = async () => {
    setErr("");
    setRunning(true);
    try {
      const updated = await apiClient.triggerAiAudit(scan.id);
      const nextAudit = updated.aiAudit ?? updated.summaryStats?.aiAudit ?? null;
      setLocalAudit(nextAudit);
      onAuditComplete?.(updated);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not run AI Full Audit.");
    } finally {
      setRunning(false);
    }
  };

  if (!audit || audit.status === "failed") {
    return (
      <div className="xz-panel p-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#f2d6cc] bg-[#fcf4f1] px-3 py-1 text-[12px] font-semibold text-[#d95d39]">
              <Sparkles className="h-3.5 w-3.5" />
              Google Gemini Whole-Site Auditor
            </div>
            <h3 className="mt-3 text-[20px] font-extrabold tracking-[-0.025em] text-[#15191e]">
              {audit?.status === "failed"
                ? "AI Full Audit did not complete"
                : "Run an AI Full Audit on this scan"}
            </h3>
            <p className="mt-1.5 text-[14px] leading-relaxed text-[#60646c]">
              Analyze all corroborated findings, discovered endpoints, tech stack, and browser QA
              telemetry with Google Gemini to generate multi-step attack chains, OWASP/SOC 2
              compliance mapping, a prioritized 24h/7d/30d roadmap, and stack-specific code patches.
            </p>
            {(audit?.error || err) && (
              <div className="mt-3 rounded-xl border border-[#f2d6cc] bg-[#fcf4f1] px-3.5 py-2.5 text-[13px] text-[#c42300]">
                {err || audit?.error}
              </div>
            )}
          </div>
          {!readOnly && (
            <button
              type="button"
              disabled={running || scan.status !== "completed"}
              onClick={handleRun}
              className="xz-btn inline-flex shrink-0 items-center gap-2 px-5 py-2.5 text-[13.5px]"
            >
              {running ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Running Gemini Audit...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  {audit?.status === "failed" ? "Retry AI Audit" : "Run AI Full Audit"}
                </>
              )}
            </button>
          )}
        </div>
      </div>
    );
  }

  const verdict = VERDICT_META[audit.releaseVerdict] ?? VERDICT_META.fix_before_ship;
  const VerdictIcon = verdict.icon;

  return (
    <div className="space-y-6">
      {/* 1. Executive Verdict */}
      <section className="xz-panel p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#e4e6ec] pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-bold",
                  verdict.bg,
                  verdict.border,
                  verdict.text
                )}
              >
                <VerdictIcon className="h-3.5 w-3.5" />
                {verdict.label}
              </span>
              <span className="rounded-full border border-[#e4e6ec] bg-[#f9f9fb] px-2.5 py-1 font-mono text-[11.5px] text-[#60646c]">
                {audit.model}
              </span>
              {audit.visionAnalyzed && (
                <span className="rounded-full border border-[#f2d6cc] bg-[#fcf4f1] px-2.5 py-1 text-[11.5px] font-semibold text-[#d95d39]">
                  Vision Analyzed
                </span>
              )}
              <span className="font-mono text-[11.5px] text-[#8b8d98]">
                {(audit.durationMs / 1000).toFixed(1)}s
              </span>
            </div>
            <h3 className="mt-3 text-[20px] font-extrabold tracking-[-0.025em] text-[#15191e]">
              AI Executive Audit Summary
            </h3>
          </div>
          {!readOnly && (
            <button
              type="button"
              disabled={running}
              onClick={handleRun}
              className="xz-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-[12.5px]"
            >
              {running ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Re-run AI Audit
            </button>
          )}
        </div>

        <p className="mt-4 text-[14.5px] leading-relaxed text-[#15191e]">
          {audit.executiveSummary}
        </p>
        {audit.businessRiskNarrative && (
          <p className="mt-3 text-[13.5px] leading-relaxed text-[#60646c]">
            {audit.businessRiskNarrative}
          </p>
        )}

        {audit.topRisks.length > 0 && (
          <div className="mt-5 rounded-xl border border-[#e4e6ec] bg-[#f9f9fb] p-4">
            <p className="text-[11.5px] font-bold uppercase tracking-[0.06em] text-[#60646c]">
              Top Immediate Risks
            </p>
            <ul className="mt-2.5 space-y-2">
              {audit.topRisks.map((risk, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2.5 text-[13.5px] text-[#15191e]"
                >
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#15191e] font-mono text-[11px] font-bold text-white">
                    {idx + 1}
                  </span>
                  <span>{risk}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {audit.visualAuditNotes && audit.visualAuditNotes.length > 0 && (
          <div className="mt-4 rounded-xl border border-[#f2d6cc] bg-[#fcf4f1] p-4">
            <p className="text-[11.5px] font-bold uppercase tracking-[0.06em] text-[#d95d39]">
              Gemini Visual UX &amp; Layout Audit (Desktop + Mobile Screenshots)
            </p>
            <ul className="mt-2.5 space-y-1.5">
              {audit.visualAuditNotes.map((note, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2 text-[13px] text-[#15191e]"
                >
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#d95d39]" />
                  <span>{note}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* 2. Correlated Attack Chains */}
      {audit.attackChains.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-[#d95d39]" />
            <h3 className="text-[18px] font-extrabold tracking-[-0.02em] text-[#15191e]">
              Correlated Attack Chains ({audit.attackChains.length})
            </h3>
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {audit.attackChains.map((chain, i) => (
              <div key={i} className="xz-panel flex flex-col justify-between p-5">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <SeverityBadge severity={chain.severity} />
                    <span className="rounded-md border border-[#e4e6ec] bg-[#f9f9fb] px-2 py-0.5 font-mono text-[11px] text-[#60646c]">
                      Likelihood: {chain.likelihood}
                    </span>
                  </div>
                  <h4 className="mt-2.5 text-[15.5px] font-bold text-[#15191e]">
                    {chain.title}
                  </h4>
                  <ol className="mt-3 space-y-2">
                    {chain.steps.map((step, sIdx) => (
                      <li
                        key={sIdx}
                        className="flex items-start gap-2 text-[13px] text-[#2a2f36]"
                      >
                        <span className="mt-0.5 font-mono text-[11.5px] font-semibold text-[#d95d39]">
                          0{sIdx + 1}
                        </span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>
                <div className="mt-4 rounded-lg border border-[#e4e6ec] bg-[#f9f9fb] px-3 py-2 text-[12.5px] text-[#60646c]">
                  <strong className="text-[#15191e]">Impact:</strong> {chain.businessImpact}
                </div>
              </div>
            ))}
          </div>
  
      </section>
      )}

      {/* 3. Compliance Matrix */}
      {audit.complianceMapping.length > 0 && (
        <section className="xz-panel overflow-hidden">
          <div className="border-b border-[#e4e6ec] px-5 py-4">
            <h3 className="text-[17px] font-extrabold tracking-[-0.02em] text-[#15191e]">
              Compliance &amp; Security Framework Mapping
            </h3>
            <p className="mt-0.5 text-[13px] text-[#60646c]">
              Evidence-backed alignment against OWASP Top 10, SOC 2, ISO 27001, and PCI-DSS.
            </p>
          </div>
          <div className="divide-y divide-[#e4e6ec]">
            {audit.complianceMapping.map((item, idx) => {
              const st = COMPLIANCE_STYLE[item.status] ?? COMPLIANCE_STYLE.at_risk;
              return (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-2 px-5 py-3.5 sm:grid-cols-12 sm:items-center"
                >
                  <div className="sm:col-span-3">
                    <span className="font-mono text-[12px] font-semibold text-[#15191e]">
                      {item.framework}
                    </span>
                    <p className="text-[12px] text-[#60646c]">{item.control}</p>
                  </div>
                  <div className="sm:col-span-2">
                    <span
                      className={cn(
                        "inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold",
                        st.cls
                      )}
                    >
                      {st.label}
                    </span>
                  </div>
                  <div className="text-[13px] text-[#2a2f36] sm:col-span-7">{item.summary}</div>
                </div>
              );
            })}
          </div>
  
      </section>
      )}

      {/* 4. Deep Surface & Logic Insights */}
      {audit.deepInsights.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#d95d39]" />
            <h3 className="text-[18px] font-extrabold tracking-[-0.02em] text-[#15191e]">
              Deep Architecture, Logic &amp; Reliability Insights
            </h3>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {audit.deepInsights.map((ins, i) => (
              <div key={i} className="xz-panel p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-bold text-[#15191e]">{ins.area}</span>
                  <SeverityBadge severity={ins.severity} />
                </div>
                <p className="mt-2 text-[13px] text-[#2a2f36]">{ins.observation}</p>
                <p className="mt-2 rounded-lg bg-[#f3f3f7] px-3 py-2 text-[12.5px] text-[#15191e]">
                  <span className="font-semibold text-[#d95d39]">Fix: </span>
                  {ins.recommendation}
                </p>
              </div>
            ))}
          </div>
  
      </section>
      )}

      {/* 5. Prioritized Remediation Roadmap */}
      {audit.remediationRoadmap.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-[18px] font-extrabold tracking-[-0.02em] text-[#15191e]">
            Prioritized Remediation Roadmap
          </h3>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {(["24h", "7d", "30d"] as const).map((horizon) => {
              const items = audit.remediationRoadmap.filter((r) => r.horizon === horizon);
              const heading =
                horizon === "24h"
                  ? "Immediate (24–48h)"
                  : horizon === "7d"
                    ? "Short-Term (7 Days)"
                    : "Hardening (30 Days)";
              return (
                <div key={horizon} className="xz-panel p-4">
                  <div className="flex items-center justify-between border-b border-[#e4e6ec] pb-2.5">
                    <span className="text-[13.5px] font-bold text-[#15191e]">{heading}</span>
                    <span className="font-mono text-[11.5px] text-[#60646c]">{items.length}</span>
                  </div>
                  <div className="mt-3 space-y-2.5">
                    {items.length === 0 ? (
                      <p className="text-[12.5px] text-[#8b8d98]">No actions in this window.</p>
                    ) : (
                      items.map((item, idx) => (
                        <div
                          key={idx}
                          className="rounded-xl border border-[#e4e6ec] bg-[#f9f9fb] p-3"
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                            <span className="font-bold text-[#d95d39]">{item.priority}</span>
                            <span className="text-[#60646c]">
                              {item.owner} &middot; {item.effort}
                            </span>
                          </div>
                          <p className="mt-1 text-[13px] font-semibold text-[#15191e]">
                            {item.title}
                          </p>
                          <p className="mt-1 text-[12px] text-[#60646c]">{item.impact}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
  
      </section>
      )}

      {/* 6. Stack-Specific Code Patches */}
      {audit.findingPatches.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Code2 className="h-4 w-4 text-[#d95d39]" />
            <h3 className="text-[18px] font-extrabold tracking-[-0.02em] text-[#15191e]">
              AI Stack-Specific Code Patches ({audit.findingPatches.length})
            </h3>
          </div>
          <div className="space-y-3">
            {audit.findingPatches.map((patch, idx) => (
              <div key={idx} className="xz-panel overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e4e6ec] bg-[#f9f9fb] px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[12px] font-semibold text-[#15191e]">
                      {patch.stack}
                    </span>
                    <span className="rounded border border-[#e4e6ec] bg-white px-2 py-0.5 font-mono text-[11px] text-[#60646c]">
                      {patch.findingId}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded border border-[#bbf7d0] bg-[#ebf9f2] px-2 py-0.5 text-[11px] font-medium text-[#0e6b45]">
                      <CheckCircle2 className="h-3 w-3" />
                      {patch.triageConfidence.replace(/_/g, " ")}
                    </span>
                  </div>
                  <CopyButton text={patch.codePatch} label="Copy patch" />
                </div>
                <div className="space-y-3 p-4">
                  <p className="text-[13px] text-[#2a2f36]">
                    <strong className="text-[#15191e]">Root cause:</strong> {patch.rootCause}
                  </p>
                  <pre className="overflow-x-auto rounded-xl border border-[#272c33] bg-[#15191e] p-3.5 font-mono text-[12px] leading-relaxed text-[#f3f3f7]">
                    <code>{patch.codePatch}</code>
                  </pre>
                  {patch.verificationStep && (
                    <div className="flex items-start gap-2 rounded-lg border border-[#e4e6ec] bg-[#f9f9fb] px-3 py-2 font-mono text-[12px] text-[#2a2f36]">
                      <Terminal className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#60646c]" />
                      <span className="break-all">{patch.verificationStep}</span>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
  
      </section>
      )}
    </div>
  );
}
