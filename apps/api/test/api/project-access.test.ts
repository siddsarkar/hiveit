import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PROJECT_HEADER } from "../../src/plugins/auth.ts";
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

/**
 * The dashboard signs in with the admin token and picks a project, so every
 * query route accepts the admin token plus a project header. Ingestion does
 * not: the admin token can never write events.
 */
describe("admin token on query routes", () => {
  let context: TestContext;
  let acme: ProjectFixture;
  let other: ProjectFixture;

  beforeEach(async () => {
    context = await buildTestApp();
    acme = await createProject(context, "Acme");
    other = await createProject(context, "Other");
  });

  afterEach(async () => {
    await context.close();
  });

  function asAdmin(
    method: "GET" | "POST",
    url: string,
    projectId: string | undefined,
    payload?: Payload,
  ) {
    return context.app.inject({
      method,
      url,
      headers:
        projectId === undefined
          ? bearer(context.adminToken)
          : { ...bearer(context.adminToken), [PROJECT_HEADER]: projectId },
      payload,
    });
  }

  it("scopes a query to the project named in the header", async () => {
    const response = await asAdmin("POST", "/api/v1/query/insights", other.projectId, baseQuery);
    expect(response.statusCode).toBe(200);
    expect(context.store.insightsQueries.map((query) => query.projectId)).toEqual([
      other.projectId,
    ]);
  });

  it("requires the header and a project that exists", async () => {
    const missing = await asAdmin("POST", "/api/v1/query/insights", undefined, baseQuery);
    expect(missing.statusCode).toBe(400);
    expect(missing.json().error.code).toBe("bad_request");
    expect(missing.json().error.message).toContain(PROJECT_HEADER);

    const malformed = await asAdmin("POST", "/api/v1/query/insights", "acme", baseQuery);
    expect(malformed.statusCode).toBe(400);

    const unknown = await asAdmin("POST", "/api/v1/query/insights", randomUUID(), baseQuery);
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json().error.code).toBe("not_found");
    expect(context.store.insightsQueries).toEqual([]);
  });

  it("covers the whole read surface, including saved reports", async () => {
    const created = await asAdmin("POST", "/api/v1/reports", acme.projectId, {
      kind: "insights",
      name: "Signups",
      spec: baseQuery,
    });
    expect(created.statusCode).toBe(201);

    // The report belongs to Acme: visible with Acme's read key, invisible from Other.
    const viaKey = await context.app.inject({
      method: "GET",
      url: "/api/v1/reports",
      headers: bearer(acme.readKey),
    });
    expect(viaKey.json().reports).toHaveLength(1);
    const fromOther = await asAdmin("GET", "/api/v1/reports", other.projectId);
    expect(fromOther.json().reports).toEqual([]);

    const names = await asAdmin("GET", "/api/v1/events/names?days=1", acme.projectId);
    expect(names.statusCode).toBe(200);
  });

  it("never lets the admin token ingest events", async () => {
    const response = await asAdmin("POST", "/e", acme.projectId, {
      events: [{ event_id: randomUUID(), event: "signup", distinct_id: "u1" }],
      sdk: { name: "test", version: "0" },
    });
    expect(response.statusCode).toBe(401);
  });

  it("does not let a project header widen a read key", async () => {
    const response = await context.app.inject({
      method: "POST",
      url: "/api/v1/query/insights",
      headers: { ...bearer(acme.readKey), [PROJECT_HEADER]: other.projectId },
      payload: baseQuery,
    });
    expect(response.statusCode).toBe(200);
    expect(context.store.insightsQueries.map((query) => query.projectId)).toEqual([acme.projectId]);
  });

  it("rejects a wrong admin token on query routes", async () => {
    const response = await context.app.inject({
      method: "POST",
      url: "/api/v1/query/insights",
      headers: { ...bearer(`${context.adminToken}x`), [PROJECT_HEADER]: acme.projectId },
      payload: baseQuery,
    });
    expect(response.statusCode).toBe(401);
  });
});
