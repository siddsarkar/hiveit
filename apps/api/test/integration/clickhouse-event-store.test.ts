import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runClickHouseMigrations } from "../../src/infra/clickhouse/migrate.ts";
import { ClickHouseEventStore } from "../../src/modules/events/clickhouse-event-store.ts";
import type { AnalyticsEvent } from "../../src/modules/events/event.ts";
import { assembleInsightsResult } from "../../src/modules/query/insights/assemble.ts";
import type { ResolvedInsightsQuery } from "../../src/modules/query/insights/spec.ts";
import { makeEvent } from "../../src/testing/fixtures.ts";
import { createTemporaryClickHouse, silentLogger, type TemporaryClickHouse } from "./helpers.ts";

const PROJECT_A = randomUUID();
const PROJECT_B = randomUUID();

const at = (iso: string) => new Date(iso);

function baseQuery(overrides: Partial<ResolvedInsightsQuery> = {}): ResolvedInsightsQuery {
  return {
    eventNames: ["signup"],
    from: at("2026-09-07T00:00:00Z"),
    to: at("2026-09-14T00:00:00Z"),
    interval: "day",
    measure: "total",
    breakdown: null,
    filters: [],
    ...overrides,
  };
}

const FIXTURE: AnalyticsEvent[] = [
  makeEvent({
    projectId: PROJECT_A,
    distinctId: "u1",
    timestamp: at("2026-09-08T10:00:00Z"),
    properties: { plan: "pro", seats: 3, country: "DE" },
  }),
  makeEvent({
    projectId: PROJECT_A,
    distinctId: "u1",
    timestamp: at("2026-09-08T11:00:00Z"),
    properties: { plan: "pro", country: "DE" },
  }),
  makeEvent({
    projectId: PROJECT_A,
    distinctId: "u2",
    timestamp: at("2026-09-09T09:30:00Z"),
    properties: { plan: "free", seats: 1, country: "US" },
  }),
  makeEvent({
    projectId: PROJECT_A,
    distinctId: "u3",
    timestamp: at("2026-09-10T23:59:59.999Z"),
    properties: { plan: "free", beta: true, country: "de" },
  }),
  makeEvent({
    projectId: PROJECT_A,
    distinctId: "u4",
    timestamp: at("2026-09-13T00:00:00Z"),
    properties: {},
  }),
  makeEvent({
    projectId: PROJECT_A,
    name: "purchase",
    distinctId: "u1",
    timestamp: at("2026-09-09T12:00:00Z"),
    properties: { plan: "pro" },
  }),
  makeEvent({
    projectId: PROJECT_B,
    distinctId: "u1",
    timestamp: at("2026-09-08T10:00:00Z"),
    properties: { plan: "pro" },
  }),
];

function totals(
  query: ResolvedInsightsQuery,
  rows: Awaited<ReturnType<ClickHouseEventStore["queryInsights"]>>,
) {
  return assembleInsightsResult(query, rows).series.map((series) => ({
    event: series.event,
    breakdown: series.breakdown_value,
    total: series.total,
    values: series.data.map((point) => point.value),
  }));
}

