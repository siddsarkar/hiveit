import { HiveitClient, type HiveitError, VERSION } from "@hiveit/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createProject, type ProjectFixture } from "../api/helpers.ts";
import coreScenario from "./fixtures/core-scenario.json" with { type: "json" };
import {
  type RunningService,
  recordingFetch,
  sequentialIds,
  startService,
  waitFor,
  withVersionPlaceholder,
} from "./helpers.ts";

const FIXED_NOW = new Date("2026-09-10T12:00:00.000Z");

/**
 * Contract between @hiveit/core and the service: the SDK's output for a
 * scripted scenario is pinned by a fixture, and the real HTTP service must
 * accept it and store exactly what the fixture describes. A change on either
 * side that breaks the other fails here, not in production.
 */
describe("@hiveit/core contract", () => {
  let service: RunningService;
  let project: ProjectFixture;

  beforeEach(async () => {
    service = await startService({ now: () => FIXED_NOW });
    project = await createProject(service.context);
  });

  afterEach(async () => {
    await service.close();
  });

  function client(
    overrides: {
      apiKey?: string;
      onError?: (error: HiveitError) => void;
      maxRetries?: number;
    } = {},
  ) {
    const recorder = recordingFetch();
    const instance = new HiveitClient({
      endpoint: `${service.baseUrl}/e`,
      apiKey: overrides.apiKey ?? project.writeKey,
      fetch: recorder.fetch,
      now: () => FIXED_NOW,
      generateId: sequentialIds(),
      flushAt: 100,
      flushIntervalMs: 60_000,
      maxRetries: overrides.maxRetries ?? 1,
      retryBaseMs: 20,
      retryMaxMs: 200,
      onError: overrides.onError ?? (() => {}),
    });
    return { client: instance, requests: recorder.requests };
  }

  it("sends the recorded batch and the service stores every event as described", async () => {
    const { client: sdk, requests } = client();

    sdk.capture({
      event: "page_view",
      distinctId: "anon-1",
      properties: {
        path: "/pricing",
        referrer: null,
        experiments: ["a", "b"],
        viewport: { width: 1280, height: 720 },
      },
    });
    sdk.identify({
      distinctId: "user-42",
      anonymousId: "anon-1",
      properties: { plan: "pro", seats: 3 },
    });
    sdk.capture({
      event: "signup",
      distinctId: "user-42",
      timestamp: new Date("2026-09-10T11:59:00.000Z"),
    });
    sdk.alias({ distinctId: "user-42", alias: "legacy-7" });
    await sdk.flush();

    expect(requests).toHaveLength(1);
    const request = requests[0];
    expect(request?.method).toBe("POST");
    expect(request?.url).toBe(`${service.baseUrl}/e`);
    expect(request?.headers).toEqual({
      "content-type": "application/json",
      authorization: `Bearer ${project.writeKey}`,
    });
    const body: unknown = JSON.parse(request?.body ?? "");
    expect((body as { sdk: { version: string } }).sdk.version).toBe(VERSION);
    expect(withVersionPlaceholder(body)).toEqual(coreScenario);

    await service.context.deps.eventBuffer.flush();
    const stored = service.context.store.inserted.map((event) => ({
      eventId: event.eventId,
      name: event.name,
      distinctId: event.distinctId,
      timestamp: event.timestamp.toISOString(),
      properties: event.properties,
      sdk: event.sdk,
    }));
    expect(stored).toEqual(
      coreScenario.events.map((event) => ({
        eventId: event.event_id,
        name: event.event,
        distinctId: event.distinct_id,
        timestamp: event.timestamp,
        properties: event.properties,
        sdk: { name: "@hiveit/core", version: VERSION },
      })),
    );
    expect(stored.every((event) => event.eventId === event.eventId.toLowerCase())).toBe(true);
    expect(
      service.context.store.inserted.every((event) => event.projectId === project.projectId),
    ).toBe(true);
    await sdk.shutdown();
  });

  it("drops a batch the service rejects and reports the reason, without retrying", async () => {
    const errors: HiveitError[] = [];
    const { client: sdk, requests } = client({
      apiKey: "hvw_00000000000000000000000000000000",
      onError: (error) => errors.push(error),
    });
    sdk.capture({ event: "signup", distinctId: "u1" });
    await sdk.flush();

    expect(requests).toHaveLength(1);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.code).toBe("events_dropped");
    expect(errors[0]?.status).toBe(401);
    expect(errors[0]?.message).toContain("Invalid API key");
    expect(sdk.queueSize).toBe(0);
    await sdk.shutdown();
  });

  it("retries when the service is backlogged and delivers once it recovers", async () => {
    await service.close();
    // A one-event buffer whose store is down: the second batch is refused with 503 + Retry-After.
    service = await startService({
      now: () => FIXED_NOW,
      env: {
        HIVEIT_INGEST_MAX_BUFFERED_EVENTS: "1",
        HIVEIT_INGEST_FLUSH_BATCH_SIZE: "1000",
        HIVEIT_INGEST_FLUSH_INTERVAL_MS: "60000",
      },
    });
    project = await createProject(service.context);
    service.context.store.insertError = new Error("clickhouse down");
    const errors: HiveitError[] = [];
    const { client: sdk, requests } = client({
      onError: (error) => errors.push(error),
      maxRetries: 10,
    });

    sdk.capture({ event: "a", distinctId: "u1" });
    await sdk.flush();
    expect(requests.map((request) => request.status)).toEqual([202]);
    expect(service.context.deps.eventBuffer.size()).toBe(1);

    sdk.capture({ event: "b", distinctId: "u1" });
    const retrying = sdk.flush();
    await waitFor(() => requests[1]?.status === 503);

    // The store recovers and the service drains its buffer; the SDK retry now succeeds.
    service.context.store.insertError = null;
    await service.context.deps.eventBuffer.flush();
    await retrying;

    expect(requests.map((request) => request.status)).toEqual([202, 503, 202]);
    expect(errors).toEqual([]);
    expect(sdk.queueSize).toBe(0);
    await service.context.deps.eventBuffer.flush();
    expect(service.context.store.inserted.map((event) => event.name)).toEqual(["a", "b"]);
    await sdk.shutdown();
  });
});
