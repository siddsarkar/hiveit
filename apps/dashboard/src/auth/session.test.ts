import { afterEach, describe, expect, it } from "vitest";
import {
  clearAdminToken,
  clearProjectId,
  describeTokenProblem,
  isApiKeySecret,
  isPlausibleAdminToken,
  isProjectId,
  loadAdminToken,
  loadProjectId,
  maskToken,
  saveAdminToken,
  saveProjectId,
} from "./session.ts";

const token = "f".repeat(64);
const readKey = `hvr_${"a".repeat(32)}`;
const writeKey = `hvw_${"a".repeat(32)}`;
const projectId = "2b1d9c4e-3f5a-4b6c-8d7e-9f0a1b2c3d4e";

describe("token recognition", () => {
  it("accepts a token the server would accept, and nothing that is a project key", () => {
    expect(isPlausibleAdminToken(token)).toBe(true);
    expect(isPlausibleAdminToken(` ${token} `)).toBe(true);
    expect(isPlausibleAdminToken("a".repeat(31))).toBe(false);
    expect(isPlausibleAdminToken(`${"a".repeat(20)} ${"b".repeat(20)}`)).toBe(false);
    expect(isPlausibleAdminToken(readKey)).toBe(false);
    expect(isPlausibleAdminToken(writeKey)).toBe(false);
    expect(isApiKeySecret(readKey)).toBe(true);
    expect(isApiKeySecret(token)).toBe(false);
  });

  it("names the likely mistake instead of a generic error", () => {
    expect(describeTokenProblem(token)).toBeNull();
    expect(describeTokenProblem("")).toMatch(/Paste the admin token/);
    expect(describeTokenProblem(writeKey)).toMatch(/project API key/);
    expect(describeTokenProblem(readKey)).toMatch(/project API key/);
    expect(describeTokenProblem("short")).toMatch(/at least 32 characters/);
  });

  it("masks the secret for display", () => {
    const masked = maskToken(token);
    expect(masked).toContain("…");
    expect(masked.length).toBeLessThan(token.length);
    expect(masked.startsWith("ffffff")).toBe(true);
  });

  it("recognises a project id", () => {
    expect(isProjectId(projectId)).toBe(true);
    expect(isProjectId(projectId.toUpperCase())).toBe(true);
    expect(isProjectId("acme")).toBe(false);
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

  it("round-trips the token and forgets it on sign out", () => {
    const store = new Map<string, string>();
    stubStorage(store);
    expect(loadAdminToken()).toBeNull();
    saveAdminToken(` ${token} `);
    expect(store.get("hiveit.admin_token")).toBe(token);
    expect(loadAdminToken()).toBe(token);
    clearAdminToken();
    expect(loadAdminToken()).toBeNull();
  });

  it("round-trips the chosen project", () => {
    const store = new Map<string, string>();
    stubStorage(store);
    expect(loadProjectId()).toBeNull();
    saveProjectId(projectId);
    expect(loadProjectId()).toBe(projectId);
    clearProjectId();
    expect(loadProjectId()).toBeNull();
  });

  it("ignores stored values that do not pass validation", () => {
    stubStorage(
      new Map([
        ["hiveit.admin_token", readKey],
        ["hiveit.project_id", "acme"],
      ]),
    );
    expect(loadAdminToken()).toBeNull();
    expect(loadProjectId()).toBeNull();
  });

  it("survives storage being blocked, and returns null off the browser", () => {
    stubStorage(new Map(), true);
    expect(loadAdminToken()).toBeNull();
    expect(loadProjectId()).toBeNull();
    expect(() => saveAdminToken(token)).not.toThrow();
    expect(() => saveProjectId(projectId)).not.toThrow();
    expect(() => clearAdminToken()).not.toThrow();
    expect(() => clearProjectId()).not.toThrow();

    Object.defineProperty(globalThis, "window", {
      value: undefined,
      configurable: true,
      writable: true,
    });
    expect(loadAdminToken()).toBeNull();
    expect(loadProjectId()).toBeNull();
  });
});
