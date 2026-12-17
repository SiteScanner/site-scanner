"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  CreditCard,
  FileBarChart2,
  Globe,
  LayoutDashboard,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Shield,
  User,
  Users,
} from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { APP_CONFIG } from "@/lib/config";
import { mockStore, subscribeMockStore } from "@/lib/mock-store";
import type { AuthUser, Organization } from "@/lib/types";
import { cn } from "@/lib/utils";

const NAV_SPRING = {
  type: "spring" as const,
  stiffness: 420,
  damping: 34,
};

/**
 * Custom SentinelScan Vector Logo — Architectural Dual-Tone Shield + Radar Core
 */
export function SentinelBrand({
  light = false,
  compact = false,
}: {
  light?: boolean;
  compact?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2.5 text-[17px] font-bold leading-none tracking-[-0.03em]",
        light ? "text-white" : "text-[#0a1033]"
      )}
    >
      <span
        className={cn(
          "relative flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] shadow-[0_6px_14px_-6px_rgba(36,87,255,0.8)]",
          light ? "bg-[#3b6bff]" : "bg-[#2457ff]"
        )}
      >
        <svg
          viewBox="0 0 28 28"
          className="h-[18px] w-[18px]"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M14 2.75L5 6.35V13.1C5 18.7 8.85 23.4 14 25.25C19.15 23.4 23 18.7 23 13.1V6.35L14 2.75Z"
            stroke="#ffffff"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path
            d="M14 7.75L18.5 13.25L14 18.75L9.5 13.25L14 7.75Z"
            fill="#a5b8ff"
            fillOpacity="0.28"
            stroke="#dde5ff"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <circle cx="14" cy="13.25" r="2" fill="#ffffff" />
        </svg>
      </span>
      {!compact && (
        <span className="leading-none">
          Sentinel
          <span className={light ? "text-[#a5b8ff]" : "text-[#3b6bff]"}>
            Scan
          </span>
        </span>
      )}
    </span>
  );
}

export const XenzapBrand = SentinelBrand;

