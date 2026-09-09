import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  bearer,
  buildTestApp,
  createProject,
  type Payload,
  type ProjectFixture,
  type TestContext,
} from "./helpers.ts";

const insightsSpec = {
  events: [{ name: "signup" }],
  date_range: { from: "2026-09-01T00:00:00Z", to: "2026-09-08T00:00:00Z" },
};

describe("saved reports", () => {
  let context: TestContext;
  let project: ProjectFixture;

  beforeEach(async () => {
    context = await buildTestApp();
    project = await createProject(context);
  });

  afterEach(async () => {
    await context.close();
  });

  function call(
    method: "GET" | "POST" | "PUT" | "DELETE",
    url: string,
    payload?: Payload,
    token = project.readKey,
  ) {
    return context.app.inject({ method, url, headers: bearer(token), payload });
  }

  it("creates, lists, reads, updates and deletes a report", async () => {
    const created = await call("POST", "/api/v1/reports", {
      kind: "insights",
      name: "  Signups per day ",
      spec: insightsSpec,
    });
    expect(created.statusCode).toBe(201);
    const report = created.json();
    expect(report).toEqual({
      id: expect.any(String),
      name: "Signups per day",
      kind: "insights",
      // Stored normalised: defaults are materialised so the report always runs the same way.
      spec: { ...insightsSpec, interval: "day", measure: "total", filters: [] },
      created_at: expect.any(String),
      updated_at: expect.any(String),
    });

    expect((await call("GET", "/api/v1/reports")).json()).toEqual({ reports: [report] });
    expect((await call("GET", `/api/v1/reports/${report.id}`)).json()).toEqual(report);

    const updated = await call("PUT", `/api/v1/reports/${report.id}`, {
      kind: "insights",
      name: "Weekly signups",
      spec: { ...insightsSpec, interval: "week" },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({ name: "Weekly signups", spec: { interval: "week" } });

    expect((await call("DELETE", `/api/v1/reports/${report.id}`)).statusCode).toBe(204);
    expect((await call("GET", `/api/v1/reports/${report.id}`)).statusCode).toBe(404);
    expect((await call("DELETE", `/api/v1/reports/${report.id}`)).statusCode).toBe(404);
  });

  it("validates the spec against the query schema of its kind", async () => {
    const badFunnel = await call("POST", "/api/v1/reports", {
      kind: "funnel",
      name: "Broken",
      spec: { steps: [{ name: "only-one" }], date_range: insightsSpec.date_range },
    });
    expect(badFunnel.statusCode).toBe(400);
    expect(badFunnel.json().error.details[0].path).toBe("/spec/steps");

    const unknownKind = await call("POST", "/api/v1/reports", { kind: "pie", name: "x", spec: {} });
    expect(unknownKind.statusCode).toBe(400);

    const retention = await call("POST", "/api/v1/reports", {
      kind: "retention",
      name: "Weekly retention",
      spec: {
        start_event: { name: "signup" },
        date_range: insightsSpec.date_range,
        interval: "week",
      },
    });
    expect(retention.statusCode).toBe(201);
    expect(retention.json().spec.periods).toBe(7);
  });

  it("refuses to change a report's kind on update", async () => {
    const created = (
      await call("POST", "/api/v1/reports", { kind: "insights", name: "a", spec: insightsSpec })
    ).json();
    const response = await call("PUT", `/api/v1/reports/${created.id}`, {
      kind: "funnel",
      name: "a",
      spec: { steps: [{ name: "a" }, { name: "b" }], date_range: insightsSpec.date_range },
    });
    expect(response.statusCode).toBe(404);
  });

  it("scopes reports to the key's project and requires a read key", async () => {
    const other = await createProject(context, "Other");
    const created = (
      await call("POST", "/api/v1/reports", { kind: "insights", name: "mine", spec: insightsSpec })
    ).json();
    expect((await call("GET", "/api/v1/reports", undefined, other.readKey)).json()).toEqual({
      reports: [],
    });
    expect(
      (await call("GET", `/api/v1/reports/${created.id}`, undefined, other.readKey)).statusCode,
    ).toBe(404);
    expect(
      (await call("DELETE", `/api/v1/reports/${created.id}`, undefined, other.readKey)).statusCode,
    ).toBe(404);
    expect((await call("GET", "/api/v1/reports", undefined, project.writeKey)).statusCode).toBe(
      403,
    );
    expect((await call("GET", `/api/v1/reports/${randomUUID()}`)).statusCode).toBe(404);
    expect((await call("GET", "/api/v1/reports/not-a-uuid")).statusCode).toBe(400);
  });
});
