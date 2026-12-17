import type { Finding, Scan, DiscoveredAsset } from "./types";

export function generateMarkdownReport(
  scan: Scan,
  findings: Finding[],
  assets: DiscoveredAsset[]
): string {
  const counts = scan.summaryStats.severityCounts;
  const lines: string[] = [
    `# Security Assessment Report — ${scan.targetDomain}`,
    "",
    `> Generated deterministically by **SentinelScan** (Zero-AI · Proof-Verified DAST & ASM)`,
    "",
    `| Field | Value |`,
    `|---|---|`,
    `| **Target URL** | \`${scan.targetUrl}\` |`,
    `| **Scan Profile** | \`${scan.profile.toUpperCase()}\` |`,
    `| **Security Grade** | **${scan.riskGrade}** (${scan.riskScore}/100) |`,
    `| **Completed At** | ${scan.completedAt ?? scan.startedAt} |`,
    `| **Tech Stack** | ${scan.summaryStats.techStack.join(", ") || "N/A"} |`,
    `| **Attack Surface** | ${scan.summaryStats.subdomains} subdomains · ${scan.summaryStats.endpoints} endpoints · ${scan.summaryStats.jsFiles} JS bundles |`,
    "",
    `## Executive Severity Summary`,
    "",
    `- **Critical:** ${counts.critical}`,
    `- **High:** ${counts.high}`,
    `- **Medium:** ${counts.medium}`,
    `- **Low:** ${counts.low}`,
    `- **Info:** ${counts.info}`,
    "",
    `---`,
    "",
    `## Detailed Findings (${findings.length})`,
    "",
  ];

  findings.forEach((f, idx) => {
    lines.push(
      `### ${idx + 1}. [${f.severity.toUpperCase()}] ${f.title}`,
      "",
      `- **Confidence:** \`${f.confidence.toUpperCase()}\` — ${f.proofSignal}`,
      `- **CVSS 3.1:** \`${f.cvssScore}\` (\`${f.cvssVector}\`)`,
      `- **Classification:** ${f.cweId} · ${f.owaspCategory}`,
      `- **Affected URL:** \`${f.affectedUrl}\`${f.affectedParam ? ` (param: \`${f.affectedParam}\`)` : ""}`,
      `- **Detector Module:** \`${f.moduleId}\``,
      "",
      `#### Description`,
      f.description,
      "",
      `#### Impact`,
      f.impact,
      "",
      `#### Reproducible PoC (curl)`,
      "```bash",
      f.evidence.curlPoc,
      "```",
      "",
      `#### Redacted HTTP Request`,
      "```http",
      f.evidence.rawRequest,
      "```",
      "",
      `#### Redacted HTTP Response Excerpt`,
      "```http",
      f.evidence.rawResponse,
      "```",
      "",
      `#### Remediation`,
      f.remediationMd,
      "",
      `---`,
      ""
    );
  });

  if (assets.length > 0) {
    lines.push(`## Attack Surface Inventory (Top ${Math.min(assets.length, 25)})`, "");
    lines.push(`| Type | URL | Status | Source |`, `|---|---|---|---|`);
    assets.slice(0, 25).forEach((a) => {
      lines.push(`| ${a.assetType} | \`${a.url}\` | ${a.statusCode ?? "-"} | ${a.source} |`);
    });
  }

  return lines.join("\n");
}

export function generateSarifReport(scan: Scan, findings: Finding[]): string {
  const sarif = {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "SentinelScan",
            version: "0.1.0",
            informationUri: "https://sentinelscan.local",
            rules: findings.map((f) => ({
              id: f.moduleId,
              name: f.title,
              shortDescription: { text: f.title },
              properties: {
                cwe: f.cweId,
                cvss: f.cvssScore,
                severity: f.severity,
              },
            })),
          },
        },
        results: findings.map((f) => ({
          ruleId: f.moduleId,
          level:
            f.severity === "critical" || f.severity === "high"
              ? "error"
              : f.severity === "medium"
                ? "warning"
                : "note",
          message: { text: `${f.title} — ${f.proofSignal}` },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: f.affectedUrl },
              },
            },
          ],
          properties: {
            confidence: f.confidence,
            cvssScore: f.cvssScore,
            affectedParam: f.affectedParam,
            status: f.status,
          },
        })),
      },
    ],
  };
  return JSON.stringify(sarif, null, 2);
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
