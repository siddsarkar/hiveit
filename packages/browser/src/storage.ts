import type { IdentityState, IdentityStore, QueueStorage, WireEvent } from "@hiveit/core";

/** The subset of `window.localStorage` used here; anything with these three methods works. */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const IDENTITY_KEY = "hiveit.identity";
export const QUEUE_KEY = "hiveit.queue";

/** Beyond this the persisted queue is dropped rather than filling the origin's storage quota. */
export const MAX_PERSISTED_EVENTS = 200;

function isIdentityState(value: unknown): value is IdentityState {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.distinctId === "string" &&
    candidate.distinctId.length > 0 &&
    typeof candidate.anonymousId === "string" &&
    candidate.anonymousId.length > 0 &&
    typeof candidate.isIdentified === "boolean"
  );
}

function isWireEvent(value: unknown): value is WireEvent {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.event_id === "string" &&
    typeof candidate.event === "string" &&
    typeof candidate.distinct_id === "string" &&
    typeof candidate.timestamp === "string" &&
    typeof candidate.properties === "object" &&
    candidate.properties !== null
  );
}

/**
 * localStorage is a shared, mutable, cross-version surface: another tab, an
 * older build, or a user poking at devtools can leave anything there. Every
 * read is validated and anything unrecognised is treated as absent.
 */
export class BrowserStorage implements IdentityStore {
  private readonly storage: KeyValueStorage | null;
  private readonly prefix: string;

  constructor(storage: KeyValueStorage | null, prefix = "") {
    this.storage = storage;
    this.prefix = prefix;
  }

  /** Resolves the real localStorage, or null where it is missing or blocked. */
  static detect(
    scope: { readonly localStorage?: KeyValueStorage } | null | undefined,
    prefix = "",
  ): BrowserStorage {
    try {
      const storage = scope?.localStorage;
      if (storage === undefined) {
        return new BrowserStorage(null, prefix);
      }
      // Safari in private mode throws only on write, so prove it works.
      const probe = `${prefix}hiveit.probe`;
      storage.setItem(probe, "1");
      storage.removeItem(probe);
      return new BrowserStorage(storage, prefix);
    } catch {
      return new BrowserStorage(null, prefix);
    }
  }

  load(): IdentityState | null {
    const parsed = this.read(IDENTITY_KEY);
    return isIdentityState(parsed) ? parsed : null;
  }

  save(state: IdentityState): void {
    this.write(IDENTITY_KEY, state);
  }

  /**
   * Unsent events, so a reload or a flaky connection does not lose them. Kept
   * under its own method names because IdentityStore already owns load/save;
   * `queueStorageOf` adapts these to the core's QueueStorage shape.
   */
  loadQueue(): readonly WireEvent[] | null {
    const parsed = this.read(QUEUE_KEY);
    if (!Array.isArray(parsed)) {
      return null;
    }
    const events = parsed.filter(isWireEvent);
    return events.length > 0 ? events : null;
  }

  saveQueue(events: readonly WireEvent[]): void {
    if (events.length === 0) {
      this.remove(QUEUE_KEY);
      return;
    }
    // Keep the newest: an ancient backlog is worth less than the current session.
    this.write(QUEUE_KEY, events.slice(-MAX_PERSISTED_EVENTS));
  }

  clear(): void {
    this.remove(IDENTITY_KEY);
    this.remove(QUEUE_KEY);
  }

  private read(key: string): unknown {
    if (this.storage === null) {
      return null;
    }
    try {
      const raw = this.storage.getItem(this.prefix + key);
      return raw === null ? null : JSON.parse(raw);
    } catch {
      // Corrupt or unreadable: behave as if nothing was stored.
      return null;
    }
  }

  private write(key: string, value: unknown): void {
    if (this.storage === null) {
      return;
    }
    try {
      this.storage.setItem(this.prefix + key, JSON.stringify(value));
    } catch {
      // Quota or private mode: the session still works, it just does not persist.
    }
  }

  private remove(key: string): void {
    if (this.storage === null) {
      return;
    }
    try {
      this.storage.removeItem(this.prefix + key);
    } catch {
      // Nothing to do.
    }
  }
}

/** The core's QueueStorage shape, backed by the same store. */
export function queueStorageOf(storage: BrowserStorage): QueueStorage {
  return {
    load: () => storage.loadQueue(),
    save: (events) => storage.saveQueue(events),
  };
}
