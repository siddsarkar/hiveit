import { randomUUID } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import { describe, expect, it, vi } from "vitest";
import {
  AuthenticationError,
  AuthorizationError,
  BadRequestError,
  NotFoundError,
} from "../errors.ts";
import { generateApiKey } from "../modules/projects/api-keys.ts";
import type { ProjectRepository } from "../modules/projects/repository.ts";
import type { ApiKey, Project } from "../modules/projects/types.ts";
import { createApiKeyAuthenticator, PROJECT_HEADER, requireProjectRead } from "./auth.ts";

function repositoryWith(keys: ReadonlyMap<string, ApiKey>) {
  const findActiveApiKeyByHash = vi.fn(async (hash: string) => keys.get(hash) ?? null);
  const repository = { findActiveApiKeyByHash } as unknown as ProjectRepository;
  return { repository, findActiveApiKeyByHash };
}

function storedKey(kind: "write" | "read"): { secret: string; hash: string; record: ApiKey } {
  const generated = generateApiKey(kind);
  return {
    secret: generated.secret,
    hash: generated.hash,
    record: {
      id: randomUUID(),
      projectId: randomUUID(),
      kind,
      name: "k",
      keyPrefix: generated.prefix,
      createdAt: new Date(),
      revokedAt: null,
    },
  };
}

describe("createApiKeyAuthenticator", () => {
  it("resolves a known key to its project and caches the lookup", async () => {
    const key = storedKey("write");
    const { repository, findActiveApiKeyByHash } = repositoryWith(
      new Map([[key.hash, key.record]]),
    );
    const authenticator = createApiKeyAuthenticator(repository, { ttlMs: 1000 });

    const first = await authenticator.authenticate(key.secret);
    const second = await authenticator.authenticate(key.secret);

    expect(first).toEqual({
      projectId: key.record.projectId,
      apiKeyId: key.record.id,
      kind: "write",
    });
    expect(second).toEqual(first);
    expect(findActiveApiKeyByHash).toHaveBeenCalledTimes(1);
  });

  it("caches misses so unknown keys do not hit the database repeatedly", async () => {
    const unknown = generateApiKey("read").secret;
    const { repository, findActiveApiKeyByHash } = repositoryWith(new Map());
    const authenticator = createApiKeyAuthenticator(repository, { ttlMs: 1000 });

    expect(await authenticator.authenticate(unknown)).toBeNull();
    expect(await authenticator.authenticate(unknown)).toBeNull();
    expect(findActiveApiKeyByHash).toHaveBeenCalledTimes(1);
  });

  it("never queries for structurally invalid secrets", async () => {
    const { repository, findActiveApiKeyByHash } = repositoryWith(new Map());
    const authenticator = createApiKeyAuthenticator(repository, { ttlMs: 1000 });
    expect(await authenticator.authenticate("nope")).toBeNull();
    expect(findActiveApiKeyByHash).not.toHaveBeenCalled();
  });

  it("re-queries after the ttl and after explicit invalidation", async () => {
    const key = storedKey("read");
    const { repository, findActiveApiKeyByHash } = repositoryWith(
      new Map([[key.hash, key.record]]),
    );
    let clock = 0;
    const authenticator = createApiKeyAuthenticator(repository, { ttlMs: 100, now: () => clock });

    await authenticator.authenticate(key.secret);
    clock = 99;
    await authenticator.authenticate(key.secret);
    expect(findActiveApiKeyByHash).toHaveBeenCalledTimes(1);

    clock = 100;
    await authenticator.authenticate(key.secret);
    expect(findActiveApiKeyByHash).toHaveBeenCalledTimes(2);

    authenticator.invalidate(key.hash);
    await authenticator.authenticate(key.secret);
    expect(findActiveApiKeyByHash).toHaveBeenCalledTimes(3);
  });

  it("bounds the cache, evicting the oldest entry first", async () => {
    const keys = [storedKey("read"), storedKey("read"), storedKey("read")];
    const { repository, findActiveApiKeyByHash } = repositoryWith(
      new Map(keys.map((key) => [key.hash, key.record])),
    );
    const authenticator = createApiKeyAuthenticator(repository, { ttlMs: 1000, maxEntries: 2 });

    for (const key of keys) {
      await authenticator.authenticate(key.secret);
    }
    expect(findActiveApiKeyByHash).toHaveBeenCalledTimes(3);

    await authenticator.authenticate(keys[0]?.secret ?? "");
    expect(findActiveApiKeyByHash).toHaveBeenCalledTimes(4);
    await authenticator.authenticate(keys[2]?.secret ?? "");
    expect(findActiveApiKeyByHash).toHaveBeenCalledTimes(4);
  });

  it("reports the kind stored in the database, not the one in the prefix", async () => {
    const key = storedKey("write");
    const { repository } = repositoryWith(
      new Map([[key.hash, { ...key.record, kind: "read" as const }]]),
    );
    const authenticator = createApiKeyAuthenticator(repository, { ttlMs: 1000 });
    expect((await authenticator.authenticate(key.secret))?.kind).toBe("read");
  });
});

