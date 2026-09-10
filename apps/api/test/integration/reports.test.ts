import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgresProjectRepository } from "../../src/modules/projects/postgres-repository.ts";
import { PostgresReportRepository } from "../../src/modules/reports/postgres-repository.ts";
import { createTemporaryPostgres, type TemporaryPostgres } from "./helpers.ts";

describe("PostgresReportRepository", () => {
  let database: TemporaryPostgres;
  let repository: PostgresReportRepository;
  let projectA: string;
  let projectB: string;

  beforeAll(async () => {
    database = await createTemporaryPostgres();
    repository = new PostgresReportRepository(database.pool);
    const projects = new PostgresProjectRepository(database.pool);
    projectA = (await projects.createProject({ id: randomUUID(), name: "A", apiKeys: [] })).project
      .id;
    projectB = (await projects.createProject({ id: randomUUID(), name: "B", apiKeys: [] })).project
      .id;
  });

  afterAll(async () => {
    await database.close();
  });

  it("round-trips reports and keeps projects apart", async () => {
    const spec = { events: [{ name: "signup" }], interval: "day" };
    const created = await repository.create({
      id: randomUUID(),
      projectId: projectA,
      name: "Signups",
      kind: "insights",
      spec,
    });
    expect(created).toMatchObject({ projectId: projectA, name: "Signups", kind: "insights", spec });
    expect(created.createdAt).toBeInstanceOf(Date);

    expect(await repository.find(projectA, created.id)).toEqual(created);
    expect(await repository.find(projectB, created.id)).toBeNull();
    expect((await repository.list(projectA)).map((report) => report.id)).toEqual([created.id]);
    expect(await repository.list(projectB)).toEqual([]);

    const updated = await repository.update(projectA, created.id, {
      name: "Weekly signups",
      spec: { ...spec, interval: "week" },
    });
    expect(updated).toMatchObject({ name: "Weekly signups", spec: { interval: "week" } });
    expect(updated?.updatedAt.getTime()).toBeGreaterThanOrEqual(created.updatedAt.getTime());
    expect(await repository.update(projectB, created.id, { name: "x", spec })).toBeNull();

    expect(await repository.delete(projectB, created.id)).toBe(false);
    expect(await repository.delete(projectA, created.id)).toBe(true);
    expect(await repository.delete(projectA, created.id)).toBe(false);
  });

  it("orders lists by most recently updated", async () => {
    const first = await repository.create({
      id: randomUUID(),
      projectId: projectB,
      name: "first",
      kind: "funnel",
      spec: {},
    });
    await repository.create({
      id: randomUUID(),
      projectId: projectB,
      name: "second",
      kind: "retention",
      spec: {},
    });
    await repository.update(projectB, first.id, { name: "first again", spec: {} });
    expect((await repository.list(projectB)).map((report) => report.name)).toEqual([
      "first again",
      "second",
    ]);
  });

  it("rejects kinds the schema does not know", async () => {
    await expect(
      repository.create({
        id: randomUUID(),
        projectId: projectA,
        name: "x",
        kind: "pie" as "insights",
        spec: {},
      }),
    ).rejects.toThrow();
  });
});
