"use client";

import { type BrowserAnalytics, type BrowserOptions, hiveit } from "@hiveit/browser";
import type { Properties } from "@hiveit/core";
import { usePathname, useSearchParams } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { VERSION } from "./version.ts";

export interface HiveitProviderProps extends Omit<BrowserOptions, "pageviews" | "sdk"> {
  /** Send `$pageview` on first render and on every App Router navigation. Default true. */
  readonly pageviews?: boolean;
  readonly children: ReactNode;
}

const AnalyticsContext = createContext<BrowserAnalytics | null>(null);

/**
 * The App Router changes routes without a full navigation, so pageviews come
 * from `usePathname`/`useSearchParams` rather than the browser SDK's history
 * watching: the router is the authority on when a route actually changed.
 */
export function HiveitProvider({ children, pageviews = true, ...options }: HiveitProviderProps) {
  // One client for the life of the app; options are read once, like any SDK init.
  const [analytics] = useState(() =>
    hiveit({ ...options, pageviews: false, sdk: { name: "@hiveit/next", version: VERSION } }),
  );

  useEffect(() => {
    return () => {
      void analytics.shutdown();
    };
  }, [analytics]);

  return (
    <AnalyticsContext value={analytics}>
      {pageviews && <PageviewTracker analytics={analytics} />}
      {children}
    </AnalyticsContext>
  );
}

/**
 * Kept separate so the Suspense boundary `useSearchParams` requires wraps only
 * this, never the application tree.
 */
function PageviewTracker({ analytics }: { readonly analytics: BrowserAnalytics }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const search = searchParams.toString();
  const lastUrl = useRef<string | null>(null);

  useEffect(() => {
    const url = search.length > 0 ? `${pathname}?${search}` : pathname;
    // React runs effects twice in development; a repeated URL is not a pageview.
    if (lastUrl.current === url) {
      return;
    }
    lastUrl.current = url;
    analytics.page();
  }, [analytics, pathname, search]);

  return null;
}

export interface UseAnalytics {
  track(event: string, properties?: Properties): void;
  page(properties?: Properties): void;
  identify(distinctId: string, properties?: Properties): void;
  alias(alias: string): void;
  reset(): void;
  readonly distinctId: string;
  readonly isIdentified: boolean;
}

/** The analytics client for the current app. Must be used under HiveitProvider. */
export function useAnalytics(): UseAnalytics {
  const analytics = useContext(AnalyticsContext);
  if (analytics === null) {
    throw new Error("useAnalytics must be used inside <HiveitProvider>");
  }
  return useMemo<UseAnalytics>(
    () => ({
      track: (event, properties) => analytics.track(event, properties),
      page: (properties) => analytics.page(properties),
      identify: (distinctId, properties) => analytics.identify(distinctId, properties),
      alias: (alias) => analytics.alias(alias),
      reset: () => analytics.reset(),
      get distinctId() {
        return analytics.distinctId;
      },
      get isIdentified() {
        return analytics.isIdentified;
      },
    }),
    [analytics],
  );
}
