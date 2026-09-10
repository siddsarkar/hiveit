import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FIXED_NOW } from "../../src/testing/fixtures.ts";
import {
  bearer,
  buildTestApp,
  createProject,
  type ProjectFixture,
  type TestContext,
} from "./helpers.ts";

describe("event explorer endpoints", () => {
  let context: TestContext;
  let project: ProjectFixture;

  beforeEach(async () => {
    context = await buildTestApp({ now: () => FIXED_NOW });
    project = await createProject(context);
  });

  afterEach(async () => {
    await context.close();
  });

  function get(url: string, token = project.readKey) {
    return context.app.inject({ method: "GET", url, headers: bearer(token) });
  }

  it("lists recent events for the key's project with a cursor", async () => {
    context.store.eventRows = [
      {
        eventId: "00000000-0000-4000-8000-000000000002",
        eventName: "signup",
        distinctId: "u1",
        timestampMs: Date.UTC(2026, 8, 10, 11, 0, 2),
        properties: { plan: "pro" },
      },
      {
        eventId: "00000000-0000-4000-8000-000000000001",
        eventName: "page_view",
        distinctId: "u1",
        timestampMs: Date.UTC(2026, 8, 10, 11, 0, 1),
        properties: {},
      },
    ];
    const response = await get("/api/v1/events?limit=2&event=signup&before=2026-09-10T12:00:00Z");
    expect(response.statusCode).toBe(200);
    expect(context.store.listQueries[0]).toEqual({
      projectId: project.projectId,
      query: {
        eventName: "signup",
        distinctId: null,
        before: new Date("2026-09-10T12:00:00.000Z"),
        limit: 2,
      },
    });
    expect(response.json()).toEqual({
      events: [
        {
          event_id: "00000000-0000-4000-8000-000000000002",
          event: "signup",
          distinct_id: "u1",
          timestamp: "2026-09-10T11:00:02.000Z",
          properties: { plan: "pro" },
        },
        {
          event_id: "00000000-0000-4000-8000-000000000001",
          event: "page_view",
          distinct_id: "u1",
          timestamp: "2026-09-10T11:00:01.000Z",
          properties: {},
        },
      ],
      next_before: "2026-09-10T11:00:01.000Z",
    });
  });

  it("validates the query string and requires a read key", async () => {
    expect((await get("/api/v1/events?limit=999")).statusCode).toBe(400);
    expect((await get("/api/v1/events", project.writeKey)).statusCode).toBe(403);
    expect((await get("/api/v1/events/names", project.writeKey)).statusCode).toBe(403);
  });

  it("lists event names seen in the last N days", async () => {
    context.store.eventNameRows = [
      { name: "page_view", count: 120, lastSeenMs: Date.UTC(2026, 8, 10, 11) },
      { name: "signup", count: 7, lastSeenMs: Date.UTC(2026, 8, 9) },
    ];
    const response = await get("/api/v1/events/names?days=7");
    expect(response.statusCode).toBe(200);
    expect(context.store.nameQueries[0]).toEqual({
      projectId: project.projectId,
      since: new Date("2026-09-03T12:00:00.000Z"),
    });
    expect(response.json()).toEqual({
      since: "2026-09-03T12:00:00.000Z",
      events: [
        { name: "page_view", count: 120, last_seen: "2026-09-10T11:00:00.000Z" },
        { name: "signup", count: 7, last_seen: "2026-09-09T00:00:00.000Z" },
      ],
    });
  });
});
