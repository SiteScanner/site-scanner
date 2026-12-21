"use client";

import { useRef, useState } from "react";
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useSpring,
  useTransform,
} from "framer-motion";
import { Lock, RotateCw, Wifi } from "lucide-react";
import { cn } from "@/lib/utils";

export function detectCardBrand(input: string, fallback = "Visa"): string {
  const digits = input.replace(/\D/g, "");
  if (digits.startsWith("4")) return "Visa";
  if (/^(5[1-5]|2[2-7])/.test(digits)) return "Mastercard";
  if (/^3[47]/.test(digits)) return "Amex";
  return fallback;
}

function BrandLogo({ brand }: { brand: string }) {
  const normalized = brand.toLowerCase();
  if (normalized.includes("master")) {
    return (
      <svg viewBox="0 0 48 30" className="h-7 w-auto" aria-label="Mastercard">
        <circle cx="18" cy="15" r="11" fill="#EB001B" />
        <circle cx="30" cy="15" r="11" fill="#F79E1B" />
        <path
          d="M24 6.3A10.96 10.96 0 0 0 19.8 15c0 3.5 1.64 6.62 4.2 8.7a10.96 10.96 0 0 0 4.2-8.7c0-3.5-1.64-6.62-4.2-8.7Z"
          fill="#FF5F00"
        />
      </svg>
    );
  }
  if (normalized.includes("amex")) {
    return (
      <span className="rounded border border-white/30 bg-white/10 px-2 py-0.5 font-mono text-[11px] font-bold tracking-[0.18em] text-white">
        AMEX
      </span>
    );
  }
  return (
    <svg viewBox="0 0 64 22" className="h-5 w-auto" aria-label="Visa">
      <text
        x="0"
        y="18"
        fill="#FFFFFF"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="800"
        fontStyle="italic"
        fontSize="21"
        letterSpacing="-0.5"
      >
        VISA
      </text>
    </svg>
  );
}

