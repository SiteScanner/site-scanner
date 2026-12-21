"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Plug,
  Power,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Unplug,
  XCircle,
  Zap,
} from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import {
  AdminDrawer,
  AdminHeroBanner,
  AdminKpiCard,
} from "@/components/admin/admin-ui";
import { apiClient } from "@/lib/api-client";
import type { AiProviderConfig } from "@/lib/types";
import { cn, formatRelativeTime } from "@/lib/utils";

const PROVIDER_META: Record<
  "gemini" | "openai" | "claude",
  {
    tagline: string;
    badgeBg: string;
    shortCode: string;
    keyPlaceholder: string;
    docsUrl: string;
    docsLabel: string;
    capabilities: string[];
  }
> = {
  gemini: {
    tagline:
      "Google Multimodal AI with native screenshot vision, strict JSON schema, and ultra-fast audit synthesis.",
    badgeBg: "#15191e",
    shortCode: "G",
    keyPlaceholder: "AIzaSy...",
    docsUrl: "https://aistudio.google.com/apikey",
    docsLabel: "Get Google AI Studio key",
    capabilities: [
      "Multimodal Vision",
      "Strict JSON Schema",
      "Attack Chains",
      "Fast Triage",
    ],
  },
  openai: {
    tagline:
      "OpenAI GPT-4o & o3-mini reasoning models with high-precision code patch generation and vision analysis.",
    badgeBg: "#0e6b45",
    shortCode: "OA",
    keyPlaceholder: "sk-proj-...",
    docsUrl: "https://platform.openai.com/api-keys",
    docsLabel: "Get OpenAI API key",
    capabilities: [
      "GPT-4o Vision",
      "JSON Object Mode",
      "Code Patches",
      "Compliance Mapping",
    ],
  },
  claude: {
    tagline:
      "Anthropic Claude Sonnet & Haiku models built for deep security reasoning, executive CISO reports, and zero-fluff remediation.",
    badgeBg: "#d95d39",
    shortCode: "CL",
    keyPlaceholder: "sk-ant-api03-...",
    docsUrl: "https://console.anthropic.com/settings/keys",
    docsLabel: "Get Anthropic API key",
    capabilities: [
      "Deep AppSec Reasoning",
      "Vision Audit",
      "CISO Narratives",
      "Stack Patches",
    ],
  },
};

