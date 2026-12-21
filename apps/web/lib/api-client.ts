import { APP_CONFIG } from "./config";
import { mockStore } from "./mock-store";
import type {
  AdminBillingOverview,
  AdminOverview,
  AdminUserAccount,
  AiProviderConfig,
  AuditLogEntry,
  AuthUser,
  BillingCoupon,
  BillingInvoice,
  BillingPlan,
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
const ADMIN_TOKEN_KEY = "sentinelscan_admin_token";

function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

function getStoredAdminToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(ADMIN_TOKEN_KEY);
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

export function setStoredAdminToken(token: string | null) {
  if (typeof window === "undefined") return;
  try {
    if (token) window.localStorage.setItem(ADMIN_TOKEN_KEY, token);
    else window.localStorage.removeItem(ADMIN_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

async function httpJson<T>(path: string, init?: RequestInit): Promise<T> {
  const isOnAdminPage =
    typeof window !== "undefined" &&
    window.location.pathname.startsWith("/admin");
  const isAdminRequest = path.startsWith("/admin") || isOnAdminPage;
  const token = isAdminRequest ? getStoredAdminToken() : getStoredToken();
  const res = await fetch(`${APP_CONFIG.apiBaseUrl}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {}),
    },
  });
  if (
    res.status === 401 &&
    !path.startsWith("/auth/login") &&
    !path.startsWith("/auth/register") &&
    !path.startsWith("/admin/auth/login")
  ) {
    if (isAdminRequest) {
      setStoredAdminToken(null);
      if (typeof window !== "undefined" && window.location.pathname !== "/admin/login") {
        window.location.replace("/admin/login");
      }
      return new Promise<T>(() => {});
    }
    setStoredToken(null);
    if (typeof window !== "undefined") {
      const publicPrefixes = ["/login", "/register", "/share"];
      const here = window.location.pathname;
      if (here !== "/" && !publicPrefixes.some((p) => here.startsWith(p))) {
        window.location.replace("/login");
      }
    }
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

  async register(input: {
    name: string;
    email: string;
    password: string;
  }): Promise<AuthUser> {
    if (APP_CONFIG.useMock) return mockStore.getUser();
    const res = await httpJson<{ access_token: string; user: AuthUser }>(
      "/auth/register",
      { method: "POST", body: JSON.stringify(input) }
    );
    setStoredToken(res.access_token);
    return res.user;
  },

  async registerWithPlanCheckout(input: {
    name: string;
    email: string;
    password: string;
    planId: string;
    billingCycle: "monthly" | "annual";
    couponCode?: string;
    originUrl?: string;
  }): Promise<
    | { requiresCheckout: false; user: AuthUser }
    | { requiresCheckout: true; sessionId: string; checkoutUrl: string }
  > {
    const res = await httpJson<{
      requiresCheckout: boolean;
      access_token?: string;
      user?: AuthUser;
      sessionId?: string;
      checkoutUrl?: string;
    }>("/auth/register-checkout", {
      method: "POST",
      body: JSON.stringify(input),
    });
    if (!res.requiresCheckout && res.access_token && res.user) {
      setStoredToken(res.access_token);
      return { requiresCheckout: false, user: res.user };
    }
    return {
      requiresCheckout: true,
      sessionId: res.sessionId || "",
      checkoutUrl: res.checkoutUrl || "",
    };
  },

  async completePaidRegistration(sessionId: string): Promise<{
    user: AuthUser;
    planName: string;
  }> {
    const res = await httpJson<{
      access_token: string;
      user: AuthUser;
      planName: string;
    }>("/auth/register-complete", {
      method: "POST",
      body: JSON.stringify({ sessionId }),
    });
    setStoredToken(res.access_token);
    return { user: res.user, planName: res.planName };
  },

  async confirmStripeCheckoutUpgrade(sessionId: string): Promise<{
    confirmed: boolean;
    planTier: string;
    billingCycle: string;
    amountUsd: number;
  }> {
    return httpJson("/billing/checkout/confirm", {
      method: "POST",
      body: JSON.stringify({ sessionId }),
    });
  },

  async logout(): Promise<void> {
    setStoredToken(null);
  },

  async adminLogin(input: {
    email: string;
    password: string;
  }): Promise<AuthUser> {
    if (APP_CONFIG.useMock) return mockStore.getUser();
    const res = await httpJson<{ access_token: string; user: AuthUser }>(
      "/admin/auth/login",
      { method: "POST", body: JSON.stringify(input) }
    );
    setStoredAdminToken(res.access_token);
    return res.user;
  },

  async adminLogout(): Promise<void> {
    setStoredAdminToken(null);
  },

  async getAdminMe(): Promise<AuthUser> {
    if (APP_CONFIG.useMock) return mockStore.getUser();
    return httpJson<AuthUser>("/admin/auth/me");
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

  async getAdminOverview(): Promise<AdminOverview> {
    if (APP_CONFIG.useMock) {
      const orgs = mockStore.listOrganizations();
      const scans = mockStore.listScans();
      const mods = mockStore.listGlobalModules();
      const blocks = mockStore.listBlockedPatterns();
      const logs = mockStore.listAuditLogs();
      const members = mockStore.listAllMembers();
      return {
        totalUsers: orgs.length,
        activeUsers: orgs.filter((o) => o.status !== "suspended").length,
        suspendedUsers: orgs.filter((o) => o.status === "suspended").length,
        totalMembers: members.length,
        totalTargets: mockStore.listTargets().length,
        totalFindings: mockStore.listAllFindings().length,
        totalScans: scans.length,
        runningScans: scans.filter((s) => s.status === "running").length,
        completedScans: scans.filter((s) => s.status === "completed").length,
        failedScans: scans.filter((s) => s.status === "failed" || s.status === "cancelled").length,
        enabledModules: mods.filter((m) => m.enabled).length,
        totalModules: mods.length,
        blockedPatternsCount: blocks.length,
        totalAuditLogs: logs.length,
        criticalAuditLogs: logs.filter((l) => l.severity === "critical").length,
        realMrrUsd: orgs.reduce((acc, o) => acc + (o.planTier === "Enterprise" ? 299 : o.planTier === "Pro" ? 49 : 0), 0),
        planMix: {
          Starter: orgs.filter((o) => o.planTier === "Starter").length,
          Pro: orgs.filter((o) => o.planTier === "Pro").length,
          Enterprise: orgs.filter((o) => o.planTier === "Enterprise").length,
        },
        activitySeries: [],
        runtime: {
          host: "mock-sandbox",
          os: "Browser Mock",
          pythonVersion: "3.12",
          pid: 0,
          uptimeSec: 0,
          activeScanJobs: scans.filter((s) => s.status === "running").length,
          dbEngine: "MockStore",
          status: "Online",
        },
      };
    }
    return httpJson<AdminOverview>("/admin/overview");
  },

  async listAdminUsers(): Promise<AdminUserAccount[]> {
    if (APP_CONFIG.useMock) {
      const orgs = mockStore.listOrganizations();
      const members = mockStore.listAllMembers();
      return orgs.map((o) => {
        const m = members.filter((x) => x.orgId === o.id);
        return {
          id: o.id,
          name: o.name,
          email: m[0]?.email ?? `${o.slug}@example.com`,
          accountId: o.id,
          planTier: o.planTier,
          status: o.status === "suspended" ? "suspended" : "active",
          isSuperAdmin: false,
          membersCount: m.length,
          members: m,
          targetsCount: 0,
          scansCount: 0,
          createdAt: o.createdAt,
        };
      });
    }
    return httpJson<AdminUserAccount[]>("/admin/users");
  },

  async setAdminUserStatus(
    userId: string,
    status: "active" | "suspended"
  ): Promise<{ id: string; status: "active" | "suspended" }> {
    if (APP_CONFIG.useMock) {
      await mockStore.setOrganizationStatus(userId, status);
      return { id: userId, status };
    }
    return httpJson<{ id: string; status: "active" | "suspended" }>(
      `/admin/users/${userId}/status`,
      { method: "PATCH", body: JSON.stringify({ status }) }
    );
  },

  async setAdminUserPlan(
    userId: string,
    planTier: PlanTier
  ): Promise<{ id: string; planTier: PlanTier }> {
    if (APP_CONFIG.useMock) {
      await mockStore.overrideOrgPlan(userId, planTier);
      return { id: userId, planTier };
    }
    return httpJson<{ id: string; planTier: PlanTier }>(
      `/admin/users/${userId}/plan`,
      { method: "PATCH", body: JSON.stringify({ planTier }) }
    );
  },

  async toggleAdminUserSuperAdmin(
    userId: string,
    isSuperAdmin: boolean
  ): Promise<{ id: string; isSuperAdmin: boolean }> {
    if (APP_CONFIG.useMock) {
      return { id: userId, isSuperAdmin };
    }
    return httpJson<{ id: string; isSuperAdmin: boolean }>(
      `/admin/users/${userId}/super-admin`,
      { method: "PATCH", body: JSON.stringify({ isSuperAdmin }) }
    );
  },

  // --- Stripe-Backed Admin Billing & Coupons ---

  async getAdminBillingOverview(): Promise<AdminBillingOverview> {
    return httpJson<AdminBillingOverview>("/admin/billing/overview");
  },

  async createAdminBillingPlan(input: {
    name: string;
    description: string;
    monthlyPriceUsd: number;
    annualPriceUsd: number;
    maxDomains: number;
    maxMembers: number;
    maxScansPerMonth: number;
    aiAuditEnabled: boolean;
    features: string[];
    isActive: boolean;
    isPopular: boolean;
    sortOrder?: number;
    syncToStripe?: boolean;
  }): Promise<BillingPlan> {
    return httpJson<BillingPlan>("/admin/billing/plans", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  async updateAdminBillingPlan(
    planId: string,
    input: {
      name: string;
      description: string;
      monthlyPriceUsd: number;
      annualPriceUsd: number;
      maxDomains: number;
      maxMembers: number;
      maxScansPerMonth: number;
      aiAuditEnabled: boolean;
      features: string[];
      isActive: boolean;
      isPopular: boolean;
      sortOrder?: number;
      syncToStripe?: boolean;
    }
  ): Promise<BillingPlan> {
    return httpJson<BillingPlan>(`/admin/billing/plans/${planId}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  },

  async deleteAdminBillingPlan(planId: string): Promise<{ deleted: boolean }> {
    return httpJson<{ deleted: boolean }>(`/admin/billing/plans/${planId}`, {
      method: "DELETE",
    });
  },

  async createAdminBillingCoupon(input: {
    code: string;
    name: string;
    discountType: "percent" | "amount";
    percentOff?: number | null;
    amountOffUsd?: number | null;
    duration: "once" | "repeating" | "forever";
    durationInMonths?: number | null;
    maxRedemptions?: number | null;
    expiresAt?: string | null;
    syncToStripe?: boolean;
  }): Promise<BillingCoupon> {
    return httpJson<BillingCoupon>("/admin/billing/coupons", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  async toggleAdminBillingCoupon(
    couponId: string,
    isActive: boolean
  ): Promise<BillingCoupon> {
    return httpJson<BillingCoupon>(`/admin/billing/coupons/${couponId}`, {
      method: "PATCH",
      body: JSON.stringify({ isActive }),
    });
  },

  async deleteAdminBillingCoupon(
    couponId: string
  ): Promise<{ deleted: boolean }> {
    return httpJson<{ deleted: boolean }>(`/admin/billing/coupons/${couponId}`, {
      method: "DELETE",
    });
  },

  async syncStripeCatalog(): Promise<{
    pushedPlans: number;
    pulledPlans: number;
    pulledCoupons: number;
  }> {
    return httpJson("/admin/billing/sync", { method: "POST" });
  },

  async listPublicBillingPlans(): Promise<BillingPlan[]> {
    return httpJson<BillingPlan[]>("/billing/plans");
  },

  async validateBillingCoupon(
    code: string,
    amountUsd?: number
  ): Promise<{
    valid: boolean;
    coupon: BillingCoupon;
    discountUsd: number;
    finalAmountUsd: number;
  }> {
    return httpJson("/billing/coupons/validate", {
      method: "POST",
      body: JSON.stringify({ code, amountUsd }),
    });
  },

  async createStripeCheckout(input: {
    planId: string;
    billingCycle: "monthly" | "annual";
    couponCode?: string;
    successUrl?: string;
    cancelUrl?: string;
  }): Promise<{ sessionId: string; checkoutUrl: string }> {
    return httpJson("/billing/checkout", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  // --- Super Admin AI Provider Integrations ---

  async listAiProviders(): Promise<AiProviderConfig[]> {
    return httpJson<AiProviderConfig[]>("/admin/ai-providers");
  },

  async updateAiProvider(
    provider: "gemini" | "openai" | "claude",
    input: {
      apiKey?: string;
      defaultModel?: string;
      isEnabled?: boolean;
      setActive?: boolean;
    }
  ): Promise<AiProviderConfig> {
    return httpJson<AiProviderConfig>(`/admin/ai-providers/${provider}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  },

  async testAiProvider(
    provider: "gemini" | "openai" | "claude",
    input?: { apiKey?: string; defaultModel?: string }
  ): Promise<{ ok: boolean; message: string; provider: AiProviderConfig }> {
    return httpJson(`/admin/ai-providers/${provider}/test`, {
      method: "POST",
      body: JSON.stringify(input ?? {}),
    });
  },

  async activateAiProvider(
    provider: "gemini" | "openai" | "claude"
  ): Promise<AiProviderConfig> {
    return httpJson<AiProviderConfig>(
      `/admin/ai-providers/${provider}/activate`,
      { method: "POST" }
    );
  },

  async disconnectAiProvider(
    provider: "gemini" | "openai" | "claude"
  ): Promise<AiProviderConfig> {
    return httpJson<AiProviderConfig>(`/admin/ai-providers/${provider}/key`, {
      method: "DELETE",
    });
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
