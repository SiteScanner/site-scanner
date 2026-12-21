export type Severity = "critical" | "high" | "medium" | "low" | "info";
export type Confidence = "confirmed" | "likely";
export type FindingStatus =
  | "open"
  | "in_progress"
  | "fixed"
  | "accepted_risk"
  | "false_positive";

export type ScanProfile = "safe" | "standard" | "deep" | "ai_full";
export type ScanStatus = "queued" | "running" | "completed" | "failed" | "cancelled";
export type RiskGrade = "A" | "B" | "C" | "D" | "F";

export type PipelineStageId =
  | "scope"
  | "recon"
  | "router"
  | "checks"
  | "corroborate"
  | "report";

export type AssetType = "subdomain" | "endpoint" | "js_file" | "form";

export interface IntegrationConfig {
  authHeader?: string;
  databaseUrl?: string;
  stagingMode?: boolean;
  openapiSpec?: Record<string, unknown>;
}

export interface ScopeRules {
  includeWildcard: boolean;
  inScopePatterns: string[];
  outOfScopePatterns: string[];
  maxRatePerSec: number;
  integrationConfig?: IntegrationConfig;
}

export interface Target {
  id: string;
  rootUrl: string;
  domain: string;
  label?: string;
  scopeRules: ScopeRules;
  verificationToken: string;
  verificationMethod: "dns_txt" | "well_known" | "dev_bypass" | null;
  isVerified: boolean;
  verifiedAt: string | null;
  createdAt: string;
  lastScanId?: string | null;
  lastRiskGrade?: RiskGrade | null;
  lastRiskScore?: number | null;
  openFindingsCount: number;
}

export interface SeverityCounts {
  critical: number;
  high: number;
  medium: number;
  low: number;
  info: number;
}

export interface AiAttackChain {
  title: string;
  severity: "critical" | "high" | "medium" | "low";
  likelihood: "high" | "medium" | "low";
  steps: string[];
  businessImpact: string;
  relatedFindingIds: string[];
}

export interface AiComplianceItem {
  framework: string;
  control: string;
  status: "pass" | "at_risk" | "fail";
  summary: string;
}

export interface AiLogicInsight {
  area: string;
  severity: Severity;
  observation: string;
  recommendation: string;
}

export interface AiFindingPatch {
  findingId: string;
  triageConfidence: "confirmed" | "needs_manual_check" | "informational";
  rootCause: string;
  stack: string;
  codePatch: string;
  verificationStep: string;
}

export interface AiRoadmapItem {
  horizon: "24h" | "7d" | "30d";
  priority: "P0" | "P1" | "P2";
  title: string;
  owner: "Backend" | "Frontend" | "DevOps" | "Security";
  effort: string;
  impact: string;
}

export interface EvidenceScreenshot {
  filename: string;
  label: string;
  category: "desktop" | "full_page" | "mobile" | "route" | "issue_proof" | string;
  url: string;
  viewport: string;
  capturedAt: string;
}

export interface AiAuditReport {
  status: "completed" | "failed";
  provider: string;
  model: string;
  visionAnalyzed?: boolean;
  generatedAt: string;
  durationMs: number;
  error?: string | null;
  executiveSummary: string;
  releaseVerdict: "ship" | "fix_before_ship" | "block_release";
  businessRiskNarrative: string;
  topRisks: string[];
  attackChains: AiAttackChain[];
  complianceMapping: AiComplianceItem[];
  deepInsights: AiLogicInsight[];
  visualAuditNotes?: string[];
  findingPatches: AiFindingPatch[];
  remediationRoadmap: AiRoadmapItem[];
}

export interface ScanSummaryStats {
  subdomains: number;
  liveHosts: number;
  endpoints: number;
  jsFiles: number;
  secretsFound: number;
  modulesExecuted: number;
  severityCounts: SeverityCounts;
  techStack: string[];
  evidenceGallery?: EvidenceScreenshot[];
  hasVideo?: boolean;
  aiAudit?: AiAuditReport | null;
}

export interface ModuleRun {
  moduleId: string;
  name: string;
  category: "recon" | "misconfig" | "injection" | "auth" | "framework" | "cve";
  triggerReason: string;
  status: "completed" | "skipped" | "running";
  durationMs: number;
  findingsCount: number;
}

