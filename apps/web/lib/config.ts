export const APP_CONFIG = {
  name: process.env.NEXT_PUBLIC_APP_NAME || "SentinelScan",
  tagline: "Vulnerability Scanning You Can Actually Trust: Deterministic, Proof-Verified Security Reporting",
  useMock: (process.env.NEXT_PUBLIC_USE_MOCK ?? "true") !== "false",
  apiBaseUrl:
    process.env.NEXT_PUBLIC_API_URL ||
    process.env.NEXT_PUBLIC_API_BASE_URL ||
    "http://localhost:8000/api/v1",
  version: "0.1.0-mvp",
};
