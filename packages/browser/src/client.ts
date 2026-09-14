import { type ClientOptions, HiveitClient, type Properties, type UserClient } from "@hiveit/core";
import { type CapturedElement, describeClick } from "./autocapture.ts";
import { type BrowserScope, collectContext, pageviewProperties } from "./context.ts";
import { AUTOCAPTURE_CLICK_EVENT, PAGEVIEW_EVENT, type WindowLike } from "./events.ts";
import { watchNavigation } from "./pageviews.ts";
import { BrowserStorage, queueStorageOf } from "./storage.ts";
import { VERSION } from "./version.ts";

/** The global object the SDK attaches to. Optional so the module is safe to import on a server. */
export type Scope = WindowLike & BrowserScope;

export interface BrowserOptions extends Omit<ClientOptions, "storage" | "endpoint"> {
  /**
   * Where batches go. Point this at a proxy route on your own domain
   * (`/api/hiveit/e`) so no key ships to the browser and no ad blocker sees a
   * third-party host.
   */
  readonly endpoint: string;
  /** Send a `$pageview` on load and on every client-side navigation. Default true. */
  readonly pageviews?: boolean;
  /** Send `$autocapture_click` for clicks on interactive elements. Default false. */
  readonly autocapture?: boolean;
  /** Keep unsent events in localStorage so a reload does not lose them. Default true. */
  readonly persistQueue?: boolean;
  /** Namespaces the storage keys when several instances share an origin. */
  readonly storageKeyPrefix?: string;
  /** Defaults to `globalThis.window`; pass a stub for tests, or omit on a server. */
  readonly scope?: Scope | null;
  /**
   * Attach to the page right away. Default true. Pass false when creation and
   * wiring must be separate steps, as in a React render followed by an effect,
   * and call `start()` yourself.
   */
  readonly start?: boolean;
  /** Adapters built on this package identify themselves here; defaults to `@hiveit/browser`. */
  readonly sdk?: ClientOptions["sdk"];
}

export interface BrowserAnalytics {
  /** The id events are sent under: anonymous until `identify` is called. */
  readonly distinctId: string;
  readonly anonymousId: string;
  readonly isIdentified: boolean;
  track(event: string, properties?: Properties): void;
  /** Records a pageview now. Called for you unless `pageviews` is off. */
  page(properties?: Properties): void;
  identify(distinctId: string, properties?: Properties): void;
  alias(alias: string): void;
  /** Forgets the user (log out): a fresh anonymous id from here on. */
  reset(): void;
  flush(): Promise<void>;
  /**
   * Attaches the page listeners: autocapture, flush on leave and, with
   * `pageviews` on, navigation tracking plus one `$pageview` for the current
   * page the first time. Called for you unless `start: false`. Idempotent.
   */
  start(): void;
  /** Detaches the page listeners. The client stays usable and `start()` may follow. */
  stop(): void;
  /** Stops listeners, delivers what is queued, and refuses new events. */
  shutdown(): Promise<void>;
}

const DEFAULT_SDK = { name: "@hiveit/browser", version: VERSION } as const;

function resolveScope(option: Scope | null | undefined): Scope | null {
  if (option !== undefined) {
    return option;
  }
  return typeof globalThis !== "undefined" && "window" in globalThis
    ? ((globalThis as { window?: Scope }).window ?? null)
    : null;
}

/**
 * Creates the browser client and wires it to the page: an anonymous id kept
 * in localStorage, pageviews across client-side navigation, optional click
 * autocapture, and a final delivery attempt when the page goes away.
 *
 * Safe to call during server rendering: with no window it simply installs no
 * listeners and keeps nothing, so the same code runs in both places.
 */
