"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";

export function CopyButton({
  text,
  label = "Copy",
  variant = "light",
  className,
}: {
  text: string;
  label?: string;
  variant?: "light" | "dark";
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  if (variant === "dark") {
    return (
      <button
        type="button"
        onClick={handleCopy}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11.5px] font-medium transition",
          copied
            ? "border-[#22c55e]/40 bg-[#14532d]/40 text-[#86efac]"
            : "border-white/15 bg-white/[0.06] text-[#d1d5df] hover:border-white/25 hover:bg-white/10 hover:text-white",
          className
        )}
      >
        {copied ? (
          <>
            <Check className="h-3.5 w-3.5 text-[#4ade80]" />
            Copied
          </>
        ) : (
          <>
            <Copy className="h-3.5 w-3.5 text-[#8b8d98]" />
            {label}
          </>
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={cn(
        "xz-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1 text-[11.5px]",
        copied && "border-[#bbf7d0] bg-[#f0fdf4] text-[#15803d]",
        className
      )}
    >
      {copied ? (
        <>
          <Check className="h-3.5 w-3.5 text-[#16a34a]" />
          Copied
        </>
      ) : (
        <>
          <Copy className="h-3.5 w-3.5 text-[#60646c]" />
          {label}
        </>
      )}
    </button>
  );
}
