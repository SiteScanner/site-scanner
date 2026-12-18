import { APP_CONFIG } from "./config";
import { mockStore } from "./mock-store";
import type {
  AuditLogEntry,
  AuthUser,
  BillingInvoice,
  BillingProfile,
  BlockedPattern,
  CoverageEntry,
  DiscoveredAsset,
  Finding,
  FindingStatus,
  GlobalModuleConfig,
  Organization,
  OrgRole,
  PerformanceMetric,
  PlanTier,
  RbacPolicyRow,
  ReportShare,
  Scan,
  ScanEvent,
  ScanProfile,
  ScopeRules,
  Target,
  TeamMember,
  TestCaseResult,
  WorkspaceSettings,
} from "./types";

const AUTH_TOKEN_KEY = "sentinelscan_access_token";

function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null) {
  if (typeof window === "undefined") return;
  try {
    if (token) window.localStorage.setItem(AUTH_TOKEN_KEY, token);
    else window.localStorage.removeItem(AUTH_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

async function httpJson<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getStoredToken();
  const res = await fetch(`${APP_CONFIG.apiBaseUrl}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {}),
    },
  });
  if (res.status === 401 && !path.startsWith("/auth/login") && !path.startsWith("/auth/register")) {
    // Session missing or expired: reset it and send the user to sign in.
    setStoredToken(null);
    if (typeof window !== "undefined") {
      const publicPrefixes = ["/login", "/register", "/share"];
      const here = window.location.pathname;
      if (here !== "/" && !publicPrefixes.some((p) => here.startsWith(p))) {
        window.location.replace("/login");
      }
    }
    // Stay pending so callers don't render error states during the redirect.
    return new Promise<T>(() => {});
  }
  if (!res.ok) {
    const text = await res.text();
    let message = text || `API error ${res.status}`;
    try {
      const parsed = JSON.parse(text);
      if (typeof parsed?.detail === "string") {
        message = parsed.detail;
      } else if (Array.isArray(parsed?.detail) && parsed.detail[0]?.msg) {
        message = parsed.detail[0].msg;
      }
    } catch {
      // keep raw text fallback
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export const apiClient = {
  isMockMode: APP_CONFIG.useMock,

  async login(input: { email: string; password: string }): Promise<AuthUser> {
    if (APP_CONFIG.useMock) return mockStore.getUser();
    const res = await httpJson<{ access_token: string; user: AuthUser }>(
      "/auth/login",
      { method: "POST", body: JSON.stringify(input) }
    );
    setStoredToken(res.access_token);
    return res.user;
  },

  async logout(): Promise<void> {
    setStoredToken(null);
  },

  subscribeScanStream(
    scanId: string,
    onEvent: (event: ScanEvent) => void
  ): () => void {
    if (APP_CONFIG.useMock || typeof window === "undefined") {
      return () => {};
    }
    const token = getStoredToken();
    const qs = token ? `?token=${encodeURIComponent(token)}` : "";
    const es = new EventSource(
      `${APP_CONFIG.apiBaseUrl}/scans/${scanId}/stream${qs}`
    );
    es.onmessage = (msg) => {
      try {
        onEvent(JSON.parse(msg.data) as ScanEvent);
      } catch {
        // ignore heartbeat frames
      }
    };
    return () => es.close();
  },

  async getCurrentUser(): Promise<AuthUser> {
    if (APP_CONFIG.useMock) return mockStore.getUser();
    return httpJson<AuthUser>("/auth/me");
  },

  async listOrganizations(): Promise<Organization[]> {
    if (APP_CONFIG.useMock) return mockStore.listOrganizations();
    return httpJson<Organization[]>("/orgs");
  },

  async getActiveOrganization(): Promise<Organization> {
    if (APP_CONFIG.useMock) return mockStore.getActiveOrganization();
    return httpJson<Organization>("/orgs/active");
  },

  async switchOrganization(orgId: string): Promise<Organization> {
    if (APP_CONFIG.useMock) return mockStore.switchOrganization(orgId);
    return httpJson<Organization>(`/orgs/${orgId}/switch`, { method: "POST" });
  },

  async createOrganization(input: {
    name: string;
    adminName?: string;
    adminEmail?: string;
  }): Promise<Organization> {
    if (APP_CONFIG.useMock) return mockStore.createOrganization(input);
    return httpJson<Organization>("/orgs", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  async listTeamMembers(orgId?: string): Promise<TeamMember[]> {
    if (APP_CONFIG.useMock) return mockStore.listTeamMembers(orgId);
    const qs = orgId ? `?org_id=${encodeURIComponent(orgId)}` : "";
    return httpJson<TeamMember[]>(`/team/members${qs}`);
  },

  async inviteMember(input: {
    email: string;
    name?: string;
    role: OrgRole;
    department?: string;
  }): Promise<TeamMember> {
    if (APP_CONFIG.useMock) return mockStore.inviteMember(input);
    return httpJson<TeamMember>("/team/invitations", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  async updateMemberRole(memberId: string, role: OrgRole): Promise<TeamMember> {
    if (APP_CONFIG.useMock) return mockStore.updateMemberRole(memberId, role);
    return httpJson<TeamMember>(`/team/members/${memberId}/role`, {
      method: "PATCH",
      body: JSON.stringify({ role }),
    });
  },

  async acceptInvite(memberId: string): Promise<TeamMember> {
    if (APP_CONFIG.useMock) return mockStore.acceptInvite(memberId);
    return httpJson<TeamMember>(`/team/invitations/${memberId}/accept`, {
      method: "POST",
    });
  },

  async removeMember(memberId: string): Promise<void> {
    if (APP_CONFIG.useMock) {
      mockStore.removeMember(memberId);
      return;
    }
    await httpJson(`/team/members/${memberId}`, { method: "DELETE" });
  },

  async getBillingProfile(orgId?: string): Promise<BillingProfile> {
    if (APP_CONFIG.useMock) return mockStore.getBillingProfile(orgId);
    return httpJson<BillingProfile>("/billing/subscription");
  },

  async updateBillingPlan(input: {
    planTier: PlanTier;
    billingCycle: "monthly" | "annual";
  }): Promise<BillingProfile> {
    if (APP_CONFIG.useMock) return mockStore.updateBillingPlan(input);
    return httpJson<BillingProfile>("/billing/subscription", {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  },

  async updateBillingDetails(
    patch: Partial<
      Pick<
        BillingProfile,
        | "cardBrand"
        | "cardLast4"
        | "cardExpiry"
        | "billingEmail"
        | "companyLegalName"
        | "taxId"
      >
    >
  ): Promise<BillingProfile> {
    if (APP_CONFIG.useMock) return mockStore.updateBillingDetails(patch);
    return httpJson<BillingProfile>("/billing/details", {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  },

  async listInvoices(orgId?: string): Promise<BillingInvoice[]> {
    if (APP_CONFIG.useMock) return mockStore.listInvoices(orgId);
    return httpJson<BillingInvoice[]>("/billing/invoices");
  },

  // --- Super Admin APIs ---

  async listAllMembers(): Promise<TeamMember[]> {
    if (APP_CONFIG.useMock) return mockStore.listAllMembers();
    return httpJson<TeamMember[]>("/admin/members");
  },

  async listAllBillingProfiles(): Promise<BillingProfile[]> {
    if (APP_CONFIG.useMock) return mockStore.listAllBillingProfiles();
    return httpJson<BillingProfile[]>("/admin/billing");
  },

  async setOrganizationStatus(
    orgId: string,
    status: "active" | "suspended"
  ): Promise<Organization> {
    if (APP_CONFIG.useMock) return mockStore.setOrganizationStatus(orgId, status);
    return httpJson<Organization>(`/admin/orgs/${orgId}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    });
  },

  async overrideOrgPlan(orgId: string, planTier: PlanTier): Promise<Organization> {
    if (APP_CONFIG.useMock) return mockStore.overrideOrgPlan(orgId, planTier);
    return httpJson<Organization>(`/admin/orgs/${orgId}/plan`, {
      method: "PATCH",
      body: JSON.stringify({ planTier }),
    });
  },

  async listBlockedPatterns(): Promise<BlockedPattern[]> {
    if (APP_CONFIG.useMock) return mockStore.listBlockedPatterns();
    return httpJson<BlockedPattern[]>("/admin/blocklist");
  },

  async addBlockedPattern(input: {
    pattern: string;
    type: "domain" | "cidr" | "tld";
    reason: string;
  }): Promise<BlockedPattern> {
    if (APP_CONFIG.useMock) return mockStore.addBlockedPattern(input);
    return httpJson<BlockedPattern>("/admin/blocklist", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  async removeBlockedPattern(id: string): Promise<void> {
    if (APP_CONFIG.useMock) {
      mockStore.removeBlockedPattern(id);
      return;
    }
    await httpJson(`/admin/blocklist/${id}`, { method: "DELETE" });
  },

  async listGlobalModules(): Promise<GlobalModuleConfig[]> {
    if (APP_CONFIG.useMock) return mockStore.listGlobalModules();
    return httpJson<GlobalModuleConfig[]>("/admin/modules");
  },

  async toggleGlobalModule(
    moduleId: string,
    enabled: boolean
  ): Promise<GlobalModuleConfig> {
    if (APP_CONFIG.useMock) return mockStore.toggleGlobalModule(moduleId, enabled);
    return httpJson<GlobalModuleConfig>(`/admin/modules/${moduleId}`, {
      method: "PATCH",
      body: JSON.stringify({ enabled }),
    });
  },

  async listRbacPolicies(): Promise<RbacPolicyRow[]> {
    if (APP_CONFIG.useMock) return mockStore.listRbacPolicies();
    return httpJson<RbacPolicyRow[]>("/admin/rbac");
  },

  async updateRbacPolicy(
    policyId: string,
    role: OrgRole,
    allowed: boolean
  ): Promise<RbacPolicyRow[]> {
    if (APP_CONFIG.useMock)
      return mockStore.updateRbacPolicy(policyId, role, allowed);
    return httpJson<RbacPolicyRow[]>(`/admin/rbac/${policyId}`, {
      method: "PATCH",
      body: JSON.stringify({ role, allowed }),
    });
  },

  async resetRbacPolicies(): Promise<RbacPolicyRow[]> {
    if (APP_CONFIG.useMock) return mockStore.resetRbacPolicies();
    return httpJson<RbacPolicyRow[]>("/admin/rbac/reset", { method: "POST" });
  },

  async listAuditLogs(): Promise<AuditLogEntry[]> {
    if (APP_CONFIG.useMock) return mockStore.listAuditLogs();
    return httpJson<AuditLogEntry[]>("/admin/audit-logs");
  },

  async getSettings(): Promise<WorkspaceSettings> {
    if (APP_CONFIG.useMock) return mockStore.getSettings();
    return httpJson<WorkspaceSettings>("/settings");
  },

  async updateSettings(patch: Partial<WorkspaceSettings>): Promise<WorkspaceSettings> {
    if (APP_CONFIG.useMock) return mockStore.updateSettings(patch);
    return httpJson<WorkspaceSettings>("/settings", {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  },

  async listTargets(): Promise<Target[]> {
    if (APP_CONFIG.useMock) return mockStore.listTargets();
    return httpJson<Target[]>("/targets");
  },

  async createTarget(input: {
    rootUrl: string;
    label?: string;
    scopeRules: ScopeRules;
  }): Promise<Target> {
    if (APP_CONFIG.useMock) return mockStore.createTarget(input);
    return httpJson<Target>("/targets", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  async verifyTarget(
    id: string,
    method: "dns_txt" | "well_known" | "dev_bypass"
  ): Promise<Target> {
    if (APP_CONFIG.useMock) return mockStore.verifyTarget(id, method);
    return httpJson<Target>(`/targets/${id}/verify`, {
      method: "POST",
      body: JSON.stringify({ method }),
    });
  },

  async deleteTarget(id: string): Promise<void> {
    if (APP_CONFIG.useMock) {
      mockStore.deleteTarget(id);
      return;
    }
    await httpJson(`/targets/${id}`, { method: "DELETE" });
  },

  async listScans(): Promise<Scan[]> {
    if (APP_CONFIG.useMock) return mockStore.listScans();
    return httpJson<Scan[]>("/scans");
  },

  async getScan(id: string): Promise<Scan | undefined> {
    if (APP_CONFIG.useMock) return mockStore.getScan(id);
    if (!id || id === "latest") return undefined;
    try {
      return await httpJson<Scan>(`/scans/${id}`);
    } catch {
      return undefined;
    }
  },

  async listAvailableModules(): Promise<GlobalModuleConfig[]> {
    if (APP_CONFIG.useMock) return mockStore.listGlobalModules();
    return httpJson<GlobalModuleConfig[]>("/modules");
  },

  async startScan(
    targetId: string,
    profile: ScanProfile,
    selectedModules?: string[]
  ): Promise<Scan> {
    if (APP_CONFIG.useMock) return mockStore.startScan(targetId, profile);
    return httpJson<Scan>("/scans", {
      method: "POST",
      body: JSON.stringify({
        targetId,
        profile,
        ...(selectedModules ? { selectedModules } : {}),
      }),
    });
  },

  async cancelScan(id: string): Promise<void> {
    if (APP_CONFIG.useMock) {
      mockStore.cancelScan(id);
      return;
    }
    await httpJson(`/scans/${id}/cancel`, { method: "POST" });
  },

  async triggerAiAudit(scanId: string): Promise<Scan> {
    if (APP_CONFIG.useMock) {
      const sc = mockStore.getScan(scanId);
      if (!sc) throw new Error("Scan not found");
      return sc;
    }
    return httpJson<Scan>(`/scans/${scanId}/ai-audit`, { method: "POST" });
  },

  async getScanEvents(scanId: string): Promise<ScanEvent[]> {
    if (APP_CONFIG.useMock) return mockStore.getScanEvents(scanId);
    return httpJson<ScanEvent[]>(`/scans/${scanId}/events`);
  },

  async getScanAssets(scanId: string): Promise<DiscoveredAsset[]> {
    if (APP_CONFIG.useMock) return mockStore.getScanAssets(scanId);
    return httpJson<DiscoveredAsset[]>(`/scans/${scanId}/assets`);
  },

  async getScanFindings(scanId: string): Promise<Finding[]> {
    if (APP_CONFIG.useMock) return mockStore.getScanFindings(scanId);
    return httpJson<Finding[]>(`/scans/${scanId}/findings`);
  },

  async getScanCoverage(scanId: string): Promise<CoverageEntry[]> {
    if (APP_CONFIG.useMock) return [];
    return httpJson<CoverageEntry[]>(`/scans/${scanId}/coverage`);
  },

  async getScanTestCases(scanId: string): Promise<TestCaseResult[]> {
    if (APP_CONFIG.useMock) return [];
    return httpJson<TestCaseResult[]>(`/scans/${scanId}/test-cases`);
  },

  async getScanPerformance(scanId: string): Promise<PerformanceMetric[]> {
    if (APP_CONFIG.useMock) return [];
    return httpJson<PerformanceMetric[]>(`/scans/${scanId}/performance`);
  },

  getScanExportUrl(scanId: string, format: "json" | "csv" | "html"): string {
    const token = getStoredToken();
    const qs = token ? `&token=${encodeURIComponent(token)}` : "";
    return `${APP_CONFIG.apiBaseUrl}/scans/${scanId}/export?format=${format}${qs}`;
  },

  getScanScreenshotUrl(scanId: string, viewport: "desktop" | "mobile"): string {
    const token = getStoredToken();
    const qs = token ? `&token=${encodeURIComponent(token)}` : "";
    return `${APP_CONFIG.apiBaseUrl}/scans/${scanId}/screenshot?viewport=${viewport}${qs}`;
  },

  getScanVideoUrl(scanId: string): string {
    const token = getStoredToken();
    const qs = token ? `?token=${encodeURIComponent(token)}` : "";
    return `${APP_CONFIG.apiBaseUrl}/scans/${scanId}/video${qs}`;
  },

  getScanEvidenceUrl(scanId: string, filename: string): string {
    const token = getStoredToken();
    const qs = token ? `?token=${encodeURIComponent(token)}` : "";
    return `${APP_CONFIG.apiBaseUrl}/scans/${scanId}/evidence/${encodeURIComponent(filename)}${qs}`;
  },

  async listAllFindings(): Promise<Finding[]> {
    if (APP_CONFIG.useMock) return mockStore.listAllFindings();
    return httpJson<Finding[]>("/findings");
  },

  async updateFinding(
    id: string,
    patch: { status?: FindingStatus; notes?: string; assigneeId?: string | null }
  ): Promise<Finding> {
    if (APP_CONFIG.useMock) return mockStore.updateFinding(id, patch);
    return httpJson<Finding>(`/findings/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  },

  async listShares(scanId: string): Promise<ReportShare[]> {
    if (APP_CONFIG.useMock) return mockStore.listShares(scanId);
    return httpJson<ReportShare[]>(`/scans/${scanId}/shares`);
  },

  async createShare(input: {
    scanId: string;
    hideRawEvidence: boolean;
    expiryDays: number | null;
  }): Promise<ReportShare> {
    if (APP_CONFIG.useMock) return mockStore.createShare(input);
    return httpJson<ReportShare>(`/scans/${input.scanId}/shares`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  async revokeShare(shareId: string): Promise<void> {
    if (APP_CONFIG.useMock) {
      mockStore.revokeShare(shareId);
      return;
    }
    await httpJson(`/shares/${shareId}`, { method: "DELETE" });
  },

  async getPublicShare(token: string) {
    if (APP_CONFIG.useMock) return mockStore.getShareByToken(token);
    return httpJson<{
      share: ReportShare;
      scan: Scan;
      findings: Finding[];
      assets: DiscoveredAsset[];
    }>(`/share/${token}`);
  },
};
