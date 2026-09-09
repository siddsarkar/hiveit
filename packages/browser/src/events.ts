/** Reserved event names this SDK emits automatically. */
export const PAGEVIEW_EVENT = "$pageview";
export const PAGELEAVE_EVENT = "$pageleave";
export const AUTOCAPTURE_CLICK_EVENT = "$autocapture_click";

/**
 * The window APIs the SDK subscribes to. Declared structurally so the wiring
 * can be driven with a stub in tests and skipped entirely during SSR.
 */
export interface EventTargetLike {
  addEventListener(type: string, listener: (event: never) => void, options?: unknown): void;
  removeEventListener(type: string, listener: (event: never) => void, options?: unknown): void;
}

export interface HistoryLike {
  pushState(data: unknown, unused: string, url?: string | URL | null): void;
  replaceState(data: unknown, unused: string, url?: string | URL | null): void;
}

/** Everything the browser client needs from the global scope. */
export interface WindowLike extends EventTargetLike {
  readonly history?: HistoryLike;
  readonly document?: EventTargetLike & { readonly visibilityState?: string };
  readonly location?: {
    readonly href?: string;
    readonly pathname?: string;
    readonly search?: string;
  };
}
