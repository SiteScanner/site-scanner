"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  ArrowLeft,
  Building2,
  ChevronRight,
  Cpu,
  FileSearch,
  KeyRound,
  LayoutDashboard,
  ShieldBan,
} from "lucide-react";
import { SentinelBrand } from "@/components/layout/app-shell";
import { cn } from "@/lib/utils";

const ADMIN_NAV = [
  { href: "/admin", label: "Command Center", icon: LayoutDashboard },
  { href: "/admin/organizations", label: "Organizations", icon: Building2 },
  { href: "/admin/scans", label: "Global Scans", icon: Activity },
  { href: "/admin/rbac", label: "RBAC Policies", icon: KeyRound },
  { href: "/admin/guardrails", label: "Blocklist & Abuse", icon: ShieldBan },
  { href: "/admin/modules", label: "Scanner Modules", icon: Cpu },
  { href: "/admin/audit-logs", label: "Audit Logs", icon: FileSearch },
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

  return (
    <div className="flex min-h-screen bg-[#f9f9fb]">
      {/* Platform Super Admin Sidebar */}
      <aside className="fixed bottom-0 left-0 top-0 z-40 hidden w-[236px] flex-col border-r border-[#e4e6ec] bg-white lg:flex">
        <div className="flex h-[60px] shrink-0 items-center justify-between border-b border-[#e4e6ec] px-4">
          <Link href="/admin">
            <SentinelBrand />
          </Link>
        </div>

        {/* Distinct Platform Admin Context Pill */}
        <div className="border-b border-[#f3f3f7] px-3.5 py-3">
          <div className="flex items-center justify-between rounded-lg border border-[#c7d2fe] bg-[#fcf4f1] px-3 py-2">
            <div>
              <div className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-[#3730a3]">
                Platform Admin
              </div>
              <div className="text-[11px] text-[#4338ca]">
                Super Admin Console
              </div>
            </div>
            <span className="h-2 w-2 rounded-full bg-[#4f46e5]" />
          </div>
        </div>

        {/* Admin Navigation */}
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-4">
          <div className="mb-2 px-2.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#8b8d98]">
            Governance
          </div>
          {ADMIN_NAV.map((item) => {
            const active =
              item.href === "/admin"
                ? pathname === "/admin"
                : pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] transition-colors",
                  active
                    ? "bg-[#fcf4f1] font-semibold text-[#d95d39] ring-1 ring-[#f2d6cc]"
                    : "font-medium text-[#475569] hover:bg-[#f9f9fb] hover:text-[#15191e]"
                )}
              >
                <Icon
                  className={cn(
                    "h-4 w-4 shrink-0",
                    active ? "text-[#d95d39]" : "text-[#60646c]"
                  )}
                />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Switch back to Company Tenant Dashboard */}
        <div className="border-t border-[#e4e6ec] p-3">
          <Link
            href="/dashboard"
            className="xz-btn-secondary flex w-full items-center justify-center gap-1.5 py-2 text-xs"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Tenant Workspace
          </Link>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col lg:ml-[236px]">
        {/* Mobile Nav */}
        <div className="flex items-center justify-between border-b border-[#e4e6ec] bg-white px-4 py-3 lg:hidden">
          <Link href="/admin">
            <SentinelBrand />
          </Link>
          <div className="flex items-center gap-3 text-xs font-medium text-[#475569]">
            <Link href="/admin">Overview</Link>
            <Link href="/admin/organizations">Orgs</Link>
            <Link href="/admin/rbac">RBAC</Link>
            <Link href="/dashboard">App</Link>
          </div>
        </div>

        {/* Topbar */}
        <header className="xz-topbar sticky top-0 z-30 flex h-[60px] items-center justify-between gap-4 px-6 lg:px-8">
          <div className="flex items-center gap-1.5 text-xs text-[#60646c]">
            <Link
              href="/admin"
              className="font-semibold text-[#3730a3] hover:underline"
            >
              Platform Admin
            </Link>
            <ChevronRight className="h-3.5 w-3.5 text-[#d1d5df]" />
            <span className="font-semibold text-[#15191e]">
              {breadcrumb || title}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden rounded-md border border-[#e4e6ec] bg-[#f9f9fb] px-2.5 py-1 font-mono text-[11px] text-[#475569] sm:inline-block">
              founder@sentinelscan.io · Super Admin
            </span>
            <Link
              href="/dashboard"
              className="xz-btn-secondary px-3 py-1.5 text-xs"
            >
              Exit admin
            </Link>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1380px] flex-1 px-6 py-6 lg:px-8 lg:py-7">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-[#e4e6ec] pb-5">
            <div>
              <h1 className="text-[22px] font-bold leading-tight tracking-[-0.025em] text-[#15191e]">
                {title}
              </h1>
              {subtitle && (
                <p className="mt-1 text-[13px] text-[#60646c]">{subtitle}</p>
              )}
            </div>
            {actions && <div className="flex items-center gap-2">{actions}</div>}
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
