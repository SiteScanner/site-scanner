"use client";

import { useState } from "react";
import { Check, Lock, Save } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";

export default function ProfilePage() {
  const [fullName, setFullName] = useState("Security Ops");
  const [email, setEmail] = useState("operator@acme.io");
  const [role, setRole] = useState("Lead Security Engineer");
  const [timezone, setTimezone] = useState("UTC (Coordinated Universal Time)");
  const [notifyCritical, setNotifyCritical] = useState(true);
  const [notifyCompleted, setNotifyCompleted] = useState(true);
  const [saved, setSaved] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwStatus, setPwStatus] = useState<"idle" | "error" | "saved">("idle");
  const [pwError, setPwError] = useState("");

  const initials =
    fullName
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join("") || "SO";

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    setSaved(true);
    setTimeout(() => setSaved(false), 2200);
  };

  const handleUpdatePassword = (e: React.FormEvent) => {
    e.preventDefault();
    setPwError("");
    if (!currentPassword || !newPassword) {
      setPwStatus("error");
      setPwError("Please fill in your current and new password.");
      return;
    }
    if (newPassword.length < 8) {
      setPwStatus("error");
      setPwError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwStatus("error");
      setPwError("New password and confirmation do not match.");
      return;
    }
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setPwStatus("saved");
    setTimeout(() => setPwStatus("idle"), 2400);
  };

  return (
    <AppShell
      title="Profile & account"
      subtitle="Manage your personal identity, alert preferences, and account password."
      breadcrumb="Profile"
    >
      <div className="max-w-3xl space-y-6">
        {/* Account Details Form */}
        <form
          onSubmit={handleSaveProfile}
          className="xz-panel divide-y divide-[#f3f3f7]"
        >
          <div className="flex items-center gap-4 px-6 py-5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#15191e] text-sm font-bold text-white">
              {initials}
            </div>
            <div>
              <div className="text-sm font-semibold text-[#15191e]">
                {fullName || "Security Operator"}
              </div>
              <div className="text-xs text-[#60646c]">
                {email} · Acme Security
              </div>
            </div>
          </div>

          <div className="space-y-4 p-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#334155]">
                  Full name
                </label>
                <input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="xz-input w-full px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#334155]">
                  Work email
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="xz-input w-full px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#334155]">
                  Role / title
                </label>
                <input
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="xz-input w-full px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#334155]">
                  Timezone
                </label>
                <select
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="xz-input w-full px-3 py-2 text-xs"
                >
                  <option>UTC (Coordinated Universal Time)</option>
                  <option>Asia/Karachi (PKT, UTC+5)</option>
                  <option>America/New_York (EST, UTC-5)</option>
                  <option>Europe/London (GMT, UTC+0)</option>
                </select>
              </div>
            </div>

            <div className="space-y-2.5 pt-2">
              <div className="text-xs font-semibold text-[#15191e]">
                Email notifications
              </div>
              <label className="flex cursor-pointer items-center justify-between rounded-lg border border-[#e4e6ec] bg-[#f9f9fb] px-4 py-3">
                <div>
                  <div className="text-xs font-medium text-[#15191e]">
                    Critical &amp; high severity alerts
                  </div>
                  <div className="text-[11px] text-[#60646c]">
                    Immediate notification when a proof-verified critical issue
                    is confirmed.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={notifyCritical}
                  onChange={(e) => setNotifyCritical(e.target.checked)}
                  className="h-4 w-4 accent-[#d95d39]"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between rounded-lg border border-[#e4e6ec] bg-[#f9f9fb] px-4 py-3">
                <div>
                  <div className="text-xs font-medium text-[#15191e]">
                    Scan completion summary
                  </div>
                  <div className="text-[11px] text-[#60646c]">
                    Send digest with risk grade and shareable report link when a
                    run finishes.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={notifyCompleted}
                  onChange={(e) => setNotifyCompleted(e.target.checked)}
                  className="h-4 w-4 accent-[#d95d39]"
                />
              </label>
            </div>
          </div>

          <div className="flex items-center gap-3 bg-[#f9f9fb]/60 px-6 py-3.5">
            <button
              type="submit"
              className="xz-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs"
            >
              <Save className="h-3.5 w-3.5" />
              Save profile
            </button>
            {saved && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-[#059669]">
                <Check className="h-3.5 w-3.5" />
                Profile updated
              </span>
            )}
          </div>
        </form>

        {/* Change Password */}
        <form
          onSubmit={handleUpdatePassword}
          className="xz-panel divide-y divide-[#f3f3f7]"
        >
          <div className="flex items-center gap-2 px-6 py-4">
            <Lock className="h-4 w-4 text-[#60646c]" />
            <h2 className="text-[14px] font-semibold text-[#15191e]">
              Change password
            </h2>
          </div>

          <div className="space-y-4 p-6">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#334155]">
                Current password
              </label>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter current password"
                className="xz-input w-full px-3 py-2 text-xs"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#334155]">
                  New password
                </label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="xz-input w-full px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#334155]">
                  Confirm new password
                </label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  className="xz-input w-full px-3 py-2 text-xs"
                />
              </div>
            </div>

            {pwStatus === "error" && pwError && (
              <div className="xz-notice-danger px-3 py-2 text-xs">
                {pwError}
              </div>
            )}
          </div>

          <div className="flex items-center gap-3 bg-[#f9f9fb]/60 px-6 py-3.5">
            <button
              type="submit"
              className="xz-btn-secondary inline-flex items-center gap-1.5 px-4 py-2 text-xs"
            >
              Update password
            </button>
            {pwStatus === "saved" && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-[#059669]">
                <Check className="h-3.5 w-3.5" />
                Password updated
              </span>
            )}
          </div>
        </form>
      </div>
    </AppShell>
  );
}
