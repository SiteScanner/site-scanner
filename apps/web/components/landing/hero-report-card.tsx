"use client";

import { motion } from "framer-motion";
import { CheckCircle2, ShieldAlert, Terminal } from "lucide-react";

const EASE = [0.22, 1, 0.36, 1] as const;

const PIPELINE = [
  { label: "Recon & subdomain mapping", meta: "42 hosts" },
  { label: "Crawl & JS bundle mining", meta: "318 endpoints" },
  { label: "Exploit verification", meta: "5 confirmed" },
  { label: "Report generated", meta: "cURL included" },
];

/**
 * Product-led hero visual: a verified finding plus the scan timeline that
 * produced it. Static, fast, and shows the real deliverable instead of art.
 */
export function HeroReportCard() {
  return (
    <div className="relative mx-auto w-full max-w-[560px]">
      <div
        aria-hidden="true"
        className="absolute -inset-6 -z-10 rounded-[32px] bg-gradient-to-br from-[#dbe6ff] via-transparent to-[#e8eefc] blur-2xl"
      />

      {/* Finding card */}
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.7, delay: 0.1, ease: EASE }}
        className="overflow-hidden rounded-2xl border border-[var(--border)] bg-white shadow-[var(--shadow-lg)]"
      >
        <div className="flex items-center justify-between border-b border-[var(--divider)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-[var(--critical-soft)] text-[var(--critical)]">
              <ShieldAlert className="h-4 w-4" />
            </span>
            <div>
              <div className="text-[13px] font-semibold text-[var(--text-strong)]">
                SQL injection in /api/orders
              </div>
              <div className="font-mono text-[11px] text-[var(--subtle)]">
                shop.example.com
              </div>
            </div>
          </div>
          <span className="rounded-full bg-[var(--critical-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--critical)] ring-1 ring-inset ring-[#fecdca]">
            Critical &middot; CVSS 9.1
          </span>
        </div>

        <div className="space-y-4 px-5 py-4">
          <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--success)]">
            <CheckCircle2 className="h-4 w-4" />
            Verified by execution. Reproduced 3 of 3 times.
          </div>

          <div className="overflow-hidden rounded-lg bg-[#0b1220]">
            <div className="flex items-center gap-1.5 border-b border-white/10 px-3.5 py-2 text-[11px] text-[#8792a5]">
              <Terminal className="h-3.5 w-3.5" />
              Reproduce with cURL
            </div>
            <pre className="overflow-x-auto px-3.5 py-3 font-mono text-[11.5px] leading-relaxed text-[#d6e0f5]">
{`curl -s 'https://shop.example.com/api/orders' \\
  -G --data-urlencode "id=1' OR '1'='1"
`}
              <span className="text-[#6ee7b7]">&rarr; 200 OK &middot; 1,284 rows returned</span>
            </pre>
          </div>
        </div>
      </motion.div>

      {/* Scan timeline */}
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.7, delay: 0.3, ease: EASE }}
        className="relative z-10 -mt-3 ml-6 mr-[-8px] rounded-xl border border-[var(--border)] bg-white/95 p-4 shadow-[var(--shadow-md)] backdrop-blur sm:ml-14"
      >
        <div className="mb-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--subtle)]">
          Scan pipeline
        </div>
        <ol className="space-y-2.5">
          {PIPELINE.map((step) => (
            <li key={step.label} className="flex items-center gap-2.5 text-[12.5px]">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--success)]" />
              <span className="text-[var(--text)]">{step.label}</span>
              <span className="ml-auto font-mono text-[11px] text-[var(--subtle)]">
                {step.meta}
              </span>
            </li>
          ))}
        </ol>
      </motion.div>
    </div>
  );
}
