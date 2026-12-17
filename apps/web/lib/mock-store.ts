"use client";

import type {
  AuditLogEntry,
  AuthUser,
  BillingInvoice,
  BillingProfile,
  BlockedPattern,
  DiscoveredAsset,
  Finding,
  FindingStatus,
  GlobalModuleConfig,
  ModuleRun,
  Organization,
  OrgRole,
  PipelineStageId,
  PlanTier,
  RbacPolicyRow,
  ReportShare,
  Scan,
  ScanEvent,
  ScanProfile,
  ScopeRules,
  Target,
  TeamMember,
  WorkspaceSettings,
} from "./types";
import { computeRiskGrade, extractDomain, normalizeRootUrl } from "./utils";

const STORAGE_KEY = "sentinelscan_mock_state_v4";

interface MockDbState {
  user: AuthUser;
  activeOrgId: string;
  organizations: Organization[];
  members: TeamMember[];
  billingProfiles: BillingProfile[];
  invoices: BillingInvoice[];
  blockedPatterns: BlockedPattern[];
  globalModules: GlobalModuleConfig[];
  rbacPolicies: RbacPolicyRow[];
  auditLogs: AuditLogEntry[];
  settings: WorkspaceSettings;
  targets: Target[];
  scans: Scan[];
  events: ScanEvent[];
  assets: DiscoveredAsset[];
  findings: Finding[];
  shares: ReportShare[];
}

function nowMinus(mins: number): string {
  return new Date(Date.now() - mins * 60_000).toISOString();
}