export default function AdminAiIntegrationsPage() {
  const [providers, setProviders] = useState<AiProviderConfig[]>([]);
  const [error, setError] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [activatingId, setActivatingId] = useState<string | null>(null);

  // Connect / Configure Drawer
  const [editing, setEditing] = useState<AiProviderConfig | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [selectedModel, setSelectedModel] = useState("");
  const [setActiveOnSave, setSetActiveOnSave] = useState(true);
  const [saving, setSaving] = useState(false);
  const [drawerTestResult, setDrawerTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const flashToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((c) => (c === msg ? null : c));
    }, 3200);
  };

  const load = async () => {
    try {
      setProviders(await apiClient.listAiProviders());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not load AI providers"
      );
    }
  };

  useEffect(() => {
    load();
  }, []);

  const activeProvider = providers.find((p) => p.isActive) ?? null;
  const connectedCount = providers.filter((p) => p.isConfigured).length;
  const verifiedCount = providers.filter(
    (p) => p.lastTestStatus === "ok"
  ).length;

  const openConnectDrawer = (p: AiProviderConfig) => {
    setError("");
    setDrawerTestResult(null);
    setApiKeyInput("");
    setShowKey(false);
    setSelectedModel(p.defaultModel);
    setSetActiveOnSave(!activeProvider || p.isActive || !p.isConfigured);
    setEditing(p);
  };

  const handleSaveProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setError("");
    setSaving(true);
    try {
      const updated = await apiClient.updateAiProvider(editing.provider, {
        apiKey: apiKeyInput.trim() || undefined,
        defaultModel: selectedModel,
        isEnabled: true,
        setActive: setActiveOnSave,
      });
      flashToast(
        `${updated.displayName} saved${updated.isActive ? " and set as active engine" : ""}`
      );
      setEditing(null);
      await load();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not save AI provider"
      );
    } finally {
      setSaving(false);
    }
  };

  const handleTestInDrawer = async () => {
    if (!editing) return;
    setDrawerTestResult(null);
    setTestingId(editing.provider);
    try {
      const res = await apiClient.testAiProvider(editing.provider, {
        apiKey: apiKeyInput.trim() || undefined,
        defaultModel: selectedModel,
      });
      setDrawerTestResult({ ok: res.ok, message: res.message });
      await load();
    } catch (err) {
      setDrawerTestResult({
        ok: false,
        message: err instanceof Error ? err.message : "Connection test failed",
      });
    } finally {
      setTestingId(null);
    }
  };

  const handleQuickTest = async (p: AiProviderConfig) => {
    setError("");
    setTestingId(p.provider);
    try {
      const res = await apiClient.testAiProvider(p.provider);
      if (res.ok) {
        flashToast(res.message);
      } else {
        setError(`${p.displayName}: ${res.message}`);
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Test failed");
    } finally {
      setTestingId(null);
    }
  };

  const handleActivate = async (p: AiProviderConfig) => {
    setError("");
    setActivatingId(p.provider);
    try {
      await apiClient.activateAiProvider(p.provider);
      flashToast(
        `${p.displayName} (${p.defaultModel}) is now the active AI Audit engine`
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not activate");
    } finally {
      setActivatingId(null);
    }
  };

  const handleDisconnect = async (p: AiProviderConfig) => {
    setError("");
    try {
      await apiClient.disconnectAiProvider(p.provider);
      flashToast(`Disconnected stored API key for ${p.displayName}`);
      setEditing(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not disconnect");
    }
  };

  return (
    <AdminShell
      title="AI Provider Integrations"
      subtitle="Connect, authorize, and hot-swap between Google Gemini, OpenAI, and Anthropic Claude with automatic failover — zero code changes required."
      breadcrumb="AI Integrations"
      actions={
        <span className="inline-flex items-center gap-2 rounded-full border border-[#e4e6ec] bg-white px-3.5 py-1.5 font-mono text-xs font-semibold text-[#15191e]">
          <span className="h-2 w-2 rounded-full bg-[#0e6b45]" />
          Active: {activeProvider?.displayName ?? "None"}
        </span>
      }
    >
      {/* 1. Obsidian Active AI Engine Hero */}
      <AdminHeroBanner
        badge={
          <>
            <span className="h-2 w-2 rounded-full bg-[#10b981]" />
            Multi-Provider AI Router · Automatic Failover Ready
          </>
        }
        title={
          activeProvider && activeProvider.isConfigured
            ? `${activeProvider.displayName} (${activeProvider.defaultModel}) is powering AI Audits`
            : "Connect an AI Provider to power Full AI Audits"
        }
        description="Authorize Google Gemini, OpenAI, or Anthropic Claude in seconds. Switch the active engine with one click — if the primary provider hits rate limits or downtime, SentinelScan automatically fails over to any other connected provider."
        metrics={[
          {
            label: "Connected",
            value: `${connectedCount}/${providers.length}`,
            tone: "emerald",
          },
          {
            label: "Active engine",
            value: activeProvider?.displayName ?? "Unset",
            tone: "vermilion",
          },
          {
            label: "Capabilities",
            value: "Vision + JSON",
            tone: "default",
          },
        ]}
      />

      {/* 2. KPI Strip */}
      <section className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <AdminKpiCard
          icon={Sparkles}
          iconBg="#d95d39"
          label="Active AI provider"
          value={activeProvider?.displayName ?? "None"}
          hint={
            activeProvider
              ? `Model: ${activeProvider.defaultModel}`
              : "Authorize a provider below"
          }
        />
        <AdminKpiCard
          icon={Plug}
          iconBg="#15191e"
          label="Connected platforms"
          value={connectedCount}
          suffix={`/ ${providers.length}`}
          hint="Available for primary & automatic fallback"
        />
        <AdminKpiCard
          icon={ShieldCheck}
          iconBg="#0e6b45"
          label="Live-verified keys"
          value={verifiedCount}
          hint="Validated via live API handshake"
        />
      </section>

      {error && (
        <div
          role="alert"
          className="xz-notice-danger mb-4 flex items-center gap-2 px-4 py-3 text-xs font-medium"
        >
          <XCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {toast && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-[#bbf7d0] bg-[#ebf9f2] px-4 py-2.5 text-xs font-medium text-[#0e6b45]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* 3. 3-Column AI Provider Cards (Gemini, OpenAI, Claude) */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {providers.map((p) => {
          const meta = PROVIDER_META[p.provider];
          const isTesting = testingId === p.provider;
          const isActivating = activatingId === p.provider;

          return (
            <div
              key={p.provider}
              className={cn(
                "xz-panel flex flex-col justify-between p-6 transition-all hover:border-[#d1d5df] hover:shadow-[var(--shadow-md)]",
                p.isActive && "ring-2 ring-[#d95d39]/40"
              )}
            >
              <div>
                {/* Header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl font-mono text-sm font-extrabold text-white shadow-xs"
                      style={{ backgroundColor: meta.badgeBg }}
                    >
                      {meta.shortCode}
                    </span>
                    <div>
                      <h2 className="text-[17px] font-extrabold tracking-[-0.02em] text-[#15191e]">
                        {p.displayName}
                      </h2>
                      <div className="mt-0.5 font-mono text-[11px] text-[#60646c]">
                        {p.defaultModel}
                      </div>
                    </div>
                  </div>

                  {p.isActive && p.isConfigured ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#fcf4f1] px-2.5 py-1 font-mono text-[10.5px] font-bold uppercase text-[#d95d39] ring-1 ring-[#f2d6cc]">
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#d95d39]" />
                      Active
                    </span>
                  ) : p.isConfigured ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#bbf7d0] bg-[#ebf9f2] px-2.5 py-1 text-[10.5px] font-semibold text-[#0e6b45]">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#0e6b45]" />
                      Connected
                    </span>
                  ) : (
                    <span className="rounded-full border border-[#e4e6ec] bg-[#f3f3f7] px-2.5 py-1 text-[10.5px] font-semibold text-[#60646c]">
                      Not connected
                    </span>
                  )}
                </div>

                <p className="mt-4 text-xs leading-relaxed text-[#60646c]">
                  {meta.tagline}
                </p>

                {/* Capabilities */}
                <div className="mt-4 flex flex-wrap gap-1.5">
                  {meta.capabilities.map((cap) => (
                    <span
                      key={cap}
                      className="rounded-md border border-[#e4e6ec] bg-[#f9f9fb] px-2 py-0.5 text-[10.5px] font-medium text-[#475569]"
                    >
                      {cap}
                    </span>
                  ))}
                </div>

                {/* Credential & Test Status Box */}
                <div className="mt-5 space-y-2 rounded-xl border border-[#e4e6ec] bg-[#f9f9fb] p-3.5 text-[11.5px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[#60646c]">
                      <KeyRound className="h-3.5 w-3.5" />
                      API Key
                    </span>
                    {p.isConfigured ? (
                      <span className="font-mono font-semibold text-[#15191e]">
                        {p.maskedApiKey}
                        <span className="ml-1.5 rounded bg-white px-1.5 py-0.5 text-[9.5px] font-medium uppercase text-[#60646c] ring-1 ring-[#e4e6ec]">
                          {p.keySource === "env" ? ".env" : "Vault"}
                        </span>
                      </span>
                    ) : (
                      <span className="font-mono text-[#8b8d98]">Not set</span>
                    )}
                  </div>

                  {p.lastTestedAt && (
                    <div className="flex items-center justify-between gap-2 border-t border-[var(--divider)] pt-2">
                      <span className="text-[#60646c]">Last handshake</span>
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 font-mono text-[10.5px] font-semibold",
                          p.lastTestStatus === "ok"
                            ? "text-[#0e6b45]"
                            : "text-[#b91c1c]"
                        )}
                      >
                        {p.lastTestStatus === "ok" ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : (
                          <XCircle className="h-3 w-3" />
                        )}
                        {p.lastTestStatus === "ok" ? "Verified" : "Failed"} ·{" "}
                        {formatRelativeTime(p.lastTestedAt)}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Card Action Footer */}
              <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-[var(--divider)] pt-4">
                <button
                  type="button"
                  onClick={() => openConnectDrawer(p)}
                  className={cn(
                    "inline-flex flex-1 items-center justify-center gap-1.5 py-2 text-xs",
                    p.isConfigured ? "xz-btn-secondary" : "xz-btn"
                  )}
                >
                  <Plug className="h-3.5 w-3.5" />
                  {p.isConfigured ? "Configure" : `Authorize ${p.displayName}`}
                </button>

                {p.isConfigured && (
                  <button
                    type="button"
                    disabled={isTesting}
                    onClick={() => handleQuickTest(p)}
                    title="Live ping API"
                    className="xz-btn-secondary inline-flex items-center gap-1 px-3 py-2 text-xs"
                  >
                    <RefreshCw
                      className={cn("h-3.5 w-3.5", isTesting && "animate-spin")}
                    />
                    Test
                  </button>
                )}

                {p.isConfigured && !p.isActive && (
                  <button
                    type="button"
                    disabled={isActivating}
                    onClick={() => handleActivate(p)}
                    className="xz-btn inline-flex items-center gap-1 px-3.5 py-2 text-xs"
                  >
                    <Power className="h-3.5 w-3.5" />
                    {isActivating ? "..." : "Set active"}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </section>

      {/* CONNECT / AUTHORIZE DRAWER */}
      <AdminDrawer
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={
          editing
            ? `${editing.isConfigured ? "Configure" : "Authorize"} ${editing.displayName}`
            : "Configure AI Provider"
        }
        subtitle="API keys are stored server-side and masked in all UI responses"
        footer={
          editing && (
            <div className="flex w-full items-center justify-between gap-2">
              {editing.keySource === "admin_db" ? (
                <button
                  type="button"
                  onClick={() => handleDisconnect(editing)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#fecaca] bg-[#fef2f2] px-3.5 py-2 text-xs font-semibold text-[#b91c1c] transition hover:bg-[#fee2e2]"
                >
                  <Unplug className="h-3.5 w-3.5" />
                  Disconnect
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={testingId === editing.provider}
                  onClick={handleTestInDrawer}
                  className="xz-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
                >
                  <Zap className="h-3.5 w-3.5" />
                  {testingId === editing.provider
                    ? "Testing..."
                    : "Test connection"}
                </button>
                <button
                  type="submit"
                  form="ai-provider-form"
                  disabled={saving}
                  className="xz-btn px-5 py-2 text-xs"
                >
                  {saving ? "Saving..." : "Save & Authorize"}
                </button>
              </div>
            </div>
          )
        }
      >
        {editing && (
          <form
            id="ai-provider-form"
            onSubmit={handleSaveProvider}
            className="space-y-5 text-xs"
          >
            <div className="flex items-center justify-between rounded-xl border border-[#e4e6ec] bg-[#f9f9fb] p-3.5">
              <div>
                <div className="font-semibold text-[#15191e]">
                  Need a {editing.displayName} API key?
                </div>
                <div className="mt-0.5 text-[11px] text-[#60646c]">
                  Generate a secret key from your provider dashboard and paste it
                  below.
                </div>
              </div>
              <a
                href={PROVIDER_META[editing.provider].docsUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#d95d39] hover:underline"
              >
                {PROVIDER_META[editing.provider].docsLabel}
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>

            <div>
              <label className="mb-1.5 block font-semibold text-[#15191e]">
                API Key{" "}
                {editing.isConfigured && (
                  <span className="font-normal text-[#60646c]">
                    (leave blank to keep existing {editing.maskedApiKey})
                  </span>
                )}
              </label>
              <div className="relative">
                <input
                  type={showKey ? "text" : "password"}
                  placeholder={PROVIDER_META[editing.provider].keyPlaceholder}
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  required={!editing.isConfigured}
                  className="xz-input w-full py-2.5 pl-3 pr-10 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  aria-label="Toggle API key visibility"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#8b8d98] hover:text-[#15191e]"
                >
                  {showKey ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block font-semibold text-[#15191e]">
                Default Model
              </label>
              <select
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                className="xz-input w-full px-3 py-2.5 font-mono text-xs"
              >
                {editing.availableModels.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex items-center justify-between rounded-xl border border-[#f2d6cc] bg-[#fcf4f1] p-3.5">
              <div>
                <div className="font-semibold text-[#15191e]">
                  Set as Active Platform AI Engine
                </div>
                <div className="mt-0.5 text-[11px] text-[#60646c]">
                  All Full AI Audits will immediately route through{" "}
                  {editing.displayName}.
                </div>
              </div>
              <input
                type="checkbox"
                checked={setActiveOnSave}
                onChange={(e) => setSetActiveOnSave(e.target.checked)}
              />
            </label>

            {drawerTestResult && (
              <div
                className={cn(
                  "flex items-start gap-2 rounded-xl border p-3.5 text-xs",
                  drawerTestResult.ok
                    ? "border-[#bbf7d0] bg-[#ebf9f2] text-[#0e6b45]"
                    : "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]"
                )}
              >
                {drawerTestResult.ok ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <span className="break-words">{drawerTestResult.message}</span>
              </div>
            )}
          </form>
        )}
      </AdminDrawer>
    </AdminShell>
  );
}
