import { describe, expect, it, vi } from "vitest";
import type { WindowLike } from "./events.ts";
import { watchNavigation } from "./pageviews.ts";

/** A window stub with a real-enough history: pushState changes the URL, as a router would. */
function fakeWindow(initialHref = "https://a.example/") {
  const listeners = new Map<string, Array<() => void>>();
  const location = { href: initialHref, pathname: "/", search: "" };
  const history = {
    pushState(_data: unknown, _unused: string, url?: string | URL | null) {
      if (url != null) {
        location.href = `https://a.example${String(url)}`;
      }
    },
    replaceState(_data: unknown, _unused: string, url?: string | URL | null) {
      if (url != null) {
        location.href = `https://a.example${String(url)}`;
      }
    },
  };
  const scope: WindowLike = {
    history,
    location,
    addEventListener(type, listener) {
      const existing = listeners.get(type) ?? [];
      existing.push(listener as () => void);
      listeners.set(type, existing);
    },
    removeEventListener(type, listener) {
      listeners.set(
        type,
        (listeners.get(type) ?? []).filter((candidate) => candidate !== listener),
      );
    },
  };
  return {
    scope,
    history,
    location,
    original: { pushState: history.pushState, replaceState: history.replaceState },
    fire(type: string) {
      for (const listener of listeners.get(type) ?? []) {
        listener();
      }
    },
    listenerCount: (type: string) => (listeners.get(type) ?? []).length,
  };
}

describe("watchNavigation", () => {
  it("reports pushState, replaceState and popstate once each", () => {
    const win = fakeWindow();
    const onChange = vi.fn();
    const stop = watchNavigation(win.scope, onChange);

    win.history.pushState(null, "", "/pricing");
    expect(onChange).toHaveBeenCalledTimes(1);

    win.history.replaceState(null, "", "/pricing/annual");
    expect(onChange).toHaveBeenCalledTimes(2);

    win.location.href = "https://a.example/back";
    win.fire("popstate");
    expect(onChange).toHaveBeenCalledTimes(3);
    stop();
  });

  it("ignores navigation that does not change the URL", () => {
    const win = fakeWindow();
    const onChange = vi.fn();
    const stop = watchNavigation(win.scope, onChange);

    win.history.replaceState({ scroll: 1 }, "", "/");
    win.fire("popstate");
    expect(onChange).not.toHaveBeenCalled();
    stop();
  });

  it("leaves the page exactly as it found it", () => {
    const win = fakeWindow();
    const stop = watchNavigation(win.scope, vi.fn());
    expect(win.history.pushState).not.toBe(win.original.pushState);
    expect(win.listenerCount("popstate")).toBe(1);

    stop();
    expect(win.history.pushState).toBe(win.original.pushState);
    expect(win.history.replaceState).toBe(win.original.replaceState);
    expect(win.listenerCount("popstate")).toBe(0);
  });

  it("still forwards the router's own call to history", () => {
    const win = fakeWindow();
    const stop = watchNavigation(win.scope, vi.fn());
    win.history.pushState(null, "", "/deep/link");
    expect(win.location.href).toBe("https://a.example/deep/link");
    stop();
  });

  it("works in a scope with no history object", () => {
    const listeners: Array<() => void> = [];
    const scope: WindowLike = {
      location: { href: "https://a.example/" },
      addEventListener: (_type, listener) => listeners.push(listener as () => void),
      removeEventListener: () => {},
    };
    expect(() => watchNavigation(scope, vi.fn())()).not.toThrow();
    expect(listeners).toHaveLength(1);
  });
});
