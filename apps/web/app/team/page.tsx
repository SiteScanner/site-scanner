"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Check,
  Clock,
  Mail,
  Minus,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { CopyButton } from "@/components/ui/copy-button";
import { apiClient } from "@/lib/api-client";
import { subscribeMockStore } from "@/lib/mock-store";
import type {
  Finding,
  Organization,
  OrgRole,
  RbacPolicyRow,
  TeamMember,
} from "@/lib/types";
import { cn, formatRelativeTime } from "@/lib/utils";

const ROLE_META: Record<
  OrgRole,
  { label: string; shortDesc: string; badgeCls: string }
> = {
  owner: {
    label: "Owner",
    shortDesc: "Full organization control, billing, domains, and RBAC.",
    badgeCls: "border-[#c7d4ff] bg-[#eef2ff] text-[#2457ff]",
  },
  manager: {
    label: "Manager",
    shortDesc: "Invite team, launch scans, triage & assign findings, share reports.",
    badgeCls: "border-[#ddd6fe] bg-[#f5f3ff] text-[#6d28d9]",
  },
  qa: {
    label: "QA Engineer",
    shortDesc: "Run scans on verified targets, verify fixes, and update triage status.",
    badgeCls: "border-[#a7f3d0] bg-[#ecfdf5] text-[#047857]",
  },
  developer: {
    label: "Developer",
    shortDesc: "Inspect cURL PoCs & HTTP evidence, fix assigned findings, add notes.",
    badgeCls: "border-[#fde68a] bg-[#fffbeb] text-[#b45309]",
  },
  viewer: {
    label: "Viewer",
    shortDesc: "Read-only access to executive dashboards and security reports.",
    badgeCls: "border-[#e2e8f0] bg-[#f8fafc] text-[#475569]",
  },
};

const PERMISSION_MATRIX: {
  capability: string;
  roles: Record<OrgRole, boolean>;
}[] = [
  {
    capability: "Manage organization & workspace settings",
    roles: { owner: true, manager: false, qa: false, developer: false, viewer: false },
  },
  {
    capability: "Invite team members & manage roles",
    roles: { owner: true, manager: true, qa: false, developer: false, viewer: false },
  },
  {
    capability: "Add & verify authorized domains (DNS / HTTP)",
    roles: { owner: true, manager: true, qa: false, developer: false, viewer: false },
  },
  {
    capability: "Launch deterministic security scans",
    roles: { owner: true, manager: true, qa: true, developer: false, viewer: false },
  },
  {
    capability: "Assign vulnerabilities to Developers & QA",
    roles: { owner: true, manager: true, qa: true, developer: false, viewer: false },
  },
  {
    capability: "Update remediation status & engineering notes",
    roles: { owner: true, manager: true, qa: true, developer: true, viewer: false },
  },
  {
    capability: "Inspect technical evidence, cURL PoCs & exports",
    roles: { owner: true, manager: true, qa: true, developer: true, viewer: true },
  },
];

function getInitials(name: string): string {
  return (
    name
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join("") || "TM"
  );
}

