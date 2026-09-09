import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  bearer,
  buildTestApp,
  createProject,
  type Payload,
  type ProjectFixture,
  type TestContext,
} from "./helpers.ts";

const dateRange = { from: "2026-09-01T00:00:00Z", to: "2026-09-04T00:00:00Z" };

describe("funnel and retention query endpoints", () => {
  let context: TestContext;
  let project: ProjectFixture;

  beforeEach(async () => {
    context = await buildTestApp();
    project = await createProject(context);
  });

  afterEach(async () => {
    await context.close();
  });

  function post(url: string, payload: Payload, token = project.readKey) {
    return context.app.inject({ method: "POST", url, headers: bearer(token), payload });
  }

  describe("POST /api/v1/query/funnels", () => {
    const body = { steps: [{ name: "page_view" }, { name: "signup" }], date_range: dateRange };

    it("requires a read key", async () => {
      expect((await post("/api/v1/query/funnels", body, project.writeKey)).statusCode).toBe(403);
      expect(context.store.funnelQueries).toEqual([]);
    });

    it("validates the query", async () => {
      const response = await post("/api/v1/query/funnels", { ...body, steps: [{ name: "only" }] });
      expect(response.statusCode).toBe(400);
      expect(response.json().error.details[0].path).toBe("/steps");
    });

    it("returns the assembled funnel for the key's project", async () => {
      context.store.funnelRows = [
        { level: 1, users: 8 },
        { level: 2, users: 2 },
      ];
      const response = await post("/api/v1/query/funnels", {
        ...body,
        conversion_window: { value: 1, unit: "hour" },
      });
      expect(response.statusCode).toBe(200);
      expect(context.store.funnelQueries[0]?.projectId).toBe(project.projectId);
      expect(context.store.funnelQueries[0]?.query.conversionWindowMs).toBe(3_600_000);
      expect(response.json()).toEqual({
        from: "2026-09-01T00:00:00.000Z",
        to: "2026-09-04T00:00:00.000Z",
        conversion_window_seconds: 3600,
        steps: [
          {
            name: "page_view",
            count: 10,
            conversion_rate: 1,
            step_conversion_rate: 1,
            drop_off: 0,
          },
          {
            name: "signup",
            count: 2,
            conversion_rate: 0.2,
            step_conversion_rate: 0.2,
            drop_off: 8,
          },
        ],
      });
    });
  });

  describe("POST /api/v1/query/retention", () => {
    const body = { start_event: { name: "visit" }, date_range: dateRange, periods: 2 };

    it("requires a read key", async () => {
      expect((await post("/api/v1/query/retention", body, project.writeKey)).statusCode).toBe(403);
      expect(context.store.retentionQueries).toEqual([]);
    });

    it("validates the query", async () => {
      const response = await post("/api/v1/query/retention", { ...body, periods: 99 });
      expect(response.statusCode).toBe(400);
      expect(response.json().error.details[0].path).toBe("/periods");
    });

    it("returns the assembled grid for the key's project", async () => {
      context.store.retentionRows = [
        { cohortMs: Date.UTC(2026, 8, 1), periodIndex: -1, users: 5 },
        { cohortMs: Date.UTC(2026, 8, 1), periodIndex: 0, users: 5 },
        { cohortMs: Date.UTC(2026, 8, 1), periodIndex: 1, users: 2 },
      ];
      const response = await post("/api/v1/query/retention", body);
      expect(response.statusCode).toBe(200);
      expect(context.store.retentionQueries[0]?.projectId).toBe(project.projectId);
      expect(context.store.retentionQueries[0]?.query.returnEvent.name).toBe("visit");
      expect(response.json()).toEqual({
        interval: "day",
        periods: 2,
        from: "2026-09-01T00:00:00.000Z",
        to: "2026-09-04T00:00:00.000Z",
        cohorts: [
          { cohort: "2026-09-01T00:00:00.000Z", size: 5, values: [5, 2] },
          { cohort: "2026-09-02T00:00:00.000Z", size: 0, values: [0, 0] },
          { cohort: "2026-09-03T00:00:00.000Z", size: 0, values: [0, 0] },
        ],
      });
    });
  });
});
