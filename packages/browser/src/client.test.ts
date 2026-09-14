import type { SendOutcome, Transport, WireBatch, WireEvent } from "@hiveit/core";
import { describe, expect, it, vi } from "vitest";
import { hiveit, type Scope } from "./client.ts";
import { AUTOCAPTURE_CLICK_EVENT, PAGEVIEW_EVENT } from "./events.ts";
import type { KeyValueStorage } from "./storage.ts";
import { VERSION } from "./version.ts";

class RecordingTransport implements Transport {
  readonly batches: WireBatch[] = [];

  async send(batch: WireBatch): Promise<SendOutcome> {
    this.batches.push(batch);
    return { kind: "ok" };
  }

  events(): WireEvent[] {
    return this.batches.flatMap((batch) => batch.events);
  }
}

function memoryStorage(): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

/** A window stub good enough for the wiring: listeners, history and a location. */
function fakeScope(href = "https://a.example/pricing") {
  const listeners = new Map<string, Array<(event: unknown) => void>>();
  const documentListeners = new Map<string, Array<(event: unknown) => void>>();
  const location = { href, pathname: "/pricing", search: "" };
  const add = (map: typeof listeners) => (type: string, listener: (event: unknown) => void) => {
    map.set(type, [...(map.get(type) ?? []), listener]);
  };
  const remove = (map: typeof listeners) => (type: string, listener: (event: unknown) => void) => {
    map.set(
      type,
      (map.get(type) ?? []).filter((candidate) => candidate !== listener),
    );
  };
  const storage = memoryStorage();
  const document = {
    referrer: "",
    title: "Pricing",
    visibilityState: "visible",
    addEventListener: add(documentListeners) as never,
    removeEventListener: remove(documentListeners) as never,
  };
  const scope = {
    location,
    document,
    localStorage: storage,
    history: {
      pushState(_data: unknown, _unused: string, url?: string | URL | null) {
        if (url != null) {
          location.href = `https://a.example${String(url)}`;
          location.pathname = String(url);
        }
      },
      replaceState() {},
    },
    addEventListener: add(listeners) as never,
    removeEventListener: remove(listeners) as never,
  } as unknown as Scope;

  return {
    scope,
    storage,
    document,
    location,
    history: (
      scope as unknown as { history: { pushState: (a: unknown, b: string, c: string) => void } }
    ).history,
    fire(type: string, event: unknown = {}) {
      for (const listener of listeners.get(type) ?? []) {
        listener(event);
      }
    },
    fireDocument(type: string) {
      for (const listener of documentListeners.get(type) ?? []) {
        listener({});
      }
    },
    listenerCount: (type: string) => (listeners.get(type) ?? []).length,
  };
}

function setup(options: Partial<Parameters<typeof hiveit>[0]> = {}) {
  const transport = new RecordingTransport();
  const win = fakeScope();
  const analytics = hiveit({
    endpoint: "/api/hiveit/e",
    transport,
    scope: win.scope,
    flushAt: 100,
    flushIntervalMs: 60_000,
    onError: () => {},
    ...options,
  });
  return { analytics, transport, win };
}

