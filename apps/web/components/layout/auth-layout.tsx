"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { motion } from "framer-motion";
import { Check, ShieldCheck } from "lucide-react";
import { SentinelBrand } from "@/components/layout/app-shell";

const EASE = [0.22, 1, 0.36, 1] as const;

const AttackSurface3D = dynamic(
  () =>
    import("@/components/landing/attack-surface-3d").then(
      (m) => m.AttackSurface3D
    ),
  { ssr: false }
);

const POINTS = [
  "Scans only run on domains you have verified",
  "Every finding is proven by execution",
  "Each issue ships with a cURL to replay",
];

/**
 * Split-screen frame shared by the sign-in and registration pages.
 * Form on the left; on large screens, the product's 3D attack surface on
 * the right in the same style as the landing page.
 */
export function AuthLayout({
  title,
  subtitle,
  footer,
  children,
}: {
  title: string;
  subtitle: string;
  footer: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="grid min-h-screen bg-white lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <main className="flex flex-col px-6 py-8 sm:px-12">
        <Link href="/" aria-label="SentinelScan home" className="w-fit">
          <SentinelBrand />
        </Link>

        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: EASE }}
          className="mx-auto flex w-full max-w-[420px] flex-1 flex-col justify-center py-12"
        >
          <h1 className="text-[34px] font-extrabold leading-[1.08] tracking-[-0.04em] text-[var(--text-strong)]">
            {title}
          </h1>
          <p className="mt-3 text-[15.5px] leading-relaxed text-[var(--muted)]">
            {subtitle}
          </p>

          <div className="mt-9 [&_.xz-input]:h-12 [&_.xz-input]:rounded-xl [&_.xz-input]:text-[15px] [&_.xz-btn]:h-12 [&_.xz-btn]:text-[15px]">
            {children}
          </div>

          <p className="mt-8 text-[14px] text-[var(--muted)]">{footer}</p>
        </motion.div>

        <p className="text-[12.5px] text-[var(--subtle)]">
          &copy; {new Date().getFullYear()} SentinelScan. Scan only what you
          own.
        </p>
      </main>

      <aside className="relative hidden overflow-hidden lg:block">
        {/* gradient mesh, same family as the landing hero */}
        <div aria-hidden="true" className="absolute inset-0 bg-[#f4f5ff]" />
        <div aria-hidden="true" className="absolute -left-24 -top-24 h-[480px] w-[480px] rounded-full bg-[#2457ff]/25 blur-[110px]" />
        <div aria-hidden="true" className="absolute -right-24 top-10 h-[440px] w-[440px] rounded-full bg-[#7c5cff]/25 blur-[110px]" />
        <div aria-hidden="true" className="absolute bottom-[-80px] left-[30%] h-[360px] w-[360px] rounded-full bg-[#f43f5e]/15 blur-[110px]" />

        <div className="relative flex h-full flex-col justify-center px-12 py-14 xl:px-20">
          <div className="relative mx-auto aspect-square w-full max-w-[460px]">
            <AttackSurface3D className="absolute inset-0" />

            <motion.div
              animate={{ y: [0, -8, 0] }}
              transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}
              className="absolute left-0 top-[14%] rounded-2xl bg-white px-4 py-3 shadow-[0_14px_40px_-14px_rgba(36,87,255,0.45)] ring-1 ring-black/5"
            >
              <p className="text-[12px] font-medium text-[#545f75]">Attack surface</p>
              <p className="text-[22px] font-extrabold tracking-tight text-[#0a1033]">
                42 <span className="text-[14px] font-semibold text-[#545f75]">hosts</span>
              </p>
            </motion.div>

            <motion.div
              animate={{ y: [0, 8, 0] }}
              transition={{ duration: 6, repeat: Infinity, ease: "easeInOut" }}
              className="absolute bottom-[8%] right-0 flex items-center gap-3 rounded-2xl bg-white px-4 py-3 shadow-[0_14px_40px_-14px_rgba(244,63,94,0.5)] ring-1 ring-black/5"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#f43f5e]/10 text-[#f43f5e]">
                <ShieldCheck className="h-5 w-5" />
              </span>
              <div>
                <p className="text-[12px] font-semibold text-[#f43f5e]">Critical · verified</p>
                <p className="text-[14px] font-bold text-[#0a1033]">SQL injection in /orders</p>
              </div>
            </motion.div>
          </div>

          <div className="mx-auto mt-6 w-full max-w-[460px]">
            <h2 className="text-[30px] font-extrabold leading-[1.1] tracking-[-0.035em] text-[#0a1033]">
              Vulnerability scanning you can{" "}
              <span className="text-[#2457ff]">actually trust.</span>
            </h2>
            <ul className="mt-6 space-y-3">
              {POINTS.map((p) => (
                <li key={p} className="flex items-center gap-3 text-[15px] font-medium text-[#1f2740]">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#2457ff] text-white shadow-[0_6px_14px_-6px_rgba(36,87,255,0.8)]">
                    <Check className="h-3.5 w-3.5" strokeWidth={3} />
                  </span>
                  {p}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </aside>
    </div>
  );
}
