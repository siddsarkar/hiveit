import { createHiveitRoute, VERSION } from "@hiveit/next";
import { createClient } from "@hiveit/next/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createProject, type ProjectFixture } from "../api/helpers.ts";
import browserBatch from "./fixtures/browser-batch.json" with { type: "json" };
import nextScenario from "./fixtures/next-server-scenario.json" with { type: "json" };
import {
  type RunningService,
  recordingFetch,
  sequentialIds,
  startService,
  withVersionPlaceholder,
} from "./helpers.ts";

const FIXED_NOW = new Date("2026-09-10T12:00:00.000Z");

/**
 * Contract between @hiveit/next and the service: the App Router route
 * forwards a browser batch to the real service with the write key attached,
 * and the server client's output is pinned by a fixture.
 */
describe("@hiveit/next contract", () => {
  let service: RunningService;
  let project: ProjectFixture;

  beforeEach(async () => {
    service = await startService({ now: () => FIXED_NOW });
    project = await createProject(service.context);
  });

  afterEach(async () => {
    await service.close();
  });

  it("the route handler delivers a browser batch with the write key", async () => {
    const recorder = recordingFetch();
    const route = createHiveitRoute({
      target: service.baseUrl,
      apiKey: project.writeKey,
      fetch: recorder.fetch,
    });

    const response = await route.POST(
      new Request("https://app.example/api/hiveit/e", {
        method: "POST",
        headers: { "content-type": "application/json", "x-request-id": "trace-1" },
        body: JSON.stringify(browserBatch),
      }),
    );
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ accepted: 1 });
    expect(response.headers.get("x-request-id")).toBe("trace-1");

    expect(recorder.requests).toHaveLength(1);
    expect(recorder.requests[0]?.headers.authorization).toBe(`Bearer ${project.writeKey}`);
    expect(JSON.parse(recorder.requests[0]?.body ?? "")).toEqual(browserBatch);

    await service.context.deps.eventBuffer.flush();
    expect(service.context.store.inserted).toHaveLength(1);
    expect(service.context.store.inserted[0]).toMatchObject({
      projectId: project.projectId,
      eventId: "00000000-0000-4000-8000-00000000b001",
      distinctId: "anon-browser",
      sdk: { name: "@hiveit/browser", version: "0.0.0" },
    });
  });

  it("the route handler passes the service's validation errors back to the browser", async () => {
    const route = createHiveitRoute({ target: service.baseUrl, apiKey: project.writeKey });
    const response = await route.POST(
      new Request("https://app.example/api/hiveit/e", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ events: [{ ...browserBatch.events[0], event_id: "nope" }] }),
      }),
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as {
      error: { code: string; details: Array<{ path: string }> };
    };
    expect(body.error.code).toBe("validation_error");
    expect(body.error.details[0]?.path).toBe("/events/0/event_id");
    expect(service.context.store.inserted).toEqual([]);
  });

  it("the server client sends the recorded batch", async () => {
    const recorder = recordingFetch();
    const client = createClient({
      endpoint: `${service.baseUrl}/e`,
      apiKey: project.writeKey,
      fetch: recorder.fetch,
      now: () => FIXED_NOW,
      generateId: sequentialIds(),
      flushAt: 100,
      flushIntervalMs: 60_000,
      onError: () => {},
    });
    client.capture({
      event: "order_placed",
      distinctId: "user-42",
      properties: { total: 4200, currency: "EUR" },
    });
    await client.flush();

    const body: unknown = JSON.parse(recorder.requests[0]?.body ?? "");
    expect((body as { sdk: { version: string } }).sdk.version).toBe(VERSION);
    expect(withVersionPlaceholder(body)).toEqual(nextScenario);

    await service.context.deps.eventBuffer.flush();
    expect(service.context.store.inserted[0]).toMatchObject({
      name: "order_placed",
      distinctId: "user-42",
      sdk: { name: "@hiveit/next", version: VERSION },
    });
    await client.shutdown();
  });
});
