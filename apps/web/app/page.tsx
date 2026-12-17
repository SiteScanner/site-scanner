"use client";

import { useRef, useState } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import {
  AnimatePresence,
  motion,
  useScroll,
  useSpring,
  useTransform,
} from "framer-motion";
import {
  ArrowRight,
  Check,
  ChevronDown,
  EyeOff,
  FileDown,
  Globe,
  Lock,
  Server,
  ShieldCheck,
} from "lucide-react";
import { SentinelBrand } from "@/components/layout/app-shell";
import { TiltCard } from "@/components/landing/tilt-card";

const EASE = [0.22, 1, 0.36, 1] as const;

const AttackSurface3D = dynamic(
  () =>
    import("@/components/landing/attack-surface-3d").then(
      (m) => m.AttackSurface3D
    ),
  { ssr: false }
);

/* Brand accents (Wiz-style: one strong blue, vivid supporting hues). */
const C = {
  blue: "#2457ff",
  violet: "#7c5cff",
  pink: "#f43f5e",
  teal: "#0fb5a6",
  amber: "#f59e0b",
};

const NAV = [
  { label: "Platform", href: "#platform" },
  { label: "How it works", href: "#how" },
  { label: "Safeguards", href: "#safeguards" },
  { label: "Pricing", href: "#pricing" },
  { label: "FAQ", href: "#faq" },
];

const STACK = [
  "Next.js",
  "React",
  "GraphQL",
  "Node.js",
  "WordPress",
  "Django",
  "Laravel",
  "Nginx",
];

const PRICING_TIERS = [
  {
    name: "Starter",
    monthly: "$0",
    annual: "$0",
    desc: "For solo engineers auditing their own applications.",
    features: [
      "2 verified domains",
      "Safe recon and 16 standard checks",
      "PDF and Markdown report exports",
      "Automatic cookie and PII redaction",
    ],
    cta: "Start free",
    href: "/register",
    featured: false,
  },
  {
    name: "Pro",
    monthly: "$49",
    annual: "$39",
    desc: "For product teams shipping continuously.",
    features: [
      "15 verified domains with wildcards",
      "Full 30+ module deep active suite",
      "Playwright XSS and Interactsh OOB proofs",
      "Team roles: managers, QA, developers",
      "Expiring client share links and SARIF",
    ],
    cta: "Start with Pro",
    href: "/register",
    featured: true,
  },
  {
    name: "Enterprise",
    monthly: "$299",
    annual: "$249",
    desc: "Dedicated runners, custom RBAC policies and audit logs.",
    features: [
      "Up to 100 domains and 100 seats",
      "Single-tenant isolated infrastructure",
      "Authenticated access-control checks",
      "Custom templates and CI/CD integrations",
    ],
    cta: "Talk to us",
    href: "/register",
    featured: false,
  },
];

const FAQ = [
  {
    q: "Does SentinelScan use AI to decide what is a vulnerability?",
    a: "No. Every check is deterministic: the same input gives the same result on every run. A finding is only reported after it is confirmed by execution, such as a browser canary firing or an out-of-band callback arriving.",
  },
  {
    q: "Can I scan a site I do not own?",
    a: "No. Active testing only starts after you verify ownership of the domain with a DNS TXT record or a well-known file. Private networks and cloud metadata addresses are blocked for every scan.",
  },
  {
    q: "What does a report contain?",
    a: "Findings ranked by CVSS, each with a plain-language explanation, the evidence, recommended fixes and a redacted cURL command to reproduce it. You can share a read-only link or export PDF, Markdown, CSV, JSON or SARIF.",
  },
  {
    q: "Will a scan slow down or break my site?",
    a: "Scans respect a per-workspace rate limit you control. The Safe profile runs non-intrusive checks only, so you can start there and move to Standard or Deep when you are ready.",
  },
  {
    q: "What happens to secrets found during a scan?",
    a: "Cookies, bearer tokens, API keys and email addresses are redacted before anything is stored, so reports can be shared without leaking credentials.",
  },
];