describe("hiveit()", () => {
  it("sends a pageview on load, with page context and the SDK name", async () => {
    const { analytics, transport } = setup();
    await analytics.flush();

    const [event] = transport.events();
    expect(event?.event).toBe(PAGEVIEW_EVENT);
    expect(event?.properties).toMatchObject({
      $current_url: "https://a.example/pricing",
      $pathname: "/pricing",
      $title: "Pricing",
      $lib: "@hiveit/browser",
      $lib_version: VERSION,
    });
    expect(transport.batches[0]?.sdk).toEqual({ name: "@hiveit/browser", version: VERSION });
    await analytics.shutdown();
  });

  it("sends a pageview on client-side navigation", async () => {
    const { analytics, transport, win } = setup();
    win.history.pushState(null, "", "/checkout");
    await analytics.flush();

    const pageviews = transport.events().filter((event) => event.event === PAGEVIEW_EVENT);
    expect(pageviews).toHaveLength(2);
    expect(pageviews[1]?.properties.$pathname).toBe("/checkout");
    await analytics.shutdown();
  });

  it("can be turned off", async () => {
    const { analytics, transport, win } = setup({ pageviews: false });
    win.history.pushState(null, "", "/checkout");
    await analytics.flush();
    expect(transport.events()).toEqual([]);
    await analytics.shutdown();
  });

  it("merges page context into ordinary events", async () => {
    const { analytics, transport } = setup({ pageviews: false });
    analytics.track("signup", { plan: "pro" });
    await analytics.flush();

    expect(transport.events()[0]?.properties).toMatchObject({
      plan: "pro",
      $current_url: "https://a.example/pricing",
      $lib: "@hiveit/browser",
    });
    await analytics.shutdown();
  });

  it("keeps the anonymous id across instances and merges it on identify", async () => {
    const { analytics, transport, win } = setup({ pageviews: false });
    const anonymousId = analytics.distinctId;
    expect(analytics.isIdentified).toBe(false);

    analytics.identify("user-42", { plan: "pro" });
    expect(analytics.distinctId).toBe("user-42");
    expect(analytics.isIdentified).toBe(true);
    await analytics.flush();
    await analytics.shutdown();

    const identify = transport.events().find((event) => event.event === "$identify");
    expect(identify?.properties).toEqual({
      $anon_distinct_id: anonymousId,
      $set: { plan: "pro" },
    });

    // A second instance on the same origin resumes the identified session.
    const second = hiveit({
      endpoint: "/api/hiveit/e",
      transport: new RecordingTransport(),
      scope: win.scope,
      pageviews: false,
      onError: () => {},
    });
    expect(second.distinctId).toBe("user-42");
    await second.shutdown();
  });

  it("reset issues a fresh anonymous id", async () => {
    const { analytics } = setup({ pageviews: false });
    analytics.identify("user-42");
    analytics.reset();
    expect(analytics.isIdentified).toBe(false);
    expect(analytics.distinctId).not.toBe("user-42");
    await analytics.shutdown();
  });

  it("autocaptures clicks only when asked, and only on interactive elements", async () => {
    const { analytics, transport, win } = setup({ pageviews: false, autocapture: true });
    win.fire("click", { target: { tagName: "BUTTON", textContent: "Buy", parentElement: null } });
    win.fire("click", { target: { tagName: "P", textContent: "words", parentElement: null } });
    await analytics.flush();

    const captured = transport.events();
    expect(captured).toHaveLength(1);
    expect(captured[0]?.event).toBe(AUTOCAPTURE_CLICK_EVENT);
    expect(captured[0]?.properties).toMatchObject({ $element_tag: "button", $element_text: "Buy" });
    await analytics.shutdown();

    const off = setup({ pageviews: false });
    off.win.fire("click", {
      target: { tagName: "BUTTON", textContent: "Buy", parentElement: null },
    });
    await off.analytics.flush();
    expect(off.transport.events()).toEqual([]);
    await off.analytics.shutdown();
  });

  it("flushes when the page goes away or the tab is hidden", async () => {
    const { analytics, transport, win } = setup({ pageviews: false });
    analytics.track("signup");
    expect(transport.events()).toEqual([]);

    win.fire("pagehide");
    await analytics.flush();
    expect(transport.events()).toHaveLength(1);

    analytics.track("second");
    win.document.visibilityState = "hidden";
    win.fireDocument("visibilitychange");
    await analytics.flush();
    expect(transport.events()).toHaveLength(2);
    await analytics.shutdown();
  });

  it("shutdown removes every listener and restores history", async () => {
    const { analytics, win } = setup({ autocapture: true });
    const pushStateWhileActive = win.history.pushState;
    expect(win.listenerCount("click")).toBe(1);
    expect(win.listenerCount("pagehide")).toBe(1);

    await analytics.shutdown();
    expect(win.listenerCount("click")).toBe(0);
    expect(win.listenerCount("pagehide")).toBe(0);
    expect(win.history.pushState).not.toBe(pushStateWhileActive);
    // Safe to call twice.
    await expect(analytics.shutdown()).resolves.toBeUndefined();
  });

  it("with start: false, attaches nothing until start(), which is idempotent", async () => {
    const { analytics, transport, win } = setup({ autocapture: true, start: false });
    expect(win.listenerCount("click")).toBe(0);
    expect(win.listenerCount("pagehide")).toBe(0);
    await analytics.flush();
    expect(transport.events()).toEqual([]);
    // Ids and tracking work before the page wiring: a React render may need them.
    expect(analytics.distinctId.length).toBeGreaterThan(0);

    analytics.start();
    analytics.start();
    expect(win.listenerCount("click")).toBe(1);
    expect(win.listenerCount("pagehide")).toBe(1);
    await analytics.flush();
    expect(transport.events().map((event) => event.event)).toEqual([PAGEVIEW_EVENT]);
    await analytics.shutdown();
  });

  it("stop() detaches but keeps the client usable, and a restart is not a new load", async () => {
    const { analytics, transport, win } = setup({ autocapture: true });
    const click = { target: { tagName: "BUTTON", textContent: "Buy", parentElement: null } };
    const pushStateWhileActive = win.history.pushState;

    analytics.stop();
    analytics.stop();
    expect(win.listenerCount("click")).toBe(0);
    expect(win.listenerCount("pagehide")).toBe(0);
    expect(win.history.pushState).not.toBe(pushStateWhileActive);
    win.fire("click", click);
    analytics.track("still_tracked");

    analytics.start();
    expect(win.listenerCount("click")).toBe(1);
    win.fire("click", click);
    win.history.pushState({}, "", "/checkout");
    await analytics.flush();
    expect(transport.events().map((event) => event.event)).toEqual([
      PAGEVIEW_EVENT,
      "still_tracked",
      AUTOCAPTURE_CLICK_EVENT,
      PAGEVIEW_EVENT,
    ]);
    expect(transport.events()[3]?.properties).toMatchObject({ $pathname: "/checkout" });

    await analytics.shutdown();
    analytics.start();
    expect(win.listenerCount("click")).toBe(0);
  });

  it("runs without a window: no listeners, no storage, no crash", async () => {
    const transport = new RecordingTransport();
    const analytics = hiveit({
      endpoint: "/api/hiveit/e",
      transport,
      scope: null,
      onError: () => {},
    });
    expect(() => analytics.track("signup")).not.toThrow();
    expect(analytics.distinctId.length).toBeGreaterThan(0);
    await analytics.flush();
    // The event is still sent; only the page wiring is absent.
    expect(transport.events().map((event) => event.event)).toEqual(["signup"]);
    await analytics.shutdown();
  });

  it("persists unsent events so a reload does not lose them", async () => {
    const win = fakeScope();
    const failing: Transport = {
      send: vi.fn(async () => ({ kind: "ok" }) as SendOutcome),
    };
    const analytics = hiveit({
      endpoint: "/api/hiveit/e",
      transport: failing,
      scope: win.scope,
      pageviews: false,
      flushAt: 100,
      flushIntervalMs: 60_000,
      onError: () => {},
    });
    analytics.track("signup");
    expect(win.storage.map.has("hiveit.queue")).toBe(true);
    await analytics.shutdown();
  });
});