export interface Scan {
  id: string;
  targetId: string;
  targetDomain: string;
  targetUrl: string;
  profile: ScanProfile;
  status: ScanStatus;
  currentStage: PipelineStageId;
  completedStages: PipelineStageId[];
  progressPct: number;
  summaryStats: ScanSummaryStats;
  aiAudit?: AiAuditReport | null;
  moduleRuns: ModuleRun[];
  riskScore: number;
  riskGrade: RiskGrade;
  startedAt: string;
  completedAt: string | null;
  durationSec: number;
}

export interface ScanEvent {
  id: string;
  scanId: string;
  timestamp: string;
  stage: PipelineStageId;
  level: "INFO" | "SURFACE" | "ROUTER" | "MODULE" | "FINDING" | "WARN";
  message: string;
}

export interface DiscoveredAsset {
  id: string;
  scanId: string;
  assetType: AssetType;
  url: string;
  method?: string;
  statusCode?: number;
  params: string[];
  techTags: string[];
  source: string;
}

export interface FindingEvidence {
  rawRequest: string;
  rawResponse: string;
  curlPoc: string;
  redactedFields: string[];
  oobCallback?: string;
}

export interface Finding {
  id: string;
  scanId: string;
  targetDomain: string;
  moduleId: string;
  category: string;
  title: string;
  severity: Severity;
  confidence: Confidence;
  cvssScore: number;
  cvssVector: string;
  cweId: string;
  owaspCategory: string;
  affectedUrl: string;
  affectedParam: string | null;
  proofSignal: string;
  description: string;
  impact: string;
  evidence: FindingEvidence;
  remediationMd: string;
  status: FindingStatus;
  assigneeId?: string | null;
  notes: string;
  detectedAt: string;
  classification?: string;
  expectedResult?: string;
  actualResult?: string;
  stepsToReproduce?: string[];
  rootCause?: string;
  confidenceScore?: number;
  reproducibility?: string;
  regressionTestCode?: string;
}

export type OrgRole =
  | "admin"
  | "member"
  | "owner"
  | "manager"
  | "qa"
  | "developer"
  | "viewer";

export interface Organization {
  id: string;
  name: string;
  slug: string;
  planTier: "Starter" | "Pro" | "Enterprise";
  status?: "active" | "suspended";
  createdAt: string;
}

export interface TeamMember {
  id: string;
  orgId: string;
  name: string;
  email: string;
  role: OrgRole;
  status: "active" | "invited";
  department?: string;
  inviteToken?: string;
  invitedBy?: string;
  joinedAt: string;
  lastActiveAt: string | null;
}

export type PlanTier = "Starter" | "Pro" | "Enterprise";

export interface BillingInvoice {
  id: string;
  orgId: string;
  number: string;
  period: string;
  issuedAt: string;
  planTier: PlanTier;
  amountUsd: number;
  status: "paid" | "open" | "void";
}

export interface BillingProfile {
  orgId: string;
  planTier: PlanTier;
  billingCycle: "monthly" | "annual";
  status: "active" | "trialing" | "past_due";
  nextBillingDate: string;
  cardBrand: string;
  cardLast4: string;
  cardExpiry: string;
  billingEmail: string;
  companyLegalName: string;
  taxId: string;
  monthlyScansUsed: number;
}

export interface ReportShare {
  id: string;
  scanId: string;
  shareToken: string;
  hideRawEvidence: boolean;
  isActive: boolean;
  expiresAt: string | null;
  createdAt: string;
}

export interface WorkspaceSettings {
  workspaceName: string;
  defaultRateLimit: number;
  customUserAgent: string;
  oobServerDomain: string;
  autoRedactPii: boolean;
  emailAlerts: boolean;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  planTier: "Starter" | "Pro" | "Enterprise";
  activeOrgId?: string;
  role?: OrgRole;
  isSuperAdmin?: boolean;
}

export interface BlockedPattern {
  id: string;
  pattern: string;
  type: "domain" | "cidr" | "tld";
  reason: string;
  addedBy: string;
  createdAt: string;
}

export interface GlobalModuleConfig {
  moduleId: string;
  name: string;
  category:
    | "discovery"
    | "functional"
    | "database"
    | "business_logic"
    | "workflow"
    | "performance"
    | "api"
    | "security"
    | "ai"
    | "recon"
    | "misconfig"
    | "injection"
    | "auth"
    | "framework"
    | "cve";
  enabled: boolean;
  version: string;
  avgDurationMs: number;
  falsePositiveRate: string;
}

