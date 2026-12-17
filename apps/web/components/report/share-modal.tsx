"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ExternalLink, Link2, Shield, Trash2, X } from "lucide-react";
import { CopyButton } from "@/components/ui/copy-button";
import { apiClient } from "@/lib/api-client";
import type { ReportShare } from "@/lib/types";

export function ShareReportModal({
  scanId,
  open,
  onClose,
}: {
  scanId: string;
  open: boolean;
  onClose: () => void;
}) {
  const [shares, setShares] = useState<ReportShare[]>([]);
  const [hideRawEvidence, setHideRawEvidence] = useState(false);
  const [expiryDays, setExpiryDays] = useState<number | null>(14);

  const load = async () => {
    setShares(await apiClient.listShares(scanId));
  };

  useEffect(() => {
    if (open) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, scanId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "http://localhost:3000";

  const handleCreate = async () => {
    await apiClient.createShare({ scanId, hideRawEvidence, expiryDays });
    await load();
  };

  const handleRevoke = async (id: string) => {
    await apiClient.revokeShare(id);
    await load();
  };

  const activeShares = shares.filter((s) => s.isActive);

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#0a1033]/40 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-report-title"
    >
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div className="xz-panel relative z-10 w-full max-w-lg bg-white p-6">
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-[#2457ff]" />
            <h2
              id="share-report-title"
              className="text-sm font-semibold text-[#0a1033]"
            >
              Share security report
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-md p-1 text-[#64748b] transition hover:bg-[#f1f5f9] hover:text-[#0a1033]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mb-4 text-xs text-[#64748b]">
          Generate a read-only link for engineering teams, clients, or auditors.
        </p>

        <div className="space-y-3 rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-4">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[#0a1033]">Link expiry</span>
            <select
              value={expiryDays === null ? "never" : String(expiryDays)}
              onChange={(e) =>
                setExpiryDays(
                  e.target.value === "never" ? null : Number(e.target.value)
                )
              }
              className="xz-input w-36 px-2.5 py-1.5 text-xs"
            >
              <option value="7">7 days</option>
              <option value="14">14 days</option>
              <option value="30">30 days</option>
              <option value="never">Never expires</option>
            </select>
          </div>

          <label className="flex cursor-pointer items-center justify-between gap-3 pt-1 text-xs">
            <div>
              <div className="font-medium text-[#0a1033]">
                Executive view (hide raw HTTP &amp; cURL)
              </div>
              <div className="text-[11px] text-[#64748b]">
                Share summary, severity, and remediation without raw payloads.
              </div>
            </div>
            <input
              type="checkbox"
              checked={hideRawEvidence}
              onChange={(e) => setHideRawEvidence(e.target.checked)}
              className="h-4 w-4 accent-[#2457ff]"
            />
          </label>

          <button
            type="button"
            onClick={handleCreate}
            className="xz-btn mt-1 w-full py-2 text-xs"
          >
            Generate share link
          </button>
        </div>

        <div className="mt-5 space-y-2">
          <div className="text-xs font-semibold text-[#0a1033]">
            Active links ({activeShares.length})
          </div>
          {activeShares.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#cbd5e1] p-4 text-center text-xs text-[#64748b]">
              No active public links yet.
            </div>
          ) : (
            activeShares.map((sh) => {
              const url = `${origin}/share/${sh.shareToken}`;
              return (
                <div
                  key={sh.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e2e8f0] bg-white p-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-mono text-xs font-medium text-[#2457ff]">
                      /share/{sh.shareToken}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[#64748b]">
                      <Shield className="h-3 w-3" />
                      {sh.hideRawEvidence ? "Executive view" : "Full technical"}
                      <span>·</span>
                      {sh.expiresAt
                        ? `Expires ${new Date(sh.expiresAt).toLocaleDateString()}`
                        : "No expiry"}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <CopyButton text={url} label="Copy" />
                    <Link
                      href={`/share/${sh.shareToken}`}
                      target="_blank"
                      className="xz-btn-secondary p-1.5"
                      title="Open link"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => handleRevoke(sh.id)}
                      className="rounded-md p-1.5 text-[#64748b] transition hover:bg-[#fef2f2] hover:text-[#dc2626]"
                      title="Revoke link"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
