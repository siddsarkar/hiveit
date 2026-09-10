import type { WireEvent } from "@hiveit/core";
import { describe, expect, it } from "vitest";
import {
  BrowserStorage,
  type KeyValueStorage,
  MAX_PERSISTED_EVENTS,
  queueStorageOf,
} from "./storage.ts";

function memoryStorage(
  initial: Record<string, string> = {},
): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map(Object.entries(initial));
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

const throwingStorage: KeyValueStorage = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("blocked");
  },
  removeItem: () => {
    throw new Error("blocked");
  },
};

const identity = { distinctId: "u1", anonymousId: "anon", isIdentified: true };

function event(id: string): WireEvent {
  return {
    event_id: id,
    event: "e",
    distinct_id: "u",
    timestamp: "2026-09-10T12:00:00.000Z",
    properties: {},
  };
}

describe("BrowserStorage.detect", () => {
  it("proves storage works before using it, since private mode only throws on write", () => {
    const working = memoryStorage();
    expect(BrowserStorage.detect({ localStorage: working }).load()).toBeNull();
    expect(working.map.size).toBe(0);

    // A store that throws on write is treated as absent, not as a crash.
    const blocked = BrowserStorage.detect({ localStorage: throwingStorage });
    expect(() => blocked.save(identity)).not.toThrow();
    expect(blocked.load()).toBeNull();

    expect(BrowserStorage.detect(undefined).load()).toBeNull();
    expect(BrowserStorage.detect(null).load()).toBeNull();
    expect(BrowserStorage.detect({}).load()).toBeNull();
  });
});

describe("identity persistence", () => {
  it("round-trips and namespaces by prefix", () => {
    const store = memoryStorage();
    const storage = new BrowserStorage(store, "app1:");
    storage.save(identity);
    expect(store.map.has("app1:hiveit.identity")).toBe(true);
    expect(storage.load()).toEqual(identity);
    expect(new BrowserStorage(store, "app2:").load()).toBeNull();
  });

  it("treats anything unrecognised as absent", () => {
    for (const stored of [
      "not json",
      "null",
      '"a string"',
      "{}",
      '{"distinctId":"","anonymousId":"a","isIdentified":true}',
      '{"distinctId":"u","anonymousId":"a"}',
      '{"distinctId":1,"anonymousId":"a","isIdentified":true}',
    ]) {
      const storage = new BrowserStorage(memoryStorage({ "hiveit.identity": stored }));
      expect(storage.load()).toBeNull();
    }
  });
});

describe("queue persistence", () => {
  it("keeps only well-formed events and drops the key when empty", () => {
    const store = memoryStorage();
    const storage = new BrowserStorage(store);
    storage.saveQueue([event("a"), event("b")]);
    expect(storage.loadQueue()).toHaveLength(2);

    storage.saveQueue([]);
    expect(store.map.has("hiveit.queue")).toBe(false);
    expect(storage.loadQueue()).toBeNull();

    const mixed = new BrowserStorage(
      memoryStorage({ "hiveit.queue": JSON.stringify([event("a"), { nope: true }, 42]) }),
    );
    expect(mixed.loadQueue()).toEqual([event("a")]);
    expect(new BrowserStorage(memoryStorage({ "hiveit.queue": '"nope"' })).loadQueue()).toBeNull();
  });

  it("caps what it persists, keeping the newest events", () => {
    const storage = new BrowserStorage(memoryStorage());
    const many = Array.from({ length: MAX_PERSISTED_EVENTS + 20 }, (_, index) =>
      event(`e${index}`),
    );
    storage.saveQueue(many);
    const loaded = storage.loadQueue() ?? [];
    expect(loaded).toHaveLength(MAX_PERSISTED_EVENTS);
    expect(loaded.at(-1)?.event_id).toBe(`e${many.length - 1}`);
  });

  it("adapts to the core's QueueStorage shape", () => {
    const storage = new BrowserStorage(memoryStorage());
    const queue = queueStorageOf(storage);
    queue.save([event("a")]);
    expect(queue.load()).toEqual([event("a")]);
  });

  it("clear forgets both the identity and the queue", () => {
    const store = memoryStorage();
    const storage = new BrowserStorage(store);
    storage.save(identity);
    storage.saveQueue([event("a")]);
    storage.clear();
    expect(store.map.size).toBe(0);
  });
});