function createSeedState(): MockDbState {
  const scan1Id = "scan_acme_001";
  const scan2Id = "scan_finflow_002";

  const targets: Target[] = [
    {
      id: "tgt_acme",
      rootUrl: "https://app.acme-payments.io",
      domain: "acme-payments.io",
      label: "Acme Payments Production",
      scopeRules: {
        includeWildcard: true,
        inScopePatterns: ["*.acme-payments.io", "api.acme-payments.io"],
        outOfScopePatterns: ["blog.acme-payments.io", "/logout"],
        maxRatePerSec: 15,
      },
      verificationToken: "bh_verify_9f42c1a8e70b4d12",
      verificationMethod: "dns_txt",
      isVerified: true,
      verifiedAt: nowMinus(1440),
      createdAt: nowMinus(2880),
      lastScanId: scan1Id,
      lastRiskGrade: "D",
      lastRiskScore: 52,
      openFindingsCount: 9,
    },
    {
      id: "tgt_finflow",
      rootUrl: "https://staging.finflow.app",
      domain: "finflow.app",
      label: "FinFlow Staging API",
      scopeRules: {
        includeWildcard: false,
        inScopePatterns: ["staging.finflow.app"],
        outOfScopePatterns: ["/healthz"],
        maxRatePerSec: 20,
      },
      verificationToken: "bh_verify_3d81ab220c194f01",
      verificationMethod: "well_known",
      isVerified: true,
      verifiedAt: nowMinus(420),
      createdAt: nowMinus(720),
      lastScanId: scan2Id,
      lastRiskGrade: "B",
      lastRiskScore: 84,
      openFindingsCount: 2,
    },
    {
      id: "tgt_nova",
      rootUrl: "https://portal.novahealth.org",
      domain: "novahealth.org",
      label: "NovaHealth Patient Portal",
      scopeRules: {
        includeWildcard: false,
        inScopePatterns: ["portal.novahealth.org"],
        outOfScopePatterns: [],
        maxRatePerSec: 10,
      },
      verificationToken: "bh_verify_7a19ef051b2c8841",
      verificationMethod: null,
      isVerified: false,
      verifiedAt: null,
      createdAt: nowMinus(90),
      lastScanId: null,
      lastRiskGrade: null,
      lastRiskScore: null,
      openFindingsCount: 0,
    },
  ];

  const acmeModules: ModuleRun[] = [
    { moduleId: "recon_subdomains", name: "Subdomain & DNS Discovery", category: "recon", triggerReason: "Wildcard scope enabled (*.acme-payments.io)", status: "completed", durationMs: 4200, findingsCount: 0 },
    { moduleId: "recon_spa_crawler", name: "Katana + Playwright SPA Crawler", category: "recon", triggerReason: "Always-on Stage 2", status: "completed", durationMs: 11800, findingsCount: 0 },
    { moduleId: "js_secrets_scanner", name: "JS Bundle Secret Scanner", category: "recon", triggerReason: "14 JS bundles discovered", status: "completed", durationMs: 1950, findingsCount: 1 },
    { moduleId: "exposed_files_leak", name: "Exposed Files & Source Leak", category: "misconfig", triggerReason: "Always-on live origin check", status: "completed", durationMs: 2400, findingsCount: 1 },
    { moduleId: "cors_misconfig", name: "CORS Policy Analyzer", category: "misconfig", triggerReason: "API routes detected (/api/*)", status: "completed", durationMs: 1300, findingsCount: 1 },
    { moduleId: "open_redirect", name: "Open Redirect Verifier", category: "misconfig", triggerReason: "Params matched: next, redirect_uri", status: "completed", durationMs: 1750, findingsCount: 1 },
    { moduleId: "jwt_analyzer", name: "JWT Crypto & Claims Audit", category: "auth", triggerReason: "Authorization: Bearer eyJ... observed", status: "completed", durationMs: 920, findingsCount: 1 },
    { moduleId: "graphql_suite", name: "GraphQL Security Suite", category: "misconfig", triggerReason: "Endpoint /graphql discovered in JS bundle", status: "completed", durationMs: 1580, findingsCount: 1 },
    { moduleId: "xss_reflected_playwright", name: "Reflected & DOM XSS (Playwright)", category: "injection", triggerReason: "Search/query params matched (q, returnMsg)", status: "completed", durationMs: 6420, findingsCount: 1 },
    { moduleId: "ssrf_oob_interactsh", name: "Blind & Reflected SSRF (OOB)", category: "injection", triggerReason: "URL params matched (webhook_url, avatarUrl)", status: "completed", durationMs: 5300, findingsCount: 1 },
    { moduleId: "framework_nextjs", name: "Next.js Security Suite", category: "framework", triggerReason: "Tech Fingerprint: Next.js 14.x", status: "completed", durationMs: 2100, findingsCount: 1 },
    { moduleId: "tls_security_headers", name: "TLS & Security Headers Audit", category: "misconfig", triggerReason: "Always-on live origin check", status: "completed", durationMs: 880, findingsCount: 1 },
    { moduleId: "cookie_session_flags", name: "Cookie & Session Hygiene", category: "auth", triggerReason: "Set-Cookie headers observed", status: "completed", durationMs: 410, findingsCount: 1 },
    { moduleId: "nuclei_curated_cves", name: "Nuclei Curated CVE Templates", category: "cve", triggerReason: "Tech tags: Next.js, Nginx, GraphQL", status: "completed", durationMs: 8900, findingsCount: 0 },
  ];

  const scans: Scan[] = [
    {
      id: scan1Id,
      targetId: "tgt_acme",
      targetDomain: "acme-payments.io",
      targetUrl: "https://app.acme-payments.io",
      profile: "deep",
      status: "completed",
      currentStage: "report",
      completedStages: ["scope", "recon", "router", "checks", "corroborate", "report"],
      progressPct: 100,
      summaryStats: {
        subdomains: 18,
        liveHosts: 7,
        endpoints: 64,
        jsFiles: 14,
        secretsFound: 1,
        modulesExecuted: 14,
        severityCounts: { critical: 2, high: 3, medium: 3, low: 2, info: 1 },
        techStack: ["Next.js", "Node.js", "GraphQL", "Nginx", "Cloudflare", "PostgreSQL"],
      },
      moduleRuns: acmeModules,
      riskScore: 52,
      riskGrade: "D",
      startedAt: nowMinus(48),
      completedAt: nowMinus(41),
      durationSec: 412,
    },
    {
      id: scan2Id,
      targetId: "tgt_finflow",
      targetDomain: "finflow.app",
      targetUrl: "https://staging.finflow.app",
      profile: "standard",
      status: "completed",
      currentStage: "report",
      completedStages: ["scope", "recon", "router", "checks", "corroborate", "report"],
      progressPct: 100,
      summaryStats: {
        subdomains: 4,
        liveHosts: 3,
        endpoints: 29,
        jsFiles: 8,
        secretsFound: 0,
        modulesExecuted: 10,
        severityCounts: { critical: 0, high: 0, medium: 1, low: 1, info: 0 },
        techStack: ["FastAPI", "React", "Cloudflare", "Redis"],
      },
      moduleRuns: acmeModules.slice(0, 6).map((m) => ({ ...m, findingsCount: 0 })),
      riskScore: 84,
      riskGrade: "B",
      startedAt: nowMinus(260),
      completedAt: nowMinus(256),
      durationSec: 218,
    },
  ];

  const findings: Finding[] = [
    {
      id: "fnd_001",
      scanId: scan1Id,
      targetDomain: "acme-payments.io",
      moduleId: "ssrf_oob_interactsh",
      category: "SSRF",
      title: "Blind Server-Side Request Forgery (SSRF) in Webhook Preview Endpoint",
      severity: "critical",
      confidence: "confirmed",
      cvssScore: 9.1,
      cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:L/A:N",
      cweId: "CWE-918",
      owaspCategory: "A10:2021 Server-Side Request Forgery",
      affectedUrl: "https://api.acme-payments.io/v2/webhooks/test-delivery",
      affectedParam: "webhook_url",
      proofSignal: "Interactsh OOB DNS + HTTP callback received from origin IP 52.14.88.192 within 340ms",
      description:
        "The webhook delivery testing endpoint fetches arbitrary user-supplied URLs from the server without enforcing a domain allowlist or blocking private network address ranges.",
      impact:
        "An unauthenticated attacker can scan internal VPC services, interact with internal admin APIs, or attempt cloud instance metadata access if IMDSv2 is not strictly enforced.",
      evidence: {
        rawRequest: `POST /v2/webhooks/test-delivery HTTP/1.1\nHost: api.acme-payments.io\nContent-Type: application/json\nAuthorization: [REDACTED]\n\n{"webhook_url":"https://c9f8a12b.oob.sentinelscan.net/ssrf-probe"}`,
        rawResponse: `HTTP/1.1 200 OK\nContent-Type: application/json\nX-Request-Id: req_8892ab\n\n{"delivered":true,"upstream_status":200,"latency_ms":312}`,
        curlPoc: `curl -i -X POST 'https://api.acme-payments.io/v2/webhooks/test-delivery' \\\n  -H 'Content-Type: application/json' \\\n  -d '{"webhook_url":"https://<your-oob-host>/ssrf-check"}'`,
        redactedFields: ["Authorization"],
        oobCallback: "HTTP GET /ssrf-probe from 52.14.88.192 (User-Agent: Go-http-client/2.0) @ +340ms",
      },
      remediationMd: `1. **Resolve DNS before connecting** and reject any private/loopback/link-local/metadata IP ranges (\`10.0.0.0/8\`, \`172.16.0.0/12\`, \`192.168.0.0/16\`, \`127.0.0.0/8\`, \`169.254.169.254\`).\n2. **Enforce an explicit outbound allowlist** or route webhook egress through a dedicated isolated proxy with no internal VPC route.\n3. **Disable HTTP redirects** on outbound fetches or re-validate every redirect hop against the IP blocklist.`,
      status: "open",
      notes: "",
      detectedAt: nowMinus(43),
    },
    {
      id: "fnd_002",
      scanId: scan1Id,
      targetDomain: "acme-payments.io",
      moduleId: "exposed_files_leak",
      category: "Sensitive Data Exposure",
      title: "Publicly Accessible .env.backup File Exposing Database & SMTP Configuration",
      severity: "critical",
      confidence: "confirmed",
      cvssScore: 9.8,
      cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H",
      cweId: "CWE-538",
      owaspCategory: "A05:2021 Security Misconfiguration",
      affectedUrl: "https://staging-api.acme-payments.io/.env.backup",
      affectedParam: null,
      proofSignal: "HTTP 200 text/plain matched 4 high-entropy secret keys (DATABASE_URL, STRIPE_SECRET_KEY, JWT_SECRET)",
      description:
        "A backup environment configuration file is served directly by Nginx from the web root on staging-api.acme-payments.io.",
      impact:
        "Direct exposure of production-like database credentials, signing secrets, and third-party API tokens enables immediate infrastructure compromise.",
      evidence: {
        rawRequest: `GET /.env.backup HTTP/1.1\nHost: staging-api.acme-payments.io\nUser-Agent: SentinelScan-Verifier/1.0`,
        rawResponse: `HTTP/1.1 200 OK\nContent-Type: application/octet-stream\nContent-Length: 612\n\nAPP_ENV=staging\nDATABASE_URL=postgres://acme_app:[REDACTED-SECRET]@db-internal:5432/payments\nJWT_SECRET=[REDACTED-SECRET]\nSTRIPE_SECRET_KEY=[REDACTED-SECRET]`,
        curlPoc: `curl -i 'https://staging-api.acme-payments.io/.env.backup'`,
        redactedFields: ["DATABASE_URL password", "JWT_SECRET", "STRIPE_SECRET_KEY"],
      },
      remediationMd: `1. **Immediately delete** \`.env.backup\` from the web root and rotate every credential contained inside.\n2. **Block dotfiles at Nginx/CDN layer:**\n\`\`\`nginx\nlocation ~ /\\. { deny all; return 404; }\n\`\`\``,
      status: "open",
      notes: "",
      detectedAt: nowMinus(45),
    },
    {
      id: "fnd_003",
      scanId: scan1Id,
      targetDomain: "acme-payments.io",
      moduleId: "cors_misconfig",
      category: "CORS Misconfiguration",
      title: "Arbitrary Origin Reflection with Credentials Enabled on Account API",
      severity: "high",
      confidence: "confirmed",
      cvssScore: 8.1,
      cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:H/I:H/A:N",
      cweId: "CWE-942",
      owaspCategory: "A01:2021 Broken Access Control",
      affectedUrl: "https://api.acme-payments.io/v2/account/profile",
      affectedParam: "Origin (Header)",
      proofSignal: "Origin 'https://evil-probe.invalid' echoed in Access-Control-Allow-Origin alongside Access-Control-Allow-Credentials: true",
      description:
        "The API reflects any untrusted Origin header directly into Access-Control-Allow-Origin while setting Access-Control-Allow-Credentials: true.",
      impact:
        "Any malicious website visited by a logged-in Acme Payments user can execute cross-origin authenticated reads of account PII and invoke state-changing endpoints.",
      evidence: {
        rawRequest: `GET /v2/account/profile HTTP/1.1\nHost: api.acme-payments.io\nOrigin: https://evil-probe.invalid\nCookie: [REDACTED]`,
        rawResponse: `HTTP/1.1 200 OK\nAccess-Control-Allow-Origin: https://evil-probe.invalid\nAccess-Control-Allow-Credentials: true\nVary: Origin\nContent-Type: application/json\n\n{"id":"usr_194","email":"[REDACTED-EMAIL]","role":"merchant"}`,
        curlPoc: `curl -i 'https://api.acme-payments.io/v2/account/profile' \\\n  -H 'Origin: https://evil-probe.invalid'`,
        redactedFields: ["Cookie", "email"],
      },
      remediationMd: `1. Replace dynamic Origin reflection with a **strict static allowlist** of trusted origins (\`https://app.acme-payments.io\`).\n2. Never combine \`Access-Control-Allow-Credentials: true\` with wildcard or untrusted reflected origins.`,
      status: "open",
      notes: "",
      detectedAt: nowMinus(44),
    },
    {
      id: "fnd_004",
      scanId: scan1Id,
      targetDomain: "acme-payments.io",
      moduleId: "xss_reflected_playwright",
      category: "Cross-Site Scripting (XSS)",
      title: "Reflected XSS Confirmed via Playwright Execution in Receipt Search",
      severity: "high",
      confidence: "confirmed",
      cvssScore: 7.4,
      cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:H/I:L/A:N",
      cweId: "CWE-79",
      owaspCategory: "A03:2021 Injection",
      affectedUrl: "https://app.acme-payments.io/receipts/lookup",
      affectedParam: "returnMsg",
      proofSignal: "Playwright Chromium verified live DOM canary window.__sentinel_xss_canary === 'bh_8921' executed unescaped",
      description:
        "The query parameter returnMsg is interpolated directly into an HTML banner without contextual output encoding, allowing arbitrary JavaScript execution in the origin of app.acme-payments.io.",
      impact:
        "An attacker crafting a phishing link can execute JavaScript inside a victim's authenticated session, read accessible tokens/DOM data, and initiate unauthorized actions.",
      evidence: {
        rawRequest: `GET /receipts/lookup?returnMsg=%22%3E%3Cimg%20src%3Dx%20onerror%3Dwindow.__sentinel_xss_canary%3D%27bh_8921%27%3E HTTP/1.1\nHost: app.acme-payments.io`,
        rawResponse: `HTTP/1.1 200 OK\nContent-Type: text/html; charset=utf-8\n\n<div class="notice" data-msg=""><img src=x onerror=window.__sentinel_xss_canary='bh_8921'>"></div>`,
        curlPoc: `curl -sG 'https://app.acme-payments.io/receipts/lookup' \\\n  --data-urlencode 'returnMsg="><img src=x onerror=console.log("xss-canary")>'`,
        redactedFields: [],
      },
      remediationMd: `1. Render \`returnMsg\` using React's safe text interpolation instead of \`dangerouslySetInnerHTML\`.\n2. Enforce a strict **Content-Security-Policy** disabling \`unsafe-inline\` scripts.`,
      status: "in_progress",
      notes: "Assigned to Checkout Frontend squad.",
      detectedAt: nowMinus(43),
    },
    {
      id: "fnd_005",
      scanId: scan1Id,
      targetDomain: "acme-payments.io",
      moduleId: "jwt_analyzer",
      category: "Authentication / JWT",
      title: "JWT Signature Verification Bypass via 'alg: none' on Partner Portal",
      severity: "high",
      confidence: "confirmed",
      cvssScore: 8.6,
      cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:N",
      cweId: "CWE-347",
      owaspCategory: "A07:2021 Identification and Authentication Failures",
      affectedUrl: "https://api.acme-payments.io/v1/partner/summary",
      affectedParam: "Authorization (Bearer JWT)",
      proofSignal: "Unsigned token with header {\"alg\":\"none\",\"typ\":\"JWT\"} returned HTTP 200 identical to valid signed session",
      description:
        "The legacy v1 partner endpoint accepts JWT tokens declaring alg: none with an empty signature segment.",
      impact:
        "An attacker can forge arbitrary partner claims (including partner_id and elevated roles) without knowing the signing secret.",
      evidence: {
        rawRequest: `GET /v1/partner/summary HTTP/1.1\nHost: api.acme-payments.io\nAuthorization: Bearer [REDACTED-JWT]`,
        rawResponse: `HTTP/1.1 200 OK\nContent-Type: application/json\n\n{"partner_id":"ptr_001","status":"active","payout_tier":"enterprise"}`,
        curlPoc: `curl -i 'https://api.acme-payments.io/v1/partner/summary' \\\n  -H 'Authorization: Bearer <alg-none-test-token>'`,
        redactedFields: ["Authorization"],
      },
      remediationMd: `1. Explicitly pin the allowed JWT verification algorithm (e.g., \`algorithms=["RS256"]\`) in your JWT library.\n2. Reject any token with \`alg: none\` or an empty signature.`,
      status: "open",
      notes: "",
      detectedAt: nowMinus(44),
    },
    {
      id: "fnd_006",
      scanId: scan1Id,
      targetDomain: "acme-payments.io",
      moduleId: "js_secrets_scanner",
      category: "Hardcoded Secrets",
      title: "Hardcoded AWS Access Key ID & Internal Webhook Token in Frontend JS Bundle",
      severity: "medium",
      confidence: "confirmed",
      cvssScore: 6.5,
      cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:L/A:N",
      cweId: "CWE-798",
      owaspCategory: "A02:2021 Cryptographic Failures",
      affectedUrl: "https://app.acme-payments.io/_next/static/chunks/914-a8f31c.js",
      affectedParam: null,
      proofSignal: "Matched regex AKIA[0-9A-Z]{16} (entropy 4.38) in minified webpack bundle",
      description:
        "A client-side JavaScript bundle contains an embedded AWS Access Key ID and internal analytics bearer token.",
      impact:
        "Anyone inspecting public frontend assets can extract the key and probe associated AWS IAM permissions.",
      evidence: {
        rawRequest: `GET /_next/static/chunks/914-a8f31c.js HTTP/1.1\nHost: app.acme-payments.io`,
        rawResponse: `HTTP/1.1 200 OK\nContent-Type: application/javascript\n\n...const S3_UPLOAD_CFG={accessKeyId:"[REDACTED-SECRET]",region:"us-east-1",bucket:"acme-receipts-uploads"};...`,
        curlPoc: `curl -s 'https://app.acme-payments.io/_next/static/chunks/914-a8f31c.js' | grep -oE 'AKIA[0-9A-Z]{16}'`,
        redactedFields: ["AWS Access Key ID"],
      },
      remediationMd: `1. Revoke and rotate the leaked AWS IAM key immediately.\n2. Replace client-side AWS credentials with **short-lived pre-signed S3 upload URLs** generated by your backend.`,
      status: "open",
      notes: "",
      detectedAt: nowMinus(46),
    },
    {
      id: "fnd_007",
      scanId: scan1Id,
      targetDomain: "acme-payments.io",
      moduleId: "graphql_suite",
      category: "GraphQL Misconfiguration",
      title: "GraphQL Introspection & Unlimited Query Batching Enabled in Production",
      severity: "medium",
      confidence: "confirmed",
      cvssScore: 5.8,
      cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:L",
      cweId: "CWE-200",
      owaspCategory: "A05:2021 Security Misconfiguration",
      affectedUrl: "https://api.acme-payments.io/graphql",
      affectedParam: "query",
      proofSignal: "__schema introspection returned 42 types and 10x batched query array executed with HTTP 200",
      description:
        "The production GraphQL endpoint permits full __schema introspection and accepts unbounded JSON arrays of batched queries.",
      impact:
        "Exposes internal mutation/field names (including admin/internal queries) and allows brute-force or resource exhaustion via query batching.",
      evidence: {
        rawRequest: `POST /graphql HTTP/1.1\nHost: api.acme-payments.io\nContent-Type: application/json\n\n{"query":"{ __schema { types { name } } }"}`,
        rawResponse: `HTTP/1.1 200 OK\nContent-Type: application/json\n\n{"data":{"__schema":{"types":[{"name":"Query"},{"name":"InternalAuditLog"},{"name":"MerchantPayout"}]}}}`,
        curlPoc: `curl -s -X POST 'https://api.acme-payments.io/graphql' \\\n  -H 'Content-Type: application/json' \\\n  -d '{"query":"{ __schema { types { name } } }"}'`,
        redactedFields: [],
      },
      remediationMd: `1. Disable GraphQL introspection in production environments.\n2. Enforce **query depth limits**, **cost/complexity analysis**, and cap array batching to <= 5 operations per request.`,
      status: "open",
      notes: "",
      detectedAt: nowMinus(44),
    },
    {
      id: "fnd_008",
      scanId: scan1Id,
      targetDomain: "acme-payments.io",
      moduleId: "open_redirect",
      category: "Open Redirect",
      title: "Unvalidated Open Redirect via 'next' Parameter on OAuth Sign-In",
      severity: "medium",
      confidence: "confirmed",
      cvssScore: 6.1,
      cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N",
      cweId: "CWE-601",
      owaspCategory: "A01:2021 Broken Access Control",
      affectedUrl: "https://app.acme-payments.io/auth/signin",
      affectedParam: "next",
      proofSignal: "HTTP 302 Location header resolved directly to external host 'redirect-check.invalid'",
      description:
        "The sign-in route redirects users to arbitrary external domains supplied via the next query parameter using protocol-relative URLs (//host).",
      impact:
        "Facilitates high-trust phishing attacks under the acme-payments.io brand and may chain with OAuth redirect_uri validation weaknesses.",
      evidence: {
        rawRequest: `GET /auth/signin?next=//redirect-check.invalid/phish HTTP/1.1\nHost: app.acme-payments.io`,
        rawResponse: `HTTP/1.1 302 Found\nLocation: //redirect-check.invalid/phish\nCache-Control: no-store`,
        curlPoc: `curl -i 'https://app.acme-payments.io/auth/signin?next=//redirect-check.invalid/check'`,
        redactedFields: [],
      },
      remediationMd: `1. Only permit relative paths starting with a single \`/\` (explicitly reject \`//\` and \`/\\\\\`).\n2. Parse with \`new URL(next, origin)\` and assert \`parsed.origin === expectedOrigin\`.`,
      status: "open",
      notes: "",
      detectedAt: nowMinus(44),
    },
    {
      id: "fnd_009",
      scanId: scan1Id,
      targetDomain: "acme-payments.io",
      moduleId: "framework_nextjs",
      category: "Framework Exposure",
      title: "Unauthenticated Next.js Build Manifest & Internal Route Metadata Exposed",
      severity: "low",
      confidence: "likely",
      cvssScore: 3.7,
      cvssVector: "CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:L/I:N/A:N",
      cweId: "CWE-200",
      owaspCategory: "A05:2021 Security Misconfiguration",
      affectedUrl: "https://app.acme-payments.io/_next/data/prod-build-491/admin/overview.json",
      affectedParam: null,
      proofSignal: "Returned HTTP 200 JSON containing internal feature flags & route metadata without session cookie",
      description:
        "A Next.js _next/data route returns non-sensitive internal layout metadata and feature flag names even when unauthenticated.",
      impact:
        "Provides reconnaissance insight into hidden admin routes and internal feature flags.",
      evidence: {
        rawRequest: `GET /_next/data/prod-build-491/admin/overview.json HTTP/1.1\nHost: app.acme-payments.io`,
        rawResponse: `HTTP/1.1 200 OK\nContent-Type: application/json\n\n{"pageProps":{"featureFlags":["instant_payout_v2","manual_override"],"requiresAuth":true}}`,
        curlPoc: `curl -i 'https://app.acme-payments.io/_next/data/prod-build-491/admin/overview.json'`,
        redactedFields: [],
      },
      remediationMd: `Ensure server-side auth guards run inside \`getServerSideProps\` or Next.js Middleware before returning any \`pageProps\` payload.`,
      status: "open",
      notes: "",
      detectedAt: nowMinus(42),
    },
    {
      id: "fnd_010",
      scanId: scan1Id,
      targetDomain: "acme-payments.io",
      moduleId: "cookie_session_flags",
      category: "Session Security",
      title: "Session Cookie Missing SameSite Attribute on Legacy Subdomain",
      severity: "low",
      confidence: "confirmed",
      cvssScore: 3.1,
      cvssVector: "CVSS:3.1/AV:N/AC:H/PR:N/UI:R/S:U/C:N/I:L/A:N",
      cweId: "CWE-1275",
      owaspCategory: "A07:2021 Identification and Authentication Failures",
      affectedUrl: "https://portal.acme-payments.io/login",
      affectedParam: "Set-Cookie (acme_sid)",
      proofSignal: "Set-Cookie header lacked SameSite attribute and used broad Domain=.acme-payments.io",
      description:
        "The session cookie issued on portal.acme-payments.io does not specify SameSite=Lax or Strict and scopes across all subdomains.",
      impact:
        "Increases CSRF exposure and lets a compromised sibling subdomain overwrite or read session state.",
      evidence: {
        rawRequest: `GET /login HTTP/1.1\nHost: portal.acme-payments.io`,
        rawResponse: `HTTP/1.1 200 OK\nSet-Cookie: [REDACTED] (Flags observed: Path=/; Domain=.acme-payments.io; Secure; HttpOnly)`,
        curlPoc: `curl -I 'https://portal.acme-payments.io/login'`,
        redactedFields: ["Set-Cookie"],
      },
      remediationMd: `Set \`SameSite=Lax\` (or \`Strict\`) and remove the leading wildcard \`Domain\` attribute unless cross-subdomain SSO explicitly requires it.`,
      status: "fixed",
      notes: "Fixed in nginx proxy config.",
      detectedAt: nowMinus(42),
    },
    {
      id: "fnd_011",
      scanId: scan1Id,
      targetDomain: "acme-payments.io",
      moduleId: "tls_security_headers",
      category: "Security Headers",
      title: "Missing Content-Security-Policy & Strict-Transport-Security Preload",
      severity: "info",
      confidence: "confirmed",
      cvssScore: 0.0,
      cvssVector: "CVSS:3.1/AV:N/AC:H/PR:N/UI:R/S:U/C:N/I:N/A:N",
      cweId: "CWE-693",
      owaspCategory: "A05:2021 Security Misconfiguration",
      affectedUrl: "https://app.acme-payments.io/",
      affectedParam: null,
      proofSignal: "Response headers lacked Content-Security-Policy and X-Frame-Options / frame-ancestors",
      description:
        "Baseline browser defense-in-depth headers (CSP, frame-ancestors, Permissions-Policy) are not configured on the root application.",
      impact:
        "Weakens browser-level mitigation against XSS and clickjacking attacks.",
      evidence: {
        rawRequest: `HEAD / HTTP/1.1\nHost: app.acme-payments.io`,
        rawResponse: `HTTP/1.1 200 OK\nServer: cloudflare\nX-Powered-By: Next.js\nStrict-Transport-Security: max-age=3600`,
        curlPoc: `curl -I 'https://app.acme-payments.io/'`,
        redactedFields: [],
      },
      remediationMd: `Add \`Content-Security-Policy\`, \`X-Content-Type-Options: nosniff\`, \`Referrer-Policy: strict-origin-when-cross-origin\`, and extend HSTS \`max-age=31536000; includeSubDomains\`.`,
      status: "open",
      notes: "",
      detectedAt: nowMinus(42),
    },
    {
      id: "fnd_012",
      scanId: scan2Id,
      targetDomain: "finflow.app",
      moduleId: "cors_misconfig",
      category: "CORS Misconfiguration",
      title: "Permissive Wildcard CORS Header on Staging Metrics Endpoint",
      severity: "medium",
      confidence: "confirmed",
      cvssScore: 5.3,
      cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N",
      cweId: "CWE-942",
      owaspCategory: "A05:2021 Security Misconfiguration",
      affectedUrl: "https://staging.finflow.app/api/v1/metrics",
      affectedParam: "Origin",
      proofSignal: "Access-Control-Allow-Origin: * returned on internal staging metrics JSON",
      description: "The staging metrics endpoint permits cross-origin reads from any website.",
      impact: "Internal operational latency and endpoint names can be read by third-party pages.",
      evidence: {
        rawRequest: `GET /api/v1/metrics HTTP/1.1\nHost: staging.finflow.app\nOrigin: https://probe.invalid`,
        rawResponse: `HTTP/1.1 200 OK\nAccess-Control-Allow-Origin: *\nContent-Type: application/json\n\n{"queue_depth":12,"active_workers":4}`,
        curlPoc: `curl -i 'https://staging.finflow.app/api/v1/metrics' -H 'Origin: https://probe.invalid'`,
        redactedFields: [],
      },
      remediationMd: `Restrict CORS to approved dashboard origins and gate \`/api/v1/metrics\` behind authentication.`,
      status: "open",
      notes: "",
      detectedAt: nowMinus(257),
    },
    {
      id: "fnd_013",
      scanId: scan2Id,
      targetDomain: "finflow.app",
      moduleId: "tls_security_headers",
      category: "Security Headers",
      title: "Missing X-Frame-Options / frame-ancestors Header",
      severity: "low",
      confidence: "confirmed",
      cvssScore: 3.5,
      cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:N/I:L/A:N",
      cweId: "CWE-1021",
      owaspCategory: "A05:2021 Security Misconfiguration",
      affectedUrl: "https://staging.finflow.app/",
      affectedParam: null,
      proofSignal: "Neither X-Frame-Options nor CSP frame-ancestors present",
      description: "Pages on staging.finflow.app can be embedded inside cross-origin iframes.",
      impact: "Exposes authenticated actions to UI redressing / clickjacking.",
      evidence: {
        rawRequest: `HEAD / HTTP/1.1\nHost: staging.finflow.app`,
        rawResponse: `HTTP/1.1 200 OK\nContent-Type: text/html; charset=utf-8`,
        curlPoc: `curl -I 'https://staging.finflow.app/'`,
        redactedFields: [],
      },
      remediationMd: `Add \`Content-Security-Policy: frame-ancestors 'none'\` and \`X-Frame-Options: DENY\`.`,
      status: "open",
      notes: "",
      detectedAt: nowMinus(257),
    },
  ];

  const assets: DiscoveredAsset[] = [
    { id: "ast_1", scanId: scan1Id, assetType: "subdomain", url: "https://app.acme-payments.io", statusCode: 200, params: [], techTags: ["Next.js", "Cloudflare"], source: "subfinder + httpx" },
    { id: "ast_2", scanId: scan1Id, assetType: "subdomain", url: "https://api.acme-payments.io", statusCode: 200, params: [], techTags: ["Node.js", "GraphQL", "Nginx"], source: "subfinder + httpx" },
    { id: "ast_3", scanId: scan1Id, assetType: "subdomain", url: "https://staging-api.acme-payments.io", statusCode: 200, params: [], techTags: ["Nginx", "Node.js"], source: "crt.sh + httpx" },
    { id: "ast_4", scanId: scan1Id, assetType: "subdomain", url: "https://portal.acme-payments.io", statusCode: 200, params: [], techTags: ["Express", "Nginx"], source: "subfinder + httpx" },
    { id: "ast_5", scanId: scan1Id, assetType: "endpoint", url: "https://api.acme-payments.io/v2/webhooks/test-delivery", method: "POST", statusCode: 200, params: ["webhook_url", "event_type"], techTags: ["API"], source: "JS Bundle Miner" },
    { id: "ast_6", scanId: scan1Id, assetType: "endpoint", url: "https://api.acme-payments.io/v2/account/profile", method: "GET", statusCode: 200, params: [], techTags: ["API", "CORS"], source: "Playwright XHR" },
    { id: "ast_7", scanId: scan1Id, assetType: "endpoint", url: "https://api.acme-payments.io/graphql", method: "POST", statusCode: 200, params: ["query", "variables"], techTags: ["GraphQL"], source: "JS Bundle Miner" },
    { id: "ast_8", scanId: scan1Id, assetType: "endpoint", url: "https://app.acme-payments.io/receipts/lookup", method: "GET", statusCode: 200, params: ["id", "returnMsg"], techTags: ["Next.js"], source: "Katana Crawl" },
    { id: "ast_9", scanId: scan1Id, assetType: "endpoint", url: "https://app.acme-payments.io/auth/signin", method: "GET", statusCode: 302, params: ["next", "provider"], techTags: ["Auth"], source: "Katana Crawl" },
    { id: "ast_10", scanId: scan1Id, assetType: "endpoint", url: "https://api.acme-payments.io/v1/partner/summary", method: "GET", statusCode: 200, params: [], techTags: ["JWT"], source: "gau historical" },
    { id: "ast_11", scanId: scan1Id, assetType: "js_file", url: "https://app.acme-payments.io/_next/static/chunks/914-a8f31c.js", statusCode: 200, params: [], techTags: ["Webpack", "Secret Hit"], source: "Playwright" },
    { id: "ast_12", scanId: scan1Id, assetType: "js_file", url: "https://app.acme-payments.io/_next/static/chunks/main-4b119d.js", statusCode: 200, params: [], techTags: ["Next.js"], source: "Playwright" },
    { id: "ast_13", scanId: scan1Id, assetType: "form", url: "https://app.acme-payments.io/auth/signin", method: "POST", statusCode: 200, params: ["email", "password", "next"], techTags: ["Form"], source: "Playwright DOM" },
    { id: "ast_14", scanId: scan1Id, assetType: "form", url: "https://app.acme-payments.io/settings/webhooks", method: "POST", statusCode: 200, params: ["webhook_url", "secret_header"], techTags: ["Form"], source: "Playwright DOM" },
  ];

  const events: ScanEvent[] = [
    { id: "ev_1", scanId: scan1Id, timestamp: nowMinus(48), stage: "scope", level: "INFO", message: "Scope Gate initialized: *.acme-payments.io (verified DNS TXT). Anti-SSRF RFC1918 egress block active." },
    { id: "ev_2", scanId: scan1Id, timestamp: nowMinus(47), stage: "recon", level: "SURFACE", message: "subfinder + crt.sh resolved 18 subdomains -> httpx confirmed 7 live HTTP origins." },
    { id: "ev_3", scanId: scan1Id, timestamp: nowMinus(46), stage: "recon", level: "SURFACE", message: "katana + Playwright SPA crawler discovered 64 endpoints and 14 JS bundles." },
    { id: "ev_4", scanId: scan1Id, timestamp: nowMinus(45), stage: "router", level: "ROUTER", message: "Rule Router scheduled 14 deterministic modules based on tech tags [Next.js, GraphQL, JWT] and 9 sensitive params." },
    { id: "ev_5", scanId: scan1Id, timestamp: nowMinus(44), stage: "checks", level: "FINDING", message: "[CRITICAL] Confirmed exposed .env.backup on staging-api.acme-payments.io" },
    { id: "ev_6", scanId: scan1Id, timestamp: nowMinus(43), stage: "checks", level: "FINDING", message: "[CRITICAL] Interactsh OOB callback confirmed Blind SSRF on /v2/webhooks/test-delivery" },
    { id: "ev_7", scanId: scan1Id, timestamp: nowMinus(42), stage: "corroborate", level: "INFO", message: "Corroborator verified 10 CONFIRMED + 1 LIKELY findings (3 noisy candidates dropped). Redactor scrubbed 6 sensitive tokens." },
    { id: "ev_8", scanId: scan1Id, timestamp: nowMinus(41), stage: "report", level: "INFO", message: "CVSS 3.1 scoring complete. Security Grade: D (52/100). Report ready." },
  ];

  const shares: ReportShare[] = [
    {
      id: "shr_001",
      scanId: scan1Id,
      shareToken: "demo-acme-2026-report",
      hideRawEvidence: false,
      isActive: true,
      expiresAt: new Date(Date.now() + 14 * 86400_000).toISOString(),
      createdAt: nowMinus(30),
    },
  ];

  return {
    user: {
      id: "usr_demo",
      name: "Security Ops",
      email: "operator@acme.io",
      planTier: "Pro",
      activeOrgId: "org_acme",
      role: "owner",
    },
    activeOrgId: "org_acme",
    organizations: [
      {
        id: "org_acme",
        name: "Acme Security",
        slug: "acme-security",
        planTier: "Pro",
        createdAt: nowMinus(43200),
      },
      {
        id: "org_finflow",
        name: "FinFlow Labs",
        slug: "finflow-labs",
        planTier: "Enterprise",
        createdAt: nowMinus(21600),
      },
    ],
    members: [
      {
        id: "mem_owner",
        orgId: "org_acme",
        name: "Security Ops",
        email: "operator@acme.io",
        role: "owner",
        status: "active",
        department: "AppSec",
        joinedAt: nowMinus(43200),
        lastActiveAt: nowMinus(2),
      },
      {
        id: "mem_mgr",
        orgId: "org_acme",
        name: "Bilal Ahmed",
        email: "bilal@acme.io",
        role: "manager",
        status: "active",
        department: "Engineering Management",
        joinedAt: nowMinus(38000),
        lastActiveAt: nowMinus(18),
      },
      {
        id: "mem_qa",
        orgId: "org_acme",
        name: "Hamza Raza",
        email: "hamza.qa@acme.io",
        role: "qa",
        status: "active",
        department: "QA & Release",
        joinedAt: nowMinus(29000),
        lastActiveAt: nowMinus(45),
      },
      {
        id: "mem_dev1",
        orgId: "org_acme",
        name: "Zainab Tariq",
        email: "zainab@acme.io",
        role: "developer",
        status: "active",
        department: "Backend & Payments",
        joinedAt: nowMinus(24000),
        lastActiveAt: nowMinus(12),
      },
      {
        id: "mem_dev2",
        orgId: "org_acme",
        name: "Usman Khalid",
        email: "usman@acme.io",
        role: "developer",
        status: "active",
        department: "Frontend / Next.js",
        joinedAt: nowMinus(18000),
        lastActiveAt: nowMinus(95),
      },
      {
        id: "mem_inv1",
        orgId: "org_acme",
        name: "Ayesha Noor",
        email: "ayesha.qa@acme.io",
        role: "qa",
        status: "invited",
        department: "QA Automation",
        inviteToken: "inv_acme_94a1c8e2",
        invitedBy: "Security Ops",
        joinedAt: nowMinus(120),
        lastActiveAt: null,
      },
      {
        id: "mem_ff_owner",
        orgId: "org_finflow",
        name: "Security Ops",
        email: "operator@acme.io",
        role: "owner",
        status: "active",
        department: "Platform Security",
        joinedAt: nowMinus(21600),
        lastActiveAt: nowMinus(10),
      },
      {
        id: "mem_ff_dev",
        orgId: "org_finflow",
        name: "Saad Malik",
        email: "saad@finflow.app",
        role: "developer",
        status: "active",
        department: "Core API",
        joinedAt: nowMinus(14000),
        lastActiveAt: nowMinus(60),
      },
    ],
    settings: {
      workspaceName: "Acme Security",
      defaultRateLimit: 15,
      customUserAgent: "SentinelScan-Authorized-Audit/1.0 (+https://sentinelscan.io/bot)",
      oobServerDomain: "oob.sentinelscan.net",
      autoRedactPii: true,
      emailAlerts: true,
    },
    billingProfiles: [
      {
        orgId: "org_acme",
        planTier: "Pro",
        billingCycle: "monthly",
        status: "active",
        nextBillingDate: "2026-12-30",
        cardBrand: "Visa",
        cardLast4: "4242",
        cardExpiry: "08/2028",
        billingEmail: "finance@acme.io",
        companyLegalName: "Acme Security Inc.",
        taxId: "US-EIN 84-2910482",
        monthlyScansUsed: 18,
      },
      {
        orgId: "org_finflow",
        planTier: "Enterprise",
        billingCycle: "annual",
        status: "active",
        nextBillingDate: "2027-06-01",
        cardBrand: "Mastercard",
        cardLast4: "8819",
        cardExpiry: "11/2029",
        billingEmail: "billing@finflow.app",
        companyLegalName: "FinFlow Labs Ltd.",
        taxId: "UK-VAT GB994102831",
        monthlyScansUsed: 42,
      },
    ],
    invoices: [
      {
        id: "inv_acme_04",
        orgId: "org_acme",
        number: "INV-2026-1104",
        period: "Nov 1 – Nov 30, 2026",
        issuedAt: "2026-11-01T08:00:00Z",
        planTier: "Pro",
        amountUsd: 49,
        status: "paid",
      },
      {
        id: "inv_acme_03",
        orgId: "org_acme",
        number: "INV-2026-1004",
        period: "Oct 1 – Oct 31, 2026",
        issuedAt: "2026-10-01T08:00:00Z",
        planTier: "Pro",
        amountUsd: 49,
        status: "paid",
      },
      {
        id: "inv_acme_02",
        orgId: "org_acme",
        number: "INV-2026-0904",
        period: "Sep 1 – Sep 30, 2026",
        issuedAt: "2026-09-01T08:00:00Z",
        planTier: "Pro",
        amountUsd: 49,
        status: "paid",
      },
      {
        id: "inv_acme_01",
        orgId: "org_acme",
        number: "INV-2026-0804",
        period: "Aug 1 – Aug 31, 2026",
        issuedAt: "2026-08-01T08:00:00Z",
        planTier: "Starter",
        amountUsd: 0,
        status: "paid",
      },
      {
        id: "inv_ff_01",
        orgId: "org_finflow",
        number: "INV-2026-0601",
        period: "Jun 2026 – May 2027 (Annual)",
        issuedAt: "2026-06-01T08:00:00Z",
        planTier: "Enterprise",
        amountUsd: 2990,
        status: "paid",
      },
    ],
    blockedPatterns: [
      {
        id: "blk_1",
        pattern: "*.gov",
        type: "tld",
        reason: "Government domains restricted globally by Terms of Service",
        addedBy: "founder@sentinelscan.io",
        createdAt: nowMinus(50000),
      },
      {
        id: "blk_2",
        pattern: "*.mil",
        type: "tld",
        reason: "Defense & military infrastructure hard-blocked",
        addedBy: "founder@sentinelscan.io",
        createdAt: nowMinus(50000),
      },
      {
        id: "blk_3",
        pattern: "169.254.169.254/32",
        type: "cidr",
        reason: "Cloud instance metadata SSRF guardrail (AWS/GCP/Azure)",
        addedBy: "system@sentinelscan.io",
        createdAt: nowMinus(50000),
      },
      {
        id: "blk_4",
        pattern: "10.0.0.0/8",
        type: "cidr",
        reason: "RFC1918 private internal network range",
        addedBy: "system@sentinelscan.io",
        createdAt: nowMinus(50000),
      },
      {
        id: "blk_5",
        pattern: "192.168.0.0/16",
        type: "cidr",
        reason: "RFC1918 local network range",
        addedBy: "system@sentinelscan.io",
        createdAt: nowMinus(50000),
      },
    ],
    globalModules: [
      { moduleId: "recon_subdomains", name: "Subdomain & DNS Discovery", category: "recon", enabled: true, version: "subfinder 2.6.6", avgDurationMs: 3900, falsePositiveRate: "0.0%" },
      { moduleId: "recon_spa_crawler", name: "Katana + Playwright SPA Crawler", category: "recon", enabled: true, version: "katana 1.1.0", avgDurationMs: 11200, falsePositiveRate: "0.0%" },
      { moduleId: "js_secrets_scanner", name: "JS Bundle Secret Scanner", category: "recon", enabled: true, version: "rules-v4.2", avgDurationMs: 1850, falsePositiveRate: "0.2%" },
      { moduleId: "exposed_files_leak", name: "Exposed Files & Source Leak", category: "misconfig", enabled: true, version: "core-1.9", avgDurationMs: 2100, falsePositiveRate: "0.0%" },
      { moduleId: "cors_misconfig", name: "CORS Policy Analyzer", category: "misconfig", enabled: true, version: "core-1.4", avgDurationMs: 1200, falsePositiveRate: "0.0%" },
      { moduleId: "open_redirect", name: "Open Redirect Verifier", category: "misconfig", enabled: true, version: "core-1.6", avgDurationMs: 1650, falsePositiveRate: "0.1%" },
      { moduleId: "jwt_analyzer", name: "JWT Crypto & Claims Audit", category: "auth", enabled: true, version: "auth-2.1", avgDurationMs: 890, falsePositiveRate: "0.0%" },
      { moduleId: "graphql_suite", name: "GraphQL Security Suite", category: "misconfig", enabled: true, version: "gql-1.3", avgDurationMs: 1480, falsePositiveRate: "0.0%" },
      { moduleId: "xss_reflected_playwright", name: "Reflected & DOM XSS (Playwright)", category: "injection", enabled: true, version: "pw-1.48", avgDurationMs: 6100, falsePositiveRate: "0.0%" },
      { moduleId: "ssrf_oob_interactsh", name: "Blind & Reflected SSRF (OOB)", category: "injection", enabled: true, version: "interactsh-1.2", avgDurationMs: 4950, falsePositiveRate: "0.0%" },
      { moduleId: "framework_nextjs", name: "Next.js Security Suite", category: "framework", enabled: true, version: "fw-2.0", avgDurationMs: 1900, falsePositiveRate: "0.1%" },
      { moduleId: "tls_security_headers", name: "TLS & Security Headers Audit", category: "misconfig", enabled: true, version: "tls-1.5", avgDurationMs: 820, falsePositiveRate: "0.0%" },
    ],
    rbacPolicies: [
      {
        id: "perm_org_settings",
        capability: "Manage organization & billing settings",
        description: "Edit legal name, subscriptions, invoices, and scanner defaults.",
        roles: { owner: true, manager: false, qa: false, developer: false, viewer: false },
      },
      {
        id: "perm_team_manage",
        capability: "Invite team members & change roles",
        description: "Send invitations and assign Manager, QA, Developer, or Viewer roles.",
        roles: { owner: true, manager: true, qa: false, developer: false, viewer: false },
      },
      {
        id: "perm_domains_verify",
        capability: "Add & verify authorized domains",
        description: "Register new root domains and complete DNS TXT / HTTP verification.",
        roles: { owner: true, manager: true, qa: false, developer: false, viewer: false },
      },
      {
        id: "perm_scans_launch",
        capability: "Launch deterministic security scans",
        description: "Queue Safe, Standard, or Deep active scans on verified targets.",
        roles: { owner: true, manager: true, qa: true, developer: false, viewer: false },
      },
      {
        id: "perm_findings_assign",
        capability: "Assign vulnerabilities to Developers & QA",
        description: "Route confirmed findings to specific owners for remediation.",
        roles: { owner: true, manager: true, qa: true, developer: false, viewer: false },
      },
      {
        id: "perm_findings_triage",
        capability: "Update remediation status & notes",
        description: "Mark findings In Review, Resolved, Accepted, or Dismissed with PR notes.",
        roles: { owner: true, manager: true, qa: true, developer: true, viewer: false },
      },
      {
        id: "perm_reports_export",
        capability: "Export PDF, Markdown, SARIF & share links",
        description: "Download technical proof reports and generate client share snapshots.",
        roles: { owner: true, manager: true, qa: true, developer: true, viewer: true },
      },
    ],
    auditLogs: [
      {
        id: "aud_1",
        timestamp: nowMinus(14),
        actorEmail: "operator@acme.io",
        actorRole: "Owner",
        orgName: "Acme Security",
        action: "SCAN_STARTED",
        target: "acme-payments.io (deep)",
        ipAddress: "203.99.184.12",
        severity: "info",
      },
      {
        id: "aud_2",
        timestamp: nowMinus(42),
        actorEmail: "bilal@acme.io",
        actorRole: "Manager",
        orgName: "Acme Security",
        action: "MEMBER_INVITED",
        target: "ayesha.qa@acme.io (QA)",
        ipAddress: "203.99.184.19",
        severity: "info",
      },
      {
        id: "aud_3",
        timestamp: nowMinus(110),
        actorEmail: "system@sentinelscan.io",
        actorRole: "Guardrail",
        orgName: "Acme Security",
        action: "SSRF_METADATA_BLOCKED",
        target: "169.254.169.254 blocked in worker sandbox",
        ipAddress: "10.24.0.14",
        severity: "warning",
      },
      {
        id: "aud_4",
        timestamp: nowMinus(320),
        actorEmail: "operator@acme.io",
        actorRole: "Owner",
        orgName: "Acme Security",
        action: "DOMAIN_VERIFIED_DNS",
        target: "acme-payments.io (TXT match)",
        ipAddress: "203.99.184.12",
        severity: "info",
      },
      {
        id: "aud_5",
        timestamp: nowMinus(640),
        actorEmail: "founder@sentinelscan.io",
        actorRole: "Super Admin",
        orgName: "Platform",
        action: "BLOCKLIST_UPDATED",
        target: "Added *.gov & *.mil TLD guardrails",
        ipAddress: "185.220.10.4",
        severity: "critical",
      },
    ],
    targets,
    scans,
    events,
    assets,
    findings: findings.map((f, idx) => ({
      ...f,
      assigneeId:
        idx === 0
          ? "mem_dev1"
          : idx === 1
            ? "mem_mgr"
            : idx === 2
              ? "mem_qa"
              : idx === 3
                ? "mem_dev2"
                : null,
    })),
    shares,
  };
}

