"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  ChevronRight,
  Command,
  Cpu,
  CreditCard,
  FileSearch,
  LayoutDashboard,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  ShieldBan,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { SentinelBrand } from "@/components/layout/app-shell";
import { apiClient } from "@/lib/api-client";
import { subscribeMockStore } from "@/lib/mock-store";
import type { AuthUser } from "@/lib/types";
import { cn } from "@/lib/utils";

const NAV_SPRING = {
  type: "spring" as const,
  stiffness: 420,
  damping: 34,
};

interface NavItem {
  href: string;
  label: string;
  shortLabel: string;
  description: string;
  group: "Operations" | "Governance";
  icon: typeof LayoutDashboard;
  badgeKey?: "users" | "runningScans" | "modules" | "guardrails" | "logs";
}

const ADMIN_NAV: NavItem[] = [
  {
    href: "/admin",
    label: "Command Center",
    shortLabel: "Overview",
    description: "Real-time platform metrics, runtime health, and live telemetry",
    group: "Operations",
    icon: LayoutDashboard,
  },
  {
    href: "/admin/users",
    label: "Users & Accounts",
    shortLabel: "Users",
    description: "Registered user accounts, invited members, plans, and suspensions",
    group: "Operations",
    icon: Users,
    badgeKey: "users",
  },
  {
    href: "/admin/scans",
    label: "Global Scans",
    shortLabel: "Scans",
    description: "Active fleet monitor with emergency kill switch",
    group: "Operations",
    icon: Activity,
    badgeKey: "runningScans",
  },
  {
    href: "/admin/billing",
    label: "Billing & Plans",
    shortLabel: "Billing",
    description: "Stripe plans, pricing tiers, promo coupons, and subscriptions",
    group: "Operations",
    icon: CreditCard,
  },
  {
    href: "/admin/guardrails",
    label: "Blocklist & Abuse",
    shortLabel: "Guardrails",
    description: "Restricted TLDs, CIDRs, and abuse protection rules",
    group: "Governance",
    icon: ShieldBan,
    badgeKey: "guardrails",
  },
  {
    href: "/admin/modules",
    label: "Scanner Modules",
    shortLabel: "Modules",
    description: "Deterministic engine toggles and latency telemetry",
    group: "Governance",
    icon: Cpu,
    badgeKey: "modules",
  },
  {
    href: "/admin/ai-integrations",
    label: "AI Integrations",
    shortLabel: "AI",
    description: "Connect and switch between Gemini, OpenAI, and Claude",
    group: "Governance",
    icon: Sparkles,
  },
  {
    href: "/admin/audit-logs",
    label: "Audit Logs",
    shortLabel: "Audit",
    description: "Immutable forensic event trail and CSV/JSON export",
    group: "Governance",
    icon: FileSearch,
    badgeKey: "logs",
  },
];

