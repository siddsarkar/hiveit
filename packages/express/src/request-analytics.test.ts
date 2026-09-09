import type { HiveitClient, HiveitError } from "@hiveit/core";
import { describe, expect, it, vi } from "vitest";
import { createRequestAnalytics } from "./request-analytics.ts";

function stubClient() {
  const capture = vi.fn();
  const identify = vi.fn();
  const alias = vi.fn();
  const errors: HiveitError[] = [];
  const client = {
    capture,
    identify,
    alias,
    reportError: (error: HiveitError) => errors.push(error),
  } as unknown as HiveitClient;
  return { client, capture, identify, alias, errors };
}

describe("createRequestAnalytics", () => {
  it("tracks under the resolved id, allowing an override", () => {
    const { client, capture } = stubClient();
    const analytics = createRequestAnalytics(client, "anon-1");
    const timestamp = new Date("2026-09-10T12:00:00Z");
    analytics.track("view", { path: "/" });
    analytics.track("view", undefined, { distinctId: "user-9", timestamp });
    expect(capture.mock.calls).toEqual([
      [{ event: "view", distinctId: "anon-1", properties: { path: "/" }, timestamp: undefined }],
      [{ event: "view", distinctId: "user-9", properties: undefined, timestamp }],
    ]);
    expect(analytics.distinctId).toBe("anon-1");
  });

  it("drops and reports when no id is available", () => {
    const { client, capture, alias, errors } = stubClient();
    const analytics = createRequestAnalytics(client, undefined);
    analytics.track("view");
    analytics.alias("x");
    expect(capture).not.toHaveBeenCalled();
    expect(alias).not.toHaveBeenCalled();
    expect(errors.map((error) => error.code)).toEqual([
      "missing_distinct_id",
      "missing_distinct_id",
    ]);
    expect(errors[0]?.message).toContain('track("view")');
  });

  it("identify merges the request id only when it differs from the user id", () => {
    const { client, identify } = stubClient();
    createRequestAnalytics(client, "anon-1").identify("user-1", { plan: "pro" });
    createRequestAnalytics(client, "user-1").identify("user-1");
    createRequestAnalytics(client, undefined).identify("user-1");
    expect(identify.mock.calls).toEqual([
      [{ distinctId: "user-1", anonymousId: "anon-1", properties: { plan: "pro" } }],
      [{ distinctId: "user-1", anonymousId: undefined, properties: undefined }],
      [{ distinctId: "user-1", anonymousId: undefined, properties: undefined }],
    ]);
  });

  it("attributes the rest of the request to the user after identify", () => {
    const { client, capture, identify } = stubClient();
    const analytics = createRequestAnalytics(client, "anon-1");
    analytics.identify("user-1");
    analytics.track("signup");
    analytics.identify("user-1", { plan: "pro" });
    expect(analytics.distinctId).toBe("user-1");
    expect(capture).toHaveBeenCalledWith(
      expect.objectContaining({ event: "signup", distinctId: "user-1" }),
    );
    // The second identify carries no anonymous id: the request is already the user.
    expect(identify.mock.calls[1]).toEqual([
      { distinctId: "user-1", anonymousId: undefined, properties: { plan: "pro" } },
    ]);
  });

  it("alias uses the resolved id or an override", () => {
    const { client, alias } = stubClient();
    const analytics = createRequestAnalytics(client, "user-1");
    analytics.alias("legacy");
    analytics.alias("legacy", { distinctId: "user-2" });
    expect(alias.mock.calls).toEqual([
      [{ distinctId: "user-1", alias: "legacy" }],
      [{ distinctId: "user-2", alias: "legacy" }],
    ]);
  });
});