export function AppShell({
  title,
  subtitle,
  breadcrumb,
  actions,
  children,
}: {
  title?: string;
  subtitle?: string;
  breadcrumb?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const orgMenuRef = useRef<HTMLDivElement>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [targetCount, setTargetCount] = useState(0);
  const [openFindingsCount, setOpenFindingsCount] = useState(0);
  const [memberCount, setMemberCount] = useState(0);
  const [latestReportScanId, setLatestReportScanId] = useState<string>("latest");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [activeOrg, setActiveOrg] = useState<Organization | null>(null);

  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [orgMenuOpen, setOrgMenuOpen] = useState(false);
  const [creatingOrg, setCreatingOrg] = useState(false);
  const [newOrgName, setNewOrgName] = useState("");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  useEffect(() => {
    const sync = async () => {
      const [u, allOrgs, currentOrg, t, scs, f, m] = await Promise.all([
        apiClient.getCurrentUser(),
        apiClient.listOrganizations(),
        apiClient.getActiveOrganization(),
        apiClient.listTargets(),
        apiClient.listScans(),
        apiClient.listAllFindings(),
        apiClient.listTeamMembers(),
      ]);
      setUser(u);
      setOrgs(allOrgs);
      setActiveOrg(currentOrg);
      setTargetCount(t.length);
      const preferredScan =
        scs.find((s) => s.status === "completed") ?? scs[0];
      if (preferredScan) setLatestReportScanId(preferredScan.id);
      setOpenFindingsCount(
        f.filter((x) => x.status === "open" || x.status === "in_progress")
          .length
      );
      setMemberCount(m.filter((x) => x.status === "active").length);
    };
    sync();
    return subscribeMockStore(() => {
      sync();
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "Escape") {
        setUserMenuOpen(false);
        setOrgMenuOpen(false);
        setCreatingOrg(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!userMenuOpen && !orgMenuOpen) return;
    const onClickOutside = (e: MouseEvent) => {
      if (
        userMenuRef.current &&
        !userMenuRef.current.contains(e.target as Node)
      ) {
        setUserMenuOpen(false);
      }
      if (
        orgMenuRef.current &&
        !orgMenuRef.current.contains(e.target as Node)
      ) {
        setOrgMenuOpen(false);
        setCreatingOrg(false);
      }
    };
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [userMenuOpen, orgMenuOpen]);

  const navItems = [
    { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
    {
      href: "/targets",
      label: "Targets",
      icon: Globe,
      count: targetCount > 0 ? targetCount : undefined,
    },
    { href: "/scans", label: "Scans", icon: Activity },
    {
      href: `/scans/${latestReportScanId}/report`,
      label: "Reports",
      icon: FileBarChart2,
      count: openFindingsCount > 0 ? openFindingsCount : undefined,
    },
    {
      href: "/team",
      label: "Team",
      icon: Users,
      count: memberCount > 0 ? memberCount : undefined,
    },
    {
      href: "/billing",
      label: "Billing",
      icon: CreditCard,
    },
  ];

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    router.push(
      `/scans/${latestReportScanId}/report?q=${encodeURIComponent(searchQuery.trim())}`
    );
  };

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOrgName.trim()) return;
    await apiClient.createOrganization({ name: newOrgName.trim() });
    setNewOrgName("");
    setCreatingOrg(false);
    setOrgMenuOpen(false);
  };

  const userInitials =
    (user?.name ?? "Account")
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join("") || "U";

  return (
    <div className="flex min-h-screen bg-[var(--background)]">
      {/* Crisp Architectural Light Sidebar */}
      <aside
        className={cn(
          "no-print fixed bottom-0 left-0 top-0 z-40 hidden flex-col border-r border-[#e2e8f0] bg-white transition-[width] duration-200 lg:flex",
          sidebarCollapsed ? "w-[68px]" : "w-[232px]"
        )}
      >
        {/* Top Brand Row aligned with 60px Topbar */}
        <div
          className={cn(
            "flex h-[60px] shrink-0 items-center border-b border-[#e2e8f0]",
            sidebarCollapsed ? "justify-center px-2" : "justify-between px-4"
          )}
        >
          <Link href="/dashboard">
            <SentinelBrand compact={sidebarCollapsed} />
          </Link>
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              title="Collapse sidebar"
              className="rounded-md p-1 text-[#94a3b8] transition hover:bg-[#f1f5f9] hover:text-[#475569]"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Multi-Tenant Organization Switcher */}
        {!sidebarCollapsed && (
          <div ref={orgMenuRef} className="relative border-b border-[#f1f5f9] px-3 py-3">
            <button
              type="button"
              onClick={() => setOrgMenuOpen((v) => !v)}
              className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#e2e8f0] bg-[#f8fafc] px-2.5 py-2 text-left transition hover:border-[#cbd5e1] hover:bg-white"
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#0a1033] text-[10px] font-bold text-white">
                  {(activeOrg?.name ?? "WS").slice(0, 2).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-[#0a1033]">
                    {activeOrg?.name ?? "Workspace"}
                  </div>
                  <div className="truncate text-[10px] text-[#64748b]">
                    {activeOrg?.planTier ?? "Pro"} · Organization
                  </div>
                </div>
              </div>
              <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-[#94a3b8]" />
            </button>

            <AnimatePresence>
              {orgMenuOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 4, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.98 }}
                  transition={{ duration: 0.14 }}
                  className="absolute left-3 right-3 top-[58px] z-50 overflow-hidden rounded-xl border border-[#e2e8f0] bg-white shadow-[0_12px_32px_-8px_rgba(15,23,42,0.16)]"
                >
                  <div className="border-b border-[#f1f5f9] px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-[#94a3b8]">
                    Switch organization
                  </div>
                  <div className="max-h-48 overflow-y-auto p-1">
                    {orgs.map((o) => {
                      const isCurrent = o.id === activeOrg?.id;
                      return (
                        <button
                          key={o.id}
                          type="button"
                          onClick={async () => {
                            await apiClient.switchOrganization(o.id);
                            setOrgMenuOpen(false);
                          }}
                          className={cn(
                            "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition",
                            isCurrent
                              ? "bg-[#eef2ff] font-semibold text-[#2457ff]"
                              : "text-[#334155] hover:bg-[#f8fafc]"
                          )}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <Building2 className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{o.name}</span>
                          </span>
                          {isCurrent && <Check className="h-3.5 w-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>

                  <div className="border-t border-[#f1f5f9] p-1.5">
                    {creatingOrg ? (
                      <form onSubmit={handleCreateOrg} className="space-y-1.5 p-1">
                        <input
                          autoFocus
                          type="text"
                          placeholder="Company name..."
                          value={newOrgName}
                          onChange={(e) => setNewOrgName(e.target.value)}
                          className="xz-input w-full px-2.5 py-1.5 text-xs"
                        />
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setCreatingOrg(false)}
                            className="xz-btn-secondary px-2 py-1 text-[11px]"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            className="xz-btn px-2.5 py-1 text-[11px]"
                          >
                            Create
                          </button>
                        </div>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setCreatingOrg(true)}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#2457ff] transition hover:bg-[#eef2ff]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        New organization
                      </button>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        {/* Navigation Links */}
        <div className="flex-1 overflow-y-auto px-3 py-4">
          {!sidebarCollapsed && (
            <div className="mb-2 px-2.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#94a3b8]">
              Platform
            </div>
          )}

          <nav className="flex flex-col gap-1">
            {navItems.map((item) => {
              const active =
                item.href === "/scans/scan_acme_001/report"
                  ? pathname.includes("/report")
                  : pathname === item.href ||
                    (item.href !== "/dashboard" &&
                      pathname.startsWith(`${item.href}/`) &&
                      !pathname.includes("/report"));
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={sidebarCollapsed ? item.label : undefined}
                  className={cn(
                    "relative z-10 flex items-center rounded-xl py-2.5 text-[13.5px] transition-colors",
                    sidebarCollapsed ? "justify-center px-2" : "gap-2.5 px-2.5",
                    active
                      ? "font-semibold text-[#2457ff]"
                      : "font-medium text-[#475569] hover:bg-[#f8fafc] hover:text-[#0a1033]"
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="appShellActiveNav"
                      transition={NAV_SPRING}
                      className="absolute inset-0 -z-10 rounded-xl bg-gradient-to-r from-[#eef2ff] to-[#f3efff] ring-1 ring-[#dde5ff]"
                    />
                  )}
                  <Icon
                    className={cn(
                      "h-4 w-4 shrink-0",
                      active ? "text-[#2457ff]" : "text-[#64748b]"
                    )}
                  />
                  {!sidebarCollapsed && (
                    <>
                      <span>{item.label}</span>
                      {typeof item.count === "number" && (
                        <span
                          className={cn(
                            "ml-auto rounded-md px-1.5 py-0.5 font-mono text-[10.5px] font-semibold",
                            active
                              ? "bg-[#dde5ff] text-[#2457ff]"
                              : "bg-[#f1f5f9] text-[#64748b]"
                          )}
                        >
                          {item.count}
                        </span>
                      )}
                    </>
                  )}
                </Link>
              );
            })}
          </nav>

          {sidebarCollapsed && (
            <div className="mt-4 flex justify-center border-t border-[#f1f5f9] pt-4">
              <button
                type="button"
                onClick={() => setSidebarCollapsed(false)}
                title="Expand sidebar"
                className="rounded-md p-1.5 text-[#94a3b8] transition hover:bg-[#f1f5f9] hover:text-[#475569]"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Shell */}
      <div
        className={cn(
          "flex min-w-0 flex-1 flex-col transition-[margin] duration-200",
          sidebarCollapsed ? "lg:ml-[68px]" : "lg:ml-[232px]"
        )}
      >
        {/* Mobile Bar */}
        <div className="no-print flex items-center justify-between border-b border-[#e2e8f0] bg-white px-4 py-3 lg:hidden">
          <Link href="/dashboard">
            <SentinelBrand />
          </Link>
          <nav
            aria-label="Primary"
            className="-mr-1 flex items-center gap-1 overflow-x-auto text-xs font-medium"
          >
            {navItems.map((item) => {
              const active =
                pathname === item.href ||
                (item.href !== "/dashboard" &&
                  pathname.startsWith(`${item.href.split("/").slice(0, 2).join("/")}`));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "whitespace-nowrap rounded-md px-2.5 py-1.5 transition-colors",
                    active
                      ? "bg-[var(--primary-soft)] font-semibold text-[var(--primary)]"
                      : "text-[var(--muted)] hover:text-[var(--text-strong)]"
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Crisp 60px Topbar with Search, New Scan, and User Profile Dropdown */}
        <header className="no-print xz-topbar sticky top-0 z-30 flex h-[60px] items-center justify-between gap-4 px-6 lg:px-8">
          <div className="flex items-center gap-1.5 text-xs text-[#64748b]">
            <Link
              href="/dashboard"
              className="font-medium text-[#475569] transition hover:text-[#0a1033]"
            >
              {activeOrg?.name ?? APP_CONFIG.name}
            </Link>
            <ChevronRight className="h-3.5 w-3.5 text-[#cbd5e1]" />
            <span className="font-semibold text-[#0a1033]">
              {breadcrumb || title || "Overview"}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <form
              onSubmit={handleGlobalSearch}
              className="hidden items-center gap-2 rounded-lg border border-[#e2e8f0] bg-[#f8fafc] px-2.5 py-1.5 text-xs text-[#64748b] transition focus-within:border-[#3b6bff] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#3b6bff]/15 sm:flex"
            >
              <Search className="h-3.5 w-3.5 text-[#94a3b8]" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search findings..."
                className="w-[180px] bg-transparent text-xs text-[#0a1033] placeholder:text-[#94a3b8] outline-none"
              />
              <kbd className="rounded border border-[#e2e8f0] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#64748b]">
                ⌘K
              </kbd>
            </form>

            <Link
              href="/targets/new"
              className="xz-btn inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5 stroke-[2.25]" />
              New scan
            </Link>

            <div className="mx-0.5 hidden h-5 w-px bg-[#e2e8f0] sm:block" />

            {/* Topbar User Profile Icon & Dropdown Menu */}
            <div ref={userMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setUserMenuOpen((prev) => !prev)}
                aria-expanded={userMenuOpen}
                aria-haspopup="menu"
                className={cn(
                  "flex items-center gap-2 rounded-lg border px-1.5 py-1 transition",
                  userMenuOpen
                    ? "border-[#cbd5e1] bg-[#f8fafc]"
                    : "border-transparent hover:border-[#e2e8f0] hover:bg-[#f8fafc]"
                )}
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#0a1033] text-[11px] font-bold text-white">
                  {userInitials}
                </span>
                <ChevronDown
                  className={cn(
                    "hidden h-3.5 w-3.5 text-[#64748b] transition-transform duration-150 sm:block",
                    userMenuOpen && "rotate-180"
                  )}
                />
              </button>

              <AnimatePresence>
                {userMenuOpen && (
                  <motion.div
                    role="menu"
                    initial={{ opacity: 0, y: 6, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.97 }}
                    transition={{ duration: 0.14 }}
                    className="absolute right-0 mt-2 w-60 origin-top-right overflow-hidden rounded-xl border border-[#e2e8f0] bg-white shadow-[0_12px_32px_-8px_rgba(15,23,42,0.14)]"
                  >
                    <div className="border-b border-[#f1f5f9] px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0a1033] text-xs font-bold text-white">
                          {userInitials}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-[#0a1033]">
                            {user?.name ?? "Account"}
                          </div>
                          <div className="truncate text-[11px] text-[#64748b]">
                            {user?.email ?? ""}
                          </div>
                        </div>
                      </div>
                      <div className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-[#f8fafc] px-2 py-0.5 text-[10.5px] font-medium text-[#475569] ring-1 ring-[#e2e8f0]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#10b981]" />
                        {activeOrg?.name ?? "Workspace"} · Owner
                      </div>
                    </div>

                    <div className="p-1.5">
                      <Link
                        href="/profile"
                        role="menuitem"
                        onClick={() => setUserMenuOpen(false)}
                        className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-[#334155] transition hover:bg-[#f8fafc] hover:text-[#0a1033]"
                      >
                        <User className="h-3.5 w-3.5 text-[#64748b]" />
                        Profile &amp; account
                      </Link>
                      <Link
                        href="/settings"
                        role="menuitem"
                        onClick={() => setUserMenuOpen(false)}
                        className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-[#334155] transition hover:bg-[#f8fafc] hover:text-[#0a1033]"
                      >
                        <Settings className="h-3.5 w-3.5 text-[#64748b]" />
                        Workspace settings
                      </Link>
                      <Link
                        href="/team"
                        role="menuitem"
                        onClick={() => setUserMenuOpen(false)}
                        className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-[#334155] transition hover:bg-[#f8fafc] hover:text-[#0a1033]"
                      >
                        <Users className="h-3.5 w-3.5 text-[#64748b]" />
                        Team &amp; roles
                      </Link>
                      <Link
                        href="/billing"
                        role="menuitem"
                        onClick={() => setUserMenuOpen(false)}
                        className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-[#334155] transition hover:bg-[#f8fafc] hover:text-[#0a1033]"
                      >
                        <CreditCard className="h-3.5 w-3.5 text-[#64748b]" />
                        Billing &amp; invoices
                      </Link>
                      <Link
                        href="/targets"
                        role="menuitem"
                        onClick={() => setUserMenuOpen(false)}
                        className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-[#334155] transition hover:bg-[#f8fafc] hover:text-[#0a1033]"
                      >
                        <Shield className="h-3.5 w-3.5 text-[#64748b]" />
                        Authorized domains
                      </Link>

                      {APP_CONFIG.useMock && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            mockStore.resetDemoData();
                            setUserMenuOpen(false);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#334155] transition hover:bg-[#f8fafc] hover:text-[#0a1033]"
                        >
                          <RotateCcw className="h-3.5 w-3.5 text-[#64748b]" />
                          Reset sandbox data
                        </button>
                      )}
                    </div>

                    <div className="border-t border-[#f1f5f9] p-1.5">
                      <Link
                        href="/admin"
                        role="menuitem"
                        onClick={() => setUserMenuOpen(false)}
                        className="mb-1 flex items-center gap-2.5 rounded-lg bg-[#eef2ff] px-2.5 py-2 text-xs font-semibold text-[#3730a3] transition hover:bg-[#e0e7ff]"
                      >
                        <Shield className="h-3.5 w-3.5" />
                        Platform Super Admin
                      </Link>
                      <Link
                        href="/login"
                        role="menuitem"
                        onClick={() => {
                          setUserMenuOpen(false);
                          void apiClient.logout();
                        }}
                        className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-[#dc2626] transition hover:bg-[#fef2f2]"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        Sign out
                      </Link>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </header>

        {/* Page Container */}
        <main className="mx-auto w-full max-w-[1380px] flex-1 px-6 py-6 lg:px-8 lg:py-7">
          {(title || actions) && (
            <div className="no-print xz-rise mb-7 flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border)] pb-6">
              <div>
                {title && (
                  <h1 className="text-[28px] font-extrabold leading-tight tracking-[-0.035em] text-[var(--text-strong)]">
                    {title}
                  </h1>
                )}
                {subtitle && (
                  <p className="mt-1.5 max-w-3xl text-[14px] leading-relaxed text-[var(--muted)]">{subtitle}</p>
                )}
              </div>
              {actions && (
                <div className="flex items-center gap-2">{actions}</div>
              )}
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
