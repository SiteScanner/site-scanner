"use client";

import { useEffect, useState } from "react";
import { Check, Save } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { apiClient } from "@/lib/api-client";
import type { WorkspaceSettings } from "@/lib/types";

export default function SettingsPage() {
  const [settings, setSettings] = useState<WorkspaceSettings | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    apiClient.getSettings().then(setSettings);
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    await apiClient.updateSettings(settings);
    setSaved(true);
    setTimeout(() => setSaved(false), 2400);
  };

  if (!settings) return null;

  return (
    <AppShell
      title="Workspace settings"
      subtitle="Configure scan rate limits, custom scanner headers, OOB callback domain, and evidence redaction."
      breadcrumb="Workspace settings"
    >
      <form onSubmit={handleSave} className="max-w-3xl">
        <div className="xz-panel divide-y divide-[#f3f3f7]">
          <div className="px-6 py-4">
            <h2 className="text-[14px] font-semibold text-[#15191e]">
              Scanner &amp; workspace defaults
            </h2>
            <p className="mt-0.5 text-xs text-[#60646c]">
              Applied automatically to new scan runs unless overridden per
              target.
            </p>
          </div>

          <div className="space-y-4 p-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#334155]">
                  Workspace name
                </label>
                <input
                  value={settings.workspaceName}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      workspaceName: e.target.value,
                    })
                  }
                  className="xz-input w-full px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#334155]">
                  Default rate limit (req / sec)
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={settings.defaultRateLimit}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      defaultRateLimit: Number(e.target.value),
                    })
                  }
                  className="xz-input w-full px-3 py-2 font-mono text-xs"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#334155]">
                Scanner User-Agent header
              </label>
              <input
                value={settings.customUserAgent}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    customUserAgent: e.target.value,
                  })
                }
                className="xz-input w-full px-3 py-2 font-mono text-xs"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#334155]">
                Self-hosted Interactsh OOB domain
              </label>
              <input
                value={settings.oobServerDomain}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    oobServerDomain: e.target.value,
                  })
                }
                className="xz-input w-full px-3 py-2 font-mono text-xs"
              />
            </div>

            <div className="flex items-center justify-between gap-4 rounded-lg border border-[#e4e6ec] bg-[#f9f9fb] p-4">
              <div>
                <div className="text-xs font-semibold text-[#15191e]">
                  Automatic evidence PII &amp; token redaction
                </div>
                <div className="mt-0.5 text-[11.5px] text-[#60646c]">
                  Scrub Cookie, Authorization, JWTs, API keys, and emails before
                  storing reports.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.autoRedactPii}
                onClick={() =>
                  setSettings({
                    ...settings,
                    autoRedactPii: !settings.autoRedactPii,
                  })
                }
                className={`relative flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors ${
                  settings.autoRedactPii ? "bg-[#d95d39]" : "bg-[#d1d5df]"
                }`}
              >
                <span
                  className={`h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                    settings.autoRedactPii ? "translate-x-4" : "translate-x-0"
                  }`}
                />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-3 bg-[#f9f9fb]/60 px-6 py-3.5">
            <button
              type="submit"
              className="xz-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs"
            >
              <Save className="h-3.5 w-3.5" />
              Save changes
            </button>
            {saved && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-[#059669]">
                <Check className="h-3.5 w-3.5" />
                Saved
              </span>
            )}
          </div>
        </div>
      </form>
    </AppShell>
  );
}