let memoryState: MockDbState | null = null;
const activeTimers = new Map<string, ReturnType<typeof setTimeout>[]>();
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((fn) => fn());
}

export function subscribeMockStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function hydrateState(candidate: Partial<MockDbState>): MockDbState {
  const seed = createSeedState();
  const hasOrgs =
    Array.isArray(candidate.organizations) && candidate.organizations.length > 0;
  const hasMembers = Array.isArray(candidate.members);
  const hasBilling =
    Array.isArray(candidate.billingProfiles) &&
    candidate.billingProfiles.length > 0;
  const hasInvoices = Array.isArray(candidate.invoices);
  const hasBlocklist = Array.isArray(candidate.blockedPatterns);
  const hasModules =
    Array.isArray(candidate.globalModules) && candidate.globalModules.length > 0;
  const hasRbac =
    Array.isArray(candidate.rbacPolicies) && candidate.rbacPolicies.length > 0;
  const hasAudit = Array.isArray(candidate.auditLogs);
  if (
    hasOrgs &&
    hasMembers &&
    hasBilling &&
    hasInvoices &&
    hasBlocklist &&
    hasModules &&
    hasRbac &&
    hasAudit &&
    candidate.activeOrgId
  ) {
    return candidate as MockDbState;
  }
  return {
    ...seed,
    ...candidate,
    activeOrgId: candidate.activeOrgId ?? seed.activeOrgId,
    organizations: hasOrgs ? candidate.organizations! : seed.organizations,
    members: hasMembers ? candidate.members! : seed.members,
    billingProfiles: hasBilling
      ? candidate.billingProfiles!
      : seed.billingProfiles,
    invoices: hasInvoices ? candidate.invoices! : seed.invoices,
    blockedPatterns: hasBlocklist
      ? candidate.blockedPatterns!
      : seed.blockedPatterns,
    globalModules: hasModules ? candidate.globalModules! : seed.globalModules,
    rbacPolicies: hasRbac ? candidate.rbacPolicies! : seed.rbacPolicies,
    auditLogs: hasAudit ? candidate.auditLogs! : seed.auditLogs,
  };
}