describe("ClickHouseEventStore", () => {
  let database: TemporaryClickHouse;
  let store: ClickHouseEventStore;

  beforeAll(async () => {
    database = await createTemporaryClickHouse();
    store = new ClickHouseEventStore(database.client);
    await store.insertEvents(FIXTURE);
    // A retried batch: identical rows must not double count.
    await store.insertEvents(FIXTURE.slice(0, 3));
  });

  afterAll(async () => {
    await database.close();
  });

  it("pings", async () => {
    await expect(store.ping()).resolves.toBeUndefined();
  });

  it("counts events per day, deduplicating retried inserts and scoping by project", async () => {
    const query = baseQuery();
    expect(totals(query, await store.queryInsights(PROJECT_A, query))).toEqual([
      { event: "signup", breakdown: null, total: 5, values: [0, 2, 1, 1, 0, 0, 1] },
    ]);
    expect(totals(query, await store.queryInsights(PROJECT_B, query))).toEqual([
      { event: "signup", breakdown: null, total: 1, values: [0, 1, 0, 0, 0, 0, 0] },
    ]);
  });

  it("returns several events at once and counts unique users", async () => {
    const query = baseQuery({ eventNames: ["signup", "purchase"], measure: "unique_users" });
    expect(totals(query, await store.queryInsights(PROJECT_A, query))).toEqual([
      { event: "signup", breakdown: null, total: 4, values: [0, 1, 1, 1, 0, 0, 1] },
      { event: "purchase", breakdown: null, total: 1, values: [0, 0, 1, 0, 0, 0, 0] },
    ]);
  });

  it("breaks down by a property, rendering non-string and missing values", async () => {
    // "free" and "pro" tie on volume; ties break alphabetically, in SQL and in assembly alike.
    const query = baseQuery({ breakdown: { property: "plan", limit: 25 } });
    expect(totals(query, await store.queryInsights(PROJECT_A, query))).toEqual([
      { event: "signup", breakdown: "free", total: 2, values: [0, 0, 1, 1, 0, 0, 0] },
      { event: "signup", breakdown: "pro", total: 2, values: [0, 2, 0, 0, 0, 0, 0] },
      { event: "signup", breakdown: "", total: 1, values: [0, 0, 0, 0, 0, 0, 1] },
    ]);

    const numeric = baseQuery({ breakdown: { property: "seats", limit: 25 } });
    expect(
      totals(numeric, await store.queryInsights(PROJECT_A, numeric)).map(
        (series) => series.breakdown,
      ),
    ).toEqual(["", "1", "3"]);

    const boolean = baseQuery({ breakdown: { property: "beta", limit: 25 } });
    expect(
      totals(boolean, await store.queryInsights(PROJECT_A, boolean)).map(
        (series) => series.breakdown,
      ),
    ).toEqual(["", "true"]);
  });

  it("limits a breakdown to the most frequent values", async () => {
    const query = baseQuery({ breakdown: { property: "plan", limit: 1 } });
    expect(totals(query, await store.queryInsights(PROJECT_A, query))).toEqual([
      { event: "signup", breakdown: "free", total: 2, values: [0, 0, 1, 1, 0, 0, 0] },
    ]);
  });

  it("applies property filters", async () => {
    const eq = baseQuery({ filters: [{ property: "plan", operator: "eq", value: "free" }] });
    expect(totals(eq, await store.queryInsights(PROJECT_A, eq))[0]?.total).toBe(2);

    const neq = baseQuery({ filters: [{ property: "plan", operator: "neq", value: "free" }] });
    expect(totals(neq, await store.queryInsights(PROJECT_A, neq))[0]?.total).toBe(3);

    const contains = baseQuery({
      filters: [{ property: "country", operator: "contains", value: "de" }],
    });
    expect(totals(contains, await store.queryInsights(PROJECT_A, contains))[0]?.total).toBe(3);

    const notContains = baseQuery({
      filters: [{ property: "country", operator: "not_contains", value: "de" }],
    });
    expect(totals(notContains, await store.queryInsights(PROJECT_A, notContains))[0]?.total).toBe(
      2,
    );

    const isSet = baseQuery({ filters: [{ property: "seats", operator: "is_set" }] });
    expect(totals(isSet, await store.queryInsights(PROJECT_A, isSet))[0]?.total).toBe(2);

    const isNotSet = baseQuery({ filters: [{ property: "seats", operator: "is_not_set" }] });
    expect(totals(isNotSet, await store.queryInsights(PROJECT_A, isNotSet))[0]?.total).toBe(3);

    const combined = baseQuery({
      filters: [
        { property: "plan", operator: "eq", value: "pro" },
        { property: "seats", operator: "is_set" },
      ],
    });
    expect(totals(combined, await store.queryInsights(PROJECT_A, combined))[0]?.total).toBe(1);
  });

  it("aligns hour, week and month buckets with the in-process bucket enumeration", async () => {
    const hourly = baseQuery({
      interval: "hour",
      from: at("2026-09-08T09:30:00Z"),
      to: at("2026-09-08T12:00:00Z"),
    });
    expect(totals(hourly, await store.queryInsights(PROJECT_A, hourly))).toEqual([
      { event: "signup", breakdown: null, total: 2, values: [0, 1, 1] },
    ]);

    // 2026-09-13 is a Sunday: it belongs to the week starting Monday 2026-09-07.
    const weekly = baseQuery({
      interval: "week",
      from: at("2026-09-01T00:00:00Z"),
      to: at("2026-09-21T00:00:00Z"),
    });
    expect(totals(weekly, await store.queryInsights(PROJECT_A, weekly))).toEqual([
      { event: "signup", breakdown: null, total: 5, values: [0, 5, 0] },
    ]);

    const monthly = baseQuery({
      interval: "month",
      from: at("2026-08-15T00:00:00Z"),
      to: at("2026-10-01T00:00:00Z"),
    });
    expect(totals(monthly, await store.queryInsights(PROJECT_A, monthly))).toEqual([
      { event: "signup", breakdown: null, total: 5, values: [0, 5] },
    ]);
  });

  it("treats the range as half-open at millisecond precision", async () => {
    const query = baseQuery({
      from: at("2026-09-10T23:59:59.999Z"),
      to: at("2026-09-11T00:00:00Z"),
    });
    expect(totals(query, await store.queryInsights(PROJECT_A, query))[0]?.total).toBe(1);
    const excluded = baseQuery({
      from: at("2026-09-10T00:00:00Z"),
      to: at("2026-09-10T23:59:59.999Z"),
    });
    expect(totals(excluded, await store.queryInsights(PROJECT_A, excluded))[0]?.total).toBe(0);
  });

  it("lists recent events newest first with narrowing and a cursor", async () => {
    const all = await store.listEvents(PROJECT_A, {
      eventName: null,
      distinctId: null,
      before: null,
      limit: 10,
    });
    expect(all.map((row) => row.timestampMs)).toEqual(
      [...all.map((row) => row.timestampMs)].sort((a, b) => b - a),
    );
    expect(all).toHaveLength(6);
    expect(all[0]).toMatchObject({ eventName: "signup", distinctId: "u4", properties: {} });

    const signups = await store.listEvents(PROJECT_A, {
      eventName: "signup",
      distinctId: "u1",
      before: null,
      limit: 10,
    });
    expect(signups).toHaveLength(2);
    expect(signups[0]?.properties).toEqual({ plan: "pro", country: "DE" });

    const page = await store.listEvents(PROJECT_A, {
      eventName: null,
      distinctId: null,
      before: new Date("2026-09-09T00:00:00Z"),
      limit: 10,
    });
    expect(page.every((row) => row.timestampMs < Date.UTC(2026, 8, 9))).toBe(true);
    expect(page).toHaveLength(2);
  });

  it("lists event names with counts since a point in time", async () => {
    const names = await store.listEventNames(PROJECT_A, new Date("2026-09-09T00:00:00Z"));
    expect(names).toEqual([
      { name: "signup", count: 3, lastSeenMs: Date.UTC(2026, 8, 13) },
      { name: "purchase", count: 1, lastSeenMs: Date.UTC(2026, 8, 9, 12) },
    ]);
    expect(await store.listEventNames(PROJECT_A, new Date("2026-09-14T00:00:00Z"))).toEqual([]);
  });

  it("applies migrations idempotently", async () => {
    expect(
      await runClickHouseMigrations(database.client, database.migrations, silentLogger),
    ).toEqual([]);
  });
});
