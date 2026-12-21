"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Cpu,
  Gauge,
  PauseCircle,
  Search,
  Sparkles,
} from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import { AdminEmptyState, AdminKpiCard } from "@/components/admin/admin-ui";
import { apiClient } from "@/lib/api-client";
import { subscribeMockStore } from "@/lib/mock-store";
import type { GlobalModuleConfig } from "@/lib/types";
import { cn } from "@/lib/utils";

const CATEGORY_ORDER = [
  "all",
  "ai",
  "discovery",
  "functional",
  "api",
  "database",
  "business_logic",
  "workflow",
  "performance",
  "security",
] as const;

const CATEGORY_LABELS: Record<string, string> = {
  all: "All Modules",
  ai: "AI Engines",
  discovery: "Discovery",
  functional: "Functional QA",
  api: "API",
  database: "Database",
  business_logic: "Business Logic",
  workflow: "Workflow",
  performance: "Performance",
  security: "Security",
};

export default function AdminModulesPage() {
  const [modules, setModules] = useState<GlobalModuleConfig[]>([]);
  const [catFilter, setCatFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [busyBulk, setBusyBulk] = useState(false);

  const load = async () => {
    setModules(await apiClient.listGlobalModules());
  };

  useEffect(() => {
    load();
    return subscribeMockStore(() => {
      load();
    });
  }, []);

  const enabledCount = modules.filter((m) => m.enabled).length;
  const pausedCount = modules.length - enabledCount;
  const aiModules = modules.filter((m) => m.category === "ai");
  const aiEnabledCount = aiModules.filter((m) => m.enabled).length;

  const avgDurationMs = useMemo(() => {
    if (modules.length === 0) return 0;
    return Math.round(
      modules.reduce((acc, m) => acc + m.avgDurationMs, 0) / modules.length
    );
  }, [modules]);

  const maxDurationMs = useMemo(
    () => Math.max(1, ...modules.map((m) => m.avgDurationMs)),
    [modules]
  );

  const availableCategories = useMemo(() => {
    const present = new Set(modules.map((m) => m.category));
    const ordered: string[] = ["all"];
    for (const c of CATEGORY_ORDER) {
      if (c !== "all" && present.has(c as GlobalModuleConfig["category"])) {
        ordered.push(c);
      }
    }
    for (const c of present) {
      if (!ordered.includes(c)) ordered.push(c);
    }
    return ordered;
  }, [modules]);

  const filtered = useMemo(() => {
    return modules.filter((m) => {
      if (catFilter !== "all" && m.category !== catFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          m.name.toLowerCase().includes(q) ||
          m.moduleId.toLowerCase().includes(q) ||
          m.category.toLowerCase().includes(q) ||
          m.version.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [modules, catFilter, search]);

  const handleToggle = async (moduleId: string, nextEnabled: boolean) => {
    await apiClient.toggleGlobalModule(moduleId, nextEnabled);
    await load();
  };

  const handleBulkToggle = async (enable: boolean) => {
    setBusyBulk(true);
    try {
      const targets = filtered.filter((m) => m.enabled !== enable);
      await Promise.all(
        targets.map((m) => apiClient.toggleGlobalModule(m.moduleId, enable))
      );
      await load();
    } finally {
      setBusyBulk(false);
    }
  };

  return (
    <AdminShell
      title="Scanner & AI modules"
      subtitle="Globally enable, pause, and benchmark all deterministic QA, security, performance, and Google Gemini AI audit modules."
      breadcrumb="Scanner Modules"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busyBulk || filtered.every((m) => m.enabled)}
            onClick={() => handleBulkToggle(true)}
            className="xz-btn-secondary px-3 py-1.5 text-xs"
          >
            Enable all in view
          </button>
          <button
            type="button"
            disabled={busyBulk || filtered.every((m) => !m.enabled)}
            onClick={() => handleBulkToggle(false)}
            className="xz-btn-secondary px-3 py-1.5 text-xs"
          >
            Pause all in view
          </button>
          <span className="inline-flex items-center gap-2 rounded-full border border-[#e4e6ec] bg-white px-3.5 py-1.5 font-mono text-xs font-semibold text-[#15191e]">
            <span className="h-2 w-2 rounded-full bg-[#0e6b45]" />
            Active: {enabledCount}/{modules.length}
          </span>
        </div>
      }
    >
      {/* 1. Module Telemetry KPI Strip */}
      <section className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <AdminKpiCard
          icon={Cpu}
          iconBg="#15191e"
          label="Active engines"
          value={enabledCount}
          suffix={`/ ${modules.length}`}
          hint={`${modules.length - aiModules.length} deterministic + ${aiModules.length} AI`}
        />
        <AdminKpiCard
          icon={Sparkles}
          iconBg="#d95d39"
          label="Gemini AI modules"
          value={aiEnabledCount}
          suffix={`/ ${aiModules.length}`}
          hint="Vision, Attack Chains, Compliance & Patches"
          tag={
            <span className="inline-flex items-center gap-1 rounded-full bg-[#fcf4f1] px-2.5 py-1 text-[11px] font-semibold text-[#d95d39] ring-1 ring-[#f2d6cc]">
              Hybrid AI
            </span>
          }
        />
        <AdminKpiCard
          icon={PauseCircle}
          iconBg="#2c323b"
          label="Paused modules"
          value={pausedCount}
          hint={
            pausedCount === 0
              ? "Full scanner & AI suite active"
              : "Skipped during scan routing"
          }
        />
        <AdminKpiCard
          icon={Gauge}
          iconBg="#0e6b45"
          label="Mean module runtime"
          value={`${(avgDurationMs / 1000).toFixed(2)}s`}
          hint="Average execution time per engine"
          tag={
            <span className="inline-flex items-center gap-1 rounded-full bg-[#ebf9f2] px-2.5 py-1 text-[11px] font-semibold text-[#0e6b45]">
              <CheckCircle2 className="h-3 w-3" />
              Synced
            </span>
          }
        />
      </section>

      {/* 2. Search & Category Filter Bar */}
      <section className="xz-panel mb-5 p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8b8d98]" />
            <input
              type="text"
              placeholder="Search module name, ID, or version..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="xz-input w-full py-2 pl-9 pr-3 text-xs"
            />
          </div>

          <div className="inline-flex flex-wrap gap-1 rounded-2xl bg-[var(--surface-sunken)] p-1 text-[11.5px] font-semibold">
            {availableCategories.map((cat) => {
              const count =
                cat === "all"
                  ? modules.length
                  : modules.filter((m) => m.category === cat).length;
              const isAi = cat === "ai";
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCatFilter(cat)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-3 py-1 transition",
                    catFilter === cat
                      ? isAi
                        ? "bg-[#d95d39] text-white shadow-xs"
                        : "bg-white text-[#15191e] shadow-xs"
                      : isAi
                        ? "text-[#d95d39] hover:bg-[#fcf4f1]"
                        : "text-[#60646c] hover:text-[#15191e]"
                  )}
                >
                  {isAi && <Sparkles className="h-3 w-3" />}
                  <span>
                    {CATEGORY_LABELS[cat] ?? cat.replace(/_/g, " ")}
                  </span>
                  <span className="font-mono text-[10px] opacity-75">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. Modules Table */}
      <section className="xz-panel overflow-hidden">
        {filtered.length === 0 ? (
          <AdminEmptyState
            icon={Cpu}
            title="No scanner modules match"
            description="Adjust your search query or switch back to all categories."
            action={
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setCatFilter("all");
                }}
                className="xz-btn-secondary px-4 py-1.5 text-xs"
              >
                Reset filters
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#e4e6ec] bg-[#f9f9fb]">
                  <th className="xz-th px-5 py-3.5">Module</th>
                  <th className="xz-th px-4 py-3.5">Category</th>
                  <th className="xz-th px-4 py-3.5">Engine version</th>
                  <th className="xz-th px-4 py-3.5">Avg runtime</th>
                  <th className="xz-th px-4 py-3.5 text-right">FP rate</th>
                  <th className="xz-th px-5 py-3.5 text-right">Global status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--divider)]">
                {filtered.map((m) => {
                  const isAi = m.category === "ai";
                  const runtimePct = Math.max(
                    6,
                    Math.round((m.avgDurationMs / maxDurationMs) * 100)
                  );
                  return (
                    <tr
                      key={m.moduleId}
                      className={cn(
                        "transition-colors hover:bg-[#f9f9fb]",
                        !m.enabled && "opacity-65"
                      )}
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={cn(
                              "h-2 w-2 shrink-0 rounded-full",
                              !m.enabled
                                ? "bg-[#d1d5df]"
                                : isAi
                                  ? "bg-[#d95d39]"
                                  : "bg-[#0e6b45]"
                            )}
                          />
                          <div>
                            <div className="flex items-center gap-2 font-semibold text-[#15191e]">
                              <span>{m.name}</span>
                              {isAi && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-[#fcf4f1] px-2 py-0.5 font-mono text-[9.5px] font-bold uppercase text-[#d95d39] ring-1 ring-[#f2d6cc]">
                                  <Sparkles className="h-2.5 w-2.5" />
                                  AI
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] text-[#60646c]">
                              {m.moduleId}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        <span
                          className={cn(
                            "rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-semibold uppercase",
                            isAi
                              ? "border-[#f2d6cc] bg-[#fcf4f1] text-[#d95d39]"
                              : "border-[#e4e6ec] bg-[#f9f9fb] text-[#475569]"
                          )}
                        >
                          {CATEGORY_LABELS[m.category] ??
                            m.category.replace(/_/g, " ")}
                        </span>
                      </td>

                      <td className="px-4 py-3.5 font-mono text-[#334155]">
                        {m.version}
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2.5">
                          <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[#eceef3]">
                            <div
                              className={cn(
                                "h-full rounded-full",
                                isAi ? "bg-[#d95d39]" : "bg-[#15191e]"
                              )}
                              style={{ width: `${runtimePct}%` }}
                            />
                          </div>
                          <span className="font-mono text-[#60646c] tabular-nums">
                            {(m.avgDurationMs / 1000).toFixed(2)}s
                          </span>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 text-right">
                        <span className="rounded-full bg-[#ebf9f2] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#0e6b45]">
                          {m.falsePositiveRate}
                        </span>
                      </td>

                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-2.5">
                          <span className="font-mono text-[11px] text-[#60646c]">
                            {m.enabled ? "Enabled" : "Paused"}
                          </span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={m.enabled}
                            aria-label={`Toggle ${m.name}`}
                            onClick={() => handleToggle(m.moduleId, !m.enabled)}
                            className={cn(
                              "relative inline-flex h-5 w-9 cursor-pointer items-center rounded-full p-0.5 transition-colors",
                              m.enabled ? "bg-[#d95d39]" : "bg-[#d1d5df]"
                            )}
                          >
                            <span
                              className={cn(
                                "h-4 w-4 rounded-full bg-white shadow-xs transition-transform",
                                m.enabled ? "translate-x-4" : "translate-x-0"
                              )}
                            />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AdminShell>
  );
}
