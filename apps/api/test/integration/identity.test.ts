import { randomUUID } from "node:crypto";
import fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { ClickHouseEventStore } from "../../src/modules/events/clickhouse-event-store.ts";
import { ClickHouseMappingSink } from "../../src/modules/identity/clickhouse-mirror.ts";
import { IdentityMirrorSync } from "../../src/modules/identity/mirror.ts";
import { type CanonicalPerson, InMemoryIdentityStore } from "../../src/modules/identity/model.ts";
import { PostgresIdentityRepository } from "../../src/modules/identity/postgres-repository.ts";
import { PostgresProjectRepository } from "../../src/modules/projects/postgres-repository.ts";
import { assembleInsightsResult } from "../../src/modules/query/insights/assemble.ts";
import type { ResolvedInsightsQuery } from "../../src/modules/query/insights/spec.ts";
import { makeEvent } from "../../src/testing/fixtures.ts";
import { identityCommandArb, runIdentityCommand } from "../../src/testing/identity-commands.ts";
import {
  createTemporaryClickHouse,
  createTemporaryPostgres,
  silentLogger,
  type TemporaryClickHouse,
  type TemporaryPostgres,
} from "./helpers.ts";

const canonicalRowSchema = z.object({
  is_identified: z.boolean(),
  properties: z.record(z.string(), z.unknown()),
  distinct_ids: z.array(z.string()),
});

/** The identity-agnostic view of a project straight from Postgres, comparable with the model. */
async function canonicalPostgresState(
  database: TemporaryPostgres,
  projectId: string,
): Promise<CanonicalPerson[]> {
  const orphans = await database.pool.query(
    `SELECT count(*)::int AS count FROM persons p
     WHERE p.project_id = $1
       AND NOT EXISTS (SELECT 1 FROM person_distinct_ids m WHERE m.person_id = p.id)`,
    [projectId],
  );
  expect(orphans.rows[0]).toEqual({ count: 0 });

  const result = await database.pool.query(
    `SELECT p.is_identified, p.properties,
            array_agg(m.distinct_id ORDER BY m.distinct_id) AS distinct_ids
     FROM persons p
     JOIN person_distinct_ids m ON m.person_id = p.id
     WHERE p.project_id = $1
     GROUP BY p.id`,
    [projectId],
  );
  return z
    .array(canonicalRowSchema)
    .parse(result.rows)
    .map((row) => ({
      distinctIds: row.distinct_ids,
      isIdentified: row.is_identified,
      properties: row.properties,
    }))
    .sort((a, b) => (a.distinctIds[0] ?? "").localeCompare(b.distinctIds[0] ?? ""));
}

describe("PostgresIdentityRepository", () => {
  let database: TemporaryPostgres;
  let projects: PostgresProjectRepository;
  let repository: PostgresIdentityRepository;

  beforeAll(async () => {
    database = await createTemporaryPostgres();
    projects = new PostgresProjectRepository(database.pool);
    repository = new PostgresIdentityRepository(database.pool);
  });

  afterAll(async () => {
    await database.close();
  });

  async function newProject(): Promise<string> {
    const { project } = await projects.createProject({
      id: randomUUID(),
      name: "identity",
      apiKeys: [],
    });
    return project.id;
  }

  it("behaves exactly like the reference model over random command sequences", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(identityCommandArb, { minLength: 1, maxLength: 8 }),
        async (commands) => {
          const projectId = await newProject();
          const model = new InMemoryIdentityStore();
          for (const command of commands) {
            const expected = await runIdentityCommand(model, projectId, command);
            const actual = await runIdentityCommand(repository, projectId, command);
            expect(actual.outcome).toBe(expected.outcome);
            expect(await canonicalPostgresState(database, projectId)).toEqual(
              model.canonicalState(projectId),
            );
          }
        },
      ),
      { numRuns: 25 },
    );
  });

  it("serialises concurrent commands for a project", async () => {
    const projectId = await newProject();
    await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        repository.identify({
          projectId,
          distinctId: "user",
          anonymousDistinctId: `anon-${index % 3}`,
          setProperties: { last: index },
        }),
      ),
    );
    const state = await canonicalPostgresState(database, projectId);
    expect(state).toHaveLength(1);
    expect(state[0]?.distinctIds).toEqual(["anon-0", "anon-1", "anon-2", "user"]);
    expect(state[0]?.isIdentified).toBe(true);
  });

  it("returns full persons and keeps projects apart", async () => {
    const projectA = await newProject();
    const projectB = await newProject();
    await repository.identify({
      projectId: projectA,
      distinctId: "user-1",
      anonymousDistinctId: "anon-1",
      setProperties: { plan: "pro" },
    });
    const person = await repository.findPersonByDistinctId(projectA, "anon-1");
    expect(person).toMatchObject({
      projectId: projectA,
      isIdentified: true,
      properties: { plan: "pro" },
      distinctIds: ["anon-1", "user-1"],
    });
    expect(person?.createdAt).toBeInstanceOf(Date);
    expect(await repository.findPersonByDistinctId(projectB, "user-1")).toBeNull();
  });

  it("pages mapping changes by (updated_at, version) keyset", async () => {
    const projectId = await newProject();
    await repository.identify({
      projectId,
      distinctId: "u",
      anonymousDistinctId: "a",
      setProperties: {},
    });
    await repository.alias({ projectId, distinctId: "u", alias: "x" });

    const all = (
      await repository.listDistinctIdMappings({ updatedAt: new Date(0), version: 0 }, 1000)
    ).filter((row) => row.projectId === projectId);
    expect(all.map((row) => row.distinctId).sort()).toEqual(["a", "u", "x"]);
    expect(new Set(all.map((row) => row.personId)).size).toBe(1);

    const firstPage = await repository.listDistinctIdMappings(
      { updatedAt: new Date(0), version: 0 },
      2,
    );
    expect(firstPage).toHaveLength(2);
    const last = firstPage[1];
    if (last === undefined) {
      throw new Error("expected two rows");
    }
    const rest = await repository.listDistinctIdMappings(
      { updatedAt: last.updatedAt, version: last.version },
      1000,
    );
    expect(rest.some((row) => row.version <= last.version && row.updatedAt <= last.updatedAt)).toBe(
      false,
    );
  });
});

