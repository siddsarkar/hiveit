import type { Properties } from "@hiveit/core";
import { VERSION } from "./version.ts";

/** The parts of `window` this SDK reads. Everything is optional so SSR and tests can pass a stub. */
export interface BrowserScope {
  readonly location?: {
    readonly href?: string;
    readonly pathname?: string;
    readonly search?: string;
  };
  readonly document?: { readonly referrer?: string; readonly title?: string };
  readonly screen?: { readonly width?: number; readonly height?: number };
  readonly innerWidth?: number;
  readonly innerHeight?: number;
  readonly navigator?: { readonly language?: string; readonly userAgent?: string };
  readonly localStorage?: {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
  };
}

export const LIB_NAME = "@hiveit/browser";

/** Search params worth keeping: campaign attribution, and nothing else by default. */
const CAMPAIGN_PARAMS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "gclid",
  "fbclid",
] as const;

/** Strips the query and hash: a URL with a session token in it should not become a property. */
export function stripUrl(href: string): string {
  const queryAt = href.search(/[?#]/);
  return queryAt === -1 ? href : href.slice(0, queryAt);
}

export function campaignProperties(search: string): Properties {
  if (search.length === 0) {
    return {};
  }
  const params = new URLSearchParams(search);
  const properties: Properties = {};
  for (const name of CAMPAIGN_PARAMS) {
    const value = params.get(name);
    if (value !== null && value.length > 0) {
      properties[`$${name}`] = value;
    }
  }
  return properties;
}

/**
 * Properties added to every event: where the user is, what they came from and
 * which SDK sent it. The full URL is deliberately trimmed of query and hash,
 * because those routinely carry tokens; campaign parameters are added back by
 * name so attribution still works.
 */
export function collectContext(scope: BrowserScope | undefined): Properties {
  if (scope === undefined) {
    return { $lib: LIB_NAME, $lib_version: VERSION };
  }
  const href = scope.location?.href ?? "";
  const referrer = scope.document?.referrer ?? "";
  const context: Properties = {
    $lib: LIB_NAME,
    $lib_version: VERSION,
    ...campaignProperties(scope.location?.search ?? ""),
  };
  if (href.length > 0) {
    context.$current_url = stripUrl(href);
  }
  if (scope.location?.pathname !== undefined) {
    context.$pathname = scope.location.pathname;
  }
  if (referrer.length > 0) {
    context.$referrer = stripUrl(referrer);
    context.$referring_domain = domainOf(referrer);
  }
  if (scope.screen?.width !== undefined && scope.screen.height !== undefined) {
    context.$screen_width = scope.screen.width;
    context.$screen_height = scope.screen.height;
  }
  if (scope.innerWidth !== undefined && scope.innerHeight !== undefined) {
    context.$viewport_width = scope.innerWidth;
    context.$viewport_height = scope.innerHeight;
  }
  if (scope.navigator?.language !== undefined) {
    context.$locale = scope.navigator.language;
  }
  return context;
}

function domainOf(url: string): string {
  const match = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i.exec(url);
  return match?.[1] ?? "";
}

/** Properties for a pageview: the context plus the document title. */
export function pageviewProperties(scope: BrowserScope | undefined): Properties {
  const title = scope?.document?.title;
  return title === undefined || title.length === 0 ? {} : { $title: title };
}
