import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { generateApiKey } from "../modules/projects/api-keys.ts";
import type { ProjectRepository } from "../modules/projects/repository.ts";
import type { ApiKey } from "../modules/projects/types.ts";
import { createApiKeyAuthenticator } from "./auth.ts";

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
