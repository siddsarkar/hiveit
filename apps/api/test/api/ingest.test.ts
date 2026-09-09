import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FIXED_NOW } from "../../src/testing/fixtures.ts";
import {
  bearer,
  buildTestApp,
  createProject,
  type Payload,
  type ProjectFixture,
  type TestContext,
} from "./helpers.ts";

function wireEvent(overrides: Record<string, unknown> = {}) {
  return {
    event_id: randomUUID(),
    event: "signup",
    distinct_id: "user-1",
    properties: { plan: "pro" },
    ...overrides,
  };
}

describe("POST /e", () => {
  let context: TestContext;
  let project: ProjectFixture;

  beforeEach(async () => {
    context = await buildTestApp({
      now: () => FIXED_NOW,
      env: { HIVEIT_INGEST_MAX_EVENTS_PER_REQUEST: "3" },
    });
    project = await createProject(context);
  });

  afterEach(async () => {
    await context.close();
  });

  function post(payload: Payload, token = project.writeKey) {
    return context.app.inject({ method: "POST", url: "/e", headers: bearer(token), payload });
  }

  it("requires a write key", async () => {
    const missing = await context.app.inject({
      method: "POST",
      url: "/e",
      payload: { events: [wireEvent()] },
    });
    expect(missing.statusCode).toBe(401);
    expect(missing.json().error.code).toBe("unauthorized");

    const invalid = await post(
      { events: [wireEvent()] },
      "hvw_definitelynotarealkeyvalue000000000",
    );
    expect(invalid.statusCode).toBe(401);

    const readKey = await post({ events: [wireEvent()] }, project.readKey);
    expect(readKey.statusCode).toBe(403);
    expect(readKey.json().error.code).toBe("forbidden");
  });

  it("accepts a batch, stamps it with the project and flushes it to the store", async () => {
    const event = wireEvent({ timestamp: "2026-09-10T11:30:00.000Z" });
    const response = await post({
      events: [event],
      sdk: { name: "@hiveit/core", version: "0.0.1" },
    });
    expect(response.statusCode).toBe(202);
    expect(response.json()).toEqual({ accepted: 1 });

    await context.deps.eventBuffer.flush();
    expect(context.store.inserted).toEqual([
      {
        projectId: project.projectId,
        eventId: event.event_id,
        name: "signup",
        distinctId: "user-1",
        timestamp: new Date("2026-09-10T11:30:00.000Z"),
        receivedAt: FIXED_NOW,
        properties: { plan: "pro" },
        sdk: { name: "@hiveit/core", version: "0.0.1" },
      },
    ]);
  });

  it("defaults missing timestamps to the receive time and clamps far-future ones", async () => {
    await post({
      events: [wireEvent(), wireEvent({ timestamp: "2030-01-01T00:00:00Z" })],
    });
    await context.deps.eventBuffer.flush();
    expect(context.store.inserted.map((event) => event.timestamp)).toEqual([FIXED_NOW, FIXED_NOW]);
  });

  it("rejects invalid bodies with field-level details", async () => {
    const response = await post({ events: [wireEvent({ event_id: "nope" })] });
    expect(response.statusCode).toBe(400);
    const body = response.json();
    expect(body.error.code).toBe("validation_error");
    expect(body.error.details).toEqual([
      { path: "/events/0/event_id", message: expect.any(String) },
    ]);
    expect(context.store.inserted).toEqual([]);
  });

  it("rejects batches larger than the configured maximum", async () => {
    const response = await post({ events: [wireEvent(), wireEvent(), wireEvent(), wireEvent()] });
    expect(response.statusCode).toBe(400);
  });

  it("rejects unknown fields so typos never silently drop data", async () => {
    const response = await post({ events: [wireEvent({ user_id: "u" })] });
    expect(response.statusCode).toBe(400);
  });

  it("answers 503 with retry-after when the buffer is full", async () => {
    await context.close();
    context = await buildTestApp({
      env: { HIVEIT_INGEST_MAX_BUFFERED_EVENTS: "2", HIVEIT_INGEST_FLUSH_BATCH_SIZE: "1000" },
    });
    project = await createProject(context);

    expect((await post({ events: [wireEvent(), wireEvent()] })).statusCode).toBe(202);
    const rejected = await post({ events: [wireEvent()] });
    expect(rejected.statusCode).toBe(503);
    expect(rejected.headers["retry-after"]).toBe("1");
    expect(rejected.json().error.code).toBe("service_unavailable");
  });

  it("rate limits per key", async () => {
    await context.close();
    context = await buildTestApp({ env: { HIVEIT_RATE_LIMIT_MAX: "2" } });
    project = await createProject(context);
    const other = await createProject(context, "Other");

    expect((await post({ events: [wireEvent()] })).statusCode).toBe(202);
    expect((await post({ events: [wireEvent()] })).statusCode).toBe(202);
    const limited = await post({ events: [wireEvent()] });
    expect(limited.statusCode).toBe(429);
    expect(limited.json().error.code).toBe("rate_limited");
    expect(limited.headers["retry-after"]).toBeDefined();

    expect((await post({ events: [wireEvent()] }, other.writeKey)).statusCode).toBe(202);
  });
});
