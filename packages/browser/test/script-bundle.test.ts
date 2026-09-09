import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * Runs the built `<script>` bundle the way a browser would: a bare global
 * scope, no module resolution, config read from the tag's data attributes.
 *
 * This is the one test that can catch a packaging mistake, because everything
 * else imports the source: a dependency left external, a global that turns
 * out to be a module namespace, or an entry that never initialises.
 */

const BUNDLE = fileURLToPath(new URL("../dist/hiveit.iife.js", import.meta.url));

interface SentRequest {
  readonly url: string;
  readonly body: {
    events: Array<{ event: string; properties: Record<string, unknown> }>;
    sdk: { name: string; version: string };
  };
}

interface ScriptApi {
  track(event: string, properties?: Record<string, unknown>): void;
  identify(distinctId: string): void;
  flush(): Promise<void>;
  shutdown(): Promise<void>;
}

function runBundle(): { api: ScriptApi; sent: SentRequest[]; store: Map<string, string> } {
  const sent: SentRequest[] = [];
  const store = new Map<string, string>();
  const location = {
    href: "https://shop.example/pricing?utm_source=x&token=secret",
    pathname: "/pricing",
    search: "?utm_source=x&token=secret",
  };
  const noop = () => {};
  const document = {
    referrer: "",
    title: "Pricing",
    visibilityState: "visible",
    addEventListener: noop,
    removeEventListener: noop,
    // The script build reads its configuration from its own tag.
    currentScript: { dataset: { endpoint: "/api/hiveit/e", autocapture: "" } },
  };
  const window = {
    location,
    document,
    screen: { width: 1920, height: 1080 },
    innerWidth: 1200,
    innerHeight: 800,
    navigator: { language: "en-US" },
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    },
    addEventListener: noop,
    removeEventListener: noop,
    history: { pushState: noop, replaceState: noop },
  };

  const sandbox: Record<string, unknown> = {
    window,
    document,
    location,
    localStorage: window.localStorage,
    console,
    setTimeout,
    clearTimeout,
    AbortSignal,
    Response,
    URLSearchParams,
    TextEncoder,
    crypto,
    async fetch(url: string, init: { body: string }) {
      sent.push({ url, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ accepted: 1 }), { status: 202 });
    },
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  const context = createContext(sandbox);
  runInContext(readFileSync(BUNDLE, "utf8"), context);
  return { api: (context as { hiveit: ScriptApi }).hiveit, sent, store };
}

describe("the <script> bundle", () => {
  beforeAll(() => {
    if (!existsSync(BUNDLE)) {
      throw new Error(`${BUNDLE} is missing: run \`pnpm --filter @hiveit/browser build\` first`);
    }
  });

  it("defines a usable global and initialises from the tag's data attributes", async () => {
    const { api, sent, store } = runBundle();
    expect(typeof api?.track).toBe("function");

    api.track("signup", { plan: "pro" });
    api.identify("user-42");
    await api.flush();

    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toBe("/api/hiveit/e");
    expect(sent[0]?.body.sdk.name).toBe("@hiveit/browser");

    const events = sent.flatMap((request) => request.body.events);
    // The pageview proves the tag self-initialised, before any manual call.
    expect(events.map((event) => event.event)).toEqual(["$pageview", "signup", "$identify"]);
    expect(events[0]?.properties.$lib).toBe("@hiveit/browser");
    expect(events[0]?.properties.$utm_source).toBe("x");
    // The token in the URL never leaves the page, even from the bundled build.
    expect(JSON.stringify(sent)).not.toContain("secret");
    // The anonymous id persisted, so a reload keeps the same visitor.
    expect(store.has("hiveit.identity")).toBe(true);

    await api.shutdown();
  });

  it("carries its dependencies: nothing is left for the page to provide", () => {
    const bundle = readFileSync(BUNDLE, "utf8");
    // An externalised workspace dependency shows up as a bare global reference.
    expect(bundle).not.toMatch(/\b_?hiveit_core\b/);
    expect(bundle).not.toContain("require(");
    // A tag script has to stay small; this is a budget, not a measurement.
    expect(Buffer.byteLength(bundle)).toBeLessThan(40_000);
  });
});