export function AdminShell({
  title,
  subtitle,
  breadcrumb,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  breadcrumb?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const cmdInputRef = useRef<HTMLInputElement>(null);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState("");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [counts, setCounts] = useState<{
    users: number;
    runningScans: number;
    modules: number;
    guardrails: number;
    logs: number;
  }>({
    users: 0,
    runningScans: 0,
    modules: 0,
    guardrails: 0,
    logs: 0,
  });

  useEffect(() => {
    const sync = async () => {
      try {
        const u = await apiClient.getAdminMe();
        if (!u?.isSuperAdmin) {
          router.replace("/admin/login");
          return;
        }
        setUser(u);
        setAuthChecked(true);
        const ov = await apiClient.getAdminOverview();
        setCounts({
          users: ov.totalUsers,
          runningScans: ov.runningScans,
          modules: ov.enabledModules,
          guardrails: ov.blockedPatternsCount,
          logs: ov.totalAuditLogs,
        });
      } catch {
        router.replace("/admin/login");
      }
    };
    sync();
    return subscribeMockStore(() => {
      sync();
    });
  }, [router]);

  const handleAdminSignOut = async () => {
    await apiClient.adminLogout();
    router.replace("/admin/login");
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
      } else if (e.key === "Escape") {
        setCmdOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (cmdOpen) {
      setCmdQuery("");
      setTimeout(() => cmdInputRef.current?.focus(), 40);
    }
  }, [cmdOpen]);

  const filteredCmdItems = useMemo(() => {
    const q = cmdQuery.trim().toLowerCase();
    if (!q) return ADMIN_NAV;
    return ADMIN_NAV.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q)
    );
  }, [cmdQuery]);

  const userInitials =
    (user?.name ?? "Super Admin")
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join("") || "SA";

  const operationsNav = ADMIN_NAV.filter((n) => n.group === "Operations");
  const governanceNav = ADMIN_NAV.filter((n) => n.group === "Governance");

  const renderNavLink = (item: NavItem) => {
    const active =
      item.href === "/admin"
        ? pathname === "/admin"
        : pathname.startsWith(item.href);
    const Icon = item.icon;
    const badgeVal = item.badgeKey ? counts[item.badgeKey] : undefined;
    const isRunningPulse =
      item.badgeKey === "runningScans" && (badgeVal ?? 0) > 0;

    return (
      <Link
        key={item.href}
        href={item.href}
        title={sidebarCollapsed ? item.label : undefined}
        className={cn(
          "relative z-10 flex items-center rounded-xl py-2.5 text-[13.5px] transition-colors",
          sidebarCollapsed ? "justify-center px-2" : "gap-2.5 px-2.5",
          active
            ? "font-semibold text-[#d95d39]"
            : "font-medium text-[#475569] hover:bg-[#f9f9fb] hover:text-[#15191e]"
        )}
      >
        {active && (
          <motion.span
            layoutId="adminShellActiveNav"
            transition={NAV_SPRING}
            className="absolute inset-0 -z-10 rounded-xl bg-[#fcf4f1] ring-1 ring-[#f2d6cc]"
          />
        )}
        <Icon
          className={cn(
            "h-4 w-4 shrink-0",
            active ? "text-[#d95d39]" : "text-[#60646c]"
          )}
        />
        {!sidebarCollapsed && (
          <>
            <span className="truncate">{item.label}</span>
            {typeof badgeVal === "number" && badgeVal > 0 && (
              <span
                className={cn(
                  "ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums",
                  isRunningPulse
                    ? "bg-[#fcf4f1] text-[#d95d39] ring-1 ring-[#f2d6cc]"
                    : active
                      ? "bg-[#f2d6cc] text-[#d95d39]"
                      : "bg-[#f3f3f7] text-[#60646c]"
                )}
              >
                {isRunningPulse && (
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#d95d39]" />
                )}
                {badgeVal}
              </span>
            )}
          </>
        )}
      </Link>
    );
  };

  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--background)] text-xs text-[#60646c]">
        Verifying Super Admin session...
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-[var(--background)]">
      {/* Crisp Architectural Light Sidebar */}
      <aside
        className={cn(
          "no-print fixed bottom-0 left-0 top-0 z-40 hidden flex-col border-r border-[#e4e6ec] bg-white transition-[width] duration-200 lg:flex",
          sidebarCollapsed ? "w-[68px]" : "w-[244px]"
        )}
      >
        <div
          className={cn(
            "flex h-[60px] shrink-0 items-center border-b border-[#e4e6ec]",
            sidebarCollapsed ? "justify-center px-2" : "justify-between px-4"
          )}
        >
          <Link href="/admin">
            <SentinelBrand compact={sidebarCollapsed} />
          </Link>
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              title="Collapse sidebar"
              className="rounded-md p-1 text-[#8b8d98] transition hover:bg-[#f3f3f7] hover:text-[#15191e]"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Obsidian Control Plane Context Badge */}
        {!sidebarCollapsed && (
          <div className="border-b border-[#f3f3f7] px-3 py-3">
            <div className="flex items-center justify-between rounded-xl border border-[#272c33] bg-[#15191e] px-3 py-2.5 text-white shadow-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#d95d39]/20 text-[#e27252] ring-1 ring-[#d95d39]/40">
                  <ShieldCheck className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="truncate text-[11px] font-bold uppercase tracking-[0.08em] text-white">
                    Control Plane
                  </div>
                  <div className="truncate text-[10.5px] text-white/60">
                    Super Admin · Live DB
                  </div>
                </div>
              </div>
              <span
                title="Control plane online"
                className="relative flex h-2 w-2 shrink-0"
              >
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#10b981] opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-[#10b981]" />
              </span>
            </div>
          </div>
        )}

        {/* Grouped Navigation */}
        <div className="flex-1 overflow-y-auto px-3 py-4">
          {!sidebarCollapsed && (
            <div className="mb-2 px-2.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#8b8d98]">
              Operations
            </div>
          )}
          <nav className="flex flex-col gap-1">
            {operationsNav.map(renderNavLink)}
          </nav>

          <div
            className={cn(
              "mt-5",
              sidebarCollapsed && "border-t border-[#f3f3f7] pt-4"
            )}
          >
            {!sidebarCollapsed && (
              <div className="mb-2 px-2.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#8b8d98]">
                Governance &amp; Security
              </div>
            )}
            <nav className="flex flex-col gap-1">
              {governanceNav.map(renderNavLink)}
            </nav>
          </div>

          {sidebarCollapsed && (
            <div className="mt-4 flex justify-center border-t border-[#f3f3f7] pt-4">
              <button
                type="button"
                onClick={() => setSidebarCollapsed(false)}
                title="Expand sidebar"
                className="rounded-md p-1.5 text-[#8b8d98] transition hover:bg-[#f3f3f7] hover:text-[#15191e]"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>

        {/* Footer Return to User Dashboard */}
        <div className="border-t border-[#e4e6ec] p-3">
          <Link
            href="/dashboard"
            title="Return to My Account"
            className={cn(
              "xz-btn-secondary flex w-full items-center justify-center gap-1.5 py-2 text-xs",
              sidebarCollapsed && "px-0"
            )}
          >
            <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
            {!sidebarCollapsed && <span>Back to App</span>}
          </Link>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div
        className={cn(
          "flex min-w-0 flex-1 flex-col transition-[margin] duration-200",
          sidebarCollapsed ? "lg:ml-[68px]" : "lg:ml-[244px]"
        )}
      >
        {/* Mobile Navigation */}
        <div className="no-print flex items-center justify-between gap-3 border-b border-[#e4e6ec] bg-white px-4 py-3 lg:hidden">
          <Link href="/admin" className="shrink-0">
            <SentinelBrand compact />
          </Link>
          <nav
            aria-label="Admin navigation"
            className="-mr-1 flex items-center gap-1 overflow-x-auto text-xs font-medium"
          >
            {ADMIN_NAV.map((item) => {
              const active =
                item.href === "/admin"
                  ? pathname === "/admin"
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "whitespace-nowrap rounded-md px-2.5 py-1.5 transition-colors",
                    active
                      ? "bg-[#fcf4f1] font-semibold text-[#d95d39]"
                      : "text-[#60646c] hover:text-[#15191e]"
                  )}
                >
                  {item.shortLabel}
                </Link>
              );
            })}
            <Link
              href="/dashboard"
              className="whitespace-nowrap rounded-md border border-[#e4e6ec] px-2.5 py-1.5 text-[#15191e]"
            >
              App
            </Link>
          </nav>
        </div>

        {/* Crisp 60px Topbar */}
        <header className="no-print xz-topbar sticky top-0 z-30 flex h-[60px] items-center justify-between gap-4 px-6 lg:px-8">
          <div className="flex items-center gap-1.5 text-xs text-[#60646c]">
            <Link
              href="/admin"
              className="inline-flex items-center gap-1.5 font-semibold text-[#15191e] transition hover:text-[#d95d39]"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#d95d39]" />
              Control Plane
            </Link>
            <ChevronRight className="h-3.5 w-3.5 text-[#d1d5df]" />
            <span className="font-semibold text-[#15191e]">
              {breadcrumb || title}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="hidden items-center gap-2 rounded-lg border border-[#e4e6ec] bg-[#f9f9fb] px-2.5 py-1.5 text-xs text-[#60646c] transition hover:border-[#d1d5df] hover:bg-white hover:text-[#15191e] sm:inline-flex"
            >
              <Search className="h-3.5 w-3.5 text-[#8b8d98]" />
              <span className="w-[150px] text-left text-xs text-[#8b8d98]">
                Jump to console...
              </span>
              <kbd className="rounded border border-[#e4e6ec] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#60646c]">
                ⌘K
              </kbd>
            </button>

            <div className="mx-0.5 hidden h-5 w-px bg-[#e4e6ec] sm:block" />

            <div className="hidden items-center gap-2 rounded-full border border-[#e4e6ec] bg-white py-1 pl-1.5 pr-3 sm:flex">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#15191e] text-[10px] font-bold text-white">
                {userInitials}
              </span>
              <span className="block max-w-[150px] truncate text-[11.5px] font-semibold text-[#15191e]">
                {user?.email ?? "Admin"}
              </span>
              <span className="rounded-full bg-[#fcf4f1] px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#d95d39] ring-1 ring-[#f2d6cc]">
                Root
              </span>
            </div>

            <button
              type="button"
              onClick={handleAdminSignOut}
              className="xz-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-[#b91c1c] hover:border-[#fecaca] hover:bg-[#fef2f2]"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          </div>
        </header>

        {/* Page Container */}
        <main className="mx-auto w-full max-w-[1380px] flex-1 px-6 py-6 lg:px-8 lg:py-7">
          <div className="no-print xz-rise mb-7 flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border)] pb-6">
            <div>
              <h1 className="text-[28px] font-extrabold leading-tight tracking-[-0.035em] text-[var(--text-strong)]">
                {title}
              </h1>
              {subtitle && (
                <p className="mt-1.5 max-w-3xl text-[14px] leading-relaxed text-[var(--muted)]">
                  {subtitle}
                </p>
              )}
            </div>
            {actions && (
              <div className="flex flex-wrap items-center gap-2">{actions}</div>
            )}
          </div>
          {children}
        </main>
      </div>

      {/* Global Admin Command Palette (⌘K) */}
      <AnimatePresence>
        {cmdOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14 }}
              onClick={() => setCmdOpen(false)}
              className="fixed inset-0 z-50 bg-[#15191e]/45 backdrop-blur-[2px]"
            />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Admin command palette"
              initial={{ opacity: 0, y: -12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.98 }}
              transition={{ duration: 0.16 }}
              className="fixed left-1/2 top-[14vh] z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 overflow-hidden rounded-2xl border border-[#e4e6ec] bg-white shadow-[0_24px_64px_-12px_rgba(21,25,30,0.32)]"
            >
              <div className="flex items-center gap-2.5 border-b border-[#e4e6ec] px-4 py-3.5">
                <Command className="h-4 w-4 text-[#d95d39]" />
                <input
                  ref={cmdInputRef}
                  type="text"
                  value={cmdQuery}
                  onChange={(e) => setCmdQuery(e.target.value)}
                  placeholder="Jump to admin console page..."
                  className="flex-1 bg-transparent text-sm text-[#15191e] placeholder:text-[#8b8d98] outline-none"
                />
                <button
                  type="button"
                  onClick={() => setCmdOpen(false)}
                  className="rounded-md p-1 text-[#8b8d98] hover:bg-[#f3f3f7] hover:text-[#15191e]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="max-h-[340px] overflow-y-auto p-2">
                {filteredCmdItems.length === 0 ? (
                  <div className="px-4 py-8 text-center text-xs text-[#60646c]">
                    No matching admin views for &ldquo;{cmdQuery}&rdquo;
                  </div>
                ) : (
                  filteredCmdItems.map((item) => {
                    const Icon = item.icon;
                    const active =
                      item.href === "/admin"
                        ? pathname === "/admin"
                        : pathname.startsWith(item.href);
                    return (
                      <button
                        key={item.href}
                        type="button"
                        onClick={() => {
                          setCmdOpen(false);
                          router.push(item.href);
                        }}
                        className={cn(
                          "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition",
                          active
                            ? "bg-[#fcf4f1] text-[#d95d39]"
                            : "text-[#15191e] hover:bg-[#f9f9fb]"
                        )}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={cn(
                              "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border",
                              active
                                ? "border-[#f2d6cc] bg-white text-[#d95d39]"
                                : "border-[#e4e6ec] bg-[#f9f9fb] text-[#60646c]"
                            )}
                          >
                            <Icon className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold">
                              {item.label}
                            </div>
                            <div className="truncate text-[11px] text-[#60646c]">
                              {item.description}
                            </div>
                          </div>
                        </div>
                        <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[#8b8d98]" />
                      </button>
                    );
                  })
                )}
              </div>

              <div className="flex items-center justify-between border-t border-[#f3f3f7] bg-[#f9f9fb] px-4 py-2 text-[11px] text-[#60646c]">
                <span>SentinelScan Super Admin Control Plane</span>
                <span className="font-mono">ESC to close</span>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