export interface RbacPolicyRow {
  id: string;
  capability: string;
  description: string;
  roles: Partial<Record<OrgRole, boolean>>;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorEmail: string;
  actorRole: string;
  orgName: string;
  action: string;
  target: string;
  ipAddress: string;
  severity: "info" | "warning" | "critical";
}

export interface AdminOverview {
  totalUsers: number;
  activeUsers: number;
  suspendedUsers: number;
  totalMembers: number;
  totalTargets: number;
  totalFindings: number;
  totalScans: number;
  runningScans: number;
  completedScans: number;
  failedScans: number;
  enabledModules: number;
  totalModules: number;
  blockedPatternsCount: number;
  totalAuditLogs: number;
  criticalAuditLogs: number;
  realMrrUsd: number;
  planMix: Record<PlanTier, number>;
  activitySeries: { label: string; scans: number; findings: number }[];
  runtime: {
    host: string;
    os: string;
    pythonVersion: string;
    pid: number;
    uptimeSec: number;
    activeScanJobs: number;
    dbEngine: string;
    status: string;
  };
}

export interface AdminUserAccount {
  id: string;
  name: string;
  email: string;
  accountId: string;
  planTier: PlanTier;
  status: "active" | "suspended";
  isSuperAdmin: boolean;
  membersCount: number;
  members: TeamMember[];
  targetsCount: number;
  scansCount: number;
  createdAt: string | null;
}

export interface StripeConnectionStatus {
  configured: boolean;
  connected: boolean;
  mode: "test" | "live" | "unconfigured";
  accountId: string | null;
  businessName: string | null;
  currency: string;
  publicKeyPresent: boolean;
  error: string | null;
}

export interface BillingPlan {
  id: string;
  name: string;
  slug: string;
  description: string;
  monthlyPriceUsd: number;
  annualPriceUsd: number;
  maxDomains: number;
  maxMembers: number;
  maxScansPerMonth: number;
  aiAuditEnabled: boolean;
  features: string[];
  stripeProductId: string | null;
  stripeMonthlyPriceId: string | null;
  stripeAnnualPriceId: string | null;
  isActive: boolean;
  isPopular: boolean;
  sortOrder: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface BillingCoupon {
  id: string;
  code: string;
  name: string;
  discountType: "percent" | "amount";
  percentOff: number | null;
  amountOffUsd: number | null;
  duration: "once" | "repeating" | "forever";
  durationInMonths: number | null;
  maxRedemptions: number | null;
  timesRedeemed: number;
  expiresAt: string | null;
  stripeCouponId: string | null;
  stripePromoCodeId: string | null;
  isActive: boolean;
  createdAt: string | null;
}

export interface AdminBillingOverview {
  stripe: StripeConnectionStatus;
  realMrrUsd: number;
  activePlansCount: number;
  totalPlansCount: number;
  activeCouponsCount: number;
  totalCouponsCount: number;
  totalRedemptions: number;
  plans: BillingPlan[];
  coupons: BillingCoupon[];
  subscriptions: BillingProfile[];
  invoices: BillingInvoice[];
}

export interface AiProviderConfig {
  provider: "gemini" | "openai" | "claude";
  displayName: string;
  isConfigured: boolean;
  keySource: "admin_db" | "env" | "none";
  maskedApiKey: string | null;
  defaultModel: string;
  availableModels: string[];
  isActive: boolean;
  isEnabled: boolean;
  lastTestedAt: string | null;
  lastTestStatus: "ok" | "error" | null;
  lastTestMessage: string;
  updatedAt: string | null;
}

export interface CoverageEntry {
  id: string;
  scanId: string;
  engineId: string;
  category: string;
  targetRef: string;
  status: "tested" | "passed" | "failed" | "not_accessible" | "not_discovered" | "requires_access";
  reason: string;
  createdAt?: string | null;
}

export interface TestCaseResult {
  id: string;
  scanId: string;
  engineId: string;
  category: string;
  name: string;
  endpoint: string;
  httpMethod: string;
  status: "passed" | "failed" | "skipped" | "flaky";
  expected: string;
  actual: string;
  durationMs: number;
  assertions: string[];
  createdAt?: string | null;
}

export interface PerformanceMetric {
  id: string;
  scanId: string;
  endpoint: string;
  httpMethod: string;
  requestsCount: number;
  failedCount: number;
  errorRatePct: number;
  avgMs: number;
  p50Ms: number;
  p90Ms: number;
  p95Ms: number;
  p99Ms: number;
  throughputRps: number;
  isBottleneck: boolean;
  recommendation: string;
}
