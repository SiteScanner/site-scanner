import type {
  CoverageEntry,
  Finding,
  ModuleRun,
  PerformanceMetric,
  Scan,
  TestCaseResult,
} from "./types";

export interface HumanizedFinding {
  plainTitle: string;
  whatIsWrong: string;
  whyItMatters: string;
  recommendedAction: string;
  affectedArea: string;
}

export type PillarStatus =
  | "healthy"
  | "needs_attention"
  | "critical"
  | "not_tested"
  | "access_required";

export interface HealthPillar {
  id: string;
  label: string;
  description: string;
  status: PillarStatus;
  score: number | null;
  passedTests: number;
  failedTests: number;
  issueCount: number;
  note: string;
}

export interface ModuleGroup {
  id: string;
  label: string;
  description: string;
  modules: Array<{
    run: ModuleRun;
    plainName: string;
    plainDesc: string;
    testsTotal: number;
    testsPassed: number;
    testsFailed: number;
    findings: Finding[];
  }>;
}

export function getHealthVerdict(score: number, criticalCount: number, highCount: number): {
  label: string;
  summary: string;
  tone: "good" | "warn" | "bad";
} {
  if (criticalCount > 0 || score < 50) {
    return {
      label: "Needs Immediate Attention",
      summary:
        "We found important issues that can affect how visitors use your website or protect their data. Focus on the top priority fixes first.",
      tone: "bad",
    };
  }
  if (highCount > 0 || score < 80) {
    return {
      label: "Fair — Some Issues Found",
      summary:
        "Most core parts of your website are working, but a few reliability, speed, or security improvements should be scheduled soon.",
      tone: "warn",
    };
  }
  return {
    label: "Healthy & Working Well",
    summary:
      "Your website passed the majority of automated quality checks with minimal issues detected.",
    tone: "good",
  };
}

export function humanizeAffectedUrl(url: string): string {
  if (!url) return "Website homepage";
  if (url.startsWith("db://")) return "Connected Staging Database";
  if (url.startsWith("dns://")) return `Domain DNS (${url.replace("dns://", "")})`;
  try {
    const parsed = new URL(url);
    const path = parsed.pathname === "/" ? "Homepage (/)" : parsed.pathname;
    return parsed.search ? `${path}${parsed.search.slice(0, 40)}` : path;
  } catch {
    return url;
  }
}

/**
 * Translates technical QA / backend findings into clear, non-technical language
 * for website owners while keeping all raw technical details available separately.
 */
