import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createClient, hiveit, hiveitProxy, VERSION } from "@hiveit/express";
import express from "express";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createProject, type ProjectFixture } from "../api/helpers.ts";
import browserBatch from "./fixtures/browser-batch.json" with { type: "json" };
import expressScenario from "./fixtures/express-server-scenario.json" with { type: "json" };
import {
  type RunningService,
  recordingFetch,
  sequentialIds,
  startService,
  withVersionPlaceholder,
} from "./helpers.ts";

const FIXED_NOW = new Date("2026-09-10T12:00:00.000Z");

async function listen(server: Server): Promise<string> {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/**
 * Contract between @hiveit/express and the service: server-side tracking via
 * req.hiveit produces the pinned batch, and the proxy route delivers browser
 * batches to the real service with the write key attached.
 */
describe("@hiveit/express contract", () => {
  let service: RunningService;
  let project: ProjectFixture;
  let app: Server;
  let appUrl: string;
  let requests: ReturnType<typeof recordingFetch>["requests"];
  let client: ReturnType<typeof createClient>;

  beforeEach(async () => {
    service = await startService({ now: () => FIXED_NOW });
    project = await createProject(service.context);
    const recorder = recordingFetch();
    requests = recorder.requests;
    client = createClient({
      endpoint: `${service.baseUrl}/e`,
      apiKey: project.writeKey,
      fetch: recorder.fetch,
      now: () => FIXED_NOW,
      generateId: sequentialIds(),
      flushAt: 100,
      flushIntervalMs: 60_000,
      onError: () => {},
    });

    const expressApp = express();
    expressApp.use(express.json());
    expressApp.use(
      "/api/hiveit",
      hiveitProxy({ target: service.baseUrl, apiKey: project.writeKey, fetch: recorder.fetch }),
    );
    expressApp.use(hiveit({ client, distinctId: (req) => req.header("x-anon-id") }));
    expressApp.post("/signup", (req, res) => {
      req.hiveit.identify("user-42", { plan: "pro" });
      req.hiveit.track("signup", { method: "email" });
      res.status(201).json({ ok: true });
    });
    app = createServer(expressApp);
    appUrl = await listen(app);
  });

  afterEach(async () => {
    await client.shutdown();
    await new Promise<void>((resolve) => app.close(() => resolve()));
    await service.close();
  });

  it("server-side tracking through req.hiveit sends the recorded batch", async () => {
    const response = await fetch(`${appUrl}/signup`, {
      method: "POST",
      headers: { "x-anon-id": "anon-1" },
    });
    expect(response.status).toBe(201);
    await client.flush();

    expect(requests).toHaveLength(1);
    const body: unknown = JSON.parse(requests[0]?.body ?? "");
    expect((body as { sdk: { version: string } }).sdk.version).toBe(VERSION);
    expect(withVersionPlaceholder(body)).toEqual(expressScenario);

    await service.context.deps.eventBuffer.flush();
    expect(service.context.store.inserted.map((event) => [event.name, event.distinctId])).toEqual([
      ["$identify", "user-42"],
      ["signup", "user-42"],
    ]);
    expect(service.context.store.inserted[0]?.sdk).toEqual({
      name: "@hiveit/express",
      version: VERSION,
    });
  });

  it("the proxy delivers a browser batch to the service with the write key", async () => {
    const response = await fetch(`${appUrl}/api/hiveit/e`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(browserBatch),
    });
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ accepted: 1 });

    expect(requests).toHaveLength(1);
    expect(requests[0]?.headers.authorization).toBe(`Bearer ${project.writeKey}`);
    expect(JSON.parse(requests[0]?.body ?? "")).toEqual(browserBatch);

    await service.context.deps.eventBuffer.flush();
    expect(service.context.store.inserted).toHaveLength(1);
    expect(service.context.store.inserted[0]).toMatchObject({
      projectId: project.projectId,
      eventId: "00000000-0000-4000-8000-00000000b001",
      distinctId: "anon-browser",
      sdk: { name: "@hiveit/browser", version: "0.0.0" },
    });
  });

  it("the proxy passes the service's validation errors back to the browser", async () => {
    const response = await fetch(`${appUrl}/api/hiveit/e`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ events: [{ ...browserBatch.events[0], event_id: "nope" }] }),
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as {
      error: { code: string; details: Array<{ path: string }> };
    };
    expect(body.error.code).toBe("validation_error");
    expect(body.error.details[0]?.path).toBe("/events/0/event_id");
    expect(service.context.store.inserted).toEqual([]);
  });
});
