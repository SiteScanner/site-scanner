"use client";

import { useEffect, useState } from "react";
import { AdminShell } from "@/components/admin/admin-shell";
import { apiClient } from "@/lib/api-client";
import { subscribeMockStore } from "@/lib/mock-store";
import type { GlobalModuleConfig } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function AdminModulesPage() {
  const [modules, setModules] = useState<GlobalModuleConfig[]>([]);
  const [catFilter, setCatFilter] = useState<string>("all");

  const load = async () => {
    setModules(await apiClient.listGlobalModules());
  };

  useEffect(() => {
    load();
    return subscribeMockStore(() => {
      load();
    });
  }, []);

  const filtered =
    catFilter === "all"
      ? modules
      : modules.filter((m) => m.category === catFilter);

  const enabledCount = modules.filter((m) => m.enabled).length;

  return (
    <AdminShell
      title="Scanner modules governance"
      subtitle="Globally enable or pause deterministic security modules across all worker nodes."
      breadcrumb="Scanner Modules"
      actions={
        <span className="rounded-md border border-[#e4e6ec] bg-white px-3 py-1.5 font-mono text-xs text-[#475569]">
          Active:{" "}
          <strong className="text-[#15803d]">
            {enabledCount}/{modules.length}
          </strong>
        </span>
      }
    >
      <div className="mb-4 flex flex-wrap gap-1.5">
        {["all", "recon", "misconfig", "injection", "auth", "framework"].map(
          (cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCatFilter(cat)}
              className={cn(
                "rounded-md border px-3 py-1 text-xs font-medium capitalize transition",
                catFilter === cat
                  ? "border-[#d95d39] bg-[#fcf4f1] text-[#d95d39]"
                  : "border-[#e4e6ec] bg-white text-[#60646c] hover:text-[#15191e]"
              )}
            >
              {cat}
            </button>
          )
        )}
      </div>

      <div className="xz-panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#e4e6ec] bg-[#f9f9fb] text-[11px] font-semibold uppercase tracking-wider text-[#60646c]">
                <th className="px-5 py-3">Module</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Engine version</th>
                <th className="px-4 py-3 text-right">Avg runtime</th>
                <th className="px-4 py-3 text-right">FP rate</th>
                <th className="px-5 py-3 text-right">Global status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f3f3f7]">
              {filtered.map((m) => (
                <tr key={m.moduleId} className="hover:bg-[#f9f9fb]">
                  <td className="px-5 py-3.5">
                    <div className="font-semibold text-[#15191e]">{m.name}</div>
                    <div className="font-mono text-[11px] text-[#60646c]">
                      {m.moduleId}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 font-mono text-[11px] uppercase text-[#475569]">
                    {m.category}
                  </td>
                  <td className="px-4 py-3.5 font-mono text-[#334155]">
                    {m.version}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono text-[#60646c]">
                    {(m.avgDurationMs / 1000).toFixed(2)}s
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono text-[#15803d]">
                    {m.falsePositiveRate}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={m.enabled}
                      onClick={() =>
                        apiClient.toggleGlobalModule(m.moduleId, !m.enabled)
                      }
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