export function humanizeFinding(f: Finding): HumanizedFinding {
  const t = f.title.toLowerCase();
  const area = humanizeAffectedUrl(f.affectedUrl);

  if (t.includes("http 500") || t.includes("http 502") || t.includes("http 503") || t.includes("crashes")) {
    return {
      plainTitle: "A page or feature ran into an internal website error",
      whatIsWrong: `When we tested ${area}, the website's server failed to process the request properly.`,
      whyItMatters:
        "Visitors trying to use this feature may see an error screen or be unable to complete their action.",
      recommendedAction:
        "Share the technical details below with your developer so they can fix the server error and handle unexpected inputs safely.",
      affectedArea: area,
    };
  }
  if (t.includes("regression") && t.includes("page load")) {
    return {
      plainTitle: "Your website is loading slower than it did in an earlier check",
      whatIsWrong:
        "The homepage took longer than the 6-second target to finish loading in a real browser.",
      whyItMatters:
        "Slow pages frustrate visitors, reduce conversions, and hurt search engine rankings.",
      recommendedAction:
        "Review large images, third-party scripts, and server caching to speed up initial page loads.",
      affectedArea: area,
    };
  }
  if (t.includes("failed network request")) {
    return {
      plainTitle: "Some files or background requests failed to load",
      whatIsWrong:
        "While opening your website in a real browser, one or more background files, images, or scripts returned an error.",
      whyItMatters:
        "Missing files can cause broken buttons, missing graphics, or incomplete features for visitors.",
      recommendedAction:
        "Check the technical network list below and restore or remove the broken links/assets.",
      affectedArea: area,
    };
  }
  if (t.includes("console error") || t.includes("javascript runtime")) {
    return {
      plainTitle: "The browser reported script errors while loading your site",
      whatIsWrong:
        "One or more scripts running on your website produced errors inside the browser.",
      whyItMatters:
        "Script errors can silently break interactive elements like forms, menus, or popups.",
      recommendedAction:
        "Ask your developer to inspect the captured browser console log and fix the failing script.",
      affectedArea: area,
    };
  }
  if (t.includes("broken internal link") || t.includes("broken media") || t.includes("js/css asset")) {
    return {
      plainTitle: "A link, image, or design file on your site is broken",
      whatIsWrong: `A resource referenced on your website (${area}) could not be found.`,
      whyItMatters:
        "Dead links and missing images make a website look unmaintained and interrupt customer journeys.",
      recommendedAction:
        "Update the link to a working page or re-upload the missing image/file.",
      affectedArea: area,
    };
  }
  if (t.includes("mobile horizontal overflow")) {
    return {
      plainTitle: "Content spills off the screen on mobile phones",
      whatIsWrong:
        "When viewed on a standard mobile screen, parts of the page are wider than the screen and force sideways scrolling.",
      whyItMatters:
        "Mobile visitors may struggle to read text or tap buttons comfortably.",
      recommendedAction:
        "Adjust wide images, tables, or containers so they fit within mobile screen widths.",
      affectedArea: area,
    };
  }
  if (t.includes("cors")) {
    return {
      plainTitle: "Other websites may be allowed to read private data from your site",
      whatIsWrong: `Your server's cross-site sharing rules on ${area} are overly permissive.`,
      whyItMatters:
        "If users are logged in, untrusted external websites could potentially read their account information.",
      recommendedAction:
        "Restrict cross-origin access to only your own trusted website domains.",
      affectedArea: area,
    };
  }
  if (t.includes("security header")) {
    return {
      plainTitle: "Recommended browser safety protections are missing",
      whatIsWrong:
        "Your website is not sending a few standard browser protection settings (such as clickjacking or HTTPS enforcement headers).",
      whyItMatters:
        "Adding these headers gives visitors extra protection against common browser-based attacks.",
      recommendedAction:
        "Enable the recommended security headers in your hosting panel, CDN, or web server configuration.",
      affectedArea: area,
    };
  }
  if (t.includes("xml-rpc")) {
    return {
      plainTitle: "An older WordPress remote-access feature is still turned on",
      whatIsWrong:
        "WordPress XML-RPC (/xmlrpc.php) is publicly active on your website.",
      whyItMatters:
        "Automated bots frequently target this legacy endpoint to guess passwords or slow down your site.",
      recommendedAction:
        "Disable XML-RPC in your WordPress security plugin or hosting firewall if you do not use it.",
      affectedArea: area,
    };
  }
  if (t.includes("pagination") || t.includes("limit parameter")) {
    return {
      plainTitle: "Page-size or pagination controls are not working as expected",
      whatIsWrong: `When requesting a limited number of items from ${area}, the website ignored the limit or returned overlapping items.`,
      whyItMatters:
        "Visitors browsing lists may see duplicate items or experience slow loading as your data grows.",
      recommendedAction:
        "Ensure list endpoints respect page size limits and sort results consistently across pages.",
      affectedArea: area,
    };
  }
  if (t.includes("monetary total") || t.includes("negative business value")) {
    return {
      plainTitle: "A calculation or business number returned an unexpected value",
      whatIsWrong: `Data returned from ${area} failed an automated accuracy check (such as a mismatched total or negative stock/price).`,
      whyItMatters:
        "Incorrect totals or inventory values directly affect customer trust and billing accuracy.",
      recommendedAction:
        "Verify the backend calculation formula and add server-side validation rules.",
      affectedArea: area,
    };
  }
  if (t.includes("cache-control") || t.includes("compression") || t.includes("slow endpoint")) {
    return {
      plainTitle: "Website speed or caching can be improved",
      whatIsWrong: f.description,
      whyItMatters:
        "Better caching and compression make pages feel faster and reduce server load.",
      recommendedAction: f.remediationMd,
      affectedArea: area,
    };
  }
  if (t.includes("rate-limit")) {
    return {
      plainTitle: "Automated traffic limits are not advertised on your API",
      whatIsWrong:
        "Your website's data endpoints do not show standard rate-limiting headers.",
      whyItMatters:
        "Without traffic limits, automated scripts could overload your server.",
      recommendedAction:
        "Configure rate limiting at your hosting provider, CDN, or API gateway.",
      affectedArea: area,
    };
  }
  if (t.includes("missing primary key") || t.includes("unindexed foreign key")) {
    return {
      plainTitle: "Some database tables need structural or speed improvements",
      whatIsWrong: f.description,
      whyItMatters:
        "Missing keys or indexes can lead to duplicate records or slow pages as your database grows.",
      recommendedAction: f.remediationMd,
      affectedArea: area,
    };
  }

  return {
    plainTitle: f.title,
    whatIsWrong: f.description || f.proofSignal,
    whyItMatters: f.impact || "This issue may affect website reliability, user experience, or data safety.",
    recommendedAction: f.remediationMd || "Review the technical evidence below and apply the recommended fix.",
    affectedArea: area,
  };
}

