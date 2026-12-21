"use client";

import { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export const ADMIN_EASE = [0.22, 1, 0.36, 1] as const;

/**
 * Signature SentinelScan Brex-Editorial Obsidian Banner
 * Matches the main dashboard's #15191e hero with subtle fading technical grid.
 */
export function AdminHeroBanner({
  badge,
  title,
  description,
  metrics,
  actions,
  className,
}: {
  badge: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  metrics?: { label: string; value: React.ReactNode; tone?: "default" | "vermilion" | "emerald" | "amber" | "crimson" }[];
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.42, ease: ADMIN_EASE }}
      className={cn(
        "relative mb-6 overflow-hidden rounded-[22px] border border-[#272c33] bg-[#15191e] p-6 text-white shadow-[0_16px_36px_-20px_rgba(21,25,30,0.38)] sm:p-7",
        className
      )}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-30"
        style={{
          backgroundImage:
            "linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.06) 1px, transparent 1px)",
          backgroundSize: "36px 36px",
          maskImage: "linear-gradient(to left, #000, transparent 72%)",
          WebkitMaskImage: "linear-gradient(to left, #000, transparent 72%)",
        }}
      />
      {/* Subtle vermilion top-right atmospheric glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-[#d95d39]/15 blur-3xl"
      />

      <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 flex-1">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/[0.1] px-3 py-1 text-[11.5px] font-semibold tracking-wide text-white/90 ring-1 ring-white/15">
            {badge}
          </div>
          <h2 className="mt-3 text-[24px] font-extrabold leading-tight tracking-[-0.03em] text-white sm:text-[28px]">
            {title}
          </h2>
          {description && (
            <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-white/70">
              {description}
            </p>
          )}
          {metrics && metrics.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-2">
              {metrics.map((m) => {
                const dotColor =
                  m.tone === "emerald"
                    ? "bg-[#10b981]"
                    : m.tone === "amber"
                      ? "bg-[#f59e0b]"
                      : m.tone === "crimson"
                        ? "bg-[#f43f5e]"
                        : m.tone === "vermilion"
                          ? "bg-[#d95d39]"
                          : "bg-white/50";
                return (
                  <span
                    key={m.label}
                    className="inline-flex items-center gap-2 rounded-full bg-white/[0.08] px-3 py-1.5 text-[12px] font-medium text-white/90 ring-1 ring-white/15"
                  >
                    <span className={cn("h-1.5 w-1.5 rounded-full", dotColor)} />
                    <span className="font-mono font-bold tabular-nums text-white">
                      {m.value}
                    </span>
                    <span className="text-white/65">{m.label}</span>
                  </span>
                );
              })}
            </div>
          )}
        </div>

        {actions && (
          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            {actions}
          </div>
        )}
      </div>
    </motion.section>
  );
}

/**
 * Enterprise KPI Metric Card — matches main Dashboard KpiCard aesthetic
 */
export function AdminKpiCard({
  icon: Icon,
  iconBg = "#15191e",
  label,
  value,
  suffix,
  hint,
  tag,
}: {
  icon: React.ComponentType<{ className?: string }>;
  iconBg?: string;
  label: string;
  value: React.ReactNode;
  suffix?: React.ReactNode;
  hint?: React.ReactNode;
  tag?: React.ReactNode;
}) {
  return (
    <div className="xz-panel relative overflow-hidden p-5 transition-all duration-150 hover:border-[#d1d5df] hover:shadow-[var(--shadow-md)]">
      <div className="flex items-start justify-between gap-2">
        <span
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white shadow-xs"
          style={{ backgroundColor: iconBg }}
        >
          <Icon className="h-[18px] w-[18px]" />
        </span>
        {tag}
      </div>
      <p className="mt-4 text-[12.5px] font-medium text-[var(--muted)]">
        {label}
      </p>
      <div className="mt-1 flex items-baseline gap-1.5">
        <span className="text-[28px] font-extrabold leading-none tracking-[-0.035em] text-[var(--text-strong)] tabular-nums">
          {value}
        </span>
        {suffix && (
          <span className="text-[13px] font-semibold text-[var(--subtle)] tabular-nums">
            {suffix}
          </span>
        )}
      </div>
      {hint && (
        <div className="mt-2.5 text-[12px] text-[var(--muted)]">{hint}</div>
      )}
    </div>
  );
}

/**
 * Enterprise Slide-Over Detail Drawer (Linear / Vercel / Dribbble pattern)
 */
export function AdminDrawer({
  open,
  onClose,
  title,
  subtitle,
  badge,
  children,
  footer,
  widthClass = "max-w-lg",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  badge?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  widthClass?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 z-50 bg-[#15191e]/40 backdrop-blur-[2px]"
          />
          <motion.aside
            role="dialog"
            aria-modal="true"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ duration: 0.26, ease: ADMIN_EASE }}
            className={cn(
              "fixed bottom-0 right-0 top-0 z-50 flex w-full flex-col border-l border-[#e4e6ec] bg-white shadow-[0_24px_64px_-12px_rgba(21,25,30,0.28)]",
              widthClass
            )}
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#e4e6ec] bg-[#f9f9fb] px-6 py-5">
              <div className="min-w-0">
                {badge && <div className="mb-2">{badge}</div>}
                <h3 className="truncate text-[18px] font-extrabold tracking-[-0.025em] text-[#15191e]">
                  {title}
                </h3>
                {subtitle && (
                  <p className="mt-0.5 truncate font-mono text-[11.5px] text-[#60646c]">
                    {subtitle}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close drawer"
                className="rounded-lg border border-[#e4e6ec] bg-white p-1.5 text-[#60646c] transition hover:border-[#d1d5df] hover:text-[#15191e]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>

            {footer && (
              <div className="flex items-center justify-end gap-2.5 border-t border-[#e4e6ec] bg-[#f9f9fb] px-6 py-4">
                {footer}
              </div>
            )}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

/**
 * Clean Enterprise Empty State
 */
export function AdminEmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#e4e6ec] bg-[#f9f9fb] text-[#60646c]">
        <Icon className="h-5 w-5" />
      </span>
      <p className="mt-3.5 text-[15px] font-bold text-[#15191e]">{title}</p>
      <p className="mt-1 max-w-sm text-[13px] text-[#60646c]">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