export default function TeamPage() {
  const [org, setOrg] = useState<Organization | null>(null);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [rbacPolicies, setRbacPolicies] = useState<RbacPolicyRow[]>([]);
  const [activeTab, setActiveTab] = useState<
    "members" | "invites" | "permissions"
  >("members");
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | OrgRole>("all");
  const [error, setError] = useState("");

  // Invite modal state
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<OrgRole>("developer");
  const [inviteDept, setInviteDept] = useState("");
  const [inviteError, setInviteError] = useState("");

  const load = async () => {
    const [activeOrg, list, allFindings, policies] = await Promise.all([
      apiClient.getActiveOrganization(),
      apiClient.listTeamMembers(),
      apiClient.listAllFindings(),
      apiClient.listRbacPolicies(),
    ]);
    setOrg(activeOrg);
    setMembers(list);
    setFindings(allFindings);
    setRbacPolicies(policies);
  };

  useEffect(() => {
    load();
    return subscribeMockStore(() => {
      load();
    });
  }, []);

  const activeMembers = useMemo(
    () => members.filter((m) => m.status === "active"),
    [members]
  );
  const pendingInvites = useMemo(
    () => members.filter((m) => m.status === "invited"),
    [members]
  );

  const filteredActive = useMemo(() => {
    return activeMembers.filter((m) => {
      if (roleFilter !== "all" && m.role !== roleFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          m.name.toLowerCase().includes(q) ||
          m.email.toLowerCase().includes(q) ||
          (m.department ?? "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [activeMembers, roleFilter, search]);

  const openFindingsByMember = useMemo(() => {
    const map = new Map<string, number>();
    findings.forEach((f) => {
      if (f.assigneeId && (f.status === "open" || f.status === "in_progress")) {
        map.set(f.assigneeId, (map.get(f.assigneeId) ?? 0) + 1);
      }
    });
    return map;
  }, [findings]);

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteError("");
    try {
      await apiClient.inviteMember({
        email: inviteEmail,
        name: inviteName,
        role: inviteRole,
        department: inviteDept,
      });
      setInviteName("");
      setInviteEmail("");
      setInviteDept("");
      setInviteRole("developer");
      setInviteOpen(false);
      setActiveTab("invites");
    } catch (err) {
      setInviteError(
        err instanceof Error ? err.message : "Could not send invitation"
      );
    }
  };

  const handleRoleChange = async (memberId: string, nextRole: OrgRole) => {
    setError("");
    try {
      await apiClient.updateMemberRole(memberId, nextRole);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update role");
    }
  };

  const handleRemove = async (memberId: string) => {
    setError("");
    try {
      await apiClient.removeMember(memberId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove member");
    }
  };

  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "http://localhost:3000";

  const managerQaCount = activeMembers.filter(
    (m) => m.role === "manager" || m.role === "qa"
  ).length;
  const devCount = activeMembers.filter((m) => m.role === "developer").length;

  return (
    <AppShell
      title="Team & access"
      subtitle={`Manage members, security roles (Manager, QA, Developer), and invitations for ${org?.name ?? "your organization"}.`}
      breadcrumb="Team"
      actions={
        <button
          type="button"
          onClick={() => {
            setInviteError("");
            setInviteOpen(true);
          }}
          className="xz-btn inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs"
        >
          <UserPlus className="h-3.5 w-3.5" />
          Invite member
        </button>
      }
    >
      {/* Unified 4-Column Metric Strip */}
      <section className="mb-6 grid grid-cols-2 divide-y divide-[#e2e8f0] overflow-hidden rounded-[10px] border border-[#e2e8f0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="px-5 py-4">
          <div className="text-xs font-medium text-[#64748b]">
            Active members
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight text-[var(--text-strong)] tabular-nums">
            {activeMembers.length}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs font-medium text-[#64748b]">
            Pending invites
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight text-[var(--text-strong)] tabular-nums">
            {pendingInvites.length}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs font-medium text-[#64748b]">
            Managers &amp; QA
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight text-[var(--text-strong)] tabular-nums">
            {managerQaCount}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs font-medium text-[#64748b]">Developers</div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight text-[var(--text-strong)] tabular-nums">
            {devCount}
          </div>
        </div>
      </section>

      {error && (
        <div className="xz-notice-danger mb-4 px-4 py-2.5 text-xs">{error}</div>
      )}

      {/* Underlined Section Tabs */}
      <div className="mb-5 flex items-center gap-6 border-b border-[#e2e8f0]">
        {[
          { id: "members" as const, label: "Members", count: activeMembers.length },
          {
            id: "invites" as const,
            label: "Pending invites",
            count: pendingInvites.length,
          },
          { id: "permissions" as const, label: "Role permissions" },
        ].map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "relative inline-flex items-center gap-2 pb-3 text-[13px] font-medium transition-colors",
                active
                  ? "font-semibold text-[#0a1033] after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-[#2457ff]"
                  : "text-[#64748b] hover:text-[#0a1033]"
              )}
            >
              <span>{tab.label}</span>
              {typeof tab.count === "number" && (
                <span
                  className={cn(
                    "rounded px-1.5 py-0.5 font-mono text-[10.5px]",
                    active
                      ? "bg-[#eef2ff] font-semibold text-[#2457ff]"
                      : "bg-[#f1f5f9] text-[#64748b]"
                  )}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: ACTIVE MEMBERS */}
      {activeTab === "members" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94a3b8]" />
              <input
                type="text"
                placeholder="Search by name, email, or squad..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="xz-input w-full py-1.5 pl-8 pr-3 text-xs"
              />
            </div>

            <select
              aria-label="Filter by role"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as "all" | OrgRole)}
              className="xz-input px-3 py-1.5 text-xs"
            >
              <option value="all">All roles</option>
              <option value="owner">Owner</option>
              <option value="manager">Manager</option>
              <option value="qa">QA Engineer</option>
              <option value="developer">Developer</option>
              <option value="viewer">Viewer</option>
            </select>
          </div>

          <div className="xz-panel overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[11px] font-semibold uppercase tracking-wider text-[#64748b]">
                    <th className="px-5 py-3">Member</th>
                    <th className="px-4 py-3">Squad / Dept</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3 text-right">Assigned open</th>
                    <th className="px-4 py-3">Last active</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f1f5f9] text-[13px]">
                  {filteredActive.map((m) => {
                    const assignedCount = openFindingsByMember.get(m.id) ?? 0;
                    return (
                      <tr
                        key={m.id}
                        className="transition-colors hover:bg-[#f8fafc]"
                      >
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0a1033] text-[11px] font-bold text-white">
                              {getInitials(m.name)}
                            </span>
                            <div className="min-w-0">
                              <div className="font-semibold text-[#0a1033]">
                                {m.name}
                              </div>
                              <div className="font-mono text-[11px] text-[#64748b]">
                                {m.email}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-xs text-[#475569]">
                          {m.department ?? "—"}
                        </td>
                        <td className="px-4 py-3.5">
                          {m.role === "owner" ? (
                            <span
                              className={cn(
                                "inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold",
                                ROLE_META.owner.badgeCls
                              )}
                            >
                              Owner
                            </span>
                          ) : (
                            <select
                              aria-label={`Change role for ${m.name}`}
                              value={m.role}
                              onChange={(e) =>
                                handleRoleChange(m.id, e.target.value as OrgRole)
                              }
                              className="xz-input px-2.5 py-1 text-xs font-medium"
                            >
                              <option value="manager">Manager</option>
                              <option value="qa">QA Engineer</option>
                              <option value="developer">Developer</option>
                              <option value="viewer">Viewer</option>
                            </select>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums">
                          {assignedCount > 0 ? (
                            <span className="rounded bg-[#fef2f2] px-2 py-0.5 font-semibold text-[#b91c1c]">
                              {assignedCount}
                            </span>
                          ) : (
                            <span className="text-[#94a3b8]">0</span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 font-mono text-[11.5px] text-[#64748b]">
                          {m.lastActiveAt
                            ? formatRelativeTime(m.lastActiveAt)
                            : "—"}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          {m.role !== "owner" && (
                            <button
                              type="button"
                              onClick={() => handleRemove(m.id)}
                              title={`Remove ${m.name}`}
                              className="rounded-md p-1.5 text-[#94a3b8] transition hover:bg-[#fef2f2] hover:text-[#dc2626]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PENDING INVITATIONS */}
      {activeTab === "invites" && (
        <div className="xz-panel overflow-hidden">
          {pendingInvites.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
              <Mail className="h-6 w-6 text-[#94a3b8]" />
              <div className="mt-2 text-sm font-semibold text-[#0a1033]">
                No pending invitations
              </div>
              <p className="mt-1 text-xs text-[#64748b]">
                Invite Managers, QA engineers, or Developers to collaborate on
                scans and findings.
              </p>
              <button
                type="button"
                onClick={() => setInviteOpen(true)}
                className="xz-btn mt-4 inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Invite member
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#f1f5f9]">
              {pendingInvites.map((inv) => {
                const inviteUrl = `${origin}/register?invite=${inv.inviteToken ?? inv.id}&org=${org?.slug ?? "workspace"}`;
                return (
                  <div
                    key={inv.id}
                    className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-dashed border-[#cbd5e1] bg-[#f8fafc] text-[11px] font-semibold text-[#64748b]">
                        {getInitials(inv.name)}
                      </span>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[#0a1033]">
                            {inv.name}
                          </span>
                          <span
                            className={cn(
                              "rounded-md border px-2 py-0.5 text-[10.5px] font-semibold",
                              ROLE_META[inv.role].badgeCls
                            )}
                          >
                            {ROLE_META[inv.role].label}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-md border border-[#fde68a] bg-[#fffbeb] px-2 py-0.5 text-[10.5px] font-medium text-[#b45309]">
                            <Clock className="h-3 w-3" />
                            Invited
                          </span>
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-[#64748b]">
                          {inv.email}
                          {inv.department ? ` · ${inv.department}` : ""} · Sent{" "}
                          {formatRelativeTime(inv.joinedAt)}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <CopyButton text={inviteUrl} label="Copy invite link" />
                      <button
                        type="button"
                        onClick={() => apiClient.acceptInvite(inv.id)}
                        className="xz-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1 text-[11.5px] text-[#15803d]"
                      >
                        <UserCheck className="h-3.5 w-3.5" />
                        Accept (demo)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemove(inv.id)}
                        title="Revoke invitation"
                        className="rounded-md p-1.5 text-[#94a3b8] transition hover:bg-[#fef2f2] hover:text-[#dc2626]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: ROLE PERMISSIONS MATRIX */}
      {activeTab === "permissions" && (
        <div className="xz-panel overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[740px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[11px] font-semibold uppercase tracking-wider text-[#64748b]">
                  <th className="px-5 py-3">Capability</th>
                  <th className="px-4 py-3 text-center">Owner</th>
                  <th className="px-4 py-3 text-center">Manager</th>
                  <th className="px-4 py-3 text-center">QA</th>
                  <th className="px-4 py-3 text-center">Developer</th>
                  <th className="px-4 py-3 text-center">Viewer</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f1f5f9]">
                {(rbacPolicies.length > 0 ? rbacPolicies : PERMISSION_MATRIX).map((row) => (
                  <tr key={row.capability} className="hover:bg-[#f8fafc]">
                    <td className="px-5 py-3.5 font-medium text-[#0a1033]">
                      {row.capability}
                    </td>
                    {(
                      ["owner", "manager", "qa", "developer", "viewer"] as const
                    ).map((r) => (
                      <td key={r} className="px-4 py-3.5 text-center">
                        {row.roles[r] ? (
                          <Check className="mx-auto h-4 w-4 text-[#16a34a]" />
                        ) : (
                          <Minus className="mx-auto h-3.5 w-3.5 text-[#cbd5e1]" />
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* INVITE TEAM MEMBER MODAL */}
      {inviteOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#0a1033]/40 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="invite-member-title"
        >
          <div
            className="fixed inset-0"
            onClick={() => setInviteOpen(false)}
            aria-hidden="true"
          />
          <form
            onSubmit={handleInviteSubmit}
            className="xz-panel relative z-10 w-full max-w-lg bg-white"
          >
            <div className="flex items-center justify-between border-b border-[#e2e8f0] px-6 py-4">
              <div>
                <h2
                  id="invite-member-title"
                  className="text-sm font-semibold text-[#0a1033]"
                >
                  Invite team member
                </h2>
                <p className="mt-0.5 text-xs text-[#64748b]">
                  Add a Manager, QA Engineer, or Developer to{" "}
                  {org?.name ?? "your organization"}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInviteOpen(false)}
                className="rounded-md p-1 text-[#64748b] hover:bg-[#f1f5f9]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#334155]">
                    Work email *
                  </label>
                  <input
                    type="email"
                    required
                    placeholder="dev@company.com"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    className="xz-input w-full px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#334155]">
                    Full name
                  </label>
                  <input
                    type="text"
                    placeholder="Sana Tariq"
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                    className="xz-input w-full px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#334155]">
                  Squad / Department (optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Payments Backend, QA Automation"
                  value={inviteDept}
                  onChange={(e) => setInviteDept(e.target.value)}
                  className="xz-input w-full px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label className="mb-2 block text-xs font-medium text-[#334155]">
                  Assign role *
                </label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {(["manager", "qa", "developer", "viewer"] as const).map(
                    (roleKey) => {
                      const active = inviteRole === roleKey;
                      const meta = ROLE_META[roleKey];
                      return (
                        <button
                          key={roleKey}
                          type="button"
                          onClick={() => setInviteRole(roleKey)}
                          className={cn(
                            "rounded-lg border p-3 text-left transition",
                            active
                              ? "border-[#2457ff] bg-[#eef2ff]"
                              : "border-[#e2e8f0] bg-white hover:border-[#cbd5e1]"
                          )}
                        >
                          <div className="text-xs font-semibold text-[#0a1033]">
                            {meta.label}
                          </div>
                          <div className="mt-0.5 text-[11px] leading-snug text-[#64748b]">
                            {meta.shortDesc}
                          </div>
                        </button>
                      );
                    }
                  )}
                </div>
              </div>

              {inviteError && (
                <div className="xz-notice-danger px-3 py-2 text-xs">
                  {inviteError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[#e2e8f0] bg-[#f8fafc] px-6 py-3.5">
              <button
                type="button"
                onClick={() => setInviteOpen(false)}
                className="xz-btn-secondary px-3.5 py-1.5 text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="xz-btn inline-flex items-center gap-1.5 px-4 py-1.5 text-xs"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Send invitation
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
