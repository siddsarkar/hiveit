import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bearer, buildTestApp, createProject, type TestContext } from "./helpers.ts";

describe("error responses", () => {
  let context: TestContext;

  beforeEach(async () => {
    context = await buildTestApp();
  });

  afterEach(async () => {
    await context.close();
  });

  it("unknown routes return the standard error shape", async () => {
    const response = await context.app.inject({ method: "GET", url: "/nope" });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      error: { code: "not_found", message: "Route GET /nope not found" },
      request_id: expect.any(String),
    });
  });

  it("malformed JSON is a bad_request, not a server error", async () => {
    const { writeKey } = await createProject(context);
    const response = await context.app.inject({
      method: "POST",
      url: "/e",
      headers: { ...bearer(writeKey), "content-type": "application/json" },
      payload: "{not json",
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe("bad_request");
  });

  it("echoes a sane upstream request id and mints one otherwise", async () => {
    const provided = await context.app.inject({
      method: "GET",
      url: "/health",
      headers: { "x-request-id": "trace-123" },
    });
    expect(provided.headers["x-request-id"]).toBe("trace-123");

    const oversized = await context.app.inject({
      method: "GET",
      url: "/health",
      headers: { "x-request-id": "x".repeat(200) },
    });
    expect(oversized.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("returns 500 without internal details when a dependency throws unexpectedly", async () => {
    const { readKey } = await createProject(context);
    context.store.queryInsights = async () => {
      throw new Error("secret internal detail");
    };
    const response = await context.app.inject({
      method: "POST",
      url: "/api/v1/query/insights",
      headers: bearer(readKey),
      payload: {
        events: [{ name: "signup" }],
        date_range: { from: "2026-09-01T00:00:00Z", to: "2026-09-02T00:00:00Z" },
      },
    });
    expect(response.statusCode).toBe(500);
    expect(response.json().error).toEqual({
      code: "internal_error",
      message: "Internal server error",
    });
    expect(response.body).not.toContain("secret internal detail");
  });
});
