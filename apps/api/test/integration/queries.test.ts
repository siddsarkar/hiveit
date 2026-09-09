import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ClickHouseEventStore } from "../../src/modules/events/clickhouse-event-store.ts";
import { ClickHouseMappingSink } from "../../src/modules/identity/clickhouse-mirror.ts";
import { IdentityMirrorSync } from "../../src/modules/identity/mirror.ts";
import { PostgresIdentityRepository } from "../../src/modules/identity/postgres-repository.ts";
import { PostgresProjectRepository } from "../../src/modules/projects/postgres-repository.ts";
import { assembleFunnelResult } from "../../src/modules/query/funnels/assemble.ts";
import type { ResolvedFunnelQuery } from "../../src/modules/query/funnels/spec.ts";
import { assembleRetentionResult } from "../../src/modules/query/retention/assemble.ts";
import type { ResolvedRetentionQuery } from "../../src/modules/query/retention/spec.ts";
import { makeEvent } from "../../src/testing/fixtures.ts";
import {
  createTemporaryClickHouse,
  createTemporaryPostgres,
  silentLogger,
  type TemporaryClickHouse,
  type TemporaryPostgres,
} from "./helpers.ts";

const at = (iso: string) => new Date(iso);
const DAY_MS = 24 * 60 * 60 * 1000;

