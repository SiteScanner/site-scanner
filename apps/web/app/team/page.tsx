"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Clock,
  Mail,
  Search,
  Shield,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { CopyButton } from "@/components/ui/copy-button";
import { apiClient } from "@/lib/api-client";
import { subscribeMockStore } from "@/lib/mock-store";
import type { AuthUser, Finding, TeamMember } from "@/lib/types";
import { cn, formatRelativeTime } from "@/lib/utils";

type SimpleRole = "admin" | "member";

function normalizeRole(role: string): SimpleRole {
  const r = role.toLowerCase();
  return r === "admin" || r === "owner" ? "admin" : "member";
}

function getInitials(name: string): string {
  return (
    name
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join("") || "M"
  );
}

export default function TeamPage() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [activeTab, setActiveTab] = useState<"members" | "invites">("members");
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | SimpleRole>("all");
  const [error, setError] = useState("");

  // Add member modal state
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<SimpleRole>("member");
  const [inviteError, setInviteError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const load = async () => {
    const [u, list, allFindings] = await Promise.all([
      apiClient.getCurrentUser(),
      apiClient.listTeamMembers(),
      apiClient.listAllFindings(),
    ]);
    setUser(u);
    setMembers(list);
    setFindings(allFindings);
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
      const r = normalizeRole(m.role);
      if (roleFilter !== "all" && r !== roleFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          m.name.toLowerCase().includes(q) ||
          m.email.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [activeMembers, roleFilter, search]);

  const openFindingsByMember = useMemo(() => {
    const map = new Map<string, number>();
    findings.forEach((f) => {
      if (
        f.assigneeId &&
        (f.status === "open" || f.status === "in_progress")
      ) {
        map.set(f.assigneeId, (map.get(f.assigneeId) ?? 0) + 1);
      }
    });
    return map;
  }, [findings]);

  const adminCount = activeMembers.filter(
    (m) => normalizeRole(m.role) === "admin"
  ).length;
  const memberOnlyCount = activeMembers.length - adminCount;

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteError("");
    setSubmitting(true);
    try {
      await apiClient.inviteMember({
        email: inviteEmail.trim(),
        name: inviteName.trim() || undefined,
        role: inviteRole,
      });
      setInviteName("");
      setInviteEmail("");
      setInviteRole("member");
      setInviteOpen(false);
      setActiveTab("invites");
      await load();
    } catch (err) {
      setInviteError(
        err instanceof Error ? err.message : "Could not add member"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRoleChange = async (memberId: string, nextRole: SimpleRole) => {
    setError("");
    try {
      await apiClient.updateMemberRole(memberId, nextRole);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update role");
    }
  };

  const handleAcceptInvite = async (memberId: string) => {
    setError("");
    try {
      await apiClient.acceptInvite(memberId);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not activate member");
    }
  };

  const handleRemove = async (memberId: string) => {
    setError("");
    try {
      await apiClient.removeMember(memberId);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove member");
    }
  };

  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "http://localhost:3000";

  return (
    <AppShell
      title="Account members"
      subtitle={`Add people to ${user?.name ? `${user.name}'s` : "your"} account. Choose between Admin (full account & billing control) and Member (scans, targets & reports).`}
      breadcrumb="Members"
      actions={
        <button
          type="button"
          onClick={() => {
            setInviteError("");
            setInviteOpen(true);
          }}
          className="xz-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs"
        >
          <UserPlus className="h-3.5 w-3.5" />
          Add member
        </button>
      }
    >
      {/* 4-Column Metric Strip */}
      <section className="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="xz-panel p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#60646c]">
            <span>Active members</span>
            <Users className="h-4 w-4 text-[#8b8d98]" />
          </div>
          <div className="mt-2 text-2xl font-extrabold tracking-tight text-[#15191e] tabular-nums">
            {activeMembers.length}
          </div>
        </div>
        <div className="xz-panel p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#60646c]">
            <span>Pending invites</span>
            <Mail className="h-4 w-4 text-[#8b8d98]" />
          </div>
          <div className="mt-2 text-2xl font-extrabold tracking-tight text-[#15191e] tabular-nums">
            {pendingInvites.length}
          </div>
        </div>
        <div className="xz-panel p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#60646c]">
            <span>Admins</span>
            <Shield className="h-4 w-4 text-[#d95d39]" />
          </div>
          <div className="mt-2 text-2xl font-extrabold tracking-tight text-[#15191e] tabular-nums">
            {adminCount}
          </div>
        </div>
        <div className="xz-panel p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#60646c]">
            <span>Members</span>
            <UserCheck className="h-4 w-4 text-[#0e6b45]" />
          </div>
          <div className="mt-2 text-2xl font-extrabold tracking-tight text-[#15191e] tabular-nums">
            {memberOnlyCount}
          </div>
        </div>
      </section>

      {error && (
        <div className="xz-notice-danger mb-4 px-4 py-2.5 text-xs">{error}</div>
      )}

      {/* Simple 2-Tab Navigation */}
      <div className="mb-5 flex items-center gap-6 border-b border-[#e4e6ec]">
        {[
          {
            id: "members" as const,
            label: "Active members",
            count: activeMembers.length,
          },
          {
            id: "invites" as const,
            label: "Pending invites",
            count: pendingInvites.length,
          },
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
                  ? "font-semibold text-[#15191e] after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-[#d95d39]"
                  : "text-[#60646c] hover:text-[#15191e]"
              )}
            >
              <span>{tab.label}</span>
              <span
                className={cn(
                  "rounded px-1.5 py-0.5 font-mono text-[10.5px]",
                  active
                    ? "bg-[#fcf4f1] font-semibold text-[#d95d39]"
                    : "bg-[#f3f3f7] text-[#60646c]"
                )}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: ACTIVE MEMBERS */}
      {activeTab === "members" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8b8d98]" />
              <input
                type="text"
                placeholder="Search by name or email..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="xz-input w-full py-1.5 pl-8 pr-3 text-xs"
              />
            </div>

            <div className="inline-flex rounded-full bg-[var(--surface-sunken)] p-1 text-[11.5px] font-semibold">
              {(["all", "admin", "member"] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRoleFilter(r)}
                  className={cn(
                    "rounded-full px-3 py-1 capitalize transition",
                    roleFilter === r
                      ? "bg-white text-[#15191e] shadow-xs"
                      : "text-[#60646c] hover:text-[#15191e]"
                  )}
                >
                  {r === "all" ? "All roles" : r}
                </button>
              ))}
            </div>
          </div>

          <div className="xz-panel overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#e4e6ec] bg-[#f9f9fb]">
                    <th className="xz-th px-5 py-3">Member</th>
                    <th className="xz-th px-4 py-3">Role</th>
                    <th className="xz-th px-4 py-3 text-right">
                      Assigned findings
                    </th>
                    <th className="xz-th px-4 py-3">Joined</th>
                    <th className="xz-th px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--divider)]">
                  {filteredActive.map((m) => {
                    const role = normalizeRole(m.role);
                    const isSelf =
                      user?.email?.toLowerCase() === m.email.toLowerCase();
                    const assignedCount = openFindingsByMember.get(m.id) ?? 0;

                    return (
                      <tr
                        key={m.id}
                        className="transition-colors hover:bg-[#f9f9fb]"
                      >
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#15191e] text-[11px] font-bold text-white">
                              {getInitials(m.name)}
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-[#15191e]">
                                  {m.name}
                                </span>
                                {isSelf && (
                                  <span className="rounded bg-[#f3f3f7] px-1.5 py-0.5 text-[10px] font-medium text-[#60646c]">
                                    You
                                  </span>
                                )}
                              </div>
                              <div className="font-mono text-[11px] text-[#60646c]">
                                {m.email}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="px-4 py-3.5">
                          {isSelf ? (
                            <span className="inline-flex items-center rounded-md border border-[#f2d6cc] bg-[#fcf4f1] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#d95d39]">
                              Admin
                            </span>
                          ) : (
                            <select
                              aria-label={`Role for ${m.name}`}
                              value={role}
                              onChange={(e) =>
                                handleRoleChange(
                                  m.id,
                                  e.target.value as SimpleRole
                                )
                              }
                              className="xz-input px-2.5 py-1 text-xs font-medium"
                            >
                              <option value="admin">Admin</option>
                              <option value="member">Member</option>
                            </select>
                          )}
                        </td>

                        <td className="px-4 py-3.5 text-right font-mono font-semibold text-[#15191e]">
                          {assignedCount}
                        </td>

                        <td className="px-4 py-3.5 font-mono text-[11px] text-[#60646c]">
                          {formatRelativeTime(m.joinedAt)}
                        </td>

                        <td className="px-5 py-3.5 text-right">
                          {!isSelf && (
                            <button
                              type="button"
                              onClick={() => handleRemove(m.id)}
                              title="Remove from account"
                              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11.5px] font-medium text-[#60646c] transition hover:bg-[#fef2f2] hover:text-[#dc2626]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Remove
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

      {/* TAB 2: PENDING INVITES */}
      {activeTab === "invites" && (
        <div className="xz-panel overflow-hidden">
          {pendingInvites.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-bold text-[#15191e]">
                No pending invitations
              </p>
              <p className="mt-1 text-xs text-[#60646c]">
                Click &ldquo;Add member&rdquo; to invite someone to your account.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--divider)]">
              {pendingInvites.map((inv) => {
                const inviteUrl = `${origin}/register?invite=${inv.inviteToken ?? inv.id}`;
                const role = normalizeRole(inv.role);
                return (
                  <div
                    key={inv.id}
                    className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 text-xs"
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#fcf4f1] text-[#d95d39]">
                        <Clock className="h-4 w-4" />
                      </span>
                      <div>
                        <div className="font-semibold text-[#15191e]">
                          {inv.name}{" "}
                          <span className="ml-1 rounded-md border border-[#e4e6ec] bg-[#f9f9fb] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[#475569]">
                            {role}
                          </span>
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-[#60646c]">
                          {inv.email}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <CopyButton text={inviteUrl} label="Copy invite link" />
                      <button
                        type="button"
                        onClick={() => handleAcceptInvite(inv.id)}
                        className="xz-btn-secondary px-3 py-1.5 text-[11.5px] text-[#0e6b45]"
                      >
                        Activate now
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemove(inv.id)}
                        className="rounded-lg p-1.5 text-[#8b8d98] hover:bg-[#fef2f2] hover:text-[#dc2626]"
                        title="Revoke invite"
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

      {/* Add Member Modal */}
      {inviteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#15191e]/45 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-[#e4e6ec] bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#e4e6ec] bg-[#f9f9fb] px-5 py-4">
              <div>
                <h2 className="text-[15px] font-extrabold text-[#15191e]">
                  Add member to your account
                </h2>
                <p className="text-[11.5px] text-[#60646c]">
                  Grant shared access to your targets, scans, and reports.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInviteOpen(false)}
                className="rounded-lg p-1 text-[#8b8d98] hover:bg-white hover:text-[#15191e]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleInviteSubmit} className="space-y-4 p-5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#15191e]">
                  Full name
                </label>
                <input
                  type="text"
                  placeholder="Sara Khan"
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  className="xz-input w-full px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#15191e]">
                  Email address
                </label>
                <input
                  required
                  type="email"
                  placeholder="member@company.com"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  className="xz-input w-full px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#15191e]">
                  Role
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  {(
                    [
                      {
                        id: "member" as const,
                        label: "Member",
                        desc: "Run scans, view targets & triage findings",
                      },
                      {
                        id: "admin" as const,
                        label: "Admin",
                        desc: "Full access including members & billing",
                      },
                    ] as const
                  ).map((opt) => {
                    const active = inviteRole === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setInviteRole(opt.id)}
                        className={cn(
                          "rounded-xl border p-3 text-left transition",
                          active
                            ? "border-[#d95d39] bg-[#fcf4f1]"
                            : "border-[#e4e6ec] bg-white hover:border-[#d1d5df]"
                        )}
                      >
                        <div
                          className={cn(
                            "text-xs font-bold",
                            active ? "text-[#d95d39]" : "text-[#15191e]"
                          )}
                        >
                          {opt.label}
                        </div>
                        <div className="mt-0.5 text-[11px] leading-snug text-[#60646c]">
                          {opt.desc}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {inviteError && (
                <div className="xz-notice-danger px-3 py-2 text-xs">
                  {inviteError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setInviteOpen(false)}
                  className="xz-btn-secondary px-4 py-2 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="xz-btn px-4 py-2 text-xs"
                >
                  {submitting ? "Adding..." : "Add member"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
