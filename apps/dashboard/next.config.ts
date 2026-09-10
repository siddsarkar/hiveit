import type { NextConfig } from "next";

/**
 * Static export: the API container serves `out/` from its own origin, so
 * there is no Node server for the dashboard and no CORS. `trailingSlash`
 * gives every route a `<route>/index.html`, which is what a static file
 * server can resolve.
 */
const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  reactStrictMode: true,
  images: { unoptimized: true },
  // Type checking is `pnpm typecheck` (tsc); one checker, one config.
  typescript: { ignoreBuildErrors: true },
};

export default nextConfig;
