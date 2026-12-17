import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { SentinelBrand } from "@/components/layout/app-shell";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#f6f7fb] px-6 text-center">
      <SentinelBrand />
      <div className="xz-panel mt-8 w-full max-w-md p-8">
        <div className="font-mono text-xs font-semibold uppercase tracking-widest text-[#2457ff]">
          404 · Not Found
        </div>
        <h1 className="mt-2 text-xl font-bold tracking-tight text-[#0a1033]">
          This route does not exist
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-[#64748b]">
          The page, scan report, or shared link you requested could not be
          located in this workspace.
        </p>
        <div className="mt-6 flex items-center justify-center gap-2.5">
          <Link
            href="/dashboard"
            className="xz-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to dashboard
          </Link>
          <Link href="/" className="xz-btn-secondary px-4 py-2 text-xs">
            Home
          </Link>
        </div>
      </div>
    </div>
  );
}
