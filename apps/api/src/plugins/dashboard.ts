import { statSync } from "node:fs";
import { resolve } from "node:path";
import fastifyStatic from "@fastify/static";
import type { FastifyInstance, FastifyRequest } from "fastify";

/** Everything under this prefix belongs to the API. */
const API_PREFIX = "/api/";

/** Exact paths the API owns outside that prefix. */
const API_PATHS = new Set(["/e", "/health", "/ready", "/metrics"]);

export function isApiPath(url: string): boolean {
  const path = url.split("?")[0] ?? url;
  return path.startsWith(API_PREFIX) || API_PATHS.has(path);
}

export function wantsDashboardPage(request: FastifyRequest): boolean {
  return request.method === "GET" && !isApiPath(request.url);
}

/** Resolves and checks the export directory so a bad path fails at boot, not on first request. */
export function resolveDashboardDir(dir: string): string {
  const absolute = resolve(dir);
  let stats: ReturnType<typeof statSync>;
  try {
    stats = statSync(absolute);
  } catch (cause) {
    throw new Error(`HIVEIT_DASHBOARD_DIR ${absolute} does not exist`, { cause });
  }
  if (!stats.isDirectory()) {
    throw new Error(`HIVEIT_DASHBOARD_DIR ${absolute} is not a directory`);
  }
  try {
    statSync(resolve(absolute, "index.html"));
  } catch (cause) {
    throw new Error(`HIVEIT_DASHBOARD_DIR ${absolute} has no index.html; is it a built export?`, {
      cause,
    });
  }
  return absolute;
}

/**
 * Serves the dashboard's static export from the same origin as the API, so
 * the browser needs no CORS and the write/read keys never cross domains.
 * Pages are `<route>/index.html` (Next.js `trailingSlash`); `/explorer` is
 * redirected to `/explorer/`. Unknown pages get the export's own 404 page
 * (see the not-found handler in error-handler.ts).
 */
export async function registerDashboard(app: FastifyInstance, dir: string): Promise<void> {
  await app.register(fastifyStatic, {
    root: dir,
    prefix: "/",
    index: ["index.html"],
    redirect: true,
    // Set per file below: hashed assets are immutable, HTML must revalidate.
    cacheControl: false,
    setHeaders(reply, filePath) {
      // Next.js fingerprints everything under _next/static, so it can be cached forever.
      const isHashedAsset = filePath.replaceAll("\\", "/").includes("/_next/static/");
      reply.header(
        "cache-control",
        isHashedAsset ? "public, max-age=31536000, immutable" : "no-cache",
      );
    },
  });
}

/** Content security policy for the exported dashboard. Next.js needs inline scripts/styles. */
export const DASHBOARD_CSP_DIRECTIVES = {
  "default-src": ["'self'"],
  "script-src": ["'self'", "'unsafe-inline'"],
  "style-src": ["'self'", "'unsafe-inline'"],
  "img-src": ["'self'", "data:"],
  "font-src": ["'self'", "data:"],
  "connect-src": ["'self'"],
  "frame-ancestors": ["'none'"],
  "base-uri": ["'self'"],
  "form-action": ["'self'"],
  "object-src": ["'none'"],
  // Helmet adds this by default; a self-hosted instance may legitimately run
  // on plain HTTP inside a private network, where upgrading breaks every asset.
  "upgrade-insecure-requests": null,
};
