"use client";
import { MarkdownText } from "@/components/ui/markdown-text";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Lightbulb,
  Lock,
  MapPin,
  Maximize2,
  Minimize2,
  Radio,
  ShieldCheck,
  Terminal,
  TriangleAlert,
  Wrench,
  X,
} from "lucide-react";
import {
  ConfidenceBadge,
  FindingStatusBadge,
} from "@/components/ui/badges";
import { humanizeFinding } from "@/lib/report-humanizer";
import { CopyButton } from "@/components/ui/copy-button";
import type { AiFindingPatch, Finding, FindingStatus, TeamMember } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Extract HTTP method from rawRequest or curlPoc */
function extractHttpMethod(finding: Finding): string {
  const reqMatch = finding.evidence.rawRequest.match(
    /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+/i
  );
  if (reqMatch) return reqMatch[1].toUpperCase();
  const curlMatch = finding.evidence.curlPoc.match(/-X\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)/i);
  if (curlMatch) return curlMatch[1].toUpperCase();
  return "GET";
}

/** Parse structured telemetry from OOB callback string when available */
function parseOobMetadata(oob?: string) {
  if (!oob) return null;
  const ipMatch = oob.match(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/);
  const latencyMatch = oob.match(/\b(\d+\s*ms)\b/i);
  const protoMatch = oob.match(/\b(HTTP\s+\w+|DNS|HTTPS|SMTP)\b/i);
  return {
    protocol: protoMatch ? protoMatch[1].toUpperCase() : "OOB",
    originIp: ipMatch ? ipMatch[1] : null,
    latency: latencyMatch ? latencyMatch[1] : null,
    raw: oob,
  };
}

/** Lightweight zero-dependency syntax highlighting for HTTP & cURL evidence */
function HighlightedCode({
  code,
  mode,
}: {
  code: string;
  mode: "curl" | "request" | "response";
}) {
  const lines = useMemo(() => code.split("\n"), [code]);

  return (
    <div className="font-mono text-[12px] leading-[1.65]">
      {lines.map((line, i) => {
        let content: React.ReactNode = line || "\u00A0";

        if (mode === "request") {
          if (i === 0) {
            const parts = line.split(" ");
            content = (
              <>
                <span className="font-semibold text-[#7dd3fc]">{parts[0]}</span>{" "}
                <span className="text-[#f9f9fb]">{parts[1] ?? ""}</span>{" "}
                <span className="text-[#8b8d98]">{parts.slice(2).join(" ")}</span>
              </>
            );
          } else {
            const colonIdx = line.indexOf(":");
            if (colonIdx > 0 && !line.trim().startsWith("{") && !line.trim().startsWith("\"")) {
              const key = line.slice(0, colonIdx);
              const val = line.slice(colonIdx + 1);
              content = (
                <>
                  <span className="text-[#e8a894]">{key}</span>
                  <span className="text-[#60646c]">:</span>
                  <span className="text-[#e4e6ec]">{val}</span>
                </>
              );
            } else if (line.includes("[REDACTED]")) {
              content = <span className="text-[#fca5a5]">{line}</span>;
            }
          }
        } else if (mode === "response") {
          if (i === 0 && line.startsWith("HTTP/")) {
            const parts = line.split(" ");
            const status = Number(parts[1]);
            const statusColor =
              status >= 500
                ? "text-[#f87171]"
                : status >= 400
                  ? "text-[#fbbf24]"
                  : status >= 300
                    ? "text-[#60a5fa]"
                    : "text-[#4ade80]";
            content = (
              <>
                <span className="text-[#8b8d98]">{parts[0]}</span>{" "}
                <span className={cn("font-semibold", statusColor)}>
                  {parts.slice(1).join(" ")}
                </span>
              </>
            );
          } else {
            const colonIdx = line.indexOf(":");
            if (colonIdx > 0 && !line.trim().startsWith("{") && !line.trim().startsWith("<") && !line.trim().startsWith("\"")) {
              const key = line.slice(0, colonIdx);
              const val = line.slice(colonIdx + 1);
              content = (
                <>
                  <span className="text-[#e8a894]">{key}</span>
                  <span className="text-[#60646c]">:</span>
                  <span className="text-[#e4e6ec]">{val}</span>
                </>
              );
            }
          }
        } else if (mode === "curl") {
          if (line.trim().startsWith("curl ")) {
            content = (
              <>
                <span className="font-semibold text-[#4ade80]">curl</span>
                <span className="text-[#e4e6ec]">{line.slice(line.indexOf("curl") + 4)}</span>
              </>
            );
          } else if (line.trim().startsWith("-H ") || line.trim().startsWith("-d ") || line.trim().startsWith("--")) {
            const trimmed = line.trimStart();
            const indent = line.slice(0, line.length - trimmed.length);
            const firstSpace = trimmed.indexOf(" ");
            const flag = firstSpace > 0 ? trimmed.slice(0, firstSpace) : trimmed;
            const rest = firstSpace > 0 ? trimmed.slice(firstSpace) : "";
            content = (
              <>
                {indent}
                <span className="text-[#7dd3fc]">{flag}</span>
                <span className="text-[#e4e6ec]">{rest}</span>
              </>
            );
          }
        }

        return (
          <div
            key={i}
            className="flex px-4 hover:bg-white/[0.03]"
          >
            <span className="mr-4 w-6 shrink-0 select-none text-right text-[11px] text-[#475569]">
              {i + 1}
            </span>
            <span className="whitespace-pre text-[#e4e6ec]">{content}</span>
          </div>
        );
      })}
    </div>
  );
}