function EmvChip() {
  return (
    <svg viewBox="0 0 44 32" className="h-7 w-10" aria-hidden="true">
      <rect
        x="1"
        y="1"
        width="42"
        height="30"
        rx="5"
        fill="url(#chipGold)"
        stroke="rgba(255,255,255,0.35)"
        strokeWidth="1"
      />
      <path
        d="M1 11h13m16 0h13M1 21h13m16 0h13M14 1v30M30 1v30"
        stroke="rgba(15,23,42,0.32)"
        strokeWidth="1"
      />
      <defs>
        <linearGradient id="chipGold" x1="0" y1="0" x2="44" y2="32">
          <stop offset="0%" stopColor="#fde68a" />
          <stop offset="50%" stopColor="#d4af37" />
          <stop offset="100%" stopColor="#f5d061" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function CreditCard3D({
  brand,
  last4,
  expiry,
  holderName,
}: {
  brand: string;
  last4: string;
  expiry: string;
  holderName: string;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [flipped, setFlipped] = useState(false);

  const mx = useMotionValue(0.5);
  const my = useMotionValue(0.5);

  const rotateX = useSpring(useTransform(my, [0, 1], [9, -9]), {
    stiffness: 240,
    damping: 22,
  });
  const rotateYMouse = useSpring(useTransform(mx, [0, 1], [-10, 10]), {
    stiffness: 240,
    damping: 22,
  });

  const glareX = useSpring(useTransform(mx, [0, 1], [0, 100]), {
    stiffness: 200,
    damping: 26,
  });
  const glareY = useSpring(useTransform(my, [0, 1], [0, 100]), {
    stiffness: 200,
    damping: 26,
  });

  const glareBg = useMotionTemplate`radial-gradient(280px circle at ${glareX}% ${glareY}%, rgba(255,255,255,0.24), transparent 65%)`;

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    mx.set((e.clientX - rect.left) / rect.width);
    my.set((e.clientY - rect.top) / rect.height);
  };

  const handleMouseLeave = () => {
    mx.set(0.5);
    my.set(0.5);
  };

  const cleanBrand = brand.toLowerCase();
  const surfaceGradient = cleanBrand.includes("master")
    ? "from-[#171923] via-[#1f2433] to-[#0b0d14]"
    : cleanBrand.includes("amex")
      ? "from-[#1e293b] via-[#334155] to-[#15191e]"
      : "from-[#0c1f4d] via-[#1a3c8f] to-[#0a1638]";

  const cleanLast4 = (last4 || "4242").slice(-4).padStart(4, "•");
  const formattedNumber = `••••  ••••  ••••  ${cleanLast4}`;
  const formattedExpiry = expiry.includes("/")
    ? expiry.replace(/\/20(\d{2})$/, "/$1")
    : expiry || "08/28";

  return (
    <div className="space-y-3">
      {/* 3D Interactive Stage */}
      <div
        ref={cardRef}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        style={{ perspective: 1100 }}
        className="mx-auto w-full max-w-[360px]"
      >
        <motion.div
          style={{
            rotateX,
            rotateY: rotateYMouse,
            transformStyle: "preserve-3d",
          }}
          className="relative aspect-[1.586/1] w-full will-change-transform"
        >
          <motion.div
            animate={{ rotateY: flipped ? 180 : 0 }}
            transition={{ type: "spring", stiffness: 220, damping: 24 }}
            style={{ transformStyle: "preserve-3d" }}
            onClick={() => setFlipped((f) => !f)}
            title="Click to flip card"
            className="relative h-full w-full cursor-pointer"
          >
            {/* FRONT FACE */}
            <div
              style={{ backfaceVisibility: "hidden" }}
              className={cn(
                "absolute inset-0 flex flex-col justify-between overflow-hidden rounded-[16px] border border-white/15 bg-gradient-to-br p-5 text-white shadow-[0_18px_38px_-14px_rgba(15,23,42,0.45)]",
                surfaceGradient
              )}
            >
              <div className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full border border-white/[0.08]" />
              <div className="pointer-events-none absolute -bottom-16 -left-10 h-48 w-48 rounded-full border border-white/[0.06]" />
              <motion.div
                style={{ background: glareBg }}
                className="pointer-events-none absolute inset-0"
              />

              {/* Top Row: Chip + Contactless + Brand */}
              <div className="relative z-10 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <EmvChip />
                  <Wifi className="h-4 w-4 rotate-90 text-white/55" />
                </div>
                <BrandLogo brand={brand} />
              </div>

              {/* Middle Row: Strictly Masked PCI-Safe Digits */}
              <div className="relative z-10 pt-2">
                <div className="font-mono text-[16px] font-semibold tracking-[0.14em] text-white/95 sm:text-[17px]">
                  {formattedNumber}
                </div>
              </div>

              {/* Bottom Row: Cardholder + Expiry */}
              <div className="relative z-10 flex items-end justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-[9px] font-medium uppercase tracking-[0.14em] text-white/55">
                    Cardholder
                  </div>
                  <div className="mt-0.5 truncate text-[12px] font-semibold uppercase tracking-[0.06em] text-white/95">
                    {holderName || "ACME SECURITY INC."}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-[9px] font-medium uppercase tracking-[0.14em] text-white/55">
                    Expires
                  </div>
                  <div className="mt-0.5 font-mono text-[12px] font-semibold tracking-wider text-white/95">
                    {formattedExpiry}
                  </div>
                </div>
              </div>
            </div>

            {/* BACK FACE */}
            <div
              style={{
                backfaceVisibility: "hidden",
                transform: "rotateY(180deg)",
              }}
              className={cn(
                "absolute inset-0 flex flex-col justify-between overflow-hidden rounded-[16px] border border-white/15 bg-gradient-to-br py-5 text-white shadow-[0_18px_38px_-14px_rgba(15,23,42,0.45)]",
                surfaceGradient
              )}
            >
              <div className="mt-1 h-9 w-full bg-[#050811]" />

              <div className="px-5">
                <div className="flex items-center justify-between rounded bg-white/90 px-3 py-2 text-[#15191e]">
                  <span className="font-mono text-[10px] italic tracking-wider text-[#60646c]">
                    Tokenized &amp; Encrypted
                  </span>
                  <span className="font-mono text-xs font-bold tracking-widest">
                    •••
                  </span>
                </div>
                <p className="mt-2.5 text-[10px] leading-relaxed text-white/65">
                  PCI-DSS Level 1 compliant. Full card numbers and CVV are
                  encrypted in our payment vault and never stored in SentinelScan
                  databases.
                </p>
              </div>

              <div className="flex items-center justify-between px-5">
                <span className="font-mono text-[10px] uppercase tracking-widest text-white/50">
                  Encrypted Vault
                </span>
                <BrandLogo brand={brand} />
              </div>
            </div>
          </motion.div>
        </motion.div>
      </div>

      {/* PCI-DSS / Stripe Security Reassurance + Flip Control */}
      <div className="mx-auto flex max-w-[360px] items-center justify-between gap-2 rounded-lg border border-[#e4e6ec] bg-[#f9f9fb] px-3 py-2 text-[11px] text-[#475569]">
        <span className="inline-flex items-center gap-1.5">
          <Lock className="h-3.5 w-3.5 shrink-0 text-[#16a34a]" />
          <span>
            Secured by <strong className="text-[#15191e]">PCI-DSS Level 1</strong> ·
            Card &amp; CVV never stored
          </span>
        </span>
        <button
          type="button"
          onClick={() => setFlipped((f) => !f)}
          className="inline-flex shrink-0 items-center gap-1 font-medium text-[#d95d39] hover:underline"
        >
          <RotateCw className="h-3 w-3" />
          Flip
        </button>
      </div>
    </div>
  );
}