describe("requireProjectRead", () => {
  const adminToken = "a".repeat(40);
  const project: Project = { id: randomUUID(), name: "Acme", createdAt: new Date() };

  function hookWith(keys: ReadonlyMap<string, ApiKey>) {
    const { repository } = repositoryWith(keys);
    const requireProject = vi.fn(async (id: string) => {
      if (id !== project.id) {
        throw new NotFoundError("Project not found");
      }
      return project;
    });
    const hook = requireProjectRead({
      authenticator: createApiKeyAuthenticator(repository, { ttlMs: 1000 }),
      adminToken,
      projects: { requireProject },
    });
    return { hook, requireProject };
  }

  async function run(
    hook: ReturnType<typeof requireProjectRead>,
    headers: Record<string, string | string[]>,
  ) {
    const request = { headers, auth: null } as unknown as FastifyRequest;
    await hook.call({} as never, request, {} as FastifyReply);
    return request.auth;
  }

  it("scopes a read key to its own project, ignoring any project header", async () => {
    const key = storedKey("read");
    const { hook, requireProject } = hookWith(new Map([[key.hash, key.record]]));
    const auth = await run(hook, {
      authorization: `Bearer ${key.secret}`,
      [PROJECT_HEADER]: project.id,
    });
    expect(auth).toEqual({
      projectId: key.record.projectId,
      apiKeyId: key.record.id,
      kind: "read",
    });
    expect(requireProject).not.toHaveBeenCalled();
  });

  it("refuses a write key and an unknown key exactly as the key hook does", async () => {
    const write = storedKey("write");
    const { hook } = hookWith(new Map([[write.hash, write.record]]));
    await expect(run(hook, { authorization: `Bearer ${write.secret}` })).rejects.toBeInstanceOf(
      AuthorizationError,
    );
    await expect(
      run(hook, { authorization: `Bearer ${generateApiKey("read").secret}` }),
    ).rejects.toBeInstanceOf(AuthenticationError);
    await expect(run(hook, {})).rejects.toBeInstanceOf(AuthenticationError);
    await expect(run(hook, { authorization: "Bearer not-a-token" })).rejects.toBeInstanceOf(
      AuthenticationError,
    );
  });

  it("lets the admin token read the project named in the header", async () => {
    const { hook, requireProject } = hookWith(new Map());
    const auth = await run(hook, {
      authorization: `Bearer ${adminToken}`,
      [PROJECT_HEADER]: project.id,
    });
    expect(auth).toEqual({ projectId: project.id, apiKeyId: null, kind: "read" });
    expect(requireProject).toHaveBeenCalledWith(project.id);
  });

  it("requires a well-formed project id with the admin token", async () => {
    const { hook, requireProject } = hookWith(new Map());
    await expect(run(hook, { authorization: `Bearer ${adminToken}` })).rejects.toBeInstanceOf(
      BadRequestError,
    );
    await expect(
      run(hook, { authorization: `Bearer ${adminToken}`, [PROJECT_HEADER]: "acme" }),
    ).rejects.toBeInstanceOf(BadRequestError);
    expect(requireProject).not.toHaveBeenCalled();
  });

  it("reports an unknown project as not found", async () => {
    const { hook } = hookWith(new Map());
    await expect(
      run(hook, { authorization: `Bearer ${adminToken}`, [PROJECT_HEADER]: randomUUID() }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("does not accept a near miss of the admin token", async () => {
    const { hook } = hookWith(new Map());
    await expect(
      run(hook, { authorization: `Bearer ${adminToken}b`, [PROJECT_HEADER]: project.id }),
    ).rejects.toBeInstanceOf(AuthenticationError);
  });
});
