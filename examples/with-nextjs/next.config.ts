import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Type checking is `pnpm typecheck` (tsc); one checker, one config.
  typescript: { ignoreBuildErrors: true },
  // The repository's own AGENTS.md is the operating manual; do not generate another.
  agentRules: false,
};

export default nextConfig;
