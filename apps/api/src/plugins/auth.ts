import { createHash, timingSafeEqual } from "node:crypto";
import type { FastifyRequest, onRequestAsyncHookHandler } from "fastify";
import { AuthenticationError, AuthorizationError } from "../errors.ts";
import { hashApiKey, parseApiKeySecret } from "../modules/projects/api-keys.ts";
import type { ProjectRepository } from "../modules/projects/repository.ts";
import type { ApiKeyKind } from "../modules/projects/types.ts";

export interface AuthContext {
  readonly projectId: string;
  readonly apiKeyId: string;
  readonly kind: ApiKeyKind;
}

declare module "fastify" {
  interface FastifyRequest {
    auth: AuthContext | null;
  }
}

export interface ApiKeyAuthenticator {
  authenticate(secret: string): Promise<AuthContext | null>;
  /** Drop a cached decision, e.g. right after a key is revoked. */
  invalidate(keyHash: string): void;
}

interface AuthenticatorOptions {
  readonly ttlMs: number;
  /** Upper bound on cached entries; oldest entries are evicted first. */
  readonly maxEntries?: number;
  readonly now?: () => number;
}

interface CacheEntry {
  readonly value: AuthContext | null;
  readonly expiresAt: number;
}

const DEFAULT_MAX_CACHE_ENTRIES = 10_000;

/**
 * Resolves API key secrets to their project, caching both hits and misses for
 * a short TTL so ingestion does not touch Postgres on every request. Misses
 * are cached too so a flood of invalid keys cannot become a database flood.
 */
export function createApiKeyAuthenticator(
  repository: ProjectRepository,
  options: AuthenticatorOptions,
): ApiKeyAuthenticator {
  const cache = new Map<string, CacheEntry>();
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_CACHE_ENTRIES;
  const now = options.now ?? Date.now;

  function remember(keyHash: string, value: AuthContext | null): void {
    if (cache.size >= maxEntries) {
      const oldest = cache.keys().next();
      if (!oldest.done) {
        cache.delete(oldest.value);
      }
    }
    cache.set(keyHash, { value, expiresAt: now() + options.ttlMs });
  }

  return {
    async authenticate(secret) {
      if (parseApiKeySecret(secret) === null) {
        return null;
      }
      const keyHash = hashApiKey(secret);
      const cached = cache.get(keyHash);
      if (cached !== undefined && cached.expiresAt > now()) {
        return cached.value;
      }
      const record = await repository.findActiveApiKeyByHash(keyHash);
      // The prefix encodes the kind; trust the database, not the prefix.
      const context: AuthContext | null =
        record === null
          ? null
          : { projectId: record.projectId, apiKeyId: record.id, kind: record.kind };
      remember(keyHash, context);
      return context;
    },
    invalidate(keyHash) {
      cache.delete(keyHash);
    },
  };
}

export function extractBearerToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (typeof header !== "string") {
    return null;
  }
  const parts = header.trim().split(/\s+/);
  const [scheme, token] = parts;
  if (parts.length !== 2 || scheme === undefined || token === undefined) {
    return null;
  }
  return scheme.toLowerCase() === "bearer" ? token : null;
}

/** onRequest hook: the request must carry a valid, unrevoked key of the given kind. */
export function requireApiKey(
  authenticator: ApiKeyAuthenticator,
  kind: ApiKeyKind,
): onRequestAsyncHookHandler {
  return async function requireApiKeyHook(request) {
    const secret = extractBearerToken(request);
    if (secret === null) {
      throw new AuthenticationError("Missing API key");
    }
    const context = await authenticator.authenticate(secret);
    if (context === null) {
      throw new AuthenticationError("Invalid API key");
    }
    if (context.kind !== kind) {
      throw new AuthorizationError(`This endpoint requires a ${kind} key`);
    }
    request.auth = context;
  };
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/** onRequest hook: the request must present the operator's admin token. */
export function requireAdminToken(expectedToken: string): onRequestAsyncHookHandler {
  const expectedDigest = digest(expectedToken);
  return async function requireAdminTokenHook(request) {
    const presented = extractBearerToken(request);
    // Comparing digests keeps the comparison constant-time regardless of length.
    if (presented === null || !timingSafeEqual(digest(presented), expectedDigest)) {
      throw new AuthenticationError("Invalid admin token");
    }
  };
}

/** For handlers behind requireApiKey: a missing context is a wiring bug, not a client error. */
export function getAuth(request: FastifyRequest): AuthContext {
  if (request.auth === null) {
    throw new Error("request.auth is not set; is requireApiKey registered on this route?");
  }
  return request.auth;
}