describe("funnel and retention queries against ClickHouse", () => {
  let postgres: TemporaryPostgres;
  let clickhouse: TemporaryClickHouse;
  let store: ClickHouseEventStore;
  let projectId: string;

  beforeAll(async () => {
    [postgres, clickhouse] = await Promise.all([
      createTemporaryPostgres(),
      createTemporaryClickHouse(),
    ]);
    store = new ClickHouseEventStore(clickhouse.client);
    const { project } = await new PostgresProjectRepository(postgres.pool).createProject({
      id: randomUUID(),
      name: "queries",
      apiKeys: [],
    });
    projectId = project.id;

    // anon-1 is u1 before login: their page_view must count for u1 once mirrored.
    const identity = new PostgresIdentityRepository(postgres.pool);
    await identity.identify({
      projectId,
      distinctId: "u1",
      anonymousDistinctId: "anon-1",
      setProperties: {},
    });
    const mirror = new IdentityMirrorSync(
      identity,
      new ClickHouseMappingSink(clickhouse.client),
      { pollIntervalMs: 1000, overlapMs: 0, batchSize: 100 },
      silentLogger,
    );
    await mirror.syncOnce();

    const event = (name: string, distinctId: string, iso: string, properties = {}) =>
      makeEvent({ projectId, name, distinctId, timestamp: at(iso), properties });
    await store.insertEvents([
      // Funnel fixture: page_view -> signup -> purchase.
      event("page_view", "anon-1", "2026-09-08T09:00:00Z"),
      event("signup", "u1", "2026-09-08T10:30:00Z", { plan: "pro" }),
      event("purchase", "u1", "2026-09-09T09:00:00Z"),
      event("page_view", "u2", "2026-09-08T11:00:00Z"),
      event("signup", "u2", "2026-09-10T12:00:00Z", { plan: "free" }),
      event("page_view", "u3", "2026-09-08T08:00:00Z"),
      event("purchase", "u3", "2026-09-08T12:00:00Z"),
      event("signup", "u4", "2026-09-08T08:00:00Z"),
      // Retention fixture: daily visits (anon-1 on the 1st belongs to u1).
      event("visit", "anon-1", "2026-09-01T10:00:00Z"),
      event("visit", "u1", "2026-09-02T10:00:00Z"),
      event("visit", "u1", "2026-09-03T10:00:00Z"),
      event("visit", "u2", "2026-09-01T11:00:00Z"),
      event("visit", "u2", "2026-09-03T11:00:00Z"),
      event("visit", "u3", "2026-09-02T09:00:00Z"),
      event("visit", "u3", "2026-09-03T09:00:00Z"),
      event("visit", "u3", "2026-09-04T09:00:00Z"),
      // Weekly retention: Tuesday, then the Tuesday after.
      event("weekly", "w1", "2026-09-08T10:00:00Z"),
      event("weekly", "w1", "2026-09-15T10:00:00Z"),
      event("weekly", "w2", "2026-09-13T10:00:00Z"),
      // Another project must never leak in.
      makeEvent({
        projectId: randomUUID(),
        name: "visit",
        distinctId: "u1",
        timestamp: at("2026-09-01T10:00:00Z"),
      }),
    ]);
  });

  afterAll(async () => {
    await Promise.all([postgres.close(), clickhouse.close()]);
  });

  describe("funnels", () => {
    const base: ResolvedFunnelQuery = {
      steps: [
        { name: "page_view", filters: [] },
        { name: "signup", filters: [] },
        { name: "purchase", filters: [] },
      ],
      from: at("2026-09-07T00:00:00Z"),
      to: at("2026-09-14T00:00:00Z"),
      conversionWindowMs: 7 * DAY_MS,
    };

    async function counts(query: ResolvedFunnelQuery): Promise<number[]> {
      const rows = await store.queryFunnel(projectId, query);
      return assembleFunnelResult(query, rows).steps.map((step) => step.count);
    }

    it("counts persons reaching each step in order within the window", async () => {
      // u1 (with anon-1 history), u2, u3 saw the page; u1 and u2 signed up after; u1 bought after.
      expect(await counts(base)).toEqual([3, 2, 1]);
    });

    it("drops conversions outside the window", async () => {
      // u2 signed up two days after the page view.
      expect(await counts({ ...base, conversionWindowMs: DAY_MS })).toEqual([3, 1, 1]);
    });

    it("applies per-step filters", async () => {
      expect(
        await counts({
          ...base,
          steps: [
            { name: "page_view", filters: [] },
            { name: "signup", filters: [{ property: "plan", operator: "eq", value: "free" }] },
            { name: "purchase", filters: [] },
          ],
        }),
      ).toEqual([3, 1, 0]);
    });

    it("ignores users who skipped the first step", async () => {
      expect(
        await counts({
          ...base,
          steps: [
            { name: "signup", filters: [] },
            { name: "purchase", filters: [] },
          ],
        }),
      ).toEqual([3, 1]);
    });
  });

  describe("retention", () => {
    it("builds the cohort grid with persons resolved and revisits past the range end", async () => {
      const query: ResolvedRetentionQuery = {
        startEvent: { name: "visit", filters: [] },
        returnEvent: { name: "visit", filters: [] },
        from: at("2026-09-01T00:00:00Z"),
        to: at("2026-09-03T00:00:00Z"),
        interval: "day",
        periods: 3,
      };
      const result = assembleRetentionResult(query, await store.queryRetention(projectId, query));
      expect(result.cohorts).toEqual([
        { cohort: "2026-09-01T00:00:00.000Z", size: 2, values: [2, 1, 2] },
        { cohort: "2026-09-02T00:00:00.000Z", size: 2, values: [2, 2, 1] },
      ]);
    });

    it("supports a different return event", async () => {
      const query: ResolvedRetentionQuery = {
        startEvent: { name: "page_view", filters: [] },
        returnEvent: { name: "purchase", filters: [] },
        from: at("2026-09-08T00:00:00Z"),
        to: at("2026-09-09T00:00:00Z"),
        interval: "day",
        periods: 2,
      };
      const result = assembleRetentionResult(query, await store.queryRetention(projectId, query));
      // u1, u2, u3 viewed on the 8th; u3 bought the same day, u1 the day after.
      expect(result.cohorts).toEqual([
        { cohort: "2026-09-08T00:00:00.000Z", size: 3, values: [1, 1] },
      ]);
    });

    it("aligns weekly cohorts on Mondays", async () => {
      const query: ResolvedRetentionQuery = {
        startEvent: { name: "weekly", filters: [] },
        returnEvent: { name: "weekly", filters: [] },
        from: at("2026-09-07T00:00:00Z"),
        to: at("2026-09-14T00:00:00Z"),
        interval: "week",
        periods: 2,
      };
      const result = assembleRetentionResult(query, await store.queryRetention(projectId, query));
      expect(result.cohorts).toEqual([
        { cohort: "2026-09-07T00:00:00.000Z", size: 2, values: [2, 1] },
      ]);
    });
  });
});
