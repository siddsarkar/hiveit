import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MigrationError } from "../../src/infra/migrations/files.ts";
import { runPostgresMigrations } from "../../src/infra/postgres/migrate.ts";
import { generateApiKey } from "../../src/modules/projects/api-keys.ts";
import { PostgresProjectRepository } from "../../src/modules/projects/postgres-repository.ts";
import type { NewApiKey } from "../../src/modules/projects/types.ts";
import { createTemporaryPostgres, silentLogger, type TemporaryPostgres } from "./helpers.ts";

function newKey(kind: "write" | "read", name = `${kind} key`): NewApiKey {
  const generated = generateApiKey(kind);
  return { id: randomUUID(), kind, name, keyHash: generated.hash, keyPrefix: generated.prefix };
}

describe("PostgresProjectRepository", () => {
  let database: TemporaryPostgres;
  let repository: PostgresProjectRepository;

  beforeAll(async () => {
    database = await createTemporaryPostgres();
    repository = new PostgresProjectRepository(database.pool);
  });

  afterAll(async () => {
    await database.close();
  });

  it("creates a project with its keys and reads them back", async () => {
    const write = newKey("write");
    const read = newKey("read");
    const created = await repository.createProject({
      id: randomUUID(),
      name: "Acme",
      apiKeys: [write, read],
    });

    expect(created.project.name).toBe("Acme");
    expect(created.project.createdAt).toBeInstanceOf(Date);
    expect(created.apiKeys.map((key) => key.kind)).toEqual(["write", "read"]);

    expect(await repository.findProject(created.project.id)).toEqual(created.project);
    expect(await repository.findProject(randomUUID())).toBeNull();
    expect(await repository.listProjects()).toContainEqual(created.project);
    // Keys created in one transaction share created_at; listing order among them is by id.
    const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
    expect([...(await repository.listApiKeys(created.project.id))].sort(byId)).toEqual(
      [...created.apiKeys].sort(byId),
    );
  });

  it("rolls back the project when a key insert fails", async () => {
    const duplicate = newKey("write");
    await repository.createProject({ id: randomUUID(), name: "First", apiKeys: [duplicate] });

    const projectId = randomUUID();
    await expect(
      repository.createProject({ id: projectId, name: "Second", apiKeys: [duplicate] }),
    ).rejects.toThrow();
    expect(await repository.findProject(projectId)).toBeNull();
  });

  it("resolves active keys by hash and hides revoked ones", async () => {
    const key = newKey("read");
    const { project } = await repository.createProject({
      id: randomUUID(),
      name: "Lookup",
      apiKeys: [key],
    });

    const found = await repository.findActiveApiKeyByHash(key.keyHash);
    expect(found).toMatchObject({ id: key.id, projectId: project.id, kind: "read" });
    expect(await repository.findActiveApiKeyByHash("0".repeat(64))).toBeNull();

    expect(await repository.revokeApiKey(key.id)).toEqual({ keyHash: key.keyHash });
    expect(await repository.revokeApiKey(key.id)).toBeNull();
    expect(await repository.revokeApiKey(randomUUID())).toBeNull();
    expect(await repository.findActiveApiKeyByHash(key.keyHash)).toBeNull();

    const [listed] = await repository.listApiKeys(project.id);
    expect(listed?.revokedAt).toBeInstanceOf(Date);
  });

  it("issues additional keys for an existing project", async () => {
    const { project } = await repository.createProject({
      id: randomUUID(),
      name: "Extra",
      apiKeys: [],
    });
    const issued = await repository.createApiKey(project.id, newKey("write", "Backend"));
    expect(issued).toMatchObject({ projectId: project.id, name: "Backend", revokedAt: null });
    await expect(repository.createApiKey(randomUUID(), newKey("write"))).rejects.toThrow();
  });

  it("applies migrations idempotently and refuses edited ones", async () => {
    expect(await runPostgresMigrations(database.pool, database.migrations, silentLogger)).toEqual(
      [],
    );
    const [first] = database.migrations;
    if (first === undefined) {
      throw new Error("expected at least one migration");
    }
    await expect(
      runPostgresMigrations(database.pool, [{ ...first, checksum: "tampered" }], silentLogger),
    ).rejects.toBeInstanceOf(MigrationError);
  });
});
