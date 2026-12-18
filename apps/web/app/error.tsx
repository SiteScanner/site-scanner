"use client";

import Link from "next/link";
import { RotateCcw } from "lucide-react";
import { SentinelBrand } from "@/components/layout/app-shell";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#f9f9fb] px-6 text-center">
      <SentinelBrand />
      <div className="xz-panel mt-8 w-full max-w-md p-8">
        <div className="font-mono text-xs font-semibold uppercase tracking-widest text-[#dc2626]">
          Application Error
        </div>
        <h1 className="mt-2 text-xl font-bold tracking-tight text-[#15191e]">
          Something went wrong
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-[#60646c]">
          {error.message || "An unexpected client error occurred while rendering this view."}
        </p>
        <div className="mt-6 flex items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => reset()}
            className="xz-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Try again
          </button>
          <Link href="/dashboard" className="xz-btn-secondary px-4 py-2 text-xs">
            Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