/**
 * Computes 6 honest Website Health Categories strictly from real scan results.
 * Never fabricates a 100% score for untested categories.
 */
export function computeHealthPillars(
  scan: Scan,
  findings: Finding[],
  testCases: TestCaseResult[],
  coverage: CoverageEntry[],
  performance: PerformanceMetric[]
): HealthPillar[] {
  const specs: Array<{
    id: string;
    label: string;
    description: string;
    tcCats: string[];
    modIds: string[];
    covCats: string[];
  }> = [
    {
      id: "functionality",
      label: "Functionality",
      description: "Links, pages, APIs, search, pagination & core features",
      tcCats: ["functional", "api", "pagination", "search", "boundary", "workflow", "negative"],
      modIds: ["recon_spa_crawler", "api_functional_qa", "search_retrieval_qa", "boundary_edge_qa", "workflow_auth_audit", "exploratory_negative_qa"],
      covCats: ["discovery", "api", "search", "boundary", "workflow", "functional"],
    },
    {
      id: "performance",
      label: "Performance",
      description: "Page load speed, server response times & caching",
      tcCats: ["performance", "cache"],
      modIds: ["performance_reliability", "cache_sync_qa", "backend_qa_deep"],
      covCats: ["performance", "cache"],
    },
    {
      id: "security",
      label: "Security",
      description: "HTTPS, browser headers, cookies, CORS & data protection",
      tcCats: ["auth"],
      modIds: ["tls_security_headers", "cookie_session_flags", "cors_misconfig", "exposed_files_leak", "js_secret_miner", "dns_email_hygiene"],
      covCats: ["authentication"],
    },
    {
      id: "reliability",
      label: "Reliability",
      description: "Error handling, stability under load & regression checks",
      tcCats: ["error_handling", "network", "regression", "idempotency"],
      modIds: ["api_health_audit", "regression_runner_qa", "state_transition_qa"],
      covCats: ["regression", "state_transition", "negative"],
    },
    {
      id: "data_backend",
      label: "Data & Backend",
      description: "Calculations, data consistency, schemas & database health",
      tcCats: ["database", "business_logic", "contract", "timezone"],
      modIds: ["database_integrity", "business_logic_qa", "data_consistency_qa", "schema_contract_qa", "datetime_timezone_qa"],
      covCats: ["database", "business_logic", "data_consistency", "contract", "timezone"],
    },
    {
      id: "ux",
      label: "User Experience",
      description: "Real browser rendering, console health, images & mobile layout",
      tcCats: ["frontend", "responsive", "file_media", "ui_backend"],
      modIds: ["browser_functional_qa"],
      covCats: ["frontend"],
    },
  ];

  const executedModIds = new Set(scan.moduleRuns.map((m) => m.moduleId));

  return specs.map((spec) => {
    const relTcs = testCases.filter((tc) => spec.tcCats.includes(tc.category));
    const relFindings = findings.filter((f) => spec.modIds.includes(f.moduleId));
    const relCov = coverage.filter((c) => spec.covCats.includes(c.category));
    const ranAnyModule = spec.modIds.some((id) => executedModIds.has(id));

    const passedTests = relTcs.filter((t) => t.status === "passed").length;
    const failedTests = relTcs.filter((t) => t.status === "failed").length;
    const hasPerfData = spec.id === "performance" && performance.length > 0;

    // Check if everything in this pillar required additional access or wasn't tested
    const allRequiresAccess =
      relTcs.length === 0 &&
      relFindings.length === 0 &&
      !hasPerfData &&
      relCov.length > 0 &&
      relCov.every((c) => c.status === "requires_access" || c.status === "not_discovered");

    if (allRequiresAccess) {
      return {
        id: spec.id,
        label: spec.label,
        description: spec.description,
        status: "access_required",
        score: null,
        passedTests: 0,
        failedTests: 0,
        issueCount: 0,
        note: "Requires optional credentials, API spec, or staging database access.",
      };
    }

    if (!ranAnyModule && relTcs.length === 0 && relFindings.length === 0 && !hasPerfData) {
      return {
        id: spec.id,
        label: spec.label,
        description: spec.description,
        status: "not_tested",
        score: null,
        passedTests: 0,
        failedTests: 0,
        issueCount: 0,
        note: "Not included in this scan profile.",
      };
    }

    // Honest penalty-based pillar score from real findings + failed tests
    let penalty = 0;
    for (const f of relFindings) {
      if (f.severity === "critical") penalty += 35;
      else if (f.severity === "high") penalty += 20;
      else if (f.severity === "medium") penalty += 10;
      else if (f.severity === "low") penalty += 4;
      else penalty += 1;
    }
    penalty += failedTests * 6;
    const score = Math.max(10, Math.min(100, 100 - penalty));

    const hasCritOrHigh = relFindings.some(
      (f) => f.severity === "critical" || f.severity === "high"
    );
    const status: PillarStatus =
      hasCritOrHigh || score < 55
        ? "critical"
        : relFindings.length > 0 || failedTests > 0 || score < 85
          ? "needs_attention"
          : "healthy";

    const note =
      relFindings.length === 0 && failedTests === 0
        ? passedTests > 0
          ? `All ${passedTests} automated check(s) passed.`
          : "No issues detected in executed checks."
        : `${relFindings.length} issue(s) found${failedTests > 0 ? ` · ${failedTests} failed check(s)` : ""}.`;

    return {
      id: spec.id,
      label: spec.label,
      description: spec.description,
      status,
      score,
      passedTests,
      failedTests,
      issueCount: relFindings.length,
      note,
    };
  });
}

