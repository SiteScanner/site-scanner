"use client";

import { useState } from "react";
import {
  Camera,
  Download,
  ExternalLink,
  Film,
  Maximize2,
  X,
} from "lucide-react";
import { apiClient } from "@/lib/api-client";
import type { EvidenceScreenshot, Scan } from "@/lib/types";

const CATEGORY_LABEL: Record<string, string> = {
  desktop: "Desktop",
  full_page: "Full Page",
  mobile: "Mobile",
  route: "Route",
  issue_proof: "Issue Proof",
};

export function EvidenceMediaSection({ scan }: { scan: Scan }) {
  const [lightbox, setLightbox] = useState<EvidenceScreenshot | null>(null);
  const [videoErr, setVideoErr] = useState(false);

  const gallery = scan.summaryStats?.evidenceGallery ?? [];
  const hasVideo = Boolean(scan.summaryStats?.hasVideo);

  if (gallery.length === 0 && !hasVideo) {
    return null;
  }

  const videoUrl = apiClient.getScanVideoUrl(scan.id);

  return (
    <section className="space-y-6 pt-2">
      {/* 1. Evidence Screenshots Gallery */}
      {gallery.length > 0 && (
        <div className="xz-panel overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e4e6ec] bg-[#f9f9fb] px-5 py-4">
            <div className="flex items-center gap-2">
              <Camera className="h-4 w-4 text-[#d95d39]" />
              <div>
                <h3 className="text-[16px] font-extrabold tracking-[-0.02em] text-[#15191e]">
                  Visual Evidence Screenshots ({gallery.length})
                </h3>
                <p className="text-[12.5px] text-[#60646c]">
                  Captured live by Playwright Chromium across desktop, mobile, internal routes, and highlighted DOM issues.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
            {gallery.map((item) => {
              const imgUrl = apiClient.getScanEvidenceUrl(scan.id, item.filename);
              const badge = CATEGORY_LABEL[item.category] ?? item.category;
              return (
                <div
                  key={item.filename}
                  className="group overflow-hidden rounded-xl border border-[#e4e6ec] bg-white transition-colors hover:border-[#d1d5df]"
                >
                  <button
                    type="button"
                    onClick={() => setLightbox(item)}
                    className="relative block aspect-[16/10] w-full overflow-hidden bg-[#f3f3f7] text-left"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={imgUrl}
                      alt={item.label}
                      loading="lazy"
                      className="h-full w-full object-cover object-top transition-transform duration-200 group-hover:scale-[1.02]"
                    />
                    <span className="absolute right-2 top-2 inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#e4e6ec] bg-white/95 text-[#15191e] opacity-0 transition-opacity group-hover:opacity-100">
                      <Maximize2 className="h-3.5 w-3.5" />
                    </span>
                  </button>
                  <div className="p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={
                          item.category === "issue_proof"
                            ? "rounded border border-[#f2d6cc] bg-[#fcf4f1] px-2 py-0.5 text-[10.5px] font-bold uppercase text-[#c42300]"
                            : "rounded border border-[#e4e6ec] bg-[#f9f9fb] px-2 py-0.5 text-[10.5px] font-semibold uppercase text-[#60646c]"
                        }
                      >
                        {badge}
                      </span>
                      <span className="font-mono text-[11px] text-[#8b8d98]">
                        {item.viewport}
                      </span>
                    </div>
                    <p className="mt-1.5 truncate text-[13px] font-semibold text-[#15191e]">
                      {item.label}
                    </p>
                    <p className="truncate font-mono text-[11px] text-[#60646c]">
                      {item.url}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 2. Recorded Audit Proof Video (End of Report) */}
      {hasVideo && !videoErr && (
        <div className="xz-panel overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e4e6ec] bg-[#f9f9fb] px-5 py-4">
            <div className="flex items-center gap-2.5">
              <Film className="h-4 w-4 text-[#d95d39]" />
              <div>
                <h3 className="text-[16px] font-extrabold tracking-[-0.02em] text-[#15191e]">
                  Recorded Full Scan Audit Video
                </h3>
                <p className="text-[12.5px] text-[#60646c]">
                  Unedited 720p Playwright Chromium recording of the live browser audit session for proof &amp; compliance verification.
                </p>
              </div>
            </div>
            <a
              href={videoUrl}
              download={`${scan.targetDomain}_audit_recording.webm`}
              className="xz-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-[12.5px]"
            >
              <Download className="h-3.5 w-3.5" />
              Download Video (.webm)
            </a>
          </div>
          <div className="bg-[#15191e] p-4">
            <video
              controls
              playsInline
              preload="metadata"
              onError={() => setVideoErr(true)}
              className="mx-auto max-h-[520px] w-full rounded-xl border border-[#272c33] bg-black"
              src={videoUrl}
            />
          </div>
        </div>
      )}

      {/* Lightbox Modal */}
      {lightbox && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[#272c33] bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[#e4e6ec] px-5 py-3.5">
              <div className="min-w-0">
                <p className="truncate text-[14px] font-bold text-[#15191e]">
                  {lightbox.label}
                </p>
                <p className="truncate font-mono text-[11.5px] text-[#60646c]">
                  {lightbox.url} &middot; {lightbox.viewport}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={apiClient.getScanEvidenceUrl(scan.id, lightbox.filename)}
                  target="_blank"
                  rel="noreferrer"
                  className="xz-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open Original
                </a>
                <button
                  type="button"
                  onClick={() => setLightbox(null)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#e4e6ec] text-[#15191e] hover:bg-[#f3f3f7]"
                  aria-label="Close preview"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="overflow-auto bg-[#f3f3f7] p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={apiClient.getScanEvidenceUrl(scan.id, lightbox.filename)}
                alt={lightbox.label}
                className="mx-auto max-w-full rounded-lg border border-[#e4e6ec] bg-white"
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
