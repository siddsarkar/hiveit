import { hiveit, type Scope, VERSION } from "@hiveit/browser";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createProject, type ProjectFixture } from "../api/helpers.ts";
import browserScenario from "./fixtures/browser-scenario.json" with { type: "json" };
import {
  type RunningService,
  recordingFetch,
  sequentialIds,
  startService,
  withVersionPlaceholder,
} from "./helpers.ts";

const FIXED_NOW = new Date("2026-09-10T12:00:00.000Z");

/**
 * Contract between @hiveit/browser and the service. The page is a stub, so
 * the whole scenario is deterministic: the request the SDK builds must equal
 * the pinned fixture, and the service must store exactly what it describes.
 */
describe("@hiveit/browser contract", () => {
  let service: RunningService;
  let project: ProjectFixture;

  beforeEach(async () => {
    service = await startService({ now: () => FIXED_NOW });
    project = await createProject(service.context);
  });

  afterEach(async () => {
    await service.close();
  });

  /** A page with a campaign URL, a referrer and a viewport: everything context reads. */
  function fakePage(): Scope {
    const store = new Map<string, string>();
    return {
      location: {
        href: "https://shop.example/pricing?utm_source=newsletter&session=secret",
        pathname: "/pricing",
        search: "?utm_source=newsletter&session=secret",
      },
      document: {
        referrer: "https://news.example/post?utm_source=twitter",
        title: "Pricing",
        visibilityState: "visible",
        addEventListener: () => {},
        removeEventListener: () => {},
      },
      screen: { width: 2560, height: 1440 },
      innerWidth: 1280,
      innerHeight: 720,
      navigator: { language: "en-GB" },
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
        removeItem: (key: string) => void store.delete(key),
      },
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as Scope;
  }

  it("sends the recorded batch and the service stores every event as described", async () => {
    const recorder = recordingFetch();
    const analytics = hiveit({
      endpoint: `${service.baseUrl}/e`,
      apiKey: project.writeKey,
      fetch: recorder.fetch,
      scope: fakePage(),
      autocapture: true,
      now: () => FIXED_NOW,
      generateId: sequentialIds(),
      flushAt: 100,
      flushIntervalMs: 60_000,
      onError: () => {},
    });

    // The pageview fires on construction; the rest is a session.
    analytics.track("$autocapture_click", {
      $element_tag: "button",
      $element_text: "Start free trial",
      $element_id: "cta",
      $element_classes: "btn primary",
    });
    analytics.identify("user-42", { plan: "pro" });
    analytics.track("signup", { plan: "pro" });
    await analytics.flush();

    expect(recorder.requests).toHaveLength(1);
    const request = recorder.requests[0];
    expect(request?.headers).toEqual({
      "content-type": "application/json",
      authorization: `Bearer ${project.writeKey}`,
    });
    const body: unknown = JSON.parse(request?.body ?? "");
    expect((body as { sdk: { version: string } }).sdk.version).toBe(VERSION);
    expect(withVersionPlaceholder(body)).toEqual(browserScenario);
    // The session token in the URL never leaves the page.
    expect(request?.body).not.toContain("secret");

    await service.context.deps.eventBuffer.flush();
    expect(service.context.store.inserted.map((event) => [event.name, event.distinctId])).toEqual(
      browserScenario.events.map((event) => [event.event, event.distinct_id]),
    );
    expect(
      service.context.store.inserted.every((event) => event.projectId === project.projectId),
    ).toBe(true);
    // The identify merged the anonymous id: both now resolve to one person.
    const anonymousId = browserScenario.events[0]?.distinct_id ?? "";
    const person = await service.context.identity.findPersonByDistinctId(
      project.projectId,
      anonymousId,
    );
    expect(person?.distinctIds).toEqual([anonymousId, "user-42"]);
    expect(person?.isIdentified).toBe(true);

    await analytics.shutdown();
  });
});