const METHOD_BADGE: Record<string, string> = {
  GET: "bg-[#fcf4f1] text-[#d95d39] border-[#ecc5b8]",
  POST: "bg-[#f0fdf4] text-[#15803d] border-[#bbf7d0]",
  PUT: "bg-[#fffbeb] text-[#b45309] border-[#fde68a]",
  PATCH: "bg-[#fffbeb] text-[#b45309] border-[#fde68a]",
  DELETE: "bg-[#fef2f2] text-[#b91c1c] border-[#fecaca]",
};

export function FindingDrawer({
  finding,
  aiPatch = null,
  findingIndex,
  totalFindings,
  teamMembers = [],
  readOnly = false,
  onClose,
  onNavigate,
  onUpdate,
}: {
  finding: Finding | null;
  aiPatch?: AiFindingPatch | null;
  findingIndex?: number;
  totalFindings?: number;
  teamMembers?: TeamMember[];
  readOnly?: boolean;
  onClose: () => void;
  onNavigate?: (direction: "prev" | "next") => void;
  onUpdate?: (
    id: string,
    patch: { status?: FindingStatus; notes?: string; assigneeId?: string | null }
  ) => Promise<void>;
}) {
  const [evidenceTab, setEvidenceTab] = useState<
    "curl" | "request" | "response"
  >("curl");
  const [expandedCode, setExpandedCode] = useState(false);
  const [notes, setNotes] = useState(finding?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  // Sync notes & reset expand state when switching findings
  useEffect(() => {
    setNotes(finding?.notes ?? "");
    setExpandedCode(false);
    setJustSaved(false);
  }, [finding?.id, finding?.notes]);

  // Keyboard navigation: Escape closes, Left/Right switches findings
  useEffect(() => {
    if (!finding) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT";
      if (e.key === "Escape") {
        onClose();
      } else if (!inInput && onNavigate) {
        if (e.key === "ArrowLeft" || e.key === "k") {
          onNavigate("prev");
        } else if (e.key === "ArrowRight" || e.key === "j") {
          onNavigate("next");
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [finding, onClose, onNavigate]);

  const handleStatusChange = async (next: FindingStatus) => {
    if (!finding || !onUpdate) return;
    setSaving(true);
    await onUpdate(finding.id, { status: next });
    setSaving(false);
    setJustSaved(true);
    setTimeout(() => setJustSaved(false), 1800);
  };

  const handleSaveNotes = async () => {
    if (!finding || !onUpdate) return;
    setSaving(true);
    await onUpdate(finding.id, { notes });
    setSaving(false);
    setJustSaved(true);
    setTimeout(() => setJustSaved(false), 1800);
  };

  return (
    <AnimatePresence>
      {finding && (
        <div
          className="no-print fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-labelledby="finding-drawer-title"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            aria-hidden="true"
            className="fixed inset-0 bg-[#15191e]/40 backdrop-blur-[2px]"
          />

          {/* Panel */}
          <motion.div
            initial={{ x: 48, opacity: 0.6 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 32, opacity: 0 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 flex h-full w-full max-w-[760px] flex-col overflow-hidden bg-[#f9f9fb] shadow-[-24px_0_60px_-20px_rgba(21,25,30,0.35)] sm:rounded-l-[24px]"
          >
            {(() => {
              const method = extractHttpMethod(finding);
              const oob = parseOobMetadata(finding.evidence.oobCallback);
              const h = humanizeFinding(finding);
              const tone = SEV_TONE[finding.severity] ?? SEV_TONE.info;
              const activeCode =
                evidenceTab === "curl"
                  ? finding.evidence.curlPoc
                  : evidenceTab === "request"
                    ? finding.evidence.rawRequest
                    : finding.evidence.rawResponse;
              const hasPrev =
                typeof findingIndex === "number" && findingIndex > 0;
              const hasNext =
                typeof findingIndex === "number" &&
                typeof totalFindings === "number" &&
                findingIndex < totalFindings - 1;

              return (
                <>
                  {/* ---------- Header: severity-tinted ---------- */}
                  <div
                    className="relative shrink-0 overflow-hidden px-7 pb-6 pt-4"
                    style={{
                      background: `linear-gradient(135deg, ${tone.soft} 0%, #ffffff 70%)`,
                    }}
                  >
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 top-0 h-1"
                      style={{ backgroundColor: tone.color }}
                    />

                    {/* nav row */}
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        {onNavigate &&
                          typeof findingIndex === "number" &&
                          typeof totalFindings === "number" && (
                            <>
                              <button
                                type="button"
                                disabled={!hasPrev}
                                onClick={() => onNavigate("prev")}
                                aria-label="Previous finding"
                                title="Previous finding (←)"
                                className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#60646c] shadow-sm ring-1 ring-black/5 transition hover:text-[#15191e] disabled:opacity-40"
                              >
                                <ChevronLeft className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                disabled={!hasNext}
                                onClick={() => onNavigate("next")}
                                aria-label="Next finding"
                                title="Next finding (→)"
                                className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#60646c] shadow-sm ring-1 ring-black/5 transition hover:text-[#15191e] disabled:opacity-40"
                              >
                                <ChevronRight className="h-4 w-4" />
                              </button>
                              <span className="ml-1 text-[13px] font-semibold text-[#60646c] tabular-nums">
                                Issue {findingIndex + 1} of {totalFindings}
                              </span>
                            </>
                          )}
                      </div>
                      <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close"
                        title="Close (Esc)"
                        className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#60646c] shadow-sm ring-1 ring-black/5 transition hover:text-[#15191e]"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    {/* chips */}
                    <div className="mt-5 flex flex-wrap items-center gap-2">
                      <span
                        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12.5px] font-bold text-white"
                        style={{ backgroundColor: tone.color }}
                      >
                        <TriangleAlert className="h-3.5 w-3.5" />
                        {tone.label}
                      </span>
                      <span
                        title={`CVSS 3.1 vector: ${finding.cvssVector}`}
                        className="rounded-full bg-white px-3 py-1 text-[12.5px] font-bold text-[#15191e] ring-1 ring-black/5"
                      >
                        CVSS {finding.cvssScore.toFixed(1)}
                      </span>
                      <ConfidenceBadge confidence={finding.confidence} />
                      <FindingStatusBadge status={finding.status} />
                      <span className="text-[12.5px] font-medium text-[#8b8d98]">
                        {finding.category}
                      </span>
                    </div>

                    <h2
                      id="finding-drawer-title"
                      className="mt-3 text-[24px] font-extrabold leading-tight tracking-[-0.03em] text-[#15191e]"
                    >
                      {finding.title}
                    </h2>
                    <p className="mt-2 text-[15px] leading-relaxed text-[#3b4556]">
                      {h.plainTitle}
                      <span className="text-[#8b8d98]"> · {h.affectedArea}</span>
                    </p>
                  </div>

                  {/* ---------- Body ---------- */}
                  <div className="flex-1 space-y-4 overflow-y-auto px-5 pb-8 pt-1 sm:px-7">
                    {/* 1. What's wrong */}
                    <DrawerSection step={1} icon={Lightbulb} color="#d95d39" title="What's wrong, and why it matters">
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div>
                          <div className="text-[12.5px] font-bold text-[#15191e]">The problem</div>
                          <p className="mt-1 text-[14px] leading-relaxed text-[#3b4556]">
                            {h.whatIsWrong}
                          </p>
                        </div>
                        <div
                          className="rounded-2xl p-4"
                          style={{ backgroundColor: tone.soft }}
                        >
                          <div className="text-[12.5px] font-bold" style={{ color: tone.ink }}>
                            The risk
                          </div>
                          <p className="mt-1 text-[14px] leading-relaxed text-[#3b4556]">
                            {h.whyItMatters}
                          </p>
                        </div>
                      </div>
                    </DrawerSection>

                    {/* 2. How to fix */}
                    <DrawerSection step={2} icon={Wrench} color="#0fb5a6" title="How to fix it">
                      <MarkdownText
                        text={finding.remediationMd}
                        className="text-[14px] leading-[1.7] text-[#1f2740]"
                      />
                      {aiPatch && (
                        <div className="mt-4 overflow-hidden rounded-2xl border border-[#f2d6cc] bg-[#fcf4f1]">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f2d6cc] px-4 py-2.5">
                            <span className="text-[12px] font-bold text-[#d95d39]">
                              AI Stack Patch ({aiPatch.stack}) &middot; {aiPatch.triageConfidence.replace(/_/g, " ")}
                            </span>
                            <CopyButton text={aiPatch.codePatch} label="Copy patch" />
                          </div>
                          <div className="space-y-2.5 p-4">
                            <p className="text-[13px] text-[#15191e]">{aiPatch.rootCause}</p>
                            <pre className="overflow-x-auto rounded-xl border border-[#272c33] bg-[#15191e] p-3 font-mono text-[12px] leading-relaxed text-[#f3f3f7]">
                              <code>{aiPatch.codePatch}</code>
                            </pre>
                            {aiPatch.verificationStep && (
                              <p className="font-mono text-[11.5px] text-[#60646c]">
                                Verify: {aiPatch.verificationStep}
                              </p>
                            )}
                          </div>
                        </div>
                      )}
                    </DrawerSection>

                    {/* 3. Proof */}
                    <DrawerSection
                      step={3}
                      icon={ShieldCheck}
                      color="#2c323b"
                      title="Proof it's real"
                      aside={
                        finding.classification ? (
                          <span className="rounded-full bg-[#f1edff] px-2.5 py-1 text-[11.5px] font-bold uppercase text-[#2c323b]">
                            {finding.classification.replace(/_/g, " ")}
                            {typeof finding.confidenceScore === "number"
                              ? ` · ${Math.round(finding.confidenceScore * 100)}%`
                              : ""}
                          </span>
                        ) : undefined
                      }
                    >
                      <div className="rounded-2xl border border-[#e4e1ff] bg-[#faf9ff] px-4 py-3.5">
                        <div className="text-[12px] font-bold text-[#2c323b]">
                          What the scanner observed
                        </div>
                        <p className="mt-1 text-[14px] font-medium leading-relaxed text-[#15191e]">
                          {finding.proofSignal}
                        </p>
                        {oob && (
                          <div className="mt-3 border-t border-[#e4e1ff] pt-3">
                            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[12.5px]">
                              <span className="inline-flex items-center gap-1.5 font-bold text-[#0b8f83]">
                                <Radio className="h-3.5 w-3.5" />
                                {oob.protocol} callback received
                              </span>
                              {oob.originIp && (
                                <span className="text-[#60646c]">
                                  From <strong className="text-[#15191e]">{oob.originIp}</strong>
                                </span>
                              )}
                              {oob.latency && (
                                <span className="text-[#60646c]">
                                  In <strong className="text-[#15191e]">{oob.latency}</strong>
                                </span>
                              )}
                            </div>
                            <div className="mt-2 overflow-x-auto rounded-lg bg-white px-3 py-2 font-mono text-[11.5px] text-[#3b4556] ring-1 ring-black/5">
                              {oob.raw}
                            </div>
                          </div>
                        )}
                      </div>

                      {(finding.expectedResult || finding.actualResult) && (
                        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div className="rounded-2xl bg-[#e7f8f5] p-4">
                            <div className="text-[12px] font-bold text-[#0b8f83]">Expected</div>
                            <div className="mt-1 text-[13.5px] leading-relaxed text-[#15191e]">
                              {finding.expectedResult || "—"}
                            </div>
                          </div>
                          <div className="rounded-2xl bg-[#fff1f3] p-4">
                            <div className="text-[12px] font-bold text-[#e11d48]">What actually happened</div>
                            <div className="mt-1 text-[13.5px] leading-relaxed text-[#15191e]">
                              {finding.actualResult || finding.proofSignal}
                            </div>
                          </div>
                        </div>
                      )}
                    </DrawerSection>

                    {/* 4. Where */}
                    <DrawerSection
                      step={4}
                      icon={MapPin}
                      color="#f59e0b"
                      title="Where it is"
                      aside={<CopyButton text={finding.affectedUrl} label="Copy URL" />}
                    >
                      <div className="flex items-start gap-2.5 rounded-2xl bg-[#f9f9fb] px-4 py-3">
                        <span
                          className={cn(
                            "mt-0.5 shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[10.5px] font-bold",
                            METHOD_BADGE[method] ?? "border-[#e4e6ec] bg-white text-[#3b4556]"
                          )}
                        >
                          {method}
                        </span>
                        <code className="min-w-0 flex-1 break-all font-mono text-[13px] font-medium text-[#15191e]">
                          {finding.affectedUrl}
                        </code>
                      </div>

                      <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
                        <Fact label="Parameter" mono>
                          {finding.affectedParam ?? "Path / header / body"}
                        </Fact>
                        <Fact label="Weakness">{finding.cweId}</Fact>
                        <Fact label="Check">
                          <span className="font-mono text-[12px]">{finding.moduleId}</span>
                        </Fact>
                        <div className="col-span-2 sm:col-span-3">
                          <Fact label="OWASP category">{finding.owaspCategory}</Fact>
                        </div>
                      </dl>

                      <details className="group mt-4 rounded-2xl bg-[#f9f9fb] px-4 py-3">
                        <summary className="flex cursor-pointer list-none items-center justify-between text-[13px] font-bold text-[#15191e] [&::-webkit-details-marker]:hidden">
                          Technical detail for engineers
                          <ChevronRight className="h-4 w-4 text-[#8b8d98] transition-transform group-open:rotate-90" />
                        </summary>
                        <div className="mt-3 space-y-3 text-[13.5px] leading-relaxed text-[#3b4556]">
                          <p>{finding.description}</p>
                          <p>
                            <strong className="text-[#15191e]">Impact: </strong>
                            {finding.impact}
                          </p>
                          <p className="break-all font-mono text-[11.5px] text-[#8b8d98]">
                            {finding.cvssVector}
                          </p>
                        </div>
                      </details>
                    </DrawerSection>

                    {/* 5. Reproduce */}
                    <DrawerSection step={5} icon={Terminal} color="#15191e" title="Reproduce it">
                      {finding.stepsToReproduce && finding.stepsToReproduce.length > 0 && (
                        <ol className="mb-4 space-y-2">
                          {finding.stepsToReproduce.map((st, idx) => (
                            <li key={idx} className="flex gap-3 text-[13.5px] text-[#3b4556]">
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#fcf4f1] text-[12px] font-bold text-[#d95d39]">
                                {idx + 1}
                              </span>
                              <span className="min-w-0 break-words pt-0.5">{st}</span>
                            </li>
                          ))}
                        </ol>
                      )}

                      <div className="overflow-hidden rounded-2xl bg-[#0b1033]">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-3 py-2">
                          <div className="flex items-center gap-1 rounded-full bg-white/[0.06] p-1">
                            {(
                              [
                                { id: "curl", label: "cURL" },
                                { id: "request", label: "Request" },
                                { id: "response", label: "Response" },
                              ] as const
                            ).map((t) => {
                              const active = evidenceTab === t.id;
                              return (
                                <button
                                  key={t.id}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() => setEvidenceTab(t.id)}
                                  className={cn(
                                    "rounded-full px-3 py-1 text-[12px] font-semibold transition",
                                    active
                                      ? "bg-[#d95d39] text-white"
                                      : "text-[#a5b0cc] hover:text-white"
                                  )}
                                >
                                  {t.label}
                                </button>
                              );
                            })}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setExpandedCode((v) => !v)}
                              aria-label={expandedCode ? "Collapse code" : "Expand code"}
                              className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-1 text-[11.5px] font-medium text-[#d1d5df] transition hover:bg-white/10 hover:text-white"
                            >
                              {expandedCode ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
                              <span className="hidden sm:inline">{expandedCode ? "Compact" : "Expand"}</span>
                            </button>
                            <CopyButton
                              variant="dark"
                              text={activeCode}
                              label={
                                evidenceTab === "curl"
                                  ? "Copy cURL"
                                  : evidenceTab === "request"
                                    ? "Copy request"
                                    : "Copy response"
                              }
                            />
                          </div>
                        </div>

                        {finding.evidence.redactedFields.length > 0 && (
                          <div className="flex items-center gap-2 border-b border-white/10 bg-white/[0.03] px-4 py-1.5 text-[11.5px] text-[#e8a894]">
                            <Lock className="h-3 w-3 shrink-0" />
                            Redacted for safety: {finding.evidence.redactedFields.join(", ")}
                          </div>
                        )}

                        <div
                          className={cn(
                            "overflow-auto py-3.5",
                            expandedCode ? "max-h-[520px]" : "max-h-[260px]"
                          )}
                        >
                          <HighlightedCode code={activeCode} mode={evidenceTab} />
                        </div>
                      </div>

                      {finding.regressionTestCode && (
                        <details className="group mt-3 overflow-hidden rounded-2xl bg-[#0b1033]">
                          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-[13px] font-semibold text-[#dfe5ff] [&::-webkit-details-marker]:hidden">
                            <span className="inline-flex items-center gap-2">
                              <ChevronRight className="h-4 w-4 transition-transform group-open:rotate-90" />
                              Regression test (pytest)
                            </span>
                          </summary>
                          <div className="flex justify-end border-t border-white/10 px-3 py-2">
                            <CopyButton
                              variant="dark"
                              text={finding.regressionTestCode}
                              label="Copy test"
                            />
                          </div>
                          <pre className="overflow-x-auto border-t border-white/10 p-4 font-mono text-[11.5px] leading-relaxed text-[#e4e6ec]">
                            {finding.regressionTestCode}
                          </pre>
                        </details>
                      )}
                    </DrawerSection>

                    {/* 6. Track */}
                    {!readOnly && onUpdate && (
                      <DrawerSection
                        step={6}
                        icon={ClipboardCheck}
                        color="#d95d39"
                        title="Track the fix"
                        aside={
                          saving || justSaved ? (
                            <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#0b8f83]">
                              <Check className="h-3.5 w-3.5" />
                              {saving ? "Saving..." : "Saved"}
                            </span>
                          ) : undefined
                        }
                      >
                        <div className="text-[12.5px] font-bold text-[#15191e]">Status</div>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {(
                            [
                              { id: "open", label: "Open" },
                              { id: "in_progress", label: "In review" },
                              { id: "fixed", label: "Resolved" },
                              { id: "accepted_risk", label: "Accepted risk" },
                              { id: "false_positive", label: "Dismissed" },
                            ] as const
                          ).map((st) => (
                            <button
                              key={st.id}
                              type="button"
                              aria-pressed={finding.status === st.id}
                              onClick={() => handleStatusChange(st.id)}
                              className={cn(
                                "rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition",
                                finding.status === st.id
                                  ? "border-[#d95d39] bg-[#d95d39] text-white shadow-[0_6px_14px_-6px_rgba(21,25,30,0.8)]"
                                  : "border-[#e4e6ec] bg-white text-[#3b4556] hover:border-[#d3d8e4]"
                              )}
                            >
                              {st.label}
                            </button>
                          ))}
                        </div>

                        <div className="mt-4 grid gap-3 sm:grid-cols-2">
                          <div>
                            <label htmlFor="finding-owner" className="mb-1.5 block text-[12.5px] font-bold text-[#15191e]">
                              Owner
                            </label>
                            <select
                              id="finding-owner"
                              value={finding.assigneeId ?? ""}
                              onChange={async (e) => {
                                if (!onUpdate) return;
                                setSaving(true);
                                await onUpdate(finding.id, {
                                  assigneeId: e.target.value || null,
                                });
                                setSaving(false);
                                setJustSaved(true);
                                setTimeout(() => setJustSaved(false), 1800);
                              }}
                              className="xz-input h-11 w-full rounded-xl px-3 text-[13.5px]"
                            >
                              <option value="">Unassigned</option>
                              {teamMembers
                                .filter((m) => m.status === "active")
                                .map((m) => (
                                  <option key={m.id} value={m.id}>
                                    {m.name} ({m.role.toUpperCase()})
                                  </option>
                                ))}
                            </select>
                          </div>
                          <div>
                            <label htmlFor="finding-note" className="mb-1.5 block text-[12.5px] font-bold text-[#15191e]">
                              Ticket or fix note
                            </label>
                            <div className="flex gap-2">
                              <input
                                id="finding-note"
                                type="text"
                                placeholder="e.g. JIRA-412, fixed in PR #88"
                                value={notes}
                                onChange={(e) => setNotes(e.target.value)}
                                className="xz-input h-11 min-w-0 flex-1 rounded-xl px-3 text-[13.5px]"
                              />
                              <button
                                type="button"
                                onClick={handleSaveNotes}
                                disabled={saving}
                                className="xz-btn h-11 px-4 text-[13.5px]"
                              >
                                Save
                              </button>
                            </div>
                          </div>
                        </div>
                      </DrawerSection>
                    )}
                  </div>
                </>
              );
            })()}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

const SEV_TONE: Record<
  string,
  { label: string; color: string; soft: string; ink: string }
> = {
  critical: { label: "Critical", color: "#f43f5e", soft: "#fff1f3", ink: "#e11d48" },
  high: { label: "High", color: "#f59e0b", soft: "#fff6e6", ink: "#b45309" },
  medium: { label: "Medium", color: "#2c323b", soft: "#f3f0ff", ink: "#6d4aff" },
  low: { label: "Low", color: "#d95d39", soft: "#fcf4f1", ink: "#d95d39" },
  info: { label: "Info", color: "#8b8d98", soft: "#f1f3f7", ink: "#60646c" },
};

function DrawerSection({
  step,
  icon: Icon,
  color,
  title,
  aside,
  children,
}: {
  step: number;
  icon: typeof Wrench;
  color: string;
  title: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-[20px] bg-white p-5 shadow-[0_2px_8px_-2px_rgba(21,25,30,0.06)] ring-1 ring-black/[0.04] sm:p-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-3 text-[16px] font-extrabold tracking-[-0.02em] text-[#15191e]">
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white"
            style={{ backgroundColor: color }}
            aria-hidden="true"
          >
            <Icon className="h-4 w-4" />
          </span>
          <span>
            <span className="sr-only">Step {step}: </span>
            {title}
          </span>
        </h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Fact({
  label,
  mono,
  children,
}: {
  label: string;
  mono?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <dt className="text-[12px] font-medium text-[#8b8d98]">{label}</dt>
      <dd
        className={cn(
          "mt-0.5 text-[13.5px] font-semibold text-[#15191e]",
          mono && "font-mono text-[12.5px]"
        )}
      >
        {children}
      </dd>
    </div>
  );
}