describe("identity mirror into ClickHouse", () => {
  let postgres: TemporaryPostgres;
  let clickhouse: TemporaryClickHouse;

  beforeAll(async () => {
    [postgres, clickhouse] = await Promise.all([
      createTemporaryPostgres(),
      createTemporaryClickHouse(),
    ]);
  });

  afterAll(async () => {
    await Promise.all([postgres.close(), clickhouse.close()]);
  });

  it("makes unique_users count persons once a merge is mirrored", async () => {
    const projects = new PostgresProjectRepository(postgres.pool);
    const { project } = await projects.createProject({
      id: randomUUID(),
      name: "mirror",
      apiKeys: [],
    });
    const repository = new PostgresIdentityRepository(postgres.pool);
    const mirror = new IdentityMirrorSync(
      repository,
      new ClickHouseMappingSink(clickhouse.client),
      { pollIntervalMs: 1000, overlapMs: 0, batchSize: 100 },
      silentLogger,
    );
    const store = new ClickHouseEventStore(clickhouse.client);
    const at = (iso: string) => new Date(iso);
    await store.insertEvents([
      makeEvent({
        projectId: project.id,
        name: "page_view",
        distinctId: "anon-1",
        timestamp: at("2026-09-08T10:00:00Z"),
      }),
      makeEvent({
        projectId: project.id,
        name: "page_view",
        distinctId: "user-42",
        timestamp: at("2026-09-08T11:00:00Z"),
      }),
      makeEvent({
        projectId: project.id,
        name: "page_view",
        distinctId: "anon-2",
        timestamp: at("2026-09-08T12:00:00Z"),
      }),
    ]);
    const query: ResolvedInsightsQuery = {
      eventNames: ["page_view"],
      from: at("2026-09-08T00:00:00Z"),
      to: at("2026-09-09T00:00:00Z"),
      interval: "day",
      measure: "unique_users",
      breakdown: null,
      filters: [],
    };
    const uniqueUsers = async () =>
      assembleInsightsResult(query, await store.queryInsights(project.id, query)).series[0]?.total;

    expect(await uniqueUsers()).toBe(3);

    await repository.identify({
      projectId: project.id,
      distinctId: "user-42",
      anonymousDistinctId: "anon-1",
      setProperties: {},
    });
    expect(await uniqueUsers()).toBe(3);

    expect(await mirror.syncOnce()).toBe(2);
    expect(await uniqueUsers()).toBe(2);
    expect(await mirror.syncOnce()).toBe(0);

    const mirrored = await clickhouse.client.query({
      query: `SELECT distinct_id, toString(argMax(person_id, version)) AS person_id
              FROM person_distinct_ids WHERE project_id = {project:UUID}
              GROUP BY distinct_id ORDER BY distinct_id`,
      query_params: { project: project.id },
      format: "JSONEachRow",
    });
    const rows = z
      .array(z.object({ distinct_id: z.string(), person_id: z.string() }))
      .parse(await mirrored.json());
    const person = await repository.findPersonByDistinctId(project.id, "user-42");
    expect(rows).toEqual([
      { distinct_id: "anon-1", person_id: person?.id },
      { distinct_id: "user-42", person_id: person?.id },
    ]);
  });
});
