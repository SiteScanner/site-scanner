"use client";

import { useEffect, useState } from "react";
import { Lock, RotateCcw } from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import { apiClient } from "@/lib/api-client";
import { subscribeMockStore } from "@/lib/mock-store";
import type { OrgRole, RbacPolicyRow } from "@/lib/types";
import { cn } from "@/lib/utils";

const ROLES: { id: OrgRole; label: string }[] = [
  { id: "owner", label: "Owner" },
  { id: "manager", label: "Manager" },
  { id: "qa", label: "QA Engineer" },
  { id: "developer", label: "Developer" },
  { id: "viewer", label: "Viewer" },
];

export default function AdminRbacPage() {
  const [policies, setPolicies] = useState<RbacPolicyRow[]>([]);

  const load = async () => {
    setPolicies(await apiClient.listRbacPolicies());
  };

  useEffect(() => {
    load();
    return subscribeMockStore(() => {
      load();
    });
  }, []);

  const handleToggle = async (
    policyId: string,
    role: OrgRole,
    current: boolean
  ) => {
    if (role === "owner") return;
    await apiClient.updateRbacPolicy(policyId, role, !current);
  };

  return (
    <AdminShell
      title="Global RBAC policies"
      subtitle="Control default role permissions across all tenant organizations. Changes apply immediately and are logged in the audit trail."
      breadcrumb="RBAC Policies"
      actions={
        <button
          type="button"
          onClick={() => apiClient.resetRbacPolicies()}
          className="xz-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset defaults
        </button>
      }
    >
      <div className="mb-4 rounded-lg border border-[#f2d6cc] bg-[#fcf4f1] px-4 py-3 text-xs text-[#1e3a8a]">
        <strong>Live enforcement:</strong> Any permission toggled here
        immediately updates the RBAC matrix visible to every organization in{" "}
        <code className="font-mono">/team</code> and records an{" "}
        <code className="font-mono">RBAC_POLICY_UPDATED</code> audit event.
      </div>

      <div className="xz-panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#e4e6ec] bg-[#f9f9fb] text-[11px] font-semibold uppercase tracking-wider text-[#60646c]">
                <th className="px-5 py-3.5">Capability</th>
                {ROLES.map((r) => (
                  <th key={r.id} className="px-4 py-3.5 text-center">
                    {r.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f3f3f7]">
              {policies.map((row) => (
                <tr key={row.id} className="hover:bg-[#f9f9fb]">
                  <td className="px-5 py-4">
                    <div className="font-semibold text-[#15191e]">
                      {row.capability}
                    </div>
                    <div className="mt-0.5 text-[11.5px] text-[#60646c]">
                      {row.description}
                    </div>
                  </td>

                  {ROLES.map((r) => {
                    const allowed = row.roles[r.id];
                    const isOwner = r.id === "owner";
                    return (
                      <td key={r.id} className="px-4 py-4 text-center">
                        {isOwner ? (
                          <span
                            title="Organization Owner always retains full access"
                            className="inline-flex items-center gap-1 rounded-md border border-[#e4e6ec] bg-[#f9f9fb] px-2 py-1 text-[10.5px] font-medium text-[#60646c]"
                          >
                            <Lock className="h-3 w-3" />
                            Locked
                          </span>
                        ) : (
                          <button
                            type="button"
                            role="switch"
                            aria-checked={allowed}
                            aria-label={`Toggle ${row.capability} for ${r.label}`}
                            onClick={() => handleToggle(row.id, r.id, allowed)}
                            className={cn(
                              "relative inline-flex h-5 w-9 cursor-pointer items-center rounded-full p-0.5 transition-colors",
                              allowed ? "bg-[#d95d39]" : "bg-[#d1d5df]"
                            )}
                          >
                            <span
                              className={cn(
                                "h-4 w-4 rounded-full bg-white shadow-xs transition-transform",
                                allowed ? "translate-x-4" : "translate-x-0"
                              )}
                            />
                          </button>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AdminShell>
  );
}
