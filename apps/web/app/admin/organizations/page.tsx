"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Ban, CheckCircle2, ExternalLink, Search } from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import { apiClient } from "@/lib/api-client";
import { subscribeMockStore } from "@/lib/mock-store";
import type { Organization, PlanTier, TeamMember } from "@/lib/types";
import { cn, formatRelativeTime } from "@/lib/utils";

export default function AdminOrganizationsPage() {
  const router = useRouter();
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [search, setSearch] = useState("");
  const [planFilter, setPlanFilter] = useState<"all" | PlanTier>("all");

  const load = async () => {
    const [o, m] = await Promise.all([
      apiClient.listOrganizations(),
      apiClient.listAllMembers(),
    ]);
    setOrgs(o);
    setMembers(m);
  };

  useEffect(() => {
    load();
    return subscribeMockStore(() => {
      load();
    });
  }, []);

  const filtered = orgs.filter((o) => {
    if (planFilter !== "all" && o.planTier !== planFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        o.name.toLowerCase().includes(q) || o.slug.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleInspectWorkspace = async (orgId: string) => {
    await apiClient.switchOrganization(orgId);
    router.push("/dashboard");
  };

  return (
    <AdminShell
      title="Organizations"
      subtitle="Manage all registered tenant companies, override plans, suspend abusive accounts, or inspect workspaces."
      breadcrumb="Organizations"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8b8d98]" />
          <input
            type="text"
            placeholder="Search company name or slug..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="xz-input w-full py-1.5 pl-8 pr-3 text-xs"
          />
        </div>

        <select
          value={planFilter}
          onChange={(e) => setPlanFilter(e.target.value as "all" | PlanTier)}
          className="xz-input px-3 py-1.5 text-xs"
        >
          <option value="all">All plans</option>
          <option value="Starter">Starter</option>
          <option value="Pro">Pro</option>
          <option value="Enterprise">Enterprise</option>
        </select>
      </div>

      <div className="xz-panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#e4e6ec] bg-[#f9f9fb] text-[11px] font-semibold uppercase tracking-wider text-[#60646c]">
                <th className="px-5 py-3">Organization</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Plan override</th>
                <th className="px-4 py-3 text-right">Seats</th>
                <th className="px-4 py-3">Created</th>
                <th className="px-5 py-3 text-right">Admin actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f3f3f7]">
              {filtered.map((org) => {
                const isSuspended = org.status === "suspended";
                const orgSeats = members.filter(
                  (m) => m.orgId === org.id && m.status === "active"
                ).length;
                return (
                  <tr
                    key={org.id}
                    className="transition-colors hover:bg-[#f9f9fb]"
                  >
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-[#15191e]">
                        {org.name}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-[#60646c]">
                        {org.id} · /{org.slug}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium",
                          isSuspended
                            ? "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]"
                            : "border-[#bbf7d0] bg-[#f0fdf4] text-[#15803d]"
                        )}
                      >
                        <span
                          className={cn(
                            "h-1.5 w-1.5 rounded-full",
                            isSuspended ? "bg-[#dc2626]" : "bg-[#16a34a]"
                          )}
                        />
                        {isSuspended ? "Suspended" : "Active"}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <select
                        aria-label={`Plan for ${org.name}`}
                        value={org.planTier}
                        onChange={(e) =>
                          apiClient.overrideOrgPlan(
                            org.id,
                            e.target.value as PlanTier
                          )
                        }
                        className="xz-input px-2.5 py-1 text-xs font-medium"
                      >
                        <option value="Starter">Starter ($0)</option>
                        <option value="Pro">Pro ($49/mo)</option>
                        <option value="Enterprise">Enterprise ($299/mo)</option>
                      </select>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono font-semibold text-[#15191e]">
                      {orgSeats}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-[11px] text-[#60646c]">
                      {formatRelativeTime(org.createdAt)}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleInspectWorkspace(org.id)}
                          className="xz-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1 text-[11.5px]"
                        >
                          <ExternalLink className="h-3 w-3" />
                          Inspect
                        </button>
                        {isSuspended ? (
                          <button
                            type="button"
                            onClick={() =>
                              apiClient.setOrganizationStatus(org.id, "active")
                            }
                            className="xz-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11.5px] text-[#15803d]"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Reactivate
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              apiClient.setOrganizationStatus(
                                org.id,
                                "suspended"
                              )
                            }
                            className="xz-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11.5px] text-[#dc2626] hover:border-[#fecaca] hover:bg-[#fef2f2]"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            Suspend
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </AdminShell>
  );
}