const MODULE_PLAIN_COPY: Record<string, { name: string; desc: string; group: string }> = {
  recon_spa_crawler: { name: "Website Pages & Links Check", desc: "Explores pages, menus, forms, and images to catch dead links.", group: "ux" },
  browser_functional_qa: { name: "Real Browser & Mobile Check", desc: "Opens your site in Chrome on desktop & mobile to catch layout, script, and loading issues.", group: "ux" },
  api_functional_qa: { name: "Core Feature & API Check", desc: "Verifies backend data endpoints return valid, accurate responses.", group: "func" },
  backend_qa_deep: { name: "Page Delivery, 404 & Asset Check", desc: "Checks error pages, broken CSS/JS files, compression, and CMS hygiene.", group: "func" },
  search_retrieval_qa: { name: "Search & Page-List Check", desc: "Tests search queries and multi-page lists for errors or duplicates.", group: "func" },
  boundary_edge_qa: { name: "Unusual Input & Edge-Case Check", desc: "Sends tricky or extreme inputs to make sure the site handles them safely.", group: "func" },
  workflow_auth_audit: { name: "User Journey & Redirect Check", desc: "Verifies redirects and login-protected areas behave properly.", group: "func" },
  exploratory_negative_qa: { name: "Unexpected Request Handling", desc: "Checks how the server reacts to unusual browser or client requests.", group: "func" },
  regression_runner_qa: { name: "Change & Regression Check", desc: "Compares this scan against earlier runs to spot newly broken features.", group: "func" },
  database_integrity: { name: "Database Structure Check", desc: "Reviews table keys and indexes when a staging database is connected.", group: "data" },
  business_logic_qa: { name: "Calculations & Business Rules", desc: "Checks totals, prices, stock numbers, and duplicate IDs.", group: "data" },
  state_transition_qa: { name: "Record Status & Consistency", desc: "Checks for contradictory statuses or deleted items appearing in active lists.", group: "data" },
  data_consistency_qa: { name: "Displayed Data & Math Accuracy", desc: "Checks visible pages for broken text artifacts and pagination math.", group: "data" },
  schema_contract_qa: { name: "Data Format Consistency", desc: "Ensures lists return consistent data types across every item.", group: "data" },
  datetime_timezone_qa: { name: "Clock, Date & Timezone Check", desc: "Checks server clock sync and consistent date/timezone formatting.", group: "data" },
  performance_reliability: { name: "Speed & Traffic Stability", desc: "Measures real response times (P50–P99) under light concurrent traffic.", group: "perf" },
  cache_sync_qa: { name: "Caching & Page Freshness", desc: "Verifies browser/CDN caching headers so pages stay fast and private.", group: "perf" },
  api_health_audit: { name: "Server Stability & Error Logs", desc: "Checks for server crashes, leaked debug traces, and traffic limits.", group: "perf" },
  tls_security_headers: { name: "HTTPS, SSL & Browser Protections", desc: "Checks SSL certificate validity, HTTPS redirects, and browser safety headers.", group: "sec" },
  cookie_session_flags: { name: "Login Cookie Safety", desc: "Verifies cookies use recommended browser protection flags.", group: "sec" },
  cors_misconfig: { name: "Cross-Site Data Sharing Rules", desc: "Checks whether external websites can read data from your server.", group: "sec" },
  exposed_files_leak: { name: "Private Config & File Exposure", desc: "Checks that internal config files or developer docs are not accidentally public.", group: "sec" },
  js_secret_miner: { name: "Public Script Secret Check", desc: "Scans public JavaScript files for accidentally exposed API keys.", group: "sec" },
  dns_email_hygiene: { name: "Domain & Email Spoofing Protection", desc: "Checks DNS SPF and DMARC records that protect your domain's email.", group: "sec" },
};

