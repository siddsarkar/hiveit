import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildTestApp, type TestContext } from "./helpers.ts";

describe("health endpoints", () => {
  let context: TestContext;

  beforeEach(async () => {
    context = await buildTestApp();
  });

  afterEach(async () => {
    await context.close();
  });

  it("GET /health reports liveness without touching dependencies", async () => {
    context.store.pingError = new Error("down");
    const response = await context.app.inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok" });
  });

  it("GET /ready is 200 when both stores answer", async () => {
    const response = await context.app.inject({ method: "GET", url: "/ready" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      status: "ready",
      checks: { postgres: "ok", clickhouse: "ok" },
    });
  });

  it("GET /ready is 503 when clickhouse is unreachable", async () => {
    context.store.pingError = new Error("connection refused");
    const response = await context.app.inject({ method: "GET", url: "/ready" });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      status: "not_ready",
      checks: { postgres: "ok", clickhouse: "failed" },
    });
  });

  it("GET /ready is 503 when postgres is unreachable", async () => {
    context.readiness.postgresError = new Error("connection refused");
    const response = await context.app.inject({ method: "GET", url: "/ready" });
    expect(response.statusCode).toBe(503);
    expect(response.json().checks).toEqual({ postgres: "failed", clickhouse: "ok" });
  });

  it("GET /metrics exposes prometheus text including request metrics", async () => {
    await context.app.inject({ method: "GET", url: "/health" });
    const response = await context.app.inject({ method: "GET", url: "/metrics" });
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("text/plain");
    expect(response.body).toContain("hiveit_http_request_duration_seconds_count");
    expect(response.body).toContain('route="/health"');
    expect(response.body).toContain("hiveit_ingest_buffer_events 0");
  });
});
