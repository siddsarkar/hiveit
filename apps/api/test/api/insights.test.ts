import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  bearer,
  buildTestApp,
  createProject,
  type Payload,
  type ProjectFixture,
  type TestContext,
} from "./helpers.ts";

const baseQuery = {
  events: [{ name: "signup" }],
  date_range: { from: "2026-09-01T00:00:00Z", to: "2026-09-04T00:00:00Z" },
};

describe("POST /api/v1/query/insights", () => {
  let context: TestContext;
  let project: ProjectFixture;

  beforeEach(async () => {
    context = await buildTestApp();
    project = await createProject(context);
  });

  afterEach(async () => {
    await context.close();
  });

  function query(payload: Payload, token = project.readKey) {
    return context.app.inject({
      method: "POST",
      url: "/api/v1/query/insights",
      headers: bearer(token),
      payload,
    });
  }

  it("requires a read key", async () => {
    expect(
      (
        await context.app.inject({
          method: "POST",
          url: "/api/v1/query/insights",
          payload: baseQuery,
        })
      ).statusCode,
    ).toBe(401);
    const withWriteKey = await query(baseQuery, project.writeKey);
    expect(withWriteKey.statusCode).toBe(403);
    expect(context.store.insightsQueries).toEqual([]);
  });

  it("validates the query before touching the store", async () => {
    const response = await query({
      ...baseQuery,
      date_range: { from: "2026-09-04T00:00:00Z", to: "2026-09-01T00:00:00Z" },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.details).toEqual([
      { path: "/date_range/to", message: expect.any(String) },
    ]);
    expect(context.store.insightsQueries).toEqual([]);
  });

  it("scopes the query to the key's project and assembles dense series", async () => {
    context.store.insightsRows = [
      { bucketMs: Date.UTC(2026, 8, 2), eventName: "signup", breakdownValue: null, value: 4 },
    ];
    const response = await query({ ...baseQuery, measure: "unique_users" });
    expect(response.statusCode).toBe(200);

    expect(context.store.insightsQueries).toHaveLength(1);
    expect(context.store.insightsQueries[0]?.projectId).toBe(project.projectId);
    expect(context.store.insightsQueries[0]?.query.measure).toBe("unique_users");

    expect(response.json()).toEqual({
      interval: "day",
      measure: "unique_users",
      from: "2026-09-01T00:00:00.000Z",
      to: "2026-09-04T00:00:00.000Z",
      buckets: ["2026-09-01T00:00:00.000Z", "2026-09-02T00:00:00.000Z", "2026-09-03T00:00:00.000Z"],
      series: [
        {
          event: "signup",
          breakdown_value: null,
          total: 4,
          data: [
            { bucket: "2026-09-01T00:00:00.000Z", value: 0 },
            { bucket: "2026-09-02T00:00:00.000Z", value: 4 },
            { bucket: "2026-09-03T00:00:00.000Z", value: 0 },
          ],
        },
      ],
    });
  });

  it("passes breakdown and filters through to the store", async () => {
    context.store.insightsRows = [
      { bucketMs: Date.UTC(2026, 8, 1), eventName: "signup", breakdownValue: "pro", value: 1 },
    ];
    const response = await query({
      ...baseQuery,
      breakdown: { property: "plan" },
      filters: [{ property: "country", operator: "eq", value: "DE" }],
    });
    expect(response.statusCode).toBe(200);
    expect(context.store.insightsQueries[0]?.query.breakdown).toEqual({
      property: "plan",
      limit: 25,
    });
    expect(context.store.insightsQueries[0]?.query.filters).toEqual([
      { property: "country", operator: "eq", value: "DE" },
    ]);
    expect(response.json().series[0]).toMatchObject({
      event: "signup",
      breakdown_value: "pro",
      total: 1,
    });
  });
});
