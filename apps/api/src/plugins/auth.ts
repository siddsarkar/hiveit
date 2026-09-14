import { createHash, timingSafeEqual } from "node:crypto";
import type { FastifyRequest, onRequestAsyncHookHandler } from "fastify";
import { AuthenticationError, AuthorizationError, BadRequestError } from "../errors.ts";
import { hashApiKey, parseApiKeySecret } from "../modules/projects/api-keys.ts";
import type { ProjectRepository } from "../modules/projects/repository.ts";
import type { ApiKeyKind, Project } from "../modules/projects/types.ts";

export interface AuthContext {
  readonly projectId: string;
  /** null when the request was authorised by the admin token rather than a key. */
  readonly apiKeyId: string | null;
  readonly kind: ApiKeyKind;
}

/** The admin token names the project it wants to read through this header. */
export const PROJECT_HEADER = "x-hiveit-project";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

/** Constant-time check of a presented token against the configured admin token. */
export function createAdminTokenMatcher(expectedToken: string): (presented: string) => boolean {
  const expectedDigest = digest(expectedToken);
  // Comparing digests keeps the comparison constant-time regardless of length.
  return (presented) => timingSafeEqual(digest(presented), expectedDigest);
}

/** onRequest hook: the request must present the operator's admin token. */
export function requireAdminToken(expectedToken: string): onRequestAsyncHookHandler {
  const matches = createAdminTokenMatcher(expectedToken);
  return async function requireAdminTokenHook(request) {
    const presented = extractBearerToken(request);
    if (presented === null || !matches(presented)) {
      throw new AuthenticationError("Invalid admin token");
    }
  };
}

export interface ProjectReadAccessOptions {
  readonly authenticator: ApiKeyAuthenticator;
  readonly adminToken: string;
  /** Resolves a project id or throws NotFoundError. */
  readonly projects: { requireProject(id: string): Promise<Project> };
}

/**
 * onRequest hook for query endpoints: a read key scopes the request to its
 * own project, as `requireApiKey` does; the admin token may read any project
 * it names in the `x-hiveit-project` header. That is what the dashboard uses,
 * so an operator signs in once and switches projects without a key per
 * project. Ingestion never accepts the admin token: `/e` keeps `requireApiKey`.
 */
export function requireProjectRead(options: ProjectReadAccessOptions): onRequestAsyncHookHandler {
  const withReadKey = requireApiKey(options.authenticator, "read");
  const isAdminToken = createAdminTokenMatcher(options.adminToken);
  return async function requireProjectReadHook(request, reply) {
    const token = extractBearerToken(request);
    // A well-formed key secret is always treated as a key, so a key can never
    // be mistaken for the admin token or the other way round.
    if (token === null || parseApiKeySecret(token) !== null || !isAdminToken(token)) {
      await withReadKey.call(this, request, reply);
      return;
    }
    const header = request.headers[PROJECT_HEADER];
    const projectId = Array.isArray(header) ? header[0] : header;
    if (projectId === undefined || !UUID_PATTERN.test(projectId)) {
      throw new BadRequestError(
        `The admin token needs a project id in the ${PROJECT_HEADER} header`,
      );
    }
    const project = await options.projects.requireProject(projectId);
    request.auth = { projectId: project.id, apiKeyId: null, kind: "read" };
  };
}

/** For handlers behind requireApiKey: a missing context is a wiring bug, not a client error. */
export function getAuth(request: FastifyRequest): AuthContext {
  if (request.auth === null) {
    throw new Error("request.auth is not set; is requireApiKey registered on this route?");
  }
  return request.auth;
}
