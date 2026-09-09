import { afterEach, describe, expect, it } from "vitest";
import {
  clearReadKey,
  describeKeyProblem,
  isReadKey,
  isWriteKey,
  loadReadKey,
  maskKey,
  saveReadKey,
} from "./session.ts";

const readKey = `hvr_${"a".repeat(32)}`;
const writeKey = `hvw_${"a".repeat(32)}`;

describe("key recognition", () => {
  it("accepts a well-formed read key only", () => {
    expect(isReadKey(readKey)).toBe(true);
    expect(isReadKey(` ${readKey} `)).toBe(true);
    expect(isReadKey(writeKey)).toBe(false);
    expect(isReadKey(`${readKey}x`)).toBe(false);
    expect(isReadKey(readKey.slice(0, -1))).toBe(false);
    expect(isWriteKey(writeKey)).toBe(true);
  });

  it("names the likely mistake instead of a generic error", () => {
    expect(describeKeyProblem(readKey)).toBeNull();
    expect(describeKeyProblem("")).toMatch(/Paste a read key/);
    expect(describeKeyProblem(writeKey)).toMatch(/write key/);
    expect(describeKeyProblem("nonsense")).toMatch(/starts with hvr_/);
  });

  it("masks the secret for display", () => {
    const masked = maskKey(readKey);
    expect(masked.startsWith("hvr_aaaaaaaa")).toBe(true);
    expect(masked).toContain("…");
    expect(masked.length).toBeLessThan(readKey.length);
  });
});

describe("storage", () => {
  const original = globalThis.window;

  function stubStorage(store: Map<string, string>, throwing = false): void {
    const storage = {
      getItem: (key: string) => {
        if (throwing) {
          throw new Error("blocked");
        }
        return store.get(key) ?? null;
      },
      setItem: (key: string, value: string) => {
        if (throwing) {
          throw new Error("blocked");
        }
        store.set(key, value);
      },
      removeItem: (key: string) => {
        if (throwing) {
          throw new Error("blocked");
        }
        store.delete(key);
      },
    };
    Object.defineProperty(globalThis, "window", {
      value: { localStorage: storage },
      configurable: true,
      writable: true,
    });
  }

  afterEach(() => {
    Object.defineProperty(globalThis, "window", {
      value: original,
      configurable: true,
      writable: true,
    });
  });

  it("round-trips a valid key and forgets it on sign out", () => {
    const store = new Map<string, string>();
    stubStorage(store);
    expect(loadReadKey()).toBeNull();
    saveReadKey(` ${readKey} `);
    expect(store.get("hiveit.read_key")).toBe(readKey);
    expect(loadReadKey()).toBe(readKey);
    clearReadKey();
    expect(loadReadKey()).toBeNull();
  });

  it("ignores a stored value that is not a read key", () => {
    const store = new Map([["hiveit.read_key", writeKey]]);
    stubStorage(store);
    expect(loadReadKey()).toBeNull();
  });

  it("survives storage being blocked, and returns null off the browser", () => {
    stubStorage(new Map(), true);
    expect(loadReadKey()).toBeNull();
    expect(() => saveReadKey(readKey)).not.toThrow();
    expect(() => clearReadKey()).not.toThrow();

    Object.defineProperty(globalThis, "window", {
      value: undefined,
      configurable: true,
      writable: true,
    });
    expect(loadReadKey()).toBeNull();
  });
});