export function hiveit(options: BrowserOptions): BrowserAnalytics {
  const scope = resolveScope(options.scope);
  const storage = BrowserStorage.detect(scope, options.storageKeyPrefix ?? "");
  const persistQueue = options.persistQueue ?? true;

  // Set while the page is unloading: the last batch then goes out with
  // `keepalive` so the browser delivers it after the document is gone.
  let unloading = false;
  const send = options.fetch ?? fetch;
  const keepaliveFetch: typeof fetch = (input, init) =>
    send(input, unloading ? { ...init, keepalive: true } : init);

  const client = new HiveitClient({
    ...options,
    sdk: options.sdk ?? DEFAULT_SDK,
    fetch: keepaliveFetch,
    storage: persistQueue ? queueStorageOf(storage) : undefined,
  });
  const user: UserClient = client.user({ store: storage });

  const context = (): Properties => collectContext(scope ?? undefined);
  let stopNavigation: (() => void) | null = null;
  let detachListeners: (() => void) | null = null;
  let started = false;
  let loadPageviewSent = false;
  let closed = false;

  const analytics: BrowserAnalytics = {
    get distinctId() {
      return user.distinctId;
    },
    get anonymousId() {
      return user.anonymousId;
    },
    get isIdentified() {
      return user.isIdentified;
    },
    track(event, properties) {
      user.track(event, { ...context(), ...properties });
    },
    page(properties) {
      user.track(PAGEVIEW_EVENT, {
        ...context(),
        ...pageviewProperties(scope ?? undefined),
        ...properties,
      });
    },
    identify(distinctId, properties) {
      user.identify(distinctId, properties);
    },
    alias(alias) {
      user.alias(alias);
    },
    reset() {
      user.reset();
    },
    flush: () => client.flush(),
    start() {
      if (started || closed || scope === null) {
        return;
      }
      started = true;
      detachListeners = attachListeners(scope, analytics, client, options, () => {
        unloading = true;
      });
      if (options.pageviews ?? true) {
        // A restart is not a new page load: React effects run start/stop/start
        // in development, and that must not count the page twice.
        if (!loadPageviewSent) {
          loadPageviewSent = true;
          analytics.page();
        }
        stopNavigation = watchNavigation(scope, () => analytics.page());
      }
    },
    stop() {
      if (!started) {
        return;
      }
      started = false;
      stopNavigation?.();
      detachListeners?.();
      stopNavigation = null;
      detachListeners = null;
    },
    async shutdown() {
      if (closed) {
        return;
      }
      analytics.stop();
      closed = true;
      unloading = true;
      await client.shutdown();
    },
  };

  if (options.start ?? true) {
    analytics.start();
  }

  return analytics;
}

/** Click autocapture plus the flush-on-leave handlers. Returns a full teardown. */
function attachListeners(
  scope: Scope,
  analytics: BrowserAnalytics,
  client: HiveitClient,
  options: BrowserOptions,
  markUnloading: () => void,
): () => void {
  const teardown: Array<() => void> = [];

  if (options.autocapture === true) {
    const onClick = (event: { target?: unknown }): void => {
      const properties = describeClick(event.target as CapturedElement | null);
      if (properties !== null) {
        analytics.track(AUTOCAPTURE_CLICK_EVENT, properties);
      }
    };
    // Capture phase: a handler that calls stopPropagation must not hide the click.
    scope.addEventListener("click", onClick as (event: never) => void, true);
    teardown.push(() =>
      scope.removeEventListener("click", onClick as (event: never) => void, true),
    );
  }

  // `pagehide` is the one event that fires reliably on mobile Safari, where
  // `beforeunload` does not; `visibilitychange` covers tab switches.
  const onLeave = (): void => {
    markUnloading();
    void client.flush();
  };
  scope.addEventListener("pagehide", onLeave);
  teardown.push(() => scope.removeEventListener("pagehide", onLeave));

  const document = scope.document;
  if (document !== undefined) {
    const onVisibility = (): void => {
      if (document.visibilityState === "hidden") {
        onLeave();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    teardown.push(() => document.removeEventListener("visibilitychange", onVisibility));
  }

  return () => {
    for (const undo of teardown) {
      undo();
    }
  };
}