function loadState(): MockDbState {
  if (memoryState) {
    if (
      !memoryState.organizations ||
      !memoryState.members ||
      !memoryState.billingProfiles ||
      !memoryState.invoices ||
      !memoryState.blockedPatterns ||
      !memoryState.globalModules ||
      !memoryState.rbacPolicies ||
      !memoryState.auditLogs
    ) {
      memoryState = hydrateState(memoryState);
    }
    return memoryState;
  }
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        memoryState = hydrateState(JSON.parse(raw) as Partial<MockDbState>);
        return memoryState;
      }
    } catch {
      // ignore corrupted storage
    }
  }
  memoryState = createSeedState();
  saveState(memoryState);
  return memoryState;
}

function saveState(state: MockDbState) {
  memoryState = state;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore quota errors
    }
  }
  notifyListeners();
}

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export const mockStore = {
  getState(): MockDbState {
    return loadState();
  },

  resetDemoData(): void {
    activeTimers.forEach((timers) => timers.forEach(clearTimeout));
    activeTimers.clear();
    const fresh = createSeedState();
    saveState(fresh);
  },

  getUser(): AuthUser {
    return loadState().user;
  },

  listOrganizations(): Organization[] {
    return loadState().organizations;
  },

  getActiveOrganization(): Organization {
    const s = loadState();
    return (
      s.organizations.find((o) => o.id === s.activeOrgId) ?? s.organizations[0]
    );
  },

  switchOrganization(orgId: string): Organization {
    const s = loadState();
    const org = s.organizations.find((o) => o.id === orgId);
    if (!org) throw new Error("Organization not found");
    saveState({
      ...s,
      activeOrgId: org.id,
      user: { ...s.user, activeOrgId: org.id, planTier: org.planTier },
      settings: { ...s.settings, workspaceName: org.name },
    });
    return org;
  },

  createOrganization(input: {
    name: string;
    adminName?: string;
    adminEmail?: string;
  }): Organization {
    const s = loadState();
    const cleanName = input.name.trim() || "New Security Org";
    const slug = cleanName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const org: Organization = {
      id: uid("org"),
      name: cleanName,
      slug: slug || "workspace",
      planTier: "Pro",
      createdAt: new Date().toISOString(),
    };
    const ownerName = input.adminName?.trim() || s.user.name;
    const ownerEmail = input.adminEmail?.trim() || s.user.email;
    const ownerMember: TeamMember = {
      id: uid("mem"),
      orgId: org.id,
      name: ownerName,
      email: ownerEmail,
      role: "owner",
      status: "active",
      department: "Security Admin",
      joinedAt: new Date().toISOString(),
      lastActiveAt: new Date().toISOString(),
    };
    saveState({
      ...s,
      activeOrgId: org.id,
      user: {
        ...s.user,
        name: ownerName,
        email: ownerEmail,
        activeOrgId: org.id,
        role: "owner",
      },
      settings: { ...s.settings, workspaceName: org.name },
      organizations: [org, ...s.organizations],
      members: [ownerMember, ...s.members],
    });
    return org;
  },

  listTeamMembers(orgId?: string): TeamMember[] {
    const s = loadState();
    const targetOrg = orgId ?? s.activeOrgId;
    return s.members.filter((m) => m.orgId === targetOrg);
  },

  inviteMember(input: {
    email: string;
    name?: string;
    role: OrgRole;
    department?: string;
  }): TeamMember {
    const s = loadState();
    const email = input.email.trim().toLowerCase();
    if (!email || !email.includes("@")) {
      throw new Error("Please enter a valid work email address.");
    }
    const existing = s.members.find(
      (m) => m.orgId === s.activeOrgId && m.email.toLowerCase() === email
    );
    if (existing) {
      throw new Error("This email is already a member or has a pending invite.");
    }
    const fallbackName = email
      .split("@")[0]
      .replace(/[._-]+/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());
    const member: TeamMember = {
      id: uid("mem"),
      orgId: s.activeOrgId,
      name: input.name?.trim() || fallbackName,
      email,
      role: input.role,
      status: "invited",
      department: input.department?.trim() || undefined,
      inviteToken: `inv_${Math.random().toString(36).slice(2, 12)}`,
      invitedBy: s.user.name,
      joinedAt: new Date().toISOString(),
      lastActiveAt: null,
    };
    saveState({ ...s, members: [member, ...s.members] });
    return member;
  },

  updateMemberRole(memberId: string, role: OrgRole): TeamMember {
    const s = loadState();
    const updated = s.members.map((m) =>
      m.id === memberId ? { ...m, role } : m
    );
    saveState({ ...s, members: updated });
    const found = updated.find((m) => m.id === memberId);
    if (!found) throw new Error("Member not found");
    return found;
  },

  acceptInvite(memberId: string): TeamMember {
    const s = loadState();
    const now = new Date().toISOString();
    const updated = s.members.map((m) =>
      m.id === memberId
        ? { ...m, status: "active" as const, joinedAt: now, lastActiveAt: now }
        : m
    );
    saveState({ ...s, members: updated });
    const found = updated.find((m) => m.id === memberId);
    if (!found) throw new Error("Invitation not found");
    return found;
  },

  removeMember(memberId: string): void {
    const s = loadState();
    const target = s.members.find((m) => m.id === memberId);
    if (target?.role === "owner") {
      const orgOwners = s.members.filter(
        (m) => m.orgId === target.orgId && m.role === "owner"
      );
      if (orgOwners.length <= 1) {
        throw new Error("An organization must have at least one Owner.");
      }
    }
    saveState({
      ...s,
      members: s.members.filter((m) => m.id !== memberId),
      findings: s.findings.map((f) =>
        f.assigneeId === memberId ? { ...f, assigneeId: null } : f
      ),
    });
  },

  getBillingProfile(orgId?: string): BillingProfile {
    const s = loadState();
    const targetOrgId = orgId ?? s.activeOrgId;
    const found = s.billingProfiles.find((b) => b.orgId === targetOrgId);
    if (found) return found;
    const org = s.organizations.find((o) => o.id === targetOrgId);
    const fallback: BillingProfile = {
      orgId: targetOrgId,
      planTier: org?.planTier ?? "Pro",
      billingCycle: "monthly",
      status: "active",
      nextBillingDate: "2026-12-30",
      cardBrand: "Visa",
      cardLast4: "4242",
      cardExpiry: "08/2028",
      billingEmail: s.user.email,
      companyLegalName: org?.name ?? "Organization",
      taxId: "",
      monthlyScansUsed: 4,
    };
    saveState({ ...s, billingProfiles: [...s.billingProfiles, fallback] });
    return fallback;
  },

  updateBillingPlan(input: {
    planTier: PlanTier;
    billingCycle: "monthly" | "annual";
  }): BillingProfile {
    const s = loadState();
    const current = this.getBillingProfile(s.activeOrgId);
    const updatedProfile: BillingProfile = {
      ...current,
      planTier: input.planTier,
      billingCycle: input.billingCycle,
    };
    const amountMap: Record<PlanTier, number> = {
      Starter: 0,
      Pro: input.billingCycle === "annual" ? 468 : 49,
      Enterprise: input.billingCycle === "annual" ? 2990 : 299,
    };
    const newInvoice: BillingInvoice = {
      id: uid("inv"),
      orgId: s.activeOrgId,
      number: `INV-2026-${Math.floor(1200 + Math.random() * 800)}`,
      period:
        input.billingCycle === "annual"
          ? "Annual subscription adjustment"
          : "Current billing cycle",
      issuedAt: new Date().toISOString(),
      planTier: input.planTier,
      amountUsd: amountMap[input.planTier],
      status: "paid",
    };
    saveState({
      ...s,
      user: { ...s.user, planTier: input.planTier },
      organizations: s.organizations.map((o) =>
        o.id === s.activeOrgId ? { ...o, planTier: input.planTier } : o
      ),
      billingProfiles: s.billingProfiles.map((b) =>
        b.orgId === s.activeOrgId ? updatedProfile : b
      ),
      invoices: [newInvoice, ...s.invoices],
    });
    return updatedProfile;
  },

  updateBillingDetails(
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
  ): BillingProfile {
    const s = loadState();
    const current = this.getBillingProfile(s.activeOrgId);
    const updated: BillingProfile = { ...current, ...patch };
    saveState({
      ...s,
      billingProfiles: s.billingProfiles.map((b) =>
        b.orgId === s.activeOrgId ? updated : b
      ),
    });
    return updated;
  },

  listInvoices(orgId?: string): BillingInvoice[] {
    const s = loadState();
    const targetOrgId = orgId ?? s.activeOrgId;
    return s.invoices.filter((inv) => inv.orgId === targetOrgId);
  },

  // --- SUPER ADMIN PLATFORM CONTROLS ---

  listAllMembers(): TeamMember[] {
    return loadState().members;
  },

  listAllBillingProfiles(): BillingProfile[] {
    return loadState().billingProfiles;
  },

  setOrganizationStatus(orgId: string, status: "active" | "suspended"): Organization {
    const s = loadState();
    const org = s.organizations.find((o) => o.id === orgId);
    if (!org) throw new Error("Organization not found");
    const updated: Organization = { ...org, status };
    const log: AuditLogEntry = {
      id: uid("aud"),
      timestamp: new Date().toISOString(),
      actorEmail: "founder@sentinelscan.io",
      actorRole: "Super Admin",
      orgName: org.name,
      action: status === "suspended" ? "ORG_SUSPENDED" : "ORG_REACTIVATED",
      target: `${org.name} (${org.slug})`,
      ipAddress: "185.220.10.4",
      severity: status === "suspended" ? "critical" : "info",
    };
    saveState({
      ...s,
      organizations: s.organizations.map((o) => (o.id === orgId ? updated : o)),
      auditLogs: [log, ...s.auditLogs],
    });
    return updated;
  },

  overrideOrgPlan(orgId: string, planTier: PlanTier): Organization {
    const s = loadState();
    const org = s.organizations.find((o) => o.id === orgId);
    if (!org) throw new Error("Organization not found");
    const updated: Organization = { ...org, planTier };
    const log: AuditLogEntry = {
      id: uid("aud"),
      timestamp: new Date().toISOString(),
      actorEmail: "founder@sentinelscan.io",
      actorRole: "Super Admin",
      orgName: org.name,
      action: "PLAN_OVERRIDDEN",
      target: `${org.name} -> ${planTier}`,
      ipAddress: "185.220.10.4",
      severity: "info",
    };
    saveState({
      ...s,
      organizations: s.organizations.map((o) => (o.id === orgId ? updated : o)),
      billingProfiles: s.billingProfiles.map((b) =>
        b.orgId === orgId ? { ...b, planTier } : b
      ),
      auditLogs: [log, ...s.auditLogs],
    });
    return updated;
  },

  listBlockedPatterns(): BlockedPattern[] {
    return loadState().blockedPatterns;
  },

  addBlockedPattern(input: {
    pattern: string;
    type: "domain" | "cidr" | "tld";
    reason: string;
  }): BlockedPattern {
    const s = loadState();
    const clean = input.pattern.trim();
    if (!clean) throw new Error("Pattern is required");
    const item: BlockedPattern = {
      id: uid("blk"),
      pattern: clean,
      type: input.type,
      reason: input.reason.trim() || "Added by Super Admin",
      addedBy: "founder@sentinelscan.io",
      createdAt: new Date().toISOString(),
    };
    const log: AuditLogEntry = {
      id: uid("aud"),
      timestamp: new Date().toISOString(),
      actorEmail: "founder@sentinelscan.io",
      actorRole: "Super Admin",
      orgName: "Platform",
      action: "BLOCKLIST_ADDED",
      target: `${clean} (${input.type.toUpperCase()})`,
      ipAddress: "185.220.10.4",
      severity: "warning",
    };
    saveState({
      ...s,
      blockedPatterns: [item, ...s.blockedPatterns],
      auditLogs: [log, ...s.auditLogs],
    });
    return item;
  },

  removeBlockedPattern(id: string): void {
    const s = loadState();
    const found = s.blockedPatterns.find((b) => b.id === id);
    const log: AuditLogEntry = {
      id: uid("aud"),
      timestamp: new Date().toISOString(),
      actorEmail: "founder@sentinelscan.io",
      actorRole: "Super Admin",
      orgName: "Platform",
      action: "BLOCKLIST_REMOVED",
      target: found?.pattern ?? id,
      ipAddress: "185.220.10.4",
      severity: "warning",
    };
    saveState({
      ...s,
      blockedPatterns: s.blockedPatterns.filter((b) => b.id !== id),
      auditLogs: [log, ...s.auditLogs],
    });
  },

  listGlobalModules(): GlobalModuleConfig[] {
    return loadState().globalModules;
  },

  toggleGlobalModule(moduleId: string, enabled: boolean): GlobalModuleConfig {
    const s = loadState();
    const updatedList = s.globalModules.map((m) =>
      m.moduleId === moduleId ? { ...m, enabled } : m
    );
    const mod = updatedList.find((m) => m.moduleId === moduleId);
    if (!mod) throw new Error("Module not found");
    const log: AuditLogEntry = {
      id: uid("aud"),
      timestamp: new Date().toISOString(),
      actorEmail: "founder@sentinelscan.io",
      actorRole: "Super Admin",
      orgName: "Platform",
      action: enabled ? "MODULE_ENABLED" : "MODULE_DISABLED",
      target: `${mod.name} (${mod.moduleId})`,
      ipAddress: "185.220.10.4",
      severity: enabled ? "info" : "warning",
    };
    saveState({
      ...s,
      globalModules: updatedList,
      auditLogs: [log, ...s.auditLogs],
    });
    return mod;
  },

  listRbacPolicies(): RbacPolicyRow[] {
    return loadState().rbacPolicies;
  },

  updateRbacPolicy(policyId: string, role: OrgRole, allowed: boolean): RbacPolicyRow[] {
    if (role === "owner") return loadState().rbacPolicies;
    const s = loadState();
    const updated = s.rbacPolicies.map((p) =>
      p.id === policyId
        ? { ...p, roles: { ...p.roles, [role]: allowed } }
        : p
    );
    const policy = updated.find((p) => p.id === policyId);
    const log: AuditLogEntry = {
      id: uid("aud"),
      timestamp: new Date().toISOString(),
      actorEmail: "founder@sentinelscan.io",
      actorRole: "Super Admin",
      orgName: "Platform",
      action: "RBAC_POLICY_UPDATED",
      target: `${role.toUpperCase()} -> ${policy?.capability ?? policyId} = ${allowed ? "ALLOW" : "DENY"}`,
      ipAddress: "185.220.10.4",
      severity: "warning",
    };
    saveState({
      ...s,
      rbacPolicies: updated,
      auditLogs: [log, ...s.auditLogs],
    });
    return updated;
  },

  resetRbacPolicies(): RbacPolicyRow[] {
    const s = loadState();
    const defaults = createSeedState().rbacPolicies;
    const log: AuditLogEntry = {
      id: uid("aud"),
      timestamp: new Date().toISOString(),
      actorEmail: "founder@sentinelscan.io",
      actorRole: "Super Admin",
      orgName: "Platform",
      action: "RBAC_POLICIES_RESET",
      target: "Restored default RBAC matrix",
      ipAddress: "185.220.10.4",
      severity: "info",
    };
    saveState({
      ...s,
      rbacPolicies: defaults,
      auditLogs: [log, ...s.auditLogs],
    });
    return defaults;
  },

  listAuditLogs(): AuditLogEntry[] {
    return loadState().auditLogs;
  },

  getSettings(): WorkspaceSettings {
    return loadState().settings;
  },

  updateSettings(patch: Partial<WorkspaceSettings>): WorkspaceSettings {
    const s = loadState();
    const next = { ...s.settings, ...patch };
    saveState({ ...s, settings: next });
    return next;
  },

  listTargets(): Target[] {
    return loadState().targets;
  },

  getTarget(id: string): Target | undefined {
    return loadState().targets.find((t) => t.id === id);
  },

  createTarget(input: {
    rootUrl: string;
    label?: string;
    scopeRules: ScopeRules;
  }): Target {
    const s = loadState();
    const normalized = normalizeRootUrl(input.rootUrl);
    const domain = extractDomain(normalized);
    const target: Target = {
      id: uid("tgt"),
      rootUrl: normalized,
      domain,
      label: input.label?.trim() || domain,
      scopeRules: input.scopeRules,
      verificationToken: `bh_verify_${Math.random().toString(16).slice(2, 18)}`,
      verificationMethod: null,
      isVerified: false,
      verifiedAt: null,
      createdAt: new Date().toISOString(),
      lastScanId: null,
      lastRiskGrade: null,
      lastRiskScore: null,
      openFindingsCount: 0,
    };
    saveState({ ...s, targets: [target, ...s.targets] });
    return target;
  },

  verifyTarget(
    id: string,
    method: "dns_txt" | "well_known" | "dev_bypass"
  ): Target {
    const s = loadState();
    const updated = s.targets.map((t) =>
      t.id === id
        ? {
            ...t,
            isVerified: true,
            verificationMethod: method,
            verifiedAt: new Date().toISOString(),
          }
        : t
    );
    saveState({ ...s, targets: updated });
    const found = updated.find((t) => t.id === id);
    if (!found) throw new Error("Target not found");
    return found;
  },

  deleteTarget(id: string): void {
    const s = loadState();
    saveState({
      ...s,
      targets: s.targets.filter((t) => t.id !== id),
    });
  },

  listScans(): Scan[] {
    return loadState().scans;
  },

  getScan(id: string): Scan | undefined {
    return loadState().scans.find((sc) => sc.id === id);
  },

  getScanEvents(scanId: string): ScanEvent[] {
    return loadState().events.filter((e) => e.scanId === scanId);
  },

  getScanAssets(scanId: string): DiscoveredAsset[] {
    return loadState().assets.filter((a) => a.scanId === scanId);
  },

  getScanFindings(scanId: string): Finding[] {
    return loadState().findings.filter((f) => f.scanId === scanId);
  },

  listAllFindings(): Finding[] {
    return loadState().findings;
  },

  updateFinding(
    id: string,
    patch: { status?: FindingStatus; notes?: string; assigneeId?: string | null }
  ): Finding {
    const s = loadState();
    const updated = s.findings.map((f) =>
      f.id === id ? { ...f, ...patch } : f
    );
    saveState({ ...s, findings: updated });
    const found = updated.find((f) => f.id === id);
    if (!found) throw new Error("Finding not found");
    return found;
  },

  listShares(scanId: string): ReportShare[] {
    return loadState().shares.filter((sh) => sh.scanId === scanId);
  },

  createShare(input: {
    scanId: string;
    hideRawEvidence: boolean;
    expiryDays: number | null;
  }): ReportShare {
    const s = loadState();
    const share: ReportShare = {
      id: uid("shr"),
      scanId: input.scanId,
      shareToken: `${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 8)}`,
      hideRawEvidence: input.hideRawEvidence,
      isActive: true,
      expiresAt: input.expiryDays
        ? new Date(Date.now() + input.expiryDays * 86400_000).toISOString()
        : null,
      createdAt: new Date().toISOString(),
    };
    saveState({ ...s, shares: [share, ...s.shares] });
    return share;
  },

  revokeShare(shareId: string): void {
    const s = loadState();
    saveState({
      ...s,
      shares: s.shares.map((sh) =>
        sh.id === shareId ? { ...sh, isActive: false } : sh
      ),
    });
  },

  getShareByToken(token: string): {
    share: ReportShare;
    scan: Scan;
    findings: Finding[];
    assets: DiscoveredAsset[];
  } | null {
    const s = loadState();
    const share = s.shares.find((sh) => sh.shareToken === token && sh.isActive);
    if (!share) return null;
    const scan = s.scans.find((sc) => sc.id === share.scanId);
    if (!scan) return null;
    const findings = s.findings
      .filter((f) => f.scanId === scan.id)
      .map((f) =>
        share.hideRawEvidence
          ? {
              ...f,
              evidence: {
                ...f.evidence,
                rawRequest: "[Hidden by report owner for executive sharing]",
                rawResponse: "[Hidden by report owner for executive sharing]",
                curlPoc: "# PoC hidden in executive share mode",
              },
            }
          : f
      );
    const assets = s.assets.filter((a) => a.scanId === scan.id);
    return { share, scan, findings, assets };
  },

  cancelScan(scanId: string): void {
    const timers = activeTimers.get(scanId);
    if (timers) {
      timers.forEach(clearTimeout);
      activeTimers.delete(scanId);
    }
    const s = loadState();
    const scans = s.scans.map((sc) =>
      sc.id === scanId && sc.status === "running"
        ? {
            ...sc,
            status: "cancelled" as const,
            completedAt: new Date().toISOString(),
          }
        : sc
    );
    const ev: ScanEvent = {
      id: uid("ev"),
      scanId,
      timestamp: new Date().toISOString(),
      stage: "checks",
      level: "WARN",
      message: "Scan cancelled by operator. Worker container terminated cleanly.",
    };
    saveState({ ...s, scans, events: [...s.events, ev] });
  },

  startScan(targetId: string, profile: ScanProfile): Scan {
    const s = loadState();
    const target = s.targets.find((t) => t.id === targetId);
    if (!target) throw new Error("Target not found");
    if (!target.isVerified && profile !== "safe") {
      throw new Error(
        "Domain ownership verification is required before running Standard or Deep active scans."
      );
    }

    const scanId = uid("scan");
    const newScan: Scan = {
      id: scanId,
      targetId: target.id,
      targetDomain: target.domain,
      targetUrl: target.rootUrl,
      profile,
      status: "running",
      currentStage: "scope",
      completedStages: [],
      progressPct: 4,
      summaryStats: {
        subdomains: 0,
        liveHosts: 1,
        endpoints: 0,
        jsFiles: 0,
        secretsFound: 0,
        modulesExecuted: 0,
        severityCounts: { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
        techStack: [],
      },
      moduleRuns: [],
      riskScore: 100,
      riskGrade: "A",
      startedAt: new Date().toISOString(),
      completedAt: null,
      durationSec: 0,
    };

    const initialEvent: ScanEvent = {
      id: uid("ev"),
      scanId,
      timestamp: new Date().toISOString(),
      stage: "scope",
      level: "INFO",
      message: `Initialized sandboxed worker for ${target.rootUrl} [profile=${profile.toUpperCase()}].`,
    };

    saveState({
      ...s,
      scans: [newScan, ...s.scans],
      events: [...s.events, initialEvent],
    });

    runSimulatedPipeline(scanId, target, profile);
    return newScan;
  },
};

function runSimulatedPipeline(
  scanId: string,
  target: Target,
  profile: ScanProfile
) {
  const domain = target.domain;
  const baseUrl = target.rootUrl.replace(/\/$/, "");
  const timers: ReturnType<typeof setTimeout>[] = [];
  const startMs = Date.now();

  const generatedFindings: Finding[] = [
    {
      id: uid("fnd"),
      scanId,
      targetDomain: domain,
      moduleId: "cors_misconfig",
      category: "CORS Misconfiguration",
      title: `Permissive CORS Origin Reflection on ${domain} API`,
      severity: "high",
      confidence: "confirmed",
      cvssScore: 7.5,
      cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:H/I:L/A:N",
      cweId: "CWE-942",
      owaspCategory: "A01:2021 Broken Access Control",
      affectedUrl: `${baseUrl}/api/v1/user/session`,
      affectedParam: "Origin",
      proofSignal: "Reflected arbitrary Origin with Access-Control-Allow-Credentials: true",
      description: `The endpoint echoes untrusted Origin headers while allowing credentials on ${domain}.`,
      impact: "Allows cross-origin authenticated reads from third-party malicious websites.",
      evidence: {
        rawRequest: `GET /api/v1/user/session HTTP/1.1\nHost: ${domain}\nOrigin: https://untrusted-probe.invalid\nCookie: [REDACTED]`,
        rawResponse: `HTTP/1.1 200 OK\nAccess-Control-Allow-Origin: https://untrusted-probe.invalid\nAccess-Control-Allow-Credentials: true`,
        curlPoc: `curl -i '${baseUrl}/api/v1/user/session' -H 'Origin: https://untrusted-probe.invalid'`,
        redactedFields: ["Cookie"],
      },
      remediationMd: `Use a strict server-side origin allowlist and never reflect untrusted \`Origin\` values with \`Allow-Credentials: true\`.`,
      status: "open",
      notes: "",
      detectedAt: new Date().toISOString(),
    },
    {
      id: uid("fnd"),
      scanId,
      targetDomain: domain,
      moduleId: "js_secrets_scanner",
      category: "Hardcoded Secrets",
      title: "High-Entropy API Token Embedded in Public Frontend JS Bundle",
      severity: "medium",
      confidence: "confirmed",
      cvssScore: 6.2,
      cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:L/A:N",
      cweId: "CWE-798",
      owaspCategory: "A02:2021 Cryptographic Failures",
      affectedUrl: `${baseUrl}/assets/app.bundle.js`,
      affectedParam: null,
      proofSignal: "Matched API key signature with Shannon entropy 4.51 in client bundle",
      description: `Public bundle ${baseUrl}/assets/app.bundle.js exposes an embedded third-party token.`,
      impact: "Allows unauthorized API quota consumption or read access to connected services.",
      evidence: {
        rawRequest: `GET /assets/app.bundle.js HTTP/1.1\nHost: ${domain}`,
        rawResponse: `HTTP/1.1 200 OK\nContent-Type: application/javascript\n\n...apiToken:"[REDACTED-SECRET]"...`,
        curlPoc: `curl -s '${baseUrl}/assets/app.bundle.js' | head -c 500`,
        redactedFields: ["apiToken"],
      },
      remediationMd: "Rotate the exposed key and proxy sensitive API calls through your backend server.",
      status: "open",
      notes: "",
      detectedAt: new Date().toISOString(),
    },
    {
      id: uid("fnd"),
      scanId,
      targetDomain: domain,
      moduleId: "tls_security_headers",
      category: "Security Headers",
      title: "Missing Content-Security-Policy & Clickjacking Protection",
      severity: "low",
      confidence: "confirmed",
      cvssScore: 3.5,
      cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:N/I:L/A:N",
      cweId: "CWE-1021",
      owaspCategory: "A05:2021 Security Misconfiguration",
      affectedUrl: `${baseUrl}/`,
      affectedParam: null,
      proofSignal: "No Content-Security-Policy or X-Frame-Options header returned",
      description: `Root document on ${domain} omits CSP and framing restrictions.`,
      impact: "Increases risk of clickjacking and reduces browser XSS defense-in-depth.",
      evidence: {
        rawRequest: `HEAD / HTTP/1.1\nHost: ${domain}`,
        rawResponse: `HTTP/1.1 200 OK\nContent-Type: text/html; charset=utf-8`,
        curlPoc: `curl -I '${baseUrl}/'`,
        redactedFields: [],
      },
      remediationMd: "Add `Content-Security-Policy: frame-ancestors 'self'` and `X-Frame-Options: SAMEORIGIN`.",
      status: "open",
      notes: "",
      detectedAt: new Date().toISOString(),
    },
  ];

  if (profile === "deep") {
    generatedFindings.unshift({
      id: uid("fnd"),
      scanId,
      targetDomain: domain,
      moduleId: "xss_reflected_playwright",
      category: "Cross-Site Scripting (XSS)",
      title: "Reflected XSS Verified in Search Query Parameter",
      severity: "high",
      confidence: "confirmed",
      cvssScore: 7.4,
      cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:H/I:L/A:N",
      cweId: "CWE-79",
      owaspCategory: "A03:2021 Injection",
      affectedUrl: `${baseUrl}/search`,
      affectedParam: "q",
      proofSignal: "Playwright Chromium verified live DOM canary execution on unencoded reflection",
      description: `The search parameter q on ${baseUrl}/search reflects unescaped HTML into the DOM.`,
      impact: "Enables arbitrary JavaScript execution in the victim browser origin.",
      evidence: {
        rawRequest: `GET /search?q=%22%3E%3Csvg%2Fonload%3Dwindow.__sentinel_canary%3D1%3E HTTP/1.1\nHost: ${domain}`,
        rawResponse: `HTTP/1.1 200 OK\nContent-Type: text/html\n\n<p>Results for: "><svg/onload=window.__sentinel_canary=1></p>`,
        curlPoc: `curl -sG '${baseUrl}/search' --data-urlencode 'q="><svg/onload=console.log(1)>'`,
        redactedFields: [],
      },
      remediationMd: "Contextually HTML-encode user input and enforce a strict nonce-based Content-Security-Policy.",
      status: "open",
      notes: "",
      detectedAt: new Date().toISOString(),
    });
  }

  const generatedAssets: DiscoveredAsset[] = [
    { id: uid("ast"), scanId, assetType: "subdomain", url: baseUrl, statusCode: 200, params: [], techTags: ["Next.js", "Nginx"], source: "httpx" },
    { id: uid("ast"), scanId, assetType: "endpoint", url: `${baseUrl}/api/v1/user/session`, method: "GET", statusCode: 200, params: [], techTags: ["API"], source: "Playwright XHR" },
    { id: uid("ast"), scanId, assetType: "endpoint", url: `${baseUrl}/search`, method: "GET", statusCode: 200, params: ["q", "page"], techTags: ["Search"], source: "Katana" },
    { id: uid("ast"), scanId, assetType: "js_file", url: `${baseUrl}/assets/app.bundle.js`, statusCode: 200, params: [], techTags: ["JS Bundle"], source: "Playwright" },
    { id: uid("ast"), scanId, assetType: "form", url: `${baseUrl}/login`, method: "POST", statusCode: 200, params: ["email", "password"], techTags: ["Auth Form"], source: "Playwright DOM" },
  ];

  const steps: Array<{
    delayMs: number;
    stage: PipelineStageId;
    completedStages: PipelineStageId[];
    progressPct: number;
    event: Omit<ScanEvent, "id" | "scanId" | "timestamp">;
    mutate?: (scan: Scan, state: MockDbState) => Partial<MockDbState>;
  }> = [
    {
      delayMs: 1200,
      stage: "scope",
      completedStages: ["scope"],
      progressPct: 16,
      event: {
        stage: "scope",
        level: "INFO",
        message: `Scope Gate validated ${domain}. Egress DNS guard active (RFC1918 & 169.254.169.254 blocked).`,
      },
    },
    {
      delayMs: 2800,
      stage: "recon",
      completedStages: ["scope"],
      progressPct: 32,
      event: {
        stage: "recon",
        level: "SURFACE",
        message: `httpx fingerprinted tech stack: [Next.js, Nginx, REST API]. Katana + Playwright crawling SPA routes...`,
      },
      mutate: (scan, st) => {
        scan.summaryStats.subdomains = target.scopeRules.includeWildcard ? 9 : 1;
        scan.summaryStats.liveHosts = target.scopeRules.includeWildcard ? 4 : 1;
        scan.summaryStats.endpoints = 24;
        scan.summaryStats.jsFiles = 7;
        scan.summaryStats.techStack = ["Next.js", "Nginx", "REST API"];
        return { assets: [...st.assets, ...generatedAssets] };
      },
    },
    {
      delayMs: 4600,
      stage: "router",
      completedStages: ["scope", "recon"],
      progressPct: 48,
      event: {
        stage: "router",
        level: "ROUTER",
        message: `Deterministic Rule Router scheduled ${profile === "deep" ? 12 : 8} check modules (cors, js_secrets, exposed_files, headers_tls${profile === "deep" ? ", xss_playwright, ssrf_oob, nuclei" : ""}).`,
      },
      mutate: (scan) => {
        scan.summaryStats.modulesExecuted = profile === "deep" ? 12 : 8;
        scan.moduleRuns = [
          { moduleId: "recon_spa_crawler", name: "Katana + Playwright Crawler", category: "recon", triggerReason: "Always-on Stage 2", status: "completed", durationMs: 2100, findingsCount: 0 },
          { moduleId: "cors_misconfig", name: "CORS Policy Analyzer", category: "misconfig", triggerReason: "/api/* routes detected", status: "completed", durationMs: 840, findingsCount: 1 },
          { moduleId: "js_secrets_scanner", name: "JS Bundle Secret Scanner", category: "recon", triggerReason: "7 JS bundles mined", status: "completed", durationMs: 1120, findingsCount: 1 },
          { moduleId: "tls_security_headers", name: "TLS & Security Headers", category: "misconfig", triggerReason: "Always-on origin check", status: "completed", durationMs: 530, findingsCount: 1 },
          ...(profile === "deep"
            ? [{ moduleId: "xss_reflected_playwright", name: "Reflected XSS (Playwright)", category: "injection" as const, triggerReason: "Param 'q' matched search heuristic", status: "completed" as const, durationMs: 3940, findingsCount: 1 }]
            : []),
        ];
        return {};
      },
    },
    {
      delayMs: 6800,
      stage: "checks",
      completedStages: ["scope", "recon", "router"],
      progressPct: 68,
      event: {
        stage: "checks",
        level: "FINDING",
        message: `[${generatedFindings[0].severity.toUpperCase()}] ${generatedFindings[0].title}`,
      },
      mutate: (scan, st) => {
        const f = generatedFindings[0];
        scan.summaryStats.severityCounts[f.severity] += 1;
        return { findings: [f, ...st.findings] };
      },
    },
    {
      delayMs: 8900,
      stage: "checks",
      completedStages: ["scope", "recon", "router"],
      progressPct: 82,
      event: {
        stage: "checks",
        level: "FINDING",
        message: `Completed active probes — ${generatedFindings.length} candidate findings forwarded to Corroborator.`,
      },
      mutate: (scan, st) => {
        const rest = generatedFindings.slice(1);
        rest.forEach((f) => {
          scan.summaryStats.severityCounts[f.severity] += 1;
          if (f.moduleId === "js_secrets_scanner") scan.summaryStats.secretsFound += 1;
        });
        return { findings: [...rest, ...st.findings] };
      },
    },
    {
      delayMs: 10800,
      stage: "corroborate",
      completedStages: ["scope", "recon", "router", "checks"],
      progressPct: 92,
      event: {
        stage: "corroborate",
        level: "INFO",
        message: `Corroborator proof-verified ${generatedFindings.length} findings (0 false positives). Auto-Redactor scrubbed cookies & API tokens.`,
      },
    },
    {
      delayMs: 12400,
      stage: "report",
      completedStages: ["scope", "recon", "router", "checks", "corroborate", "report"],
      progressPct: 100,
      event: {
        stage: "report",
        level: "INFO",
        message: `Report packaged with CVSS 3.1 scores & curl PoCs. Scan completed cleanly.`,
      },
      mutate: (scan, st) => {
        const penalty =
          scan.summaryStats.severityCounts.critical * 22 +
          scan.summaryStats.severityCounts.high * 12 +
          scan.summaryStats.severityCounts.medium * 6 +
          scan.summaryStats.severityCounts.low * 2;
        const score = Math.max(18, 100 - penalty);
        const grade = computeRiskGrade(score);
        scan.status = "completed";
        scan.riskScore = score;
        scan.riskGrade = grade;
        scan.completedAt = new Date().toISOString();
        scan.durationSec = Math.max(12, Math.round((Date.now() - startMs) / 1000));

        const targets = st.targets.map((t) =>
          t.id === target.id
            ? {
                ...t,
                lastScanId: scanId,
                lastRiskScore: score,
                lastRiskGrade: grade,
                openFindingsCount: generatedFindings.length,
              }
            : t
        );
        activeTimers.delete(scanId);
        return { targets };
      },
    },
  ];

  steps.forEach((step) => {
    const timer = setTimeout(() => {
      const st = loadState();
      const targetScan = st.scans.find((sc) => sc.id === scanId);
      if (!targetScan || targetScan.status !== "running") return;

      const updatedScan: Scan = {
        ...targetScan,
        currentStage: step.stage,
        completedStages: step.completedStages,
        progressPct: step.progressPct,
        durationSec: Math.round((Date.now() - startMs) / 1000),
        summaryStats: {
          ...targetScan.summaryStats,
          severityCounts: { ...targetScan.summaryStats.severityCounts },
        },
      };

      const extraPatch = step.mutate ? step.mutate(updatedScan, st) : {};
      const ev: ScanEvent = {
        id: uid("ev"),
        scanId,
        timestamp: new Date().toISOString(),
        ...step.event,
      };

      saveState({
        ...st,
        ...extraPatch,
        scans: st.scans.map((sc) => (sc.id === scanId ? updatedScan : sc)),
        events: [...st.events, ev],
      });
    }, step.delayMs);

    timers.push(timer);
  });

  activeTimers.set(scanId, timers);
}