function Reveal({
  children,
  className,
  delay = 0,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{ duration: 0.55, delay, ease: EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

function Eyebrow({
  children,
  color = C.blue,
}: {
  children: React.ReactNode;
  color?: string;
}) {
  return (
    <span
      className="inline-flex items-center gap-2 rounded-full px-3 py-1 text-[13px] font-semibold"
      style={{ color, backgroundColor: `${color}1a` }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: color }} />
      {children}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Bento mini-visuals                                                  */
/* ------------------------------------------------------------------ */

function SurfaceVisual() {
  const hosts = [
    { h: "app.acme-payments.io", t: "Next.js", ok: true },
    { h: "api.acme-payments.io", t: "GraphQL", ok: false },
    { h: "staging-api.acme-payments.io", t: "Nginx", ok: false },
    { h: "status.acme-payments.io", t: "Static", ok: true },
    { h: "admin.acme-payments.io", t: "Django", ok: true },
  ];
  return (
    <div className="rounded-2xl bg-white/85 p-4 shadow-[0_10px_30px_-12px_rgba(36,87,255,0.35)] ring-1 ring-black/5">
      <div className="mb-3 flex items-center gap-2 font-mono text-[12px] text-[#5b6678]">
        <Globe className="h-3.5 w-3.5" style={{ color: C.blue }} />
        acme-payments.io
        <span className="ml-auto rounded-full bg-[#2457ff]/10 px-2 py-0.5 font-sans text-[11px] font-semibold text-[#2457ff]">
          42 hosts
        </span>
      </div>
      <ul className="space-y-1.5">
        {hosts.map((x, i) => (
          <motion.li
            key={x.h}
            initial={{ opacity: 0, x: -8 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.1 + i * 0.08, duration: 0.4, ease: EASE }}
            className="flex items-center gap-2.5 rounded-lg bg-[#f6f7fb] px-3 py-2 text-[12.5px]"
          >
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: x.ok ? C.teal : C.pink }}
            />
            <span className="truncate font-mono text-[#1f2937]">{x.h}</span>
            <span className="ml-auto shrink-0 text-[11.5px] text-[#8792a5]">{x.t}</span>
          </motion.li>
        ))}
      </ul>
    </div>
  );
}

function ProofVisual() {
  return (
    <div className="overflow-hidden rounded-2xl bg-[#0b1033] shadow-[0_10px_30px_-12px_rgba(10,16,51,0.6)]">
      <div className="flex items-center gap-1.5 border-b border-white/10 px-4 py-2.5">
        <span className="h-2.5 w-2.5 rounded-full bg-[#f43f5e]" />
        <span className="h-2.5 w-2.5 rounded-full bg-[#f59e0b]" />
        <span className="h-2.5 w-2.5 rounded-full bg-[#0fb5a6]" />
      </div>
      <pre className="overflow-x-auto px-4 py-3.5 font-mono text-[12px] leading-relaxed text-[#c9d4ff]">
{`$ curl -G https://api.acme.io/orders \\
    --data-urlencode "id=1' OR '1'='1"
`}
        <span className="text-[#5eead4]">HTTP/2 200 · 1,284 rows</span>
{`
`}
        <span className="text-[#fda4af]">✓ verified 3 of 3 runs</span>
      </pre>
    </div>
  );
}

function SeverityVisual() {
  const rows = [
    { l: "Critical", n: 2, w: "28%", c: C.pink },
    { l: "High", n: 3, w: "42%", c: C.amber },
    { l: "Medium", n: 4, w: "58%", c: C.violet },
    { l: "Low", n: 3, w: "40%", c: C.blue },
  ];
  return (
    <div className="space-y-2.5 rounded-2xl bg-white/85 p-4 ring-1 ring-black/5">
      {rows.map((r, i) => (
        <div key={r.l} className="flex items-center gap-3 text-[12.5px]">
          <span className="w-14 text-[#5b6678]">{r.l}</span>
          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[#eef0f6]">
            <motion.div
              initial={{ width: 0 }}
              whileInView={{ width: r.w }}
              viewport={{ once: true }}
              transition={{ delay: 0.15 + i * 0.1, duration: 0.8, ease: EASE }}
              className="h-full rounded-full"
              style={{ backgroundColor: r.c }}
            />
          </div>
          <span className="w-4 text-right font-semibold tabular-nums text-[#0b1220]">
            {r.n}
          </span>
        </div>
      ))}
    </div>
  );
}

function ExportVisual() {
  const formats = ["PDF", "SARIF", "JSON", "CSV", "Markdown", "Share link"];
  return (
    <div className="flex flex-wrap gap-2">
      {formats.map((f, i) => (
        <motion.span
          key={f}
          initial={{ opacity: 0, y: 8 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ delay: 0.1 + i * 0.06, duration: 0.35 }}
          className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#1f2937] shadow-sm ring-1 ring-black/5"
        >
          <FileDown className="h-3.5 w-3.5" style={{ color: C.teal }} />
          {f}
        </motion.span>
      ))}
    </div>
  );
}

function PipelineVisual() {
  const stages = ["Scope", "Recon", "Routing", "Probes", "Proof", "Report"];
  return (
    <div className="rounded-2xl bg-white/85 p-5 ring-1 ring-black/5">
      <div className="relative flex items-center justify-between">
        <div className="absolute left-3 right-3 top-[13px] h-[3px] rounded-full bg-[#e4e1ff]" />
        <motion.div
          initial={{ scaleX: 0 }}
          whileInView={{ scaleX: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 1.6, ease: EASE }}
          className="absolute left-3 right-3 top-[13px] h-[3px] origin-left rounded-full"
          style={{ background: `linear-gradient(90deg, ${C.blue}, ${C.violet})` }}
        />
        {stages.map((s, i) => (
          <div key={s} className="relative flex flex-col items-center gap-2">
            <motion.span
              initial={{ scale: 0.6, opacity: 0 }}
              whileInView={{ scale: 1, opacity: 1 }}
              viewport={{ once: true }}
              transition={{ delay: 0.15 + i * 0.22, duration: 0.35 }}
              className="flex h-7 w-7 items-center justify-center rounded-full text-white shadow-md"
              style={{ backgroundColor: i < 5 ? C.blue : C.violet }}
            >
              <Check className="h-3.5 w-3.5" strokeWidth={3} />
            </motion.span>
            <span className="text-[12px] font-medium text-[#1f2937]">{s}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

export default function LandingPage() {
  const [cycle, setCycle] = useState<"monthly" | "annual">("monthly");
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const shotRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: shotRef,
    offset: ["start 95%", "start 30%"],
  });
  const progress = useSpring(scrollYProgress, { stiffness: 90, damping: 24 });
  const tilt = useTransform(progress, [0, 1], [24, 0]);
  const lift = useTransform(progress, [0, 1], [0.88, 1]);

  return (
    <div className="min-h-screen overflow-x-clip bg-white text-[#0b1220]">
      {/* ---------------- Nav ---------------- */}
      <header className="sticky top-0 z-50 border-b border-black/[0.06] bg-white/80 backdrop-blur-xl">
        <div className="mx-auto flex h-[68px] max-w-7xl items-center justify-between px-6">
          <Link href="/" aria-label="SentinelScan home">
            <SentinelBrand />
          </Link>
          <nav aria-label="Main" className="hidden items-center gap-1 lg:flex">
            {NAV.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="rounded-full px-4 py-2 text-[14.5px] font-medium text-[#3b4556] transition-colors hover:bg-[#2457ff]/[0.07] hover:text-[#2457ff]"
              >
                {item.label}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <Link
              href="/login"
              className="hidden rounded-full px-4 py-2 text-[14.5px] font-semibold text-[#0b1220] hover:bg-black/[0.04] sm:block"
            >
              Log in
            </Link>
            <Link
              href="/register"
              className="rounded-full bg-[#2457ff] px-5 py-2.5 text-[14.5px] font-semibold text-white shadow-[0_6px_20px_-6px_rgba(36,87,255,0.7)] transition hover:bg-[#1a46e0]"
            >
              Get a free scan
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* ---------------- Hero ---------------- */}
        <section className="relative">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            <div className="absolute -left-40 -top-40 h-[560px] w-[560px] rounded-full bg-[#2457ff]/25 blur-[120px]" />
            <div className="absolute right-[-120px] top-[-80px] h-[520px] w-[520px] rounded-full bg-[#7c5cff]/25 blur-[120px]" />
            <div className="absolute right-[20%] top-[340px] h-[380px] w-[380px] rounded-full bg-[#f43f5e]/15 blur-[120px]" />
            <div className="absolute left-[30%] top-[420px] h-[320px] w-[320px] rounded-full bg-[#0fb5a6]/15 blur-[110px]" />
          </div>

          <div className="relative mx-auto grid max-w-7xl items-center gap-6 px-6 pb-10 pt-14 lg:grid-cols-[1.05fr_1fr] lg:pt-20">
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, ease: EASE }}
            >
              <Eyebrow>Deterministic web and API security</Eyebrow>
              <h1 className="mt-6 text-[46px] font-extrabold leading-[1.02] tracking-[-0.045em] text-[#0a1033] sm:text-[64px] xl:text-[72px]">
                Vulnerability scanning you can{" "}
                <span className="relative whitespace-nowrap text-[#2457ff]">
                  actually trust
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 300 12"
                    className="absolute -bottom-2 left-0 h-3 w-full"
                    preserveAspectRatio="none"
                  >
                    <motion.path
                      d="M2 9 C 80 2, 220 2, 298 8"
                      fill="none"
                      stroke={C.violet}
                      strokeWidth="4"
                      strokeLinecap="round"
                      initial={{ pathLength: 0 }}
                      animate={{ pathLength: 1 }}
                      transition={{ duration: 0.9, delay: 0.5, ease: EASE }}
                    />
                  </svg>
                </span>
                .
              </h1>
              <p className="mt-7 max-w-[540px] text-[19px] leading-[1.6] text-[#3b4556]">
                SentinelScan maps your attack surface and only reports what it
                can prove by running it. Every finding ships with a request
                your team can replay.
              </p>
              <div className="mt-9 flex flex-wrap items-center gap-3">
                <Link
                  href="/register"
                  className="group inline-flex items-center gap-2 rounded-full bg-[#2457ff] px-7 py-3.5 text-[16px] font-semibold text-white shadow-[0_10px_30px_-8px_rgba(36,87,255,0.75)] transition hover:bg-[#1a46e0]"
                >
                  Start scanning free
                  <ArrowRight className="h-[18px] w-[18px] transition-transform group-hover:translate-x-1" />
                </Link>
                <a
                  href="#platform"
                  className="inline-flex items-center rounded-full bg-white px-7 py-3.5 text-[16px] font-semibold text-[#0a1033] shadow-sm ring-1 ring-black/10 transition hover:ring-black/20"
                >
                  Explore the platform
                </a>
              </div>
              <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-[14px] font-medium text-[#3b4556]">
                {["No credit card", "Zero AI guesswork", "cURL proof for every finding"].map((t) => (
                  <li key={t} className="flex items-center gap-1.5">
                    <Check className="h-4 w-4" style={{ color: C.teal }} strokeWidth={3} />
                    {t}
                  </li>
                ))}
              </ul>
            </motion.div>

            {/* 3D globe */}
            <motion.div
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 1, delay: 0.1, ease: EASE }}
              className="relative mx-auto aspect-square w-full max-w-[600px]"
            >
              <div className="absolute inset-[12%] rounded-full bg-white/60 blur-2xl" />
              <AttackSurface3D className="absolute inset-0" />

              <motion.div
                animate={{ y: [0, -8, 0] }}
                transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}
                className="absolute left-[2%] top-[18%] rounded-2xl bg-white px-4 py-3 shadow-[0_14px_40px_-14px_rgba(36,87,255,0.45)] ring-1 ring-black/5"
              >
                <p className="text-[12px] font-medium text-[#5b6678]">Attack surface</p>
                <p className="text-[22px] font-extrabold tracking-tight text-[#0a1033]">
                  42 <span className="text-[14px] font-semibold text-[#5b6678]">hosts</span>
                </p>
              </motion.div>

              <motion.div
                animate={{ y: [0, 8, 0] }}
                transition={{ duration: 6, repeat: Infinity, ease: "easeInOut" }}
                className="absolute bottom-[12%] right-0 flex items-center gap-3 rounded-2xl bg-white px-4 py-3 shadow-[0_14px_40px_-14px_rgba(244,63,94,0.5)] ring-1 ring-black/5"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#f43f5e]/10 text-[#f43f5e]">
                  <ShieldCheck className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-[12px] font-semibold text-[#f43f5e]">Critical · verified</p>
                  <p className="text-[14px] font-bold text-[#0a1033]">SQL injection in /orders</p>
                </div>
              </motion.div>

              <motion.div
                animate={{ y: [0, -6, 0] }}
                transition={{ duration: 5.5, repeat: Infinity, ease: "easeInOut", delay: 1 }}
                className="absolute right-[6%] top-[6%] rounded-full bg-[#0a1033] px-3.5 py-2 text-[12.5px] font-semibold text-white shadow-lg"
              >
                <span className="mr-1.5 inline-block h-2 w-2 animate-pulse rounded-full bg-[#5eead4]" />
                Scan running
              </motion.div>
            </motion.div>
          </div>

          {/* stack strip */}
          <div className="relative mx-auto max-w-7xl px-6 pb-16">
            <p className="text-center text-[13px] font-semibold uppercase tracking-[0.14em] text-[#8792a5]">
              Fingerprints and tests the stacks you ship on
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-x-10 gap-y-3">
              {STACK.map((s) => (
                <span
                  key={s}
                  className="text-[19px] font-bold tracking-tight text-[#0a1033]/35 transition-colors hover:text-[#0a1033]/70"
                >
                  {s}
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* ---------------- Product on colored canvas ---------------- */}
        <section className="px-4 sm:px-6">
          <div
            ref={shotRef}
            className="relative mx-auto max-w-7xl overflow-hidden rounded-[32px] px-5 pt-14 sm:px-14 sm:pt-20"
            style={{
              background: `linear-gradient(135deg, ${C.blue} 0%, #4a3cff 55%, ${C.violet} 100%)`,
              perspective: 1800,
            }}
          >
            <div aria-hidden="true" className="absolute -right-24 -top-24 h-80 w-80 rounded-full bg-white/15 blur-3xl" />
            <div aria-hidden="true" className="absolute -bottom-32 -left-24 h-96 w-96 rounded-full bg-[#f43f5e]/30 blur-3xl" />

            <Reveal className="relative mx-auto max-w-3xl text-center text-white">
              <h2 className="text-[34px] font-extrabold leading-[1.08] tracking-[-0.035em] sm:text-[48px]">
                One workspace for every domain you own
              </h2>
              <p className="mx-auto mt-4 max-w-2xl text-[18px] leading-relaxed text-white/80">
                See verified targets, open findings by severity and your
                security posture at a glance, then launch a scan in one click.
              </p>
            </Reveal>

            <motion.div
              style={{ rotateX: tilt, scale: lift, transformOrigin: "50% 0%" }}
              className="relative mx-auto mt-12 max-w-5xl overflow-hidden rounded-t-2xl bg-white shadow-[0_40px_80px_-20px_rgba(10,16,51,0.55)] ring-1 ring-white/40 will-change-transform"
            >
              <Image
                src="/images/product-dashboard.png"
                alt="The SentinelScan dashboard showing verified targets, open findings by severity, a scan activity chart and the scan launcher"
                width={2560}
                height={1600}
                className="h-auto w-full"
              />
            </motion.div>
          </div>
        </section>

        {/* ---------------- Bento ---------------- */}
        <section id="platform" className="scroll-mt-20 py-24 sm:py-32">
          <div className="mx-auto max-w-7xl px-6">
            <Reveal className="max-w-3xl">
              <Eyebrow color={C.violet}>The platform</Eyebrow>
              <h2 className="mt-5 text-[36px] font-extrabold leading-[1.08] tracking-[-0.035em] text-[#0a1033] sm:text-[52px]">
                From one URL to a report you can act on
              </h2>
            </Reveal>

            <div className="mt-14 grid gap-5 md:grid-cols-6">
              <Reveal className="md:col-span-4">
                <TiltCard className="rounded-[28px] bg-gradient-to-br from-[#e8eeff] to-[#f1edff] p-8 sm:p-10">
                  <div className="grid h-full gap-8 sm:grid-cols-2 sm:items-center">
                    <div>
                      <h3 className="text-[26px] font-extrabold tracking-[-0.03em] text-[#0a1033]">
                        Map your whole attack surface
                      </h3>
                      <p className="mt-3 text-[16px] leading-relaxed text-[#3b4556]">
                        Subdomains, TLS certificates, live origins and the
                        technology behind each one, found automatically
                        inside your rate limits.
                      </p>
                    </div>
                    <SurfaceVisual />
                  </div>
                </TiltCard>
              </Reveal>

              <Reveal className="md:col-span-2" delay={0.06}>
                <TiltCard className="flex flex-col justify-between rounded-[28px] bg-[#0a1033] p-8 text-white">
                  <div>
                    <p className="bg-gradient-to-br from-white to-[#a5b4ff] bg-clip-text text-[80px] font-extrabold leading-none tracking-[-0.05em] text-transparent">
                      0
                    </p>
                    <h3 className="mt-3 text-[22px] font-extrabold tracking-[-0.02em]">
                      AI calls. Zero guesswork.
                    </h3>
                  </div>
                  <p className="mt-6 text-[15px] leading-relaxed text-white/70">
                    Rule routing is deterministic. Same input, same result,
                    every run.
                  </p>
                </TiltCard>
              </Reveal>

              <Reveal className="md:col-span-3" delay={0.04}>
                <TiltCard className="rounded-[28px] bg-gradient-to-br from-[#fff0f3] to-[#fff6ec] p-8">
                  <h3 className="text-[24px] font-extrabold tracking-[-0.03em] text-[#0a1033]">
                    Proven by execution
                  </h3>
                  <p className="mb-6 mt-2 text-[15.5px] leading-relaxed text-[#3b4556]">
                    A finding only counts once a browser canary fires or an
                    out-of-band callback lands. You get the request to replay.
                  </p>
                  <ProofVisual />
                </TiltCard>
              </Reveal>

              <Reveal className="md:col-span-3" delay={0.08}>
                <TiltCard className="rounded-[28px] bg-gradient-to-br from-[#f1edff] to-[#e9f9f6] p-8">
                  <h3 className="text-[24px] font-extrabold tracking-[-0.03em] text-[#0a1033]">
                    Ranked by real severity
                  </h3>
                  <p className="mb-6 mt-2 text-[15.5px] leading-relaxed text-[#3b4556]">
                    CVSS 3.1 scoring puts the issues that matter first, with a
                    letter grade for each target.
                  </p>
                  <SeverityVisual />
                </TiltCard>
              </Reveal>

              <Reveal className="md:col-span-4" delay={0.04}>
                <TiltCard className="rounded-[28px] bg-gradient-to-br from-[#e8eeff] to-[#eef9ff] p-8">
                  <h3 className="text-[24px] font-extrabold tracking-[-0.03em] text-[#0a1033]">
                    Six isolated stages, fully auditable
                  </h3>
                  <p className="mb-7 mt-2 text-[15.5px] leading-relaxed text-[#3b4556]">
                    Each stage runs in its own sandboxed worker, so you can
                    always see why a finding exists.
                  </p>
                  <PipelineVisual />
                </TiltCard>
              </Reveal>

              <Reveal className="md:col-span-2" delay={0.08}>
                <TiltCard className="rounded-[28px] bg-gradient-to-br from-[#e9f9f6] to-[#f0fbff] p-8">
                  <h3 className="text-[24px] font-extrabold tracking-[-0.03em] text-[#0a1033]">
                    Share it your way
                  </h3>
                  <p className="mb-6 mt-2 text-[15.5px] leading-relaxed text-[#3b4556]">
                    Export for engineers, auditors or clients.
                  </p>
                  <ExportVisual />
                </TiltCard>
              </Reveal>
            </div>
          </div>
        </section>

        {/* ---------------- How it works ---------------- */}
        <section id="how" className="scroll-mt-20 bg-[#f6f7fb] py-24 sm:py-32">
          <div className="mx-auto max-w-7xl px-6">
            <Reveal className="mx-auto max-w-3xl text-center">
              <Eyebrow color={C.teal}>How it works</Eyebrow>
              <h2 className="mt-5 text-[36px] font-extrabold leading-[1.08] tracking-[-0.035em] text-[#0a1033] sm:text-[52px]">
                Your first verified scan in three steps
              </h2>
            </Reveal>
            <div className="mt-16 grid gap-6 md:grid-cols-3">
              {[
                {
                  c: C.blue,
                  t: "Verify the domain",
                  b: "Add a DNS TXT record or a well-known file. Nothing active runs before you prove ownership.",
                },
                {
                  c: C.violet,
                  t: "Choose a profile and scan",
                  b: "Safe runs 7 QA checks, Standard 14 engines, Deep adds 15 engines and a real browser.",
                },
                {
                  c: C.pink,
                  t: "Fix with proof",
                  b: "Open ranked findings with evidence and a cURL to replay. Fix, rescan and confirm.",
                },
              ].map((s, i) => (
                <Reveal key={s.t} delay={i * 0.08}>
                  <TiltCard
                    max={5}
                    className="rounded-[28px] bg-white p-8 shadow-[0_20px_50px_-30px_rgba(10,16,51,0.35)] ring-1 ring-black/5"
                  >
                    <span
                      className="flex h-14 w-14 items-center justify-center rounded-2xl text-[24px] font-extrabold text-white"
                      style={{
                        backgroundColor: s.c,
                        boxShadow: `0 12px 24px -10px ${s.c}`,
                      }}
                    >
                      {i + 1}
                    </span>
                    <h3 className="mt-7 text-[22px] font-extrabold tracking-[-0.02em] text-[#0a1033]">
                      {s.t}
                    </h3>
                    <p className="mt-2.5 text-[16px] leading-relaxed text-[#3b4556]">
                      {s.b}
                    </p>
                  </TiltCard>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* ---------------- Safeguards ---------------- */}
        <section id="safeguards" className="scroll-mt-20 px-4 py-24 sm:px-6 sm:py-32">
          <div className="relative mx-auto max-w-7xl overflow-hidden rounded-[32px] bg-[#0a1033] px-8 py-16 text-white sm:px-14 sm:py-20">
            <div aria-hidden="true" className="absolute -right-20 top-0 h-96 w-96 rounded-full bg-[#2457ff]/40 blur-[100px]" />
            <div aria-hidden="true" className="absolute -left-10 bottom-0 h-72 w-72 rounded-full bg-[#7c5cff]/35 blur-[100px]" />
            <div className="relative grid gap-12 lg:grid-cols-[1fr_1.3fr] lg:items-center">
              <Reveal>
                <Eyebrow color="#8fb0ff">Safe by design</Eyebrow>
                <h2 className="mt-5 text-[36px] font-extrabold leading-[1.08] tracking-[-0.035em] sm:text-[48px]">
                  It can only scan what you own
                </h2>
                <p className="mt-4 text-[17px] leading-relaxed text-white/70">
                  Security tooling should meet a higher bar. Every safeguard
                  is on by default and cannot be skipped.
                </p>
              </Reveal>
              <div className="grid gap-4">
                {[
                  { i: Lock, c: C.blue, t: "Ownership first", b: "Active probes never run until DNS TXT or .well-known ownership is verified." },
                  { i: EyeOff, c: C.violet, t: "Redaction by default", b: "Cookies, bearer tokens, API keys and emails are scrubbed before storage." },
                  { i: Server, c: C.teal, t: "Contained workers", b: "Sandboxed, rate-limited workers. Private networks and cloud metadata IPs are blocked." },
                ].map((s, k) => (
                  <Reveal key={s.t} delay={k * 0.08}>
                    <div className="flex gap-5 rounded-2xl bg-white/[0.06] p-6 ring-1 ring-white/10 transition hover:bg-white/[0.1]">
                      <span
                        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-white"
                        style={{ backgroundColor: s.c }}
                      >
                        <s.i className="h-5 w-5" />
                      </span>
                      <div>
                        <h3 className="text-[18px] font-bold">{s.t}</h3>
                        <p className="mt-1 text-[15px] leading-relaxed text-white/70">{s.b}</p>
                      </div>
                    </div>
                  </Reveal>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* ---------------- Pricing ---------------- */}
        <section id="pricing" className="scroll-mt-20 pb-24 sm:pb-32">
          <div className="mx-auto max-w-7xl px-6">
            <Reveal className="mx-auto max-w-3xl text-center">
              <Eyebrow color={C.pink}>Pricing</Eyebrow>
              <h2 className="mt-5 text-[36px] font-extrabold leading-[1.08] tracking-[-0.035em] text-[#0a1033] sm:text-[52px]">
                Simple plans, no per-scan surprises
              </h2>
              <div
                role="group"
                aria-label="Billing period"
                className="mt-8 inline-flex rounded-full bg-[#f1f2f7] p-1 text-[14px] font-semibold"
              >
                {(["monthly", "annual"] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={cycle === c}
                    onClick={() => setCycle(c)}
                    className={`rounded-full px-5 py-2 transition ${
                      cycle === c
                        ? "bg-white text-[#0a1033] shadow-sm"
                        : "text-[#5b6678] hover:text-[#0a1033]"
                    }`}
                  >
                    {c === "annual" ? "Annual · save 20%" : "Monthly"}
                  </button>
                ))}
              </div>
            </Reveal>

            <div className="mt-14 grid items-stretch gap-6 lg:grid-cols-3">
              {PRICING_TIERS.map((t, i) => (
                <Reveal key={t.name} delay={i * 0.06}>
                  <div
                    className={`relative flex h-full flex-col rounded-[28px] p-9 ${
                      t.featured
                        ? "text-white shadow-[0_30px_60px_-20px_rgba(36,87,255,0.6)]"
                        : "bg-white ring-1 ring-black/10"
                    }`}
                    style={
                      t.featured
                        ? { background: `linear-gradient(160deg, ${C.blue}, #4a3cff 60%, ${C.violet})` }
                        : undefined
                    }
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="text-[20px] font-extrabold">{t.name}</h3>
                      {t.featured && (
                        <span className="rounded-full bg-white/20 px-3 py-1 text-[12px] font-bold">
                          Most popular
                        </span>
                      )}
                    </div>
                    <p className={`mt-2 min-h-[48px] text-[15px] leading-relaxed ${t.featured ? "text-white/80" : "text-[#5b6678]"}`}>
                      {t.desc}
                    </p>
                    <p className="mt-6 flex items-baseline gap-1.5">
                      <span className="text-[52px] font-extrabold tabular-nums leading-none tracking-[-0.05em]">
                        {cycle === "annual" ? t.annual : t.monthly}
                      </span>
                      <span className={t.featured ? "text-white/75" : "text-[#5b6678]"}>
                        / month
                      </span>
                    </p>
                    <Link
                      href={t.href}
                      className={`mt-8 inline-flex items-center justify-center gap-2 rounded-full py-3 text-[15px] font-bold transition ${
                        t.featured
                          ? "bg-white text-[#2457ff] hover:bg-[#eef2ff]"
                          : "bg-[#0a1033] text-white hover:bg-[#1a2152]"
                      }`}
                    >
                      {t.cta}
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                    <ul className={`mt-8 space-y-3.5 border-t pt-8 ${t.featured ? "border-white/20" : "border-black/[0.07]"}`}>
                      {t.features.map((f) => (
                        <li key={f} className="flex items-start gap-3 text-[15px]">
                          <span
                            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                              t.featured ? "bg-white/20" : "bg-[#2457ff]/10"
                            }`}
                          >
                            <Check
                              className="h-3 w-3"
                              strokeWidth={3.5}
                              style={{ color: t.featured ? "#fff" : C.blue }}
                            />
                          </span>
                          {f}
                        </li>
                      ))}
                    </ul>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* ---------------- FAQ ---------------- */}
        <section id="faq" className="scroll-mt-20 bg-[#f6f7fb] py-24 sm:py-32">
          <div className="mx-auto grid max-w-7xl gap-12 px-6 lg:grid-cols-[1fr_1.6fr]">
            <Reveal>
              <Eyebrow color={C.blue}>FAQ</Eyebrow>
              <h2 className="mt-5 text-[36px] font-extrabold leading-[1.08] tracking-[-0.035em] text-[#0a1033] sm:text-[48px]">
                Questions, answered
              </h2>
            </Reveal>
            <div className="space-y-3">
              {FAQ.map((f, i) => {
                const open = openFaq === i;
                return (
                  <div key={f.q} className="rounded-2xl bg-white ring-1 ring-black/5">
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => setOpenFaq(open ? null : i)}
                      className="flex w-full items-center justify-between gap-6 px-6 py-5 text-left text-[17px] font-bold text-[#0a1033]"
                    >
                      {f.q}
                      <ChevronDown
                        className={`h-5 w-5 shrink-0 text-[#2457ff] transition-transform duration-300 ${open ? "rotate-180" : ""}`}
                      />
                    </button>
                    <AnimatePresence initial={false}>
                      {open && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.3, ease: EASE }}
                          className="overflow-hidden"
                        >
                          <p className="px-6 pb-6 text-[16px] leading-relaxed text-[#3b4556]">
                            {f.a}
                          </p>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* ---------------- CTA ---------------- */}
        <section className="px-4 py-24 sm:px-6">
          <div
            className="relative mx-auto max-w-7xl overflow-hidden rounded-[32px] px-8 py-20 text-center text-white"
            style={{ background: `linear-gradient(120deg, ${C.blue}, #4a3cff 50%, ${C.pink})` }}
          >
            <div aria-hidden="true" className="absolute left-1/2 top-0 h-72 w-[640px] -translate-x-1/2 rounded-full bg-white/20 blur-3xl" />
            <h2 className="relative mx-auto max-w-3xl text-[38px] font-extrabold leading-[1.05] tracking-[-0.04em] sm:text-[56px]">
              Find out what is actually exploitable
            </h2>
            <p className="relative mx-auto mt-5 max-w-xl text-[18px] text-white/85">
              Verify a domain and run your first proof-verified scan today.
            </p>
            <div className="relative mt-10 flex flex-wrap justify-center gap-3">
              <Link
                href="/register"
                className="inline-flex items-center gap-2 rounded-full bg-white px-8 py-4 text-[16px] font-bold text-[#2457ff] shadow-xl transition hover:bg-[#eef2ff]"
              >
                Start scanning free
                <ArrowRight className="h-[18px] w-[18px]" />
              </Link>
              <Link
                href="/login"
                className="inline-flex items-center rounded-full px-8 py-4 text-[16px] font-bold text-white ring-2 ring-white/40 transition hover:bg-white/10"
              >
                Log in
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* ---------------- Footer ---------------- */}
      <footer className="border-t border-black/[0.06]">
        <div className="mx-auto grid max-w-7xl gap-10 px-6 py-14 md:grid-cols-[1.5fr_1fr_1fr_1fr]">
          <div>
            <SentinelBrand />
            <p className="mt-4 max-w-xs text-[14.5px] leading-relaxed text-[#5b6678]">
              Deterministic, proof-verified security scanning for web apps and
              APIs.
            </p>
          </div>
          {[
            { h: "Product", l: [["Platform", "#platform"], ["How it works", "#how"], ["Pricing", "#pricing"], ["FAQ", "#faq"]] },
            { h: "Workspace", l: [["Dashboard", "/dashboard"], ["Targets", "/targets"], ["Scans", "/scans"], ["Team", "/team"]] },
            { h: "Account", l: [["Log in", "/login"], ["Create account", "/register"], ["Billing", "/billing"], ["Platform admin", "/admin"]] },
          ].map((col) => (
            <div key={col.h}>
              <h4 className="text-[13px] font-bold uppercase tracking-[0.1em] text-[#0a1033]">
                {col.h}
              </h4>
              <ul className="mt-4 space-y-2.5">
                {col.l.map(([label, href]) => (
                  <li key={label}>
                    <Link href={href} className="text-[14.5px] text-[#5b6678] hover:text-[#2457ff]">
                      {label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="border-t border-black/[0.06]">
          <p className="mx-auto max-w-7xl px-6 py-6 text-[13px] text-[#8792a5]">
            &copy; {new Date().getFullYear()} SentinelScan. Scan only what you own.
          </p>
        </div>
      </footer>
    </div>
  );
}
