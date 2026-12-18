import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  output: "standalone",
  // Lets a second dev server (e.g. demo-data mode) run with its own build cache.
  distDir: process.env.NEXT_DIST_DIR || ".next",
};

export default nextConfig;
