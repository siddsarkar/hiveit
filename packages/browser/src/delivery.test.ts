import { afterEach, describe, expect, it, vi } from "vitest";
import { hiveit, type Scope } from "./client.ts";

/**
 * The HTTP path, exercised through the real transport rather than a double:
 * what the browser actually puts on the wire, and how the last batch leaves
 * a page that is going away.
 */

const original = {
  fetch: globalThis.fetch,
  window: (globalThis as { window?: unknown }).window,
};

function stubFetch(): ReturnType<typeof vi.fn> {
  const calls = vi.fn(async () => new Response(JSON.stringify({ accepted: 1 }), { status: 202 }));
  globalThis.fetch = calls as unknown as typeof fetch;
  return calls;
}

function minimalScope(): Scope {
  return {
    location: { href: "https://a.example/", pathname: "/", search: "" },
    addEventListener: () => {},
    removeEventListener: () => {},
  } as unknown as Scope;
}

afterEach(() => {
  globalThis.fetch = original.fetch;
  Object.defineProperty(globalThis, "window", {
    value: original.window,
    configurable: true,
    writable: true,
  });
});

describe("delivery", () => {
  it("posts the batch to the endpoint with the write key when one is given", async () => {
    const calls = stubFetch();
    const analytics = hiveit({
      endpoint: "https://hiveit.example/e",
      apiKey: "hvw_key",
      scope: minimalScope(),
      pageviews: false,
      flushAt: 100,
      flushIntervalMs: 60_000,
      onError: () => {},
    });
    analytics.track("signup");
    await analytics.flush();

    const [url, init] = calls.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://hiveit.example/e");
    expect(init.headers).toMatchObject({ authorization: "Bearer hvw_key" });
    expect(init.keepalive).toBeUndefined();
    await analytics.shutdown();
  });

  it("sends the final batch with keepalive, so the browser delivers it after the page is gone", async () => {
    const calls = stubFetch();
    const analytics = hiveit({
      endpoint: "/api/hiveit/e",
      scope: minimalScope(),
      pageviews: false,
      flushAt: 100,
      flushIntervalMs: 60_000,
      onError: () => {},
    });
    analytics.track("signup");
    await analytics.shutdown();

    const [, init] = calls.mock.calls.at(-1) as [string, RequestInit];
    expect(init.keepalive).toBe(true);
    // No key in proxy mode: the proxy attaches it server-side.
    expect(init.headers).not.toHaveProperty("authorization");
  });

  it("defaults to the real window when no scope is passed", async () => {
    stubFetch();
    const listeners: string[] = [];
    Object.defineProperty(globalThis, "window", {
      value: {
        location: { href: "https://a.example/from-global", pathname: "/from-global", search: "" },
        addEventListener: (type: string) => listeners.push(type),
        removeEventListener: () => {},
      },
      configurable: true,
      writable: true,
    });

    const analytics = hiveit({
      endpoint: "/api/hiveit/e",
      pageviews: false,
      flushAt: 100,
      flushIntervalMs: 60_000,
      onError: () => {},
    });
    analytics.track("signup");
    await analytics.flush();

    // It found the global window: the page context proves which scope was used.
    expect(listeners).toContain("pagehide");
    await analytics.shutdown();
  });
});