export function groupModulesForReport(
  moduleRuns: ModuleRun[],
  findings: Finding[],
  testCases: TestCaseResult[]
): ModuleGroup[] {
  const groupDefs = [
    { id: "ux", label: "Website Discovery & User Experience", description: "How real visitors experience your pages, links, images, and mobile layout." },
    { id: "func", label: "Functionality, Search & Workflows", description: "Whether core features, APIs, edge cases, and user journeys work as expected." },
    { id: "data", label: "Data Accuracy & Backend Logic", description: "Calculations, data consistency, timestamps, and database health." },
    { id: "perf", label: "Speed, Caching & Reliability", description: "Response times under traffic, caching behavior, and server stability." },
    { id: "sec", label: "Security & Visitor Trust", description: "HTTPS encryption, safe cookies, browser protections, and private file safety." },
  ];

  return groupDefs
    .map((gd) => {
      const mods = moduleRuns
        .filter((run) => (MODULE_PLAIN_COPY[run.moduleId]?.group ?? "func") === gd.id)
        .map((run) => {
          const meta = MODULE_PLAIN_COPY[run.moduleId];
          const modTcs = testCases.filter((t) => t.engineId === run.moduleId);
          const modFindings = findings.filter((f) => f.moduleId === run.moduleId);
          return {
            run,
            plainName: meta?.name ?? run.name,
            plainDesc: meta?.desc ?? run.triggerReason,
            testsTotal: modTcs.length,
            testsPassed: modTcs.filter((t) => t.status === "passed").length,
            testsFailed: modTcs.filter((t) => t.status === "failed").length,
            findings: modFindings,
          };
        });
      return { ...gd, modules: mods };
    })
    .filter((g) => g.modules.length > 0);
}
