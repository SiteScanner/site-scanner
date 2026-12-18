"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Lock, Printer } from "lucide-react";
import { SentinelBrand } from "@/components/layout/app-shell";
import { ReportView } from "@/components/report/report-view";
import { apiClient } from "@/lib/api-client";
import type {
  DiscoveredAsset,
  Finding,
  ReportShare,
  Scan,
} from "@/lib/types";

export default function PublicSharePage() {
  const params = useParams<{ token: string }>();
  const token = params?.token ?? "";

  const [data, setData] = useState<
    | {
        share: ReportShare;
        scan: Scan;
        findings: Finding[];
        assets: DiscoveredAsset[];
      }
    | null
    | undefined
  >(undefined);

  useEffect(() => {
    let active = true;
    apiClient
      .getPublicShare(token)
      .then((res) => {
        if (active) setData(res ?? null);
      })
      .catch(() => {
        // Unknown, expired or revoked token: show the "unavailable" state.
        if (active) setData(null);
      });
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <div className="min-h-screen bg-[#f9f9fb] text-[#15191e]">
      <header className="no-print xz-topbar sticky top-0 z-30">
        <div className="mx-auto flex h-[60px] max-w-6xl items-center justify-between px-6">
          <div className="flex items-center gap-3">
            <Link href="/">
              <SentinelBrand />
            </Link>
            <span className="hidden items-center gap-1 rounded-md border border-[#e4e6ec] bg-[#f9f9fb] px-2 py-0.5 text-[11px] font-medium text-[#60646c] sm:inline-flex">
              <Lock className="h-3 w-3" />
              Read-only client snapshot
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="xz-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
            >
              <Printer className="h-3.5 w-3.5" />
              Print / PDF
            </button>
            <Link
              href="/dashboard"
              className="xz-btn px-3.5 py-1.5 text-xs"
            >
              Open workspace
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">
        {data === undefined && (
          <div className="xz-panel p-8 text-xs text-[#60646c]">
            Loading shared security report...
          </div>
        )}

        {data === null && (
          <div className="xz-panel space-y-3 p-8 text-center">
            <h1 className="text-base font-semibold text-[#15191e]">
              Shared report unavailable
            </h1>
            <p className="text-xs text-[#60646c]">
              This share link has expired, been revoked, or does not exist.
            </p>
            <div className="pt-2">
              <Link
                href="/"
                className="xz-btn inline-flex px-4 py-2 text-xs"
              >
                Return to SentinelScan
              </Link>
            </div>
          </div>
        )}

        {data && (
          <ReportView
            scan={data.scan}
            findings={data.findings}
            assets={data.assets}
            readOnly
          />
        )}
      </main>
    </div>
  );
}
