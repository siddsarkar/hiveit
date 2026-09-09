import fastifyRateLimit from "@fastify/rate-limit";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { hashApiKey } from "../modules/projects/api-keys.ts";
import { extractBearerToken } from "./auth.ts";

export interface RateLimitRouteConfig {
  readonly max: number;
  readonly timeWindow: number;
}

/** Bucket key: bearer tokens are hashed so the limiter never holds secrets in memory. */
export function rateLimitKey(request: FastifyRequest): string {
  const token = extractBearerToken(request);
  return token === null ? `ip:${request.ip}` : `key:${hashApiKey(token)}`;
}

/**
 * Registered with `global: false`: only routes that opt in via
 * `config.rateLimit` are limited, keyed per API key (falling back to IP).
 * When exceeded the plugin sets `retry-after` and throws an error with
 * statusCode 429, which the error handler renders as `rate_limited`.
 */
export async function registerRateLimit(app: FastifyInstance): Promise<void> {
  await app.register(fastifyRateLimit, {
    global: false,
    keyGenerator: rateLimitKey,
  });
}
