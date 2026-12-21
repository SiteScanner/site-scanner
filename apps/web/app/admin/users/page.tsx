"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Ban,
  CheckCircle2,
  Crown,
  Search,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  UserCheck,
  Users,
} from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import {
  AdminDrawer,
  AdminEmptyState,
  AdminKpiCard,
} from "@/components/admin/admin-ui";
import { apiClient } from "@/lib/api-client";
import { subscribeMockStore } from "@/lib/mock-store";
import type { AdminUserAccount, PlanTier } from "@/lib/types";
import { cn, formatRelativeTime } from "@/lib/utils";

const PLAN_PRICES: Record<PlanTier, string> = {
  Starter: "$0 / mo",
  Pro: "$49 / mo",
  Enterprise: "$299 / mo",
};

function formatRoleLabel(role: string): string {
  const r = role.toLowerCase();
  if (r === "admin" || r === "owner") return "Admin";
  return "Member";
}

export default function AdminUsersPage() {
  const [users, setUsers] = useState<AdminUserAccount[]>([]);
  const [search, setSearch] = useState("");
  const [planFilter, setPlanFilter] = useState<"all" | PlanTier>("all");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "active" | "suspended"
  >("all");
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = async () => {
    setUsers(await apiClient.listAdminUsers());
  };

  useEffect(() => {
    load();
    return subscribeMockStore(() => {
      load();
    });
  }, []);

  const activeCount = users.filter((u) => u.status !== "suspended").length;
  const suspendedCount = users.length - activeCount;
  const superAdminCount = users.filter((u) => u.isSuperAdmin).length;
  const totalMembers = users.reduce((acc, u) => acc + u.membersCount, 0);

  const filtered = useMemo(() => {
    return users.filter((u) => {
      const isSuspended = u.status === "suspended";
      if (planFilter !== "all" && u.planTier !== planFilter) return false;
      if (statusFilter === "active" && isSuspended) return false;
      if (statusFilter === "suspended" && !isSuspended) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          u.name.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          u.id.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [users, planFilter, statusFilter, search]);

  const selectedUser = useMemo(
    () => users.find((u) => u.id === selectedUserId) ?? null,
    [users, selectedUserId]
  );

  const handleStatusChange = async (
    userId: string,
    status: "active" | "suspended"
  ) => {
    setError("");
    try {
      await apiClient.setAdminUserStatus(userId, status);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update status");
    }
  };

  const handlePlanChange = async (userId: string, planTier: PlanTier) => {
    setError("");
    try {
      await apiClient.setAdminUserPlan(userId, planTier);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update plan");
    }
  };

  const handleSuperAdminToggle = async (
    userId: string,
    isSuperAdmin: boolean
  ) => {
    setError("");
    try {
      await apiClient.toggleAdminUserSuperAdmin(userId, isSuperAdmin);
      await load();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not update admin access"
      );
    }
  };

  return (
    <AdminShell
      title="Users & Accounts"
      subtitle="Manage all registered user accounts, inspect invited account members, override subscription plans, or suspend abusive accounts."
      breadcrumb="Users & Accounts"
      actions={
        <span className="inline-flex items-center gap-2 rounded-full border border-[#e4e6ec] bg-white px-3.5 py-1.5 font-mono text-xs font-semibold text-[#15191e]">
          <span className="h-2 w-2 rounded-full bg-[#0e6b45]" />
          {activeCount} active · {users.length} total
        </span>
      }
    >
      {/* 1. User Accounts KPI Strip */}
      <section className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <AdminKpiCard
          icon={Users}
          iconBg="#15191e"
          label="Registered accounts"
          value={users.length}
          hint="Live user accounts in database"
        />
        <AdminKpiCard
          icon={UserCheck}
          iconBg="#0e6b45"
          label="Active accounts"
          value={activeCount}
          suffix={`/ ${users.length}`}
          hint="Permitted to run deterministic scans"
          tag={
            suspendedCount > 0 ? (
              <span className="rounded-full bg-[#fef2f2] px-2.5 py-1 text-[11px] font-semibold text-[#b91c1c]">
                {suspendedCount} suspended
              </span>
            ) : undefined
          }
        />
        <AdminKpiCard
          icon={Crown}
          iconBg="#d95d39"
          label="Platform Super Admins"
          value={superAdminCount}
          hint="Operators with Control Plane access"
        />
        <AdminKpiCard
          icon={Shield}
          iconBg="#2c323b"
          label="Account members"
          value={totalMembers}
          hint="Owners + invited members combined"
        />
      </section>

      {error && (
        <div
          role="alert"
          className="xz-notice-danger mb-4 px-4 py-2.5 text-xs font-medium"
        >
          {error}
        </div>
      )}

      {/* 2. Faceted Filter Bar */}
      <section className="xz-panel mb-5 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8b8d98]" />
            <input
              type="text"
              placeholder="Search user name, email, or ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="xz-input w-full py-2 pl-9 pr-3 text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-full bg-[var(--surface-sunken)] p-1 text-[11.5px] font-semibold">
              {(["all", "Enterprise", "Pro", "Starter"] as const).map(
                (tier) => (
                  <button
                    key={tier}
                    type="button"
                    onClick={() => setPlanFilter(tier)}
                    className={cn(
                      "rounded-full px-3 py-1 capitalize transition",
                      planFilter === tier
                        ? "bg-white text-[#15191e] shadow-xs"
                        : "text-[#60646c] hover:text-[#15191e]"
                    )}
                  >
                    {tier === "all" ? "All plans" : tier}
                  </button>
                )
              )}
            </div>

            <div className="inline-flex items-center gap-1.5 rounded-full border border-[#e4e6ec] bg-white px-3 py-1 text-xs">
              <SlidersHorizontal className="h-3 w-3 text-[#8b8d98]" />
              <select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(
                    e.target.value as "all" | "active" | "suspended"
                  )
                }
                className="bg-transparent text-xs font-medium text-[#15191e] outline-none"
              >
                <option value="all">All statuses</option>
                <option value="active">Active only</option>
                <option value="suspended">Suspended only</option>
              </select>
            </div>
          </div>
        </div>
      </section>

      {/* 3. High-Density Users Table */}
      <section className="xz-panel overflow-hidden">
        {filtered.length === 0 ? (
          <AdminEmptyState
            icon={Users}
            title="No matching user accounts"
            description="Adjust your search query or reset filters to view all registered users."
            action={
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setPlanFilter("all");
                  setStatusFilter("all");
                }}
                className="xz-btn-secondary px-4 py-1.5 text-xs"
              >
                Reset filters
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#e4e6ec] bg-[#f9f9fb]">
                  <th className="xz-th px-5 py-3.5">User account</th>
                  <th className="xz-th px-4 py-3.5">Status</th>
                  <th className="xz-th px-4 py-3.5">Plan</th>
                  <th className="xz-th px-4 py-3.5 text-right">Members</th>
                  <th className="xz-th px-4 py-3.5 text-right">Scans</th>
                  <th className="xz-th px-4 py-3.5">Joined</th>
                  <th className="xz-th px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--divider)]">
                {filtered.map((u) => {
                  const isSuspended = u.status === "suspended";
                  const initials = u.name
                    .split(" ")
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((w) => w[0]?.toUpperCase())
                    .join("");

                  return (
                    <tr
                      key={u.id}
                      onClick={() => setSelectedUserId(u.id)}
                      className="group cursor-pointer transition-colors hover:bg-[#f9f9fb]"
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <span
                            className={cn(
                              "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[11px] font-bold text-white",
                              isSuspended
                                ? "bg-[#8b8d98]"
                                : u.isSuperAdmin
                                  ? "bg-[#15191e]"
                                  : "bg-[#d95d39]"
                            )}
                          >
                            {initials || "U"}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-[#15191e] group-hover:text-[#d95d39]">
                                {u.name}
                              </span>
                              {u.isSuperAdmin && (
                                <span className="rounded-full bg-[#fcf4f1] px-2 py-0.5 font-mono text-[9.5px] font-bold uppercase text-[#d95d39] ring-1 ring-[#f2d6cc]">
                                  Super Admin
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] text-[#60646c]">
                              {u.email}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                            isSuspended
                              ? "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]"
                              : "border-[#bbf7d0] bg-[#ebf9f2] text-[#0e6b45]"
                          )}
                        >
                          <span
                            className={cn(
                              "h-1.5 w-1.5 rounded-full",
                              isSuspended ? "bg-[#dc2626]" : "bg-[#0e6b45]"
                            )}
                          />
                          {isSuspended ? "Suspended" : "Active"}
                        </span>
                      </td>

                      <td
                        className="px-4 py-3.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <select
                          aria-label={`Plan for ${u.email}`}
                          value={u.planTier}
                          onChange={(e) =>
                            handlePlanChange(u.id, e.target.value as PlanTier)
                          }
                          className="xz-input px-2.5 py-1.5 text-xs font-medium"
                        >
                          <option value="Starter">Starter ($0)</option>
                          <option value="Pro">Pro ($49/mo)</option>
                          <option value="Enterprise">Enterprise ($299/mo)</option>
                        </select>
                      </td>

                      <td className="px-4 py-3.5 text-right font-mono font-bold text-[#15191e] tabular-nums">
                        {u.membersCount}
                      </td>

                      <td className="px-4 py-3.5 text-right font-mono text-[#60646c] tabular-nums">
                        {u.scansCount}
                      </td>

                      <td className="px-4 py-3.5 font-mono text-[11px] text-[#60646c]">
                        {u.createdAt ? formatRelativeTime(u.createdAt) : "—"}
                      </td>

                      <td
                        className="px-5 py-3.5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {isSuspended ? (
                          <button
                            type="button"
                            onClick={() => handleStatusChange(u.id, "active")}
                            className="xz-btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-[11.5px] text-[#0e6b45] hover:border-[#bbf7d0] hover:bg-[#ebf9f2]"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Reactivate
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              handleStatusChange(u.id, "suspended")
                            }
                            className="xz-btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-[11.5px] text-[#b91c1c] hover:border-[#fecaca] hover:bg-[#fef2f2]"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            Suspend
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 4. User Account Dossier Slide-Over Drawer */}
      <AdminDrawer
        open={Boolean(selectedUser)}
        onClose={() => setSelectedUserId(null)}
        title={selectedUser?.name ?? "User Account"}
        subtitle={
          selectedUser ? `${selectedUser.email} · ${selectedUser.id}` : undefined
        }
        badge={
          selectedUser && (
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                selectedUser.status === "suspended"
                  ? "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]"
                  : "border-[#bbf7d0] bg-[#ebf9f2] text-[#0e6b45]"
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  selectedUser.status === "suspended"
                    ? "bg-[#dc2626]"
                    : "bg-[#0e6b45]"
                )}
              />
              {selectedUser.status === "suspended"
                ? "Account Suspended"
                : "Active Account"}
            </span>
          )
        }
        footer={
          selectedUser &&
          (selectedUser.status === "suspended" ? (
            <button
              type="button"
              onClick={() => handleStatusChange(selectedUser.id, "active")}
              className="xz-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Reactivate account
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleStatusChange(selectedUser.id, "suspended")}
              className="xz-btn-danger inline-flex items-center gap-1.5 px-4 py-2 text-xs"
            >
              <Ban className="h-3.5 w-3.5" />
              Suspend account
            </button>
          ))
        }
      >
        {selectedUser && (
          <div className="space-y-6 text-xs">
            {/* Account Summary */}
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl border border-[#e4e6ec] bg-[#f9f9fb] p-3.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#8b8d98]">
                  Plan
                </div>
                <div className="mt-1 text-sm font-extrabold text-[#15191e]">
                  {selectedUser.planTier}
                </div>
                <div className="font-mono text-[10.5px] text-[#60646c]">
                  {PLAN_PRICES[selectedUser.planTier]}
                </div>
              </div>
              <div className="rounded-xl border border-[#e4e6ec] bg-[#f9f9fb] p-3.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#8b8d98]">
                  Targets
                </div>
                <div className="mt-1 font-mono text-sm font-extrabold text-[#15191e]">
                  {selectedUser.targetsCount}
                </div>
                <div className="text-[10.5px] text-[#60646c]">Domains</div>
              </div>
              <div className="rounded-xl border border-[#e4e6ec] bg-[#f9f9fb] p-3.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#8b8d98]">
                  Scans
                </div>
                <div className="mt-1 font-mono text-sm font-extrabold text-[#15191e]">
                  {selectedUser.scansCount}
                </div>
                <div className="text-[10.5px] text-[#60646c]">Executed</div>
              </div>
            </div>

            {/* Instant Plan Override */}
            <div className="rounded-xl border border-[#e4e6ec] p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#60646c]">
                Override subscription tier
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                {(["Starter", "Pro", "Enterprise"] as PlanTier[]).map(
                  (tier) => {
                    const active = selectedUser.planTier === tier;
                    return (
                      <button
                        key={tier}
                        type="button"
                        onClick={() => handlePlanChange(selectedUser.id, tier)}
                        className={cn(
                          "rounded-xl border px-3 py-2.5 text-left transition",
                          active
                            ? "border-[#d95d39] bg-[#fcf4f1] text-[#d95d39]"
                            : "border-[#e4e6ec] bg-white text-[#15191e] hover:border-[#d1d5df]"
                        )}
                      >
                        <div className="text-xs font-bold">{tier}</div>
                        <div className="mt-0.5 font-mono text-[10.5px] opacity-75">
                          {PLAN_PRICES[tier]}
                        </div>
                      </button>
                    );
                  }
                )}
              </div>
            </div>

            {/* Super Admin Privilege Toggle */}
            <div className="flex items-center justify-between gap-4 rounded-xl border border-[#e4e6ec] p-4">
              <div>
                <div className="font-semibold text-[#15191e]">
                  Platform Super Admin access
                </div>
                <p className="mt-0.5 text-[11px] text-[#60646c]">
                  Grants full access to /admin Control Plane across all users.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={selectedUser.isSuperAdmin}
                onClick={() =>
                  handleSuperAdminToggle(
                    selectedUser.id,
                    !selectedUser.isSuperAdmin
                  )
                }
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors",
                  selectedUser.isSuperAdmin ? "bg-[#d95d39]" : "bg-[#d1d5df]"
                )}
              >
                <span
                  className={cn(
                    "h-4 w-4 rounded-full bg-white shadow-xs transition-transform",
                    selectedUser.isSuperAdmin
                      ? "translate-x-4"
                      : "translate-x-0"
                  )}
                />
              </button>
            </div>

            {/* Invited Account Members */}
            <div>
              <div className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#60646c]">
                Members added to this account ({selectedUser.members.length})
              </div>
              {selectedUser.members.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#d1d5df] bg-[#f9f9fb] px-4 py-6 text-center text-[#60646c]">
                  No members added to this account yet.
                </div>
              ) : (
                <div className="divide-y divide-[var(--divider)] overflow-hidden rounded-xl border border-[#e4e6ec]">
                  {selectedUser.members.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-3 bg-white px-4 py-3"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-[#15191e]">
                          {m.name}
                        </div>
                        <div className="truncate font-mono text-[11px] text-[#60646c]">
                          {m.email}
                        </div>
                      </div>
                      <span
                        className={cn(
                          "shrink-0 rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-semibold",
                          formatRoleLabel(m.role) === "Admin"
                            ? "border-[#f2d6cc] bg-[#fcf4f1] text-[#d95d39]"
                            : "border-[#e4e6ec] bg-[#f9f9fb] text-[#475569]"
                        )}
                      >
                        {formatRoleLabel(m.role)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {selectedUser.status === "suspended" && (
              <div className="flex items-start gap-2.5 rounded-xl border border-[#fecaca] bg-[#fef2f2] p-3.5 text-[#912018]">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#dc2626]" />
                <div>
                  <div className="font-semibold">Account is suspended</div>
                  <p className="mt-0.5 text-[11.5px] opacity-90">
                    Outbound scans and workspace access are paused until
                    reactivated.
                  </p>
                </div>
              </div>
            )}
          </div>
        )}
      </AdminDrawer>
    </AdminShell>
  );
}
