"use client";

import { useEffect, useState } from "react";
import { Plus, ShieldBan, Trash2 } from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import { apiClient } from "@/lib/api-client";
import { subscribeMockStore } from "@/lib/mock-store";
import type { BlockedPattern } from "@/lib/types";
import { formatRelativeTime } from "@/lib/utils";

export default function AdminGuardrailsPage() {
  const [patterns, setPatterns] = useState<BlockedPattern[]>([]);
  const [pattern, setPattern] = useState("");
  const [type, setType] = useState<"domain" | "cidr" | "tld">("domain");
  const [reason, setReason] = useState("");

  const load = async () => {
    setPatterns(await apiClient.listBlockedPatterns());
  };

  useEffect(() => {
    load();
    return subscribeMockStore(() => {
      load();
    });
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pattern.trim()) return;
    await apiClient.addBlockedPattern({ pattern, type, reason });
    setPattern("");
    setReason("");
  };

  return (
    <AdminShell
      title="Global blocklist & abuse guardrails"
      subtitle="Hard-block restricted TLDs, internal CIDRs, cloud metadata IPs, or abuse-reported domains platform-wide."
      breadcrumb="Blocklist & Abuse"
    >
      {/* Add Blocklist Rule Form */}
      <form onSubmit={handleAdd} className="xz-panel mb-6 p-5">
        <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-[#15191e]">
          <ShieldBan className="h-4 w-4 text-[#dc2626]" />
          Add global blocklist rule
        </div>
        <div className="grid gap-3 sm:grid-cols-12">
          <div className="sm:col-span-3">
            <input
              required
              placeholder="e.g. *.gov or 172.16.0.0/12"
              value={pattern}
              onChange={(e) => setPattern(e.target.value)}
              className="xz-input w-full px-3 py-2 font-mono text-xs"
            />
          </div>
          <div className="sm:col-span-2">
            <select
              value={type}
              onChange={(e) =>
                setType(e.target.value as "domain" | "cidr" | "tld")
              }
              className="xz-input w-full px-2.5 py-2 text-xs"
            >
              <option value="domain">Domain</option>
              <option value="tld">TLD</option>
              <option value="cidr">IP / CIDR</option>
            </select>
          </div>
          <div className="sm:col-span-5">
            <input
              placeholder="Reason (e.g. Abuse ticket #104, regulatory restriction)"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="xz-input w-full px-3 py-2 text-xs"
            />
          </div>
          <div className="sm:col-span-2">
            <button
              type="submit"
              className="xz-btn flex w-full items-center justify-center gap-1.5 py-2 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              Block
            </button>
          </div>
        </div>
      </form>

      {/* Blocklist Table */}
      <div className="xz-panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#e4e6ec] bg-[#f9f9fb] text-[11px] font-semibold uppercase tracking-wider text-[#60646c]">
                <th className="px-5 py-3">Pattern</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Reason</th>
                <th className="px-4 py-3">Added by</th>
                <th className="px-5 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f3f3f7]">
              {patterns.map((p) => (
                <tr key={p.id} className="hover:bg-[#f9f9fb]">
                  <td className="px-5 py-3.5 font-mono font-semibold text-[#b91c1c]">
                    {p.pattern}
                  </td>
                  <td className="px-4 py-3.5">
                    <span className="rounded border border-[#e4e6ec] bg-[#f9f9fb] px-2 py-0.5 font-mono text-[10.5px] uppercase text-[#475569]">
                      {p.type}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 text-[#334155]">{p.reason}</td>
                  <td className="px-4 py-3.5 font-mono text-[11px] text-[#60646c]">
                    {p.addedBy} · {formatRelativeTime(p.createdAt)}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <button
                      type="button"
                      onClick={() => apiClient.removeBlockedPattern(p.id)}
                      title="Remove rule"
                      className="rounded-md p-1.5 text-[#8b8d98] transition hover:bg-[#fef2f2] hover:text-[#dc2626]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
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
