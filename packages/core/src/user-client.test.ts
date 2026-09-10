import { describe, expect, it } from "vitest";
import { HiveitClient } from "./client.ts";
import type { SendOutcome, Transport } from "./transport.ts";
import type { WireBatch } from "./types.ts";
import { MemoryIdentityStore } from "./user-client.ts";

class RecordingTransport implements Transport {
  readonly batches: WireBatch[] = [];

  async send(batch: WireBatch): Promise<SendOutcome> {
    this.batches.push(batch);
    return { kind: "ok" };
  }
}

function setup() {
  const transport = new RecordingTransport();
  let n = 0;
  const client = new HiveitClient({
    endpoint: "/e",
    transport,
    generateId: () => {
      n += 1;
      return `id-${n}`;
    },
    now: () => new Date("2026-09-10T12:00:00.000Z"),
    flushAt: 100,
    flushIntervalMs: 60_000,
  });
  const sent = async () => {
    await client.flush();
    return transport.batches.flatMap((batch) =>
      batch.events.map((event) => ({
        event: event.event,
        distinct_id: event.distinct_id,
        properties: event.properties,
      })),
    );
  };
  return { client, sent };
}

describe("UserClient", () => {
  it("starts anonymous with a generated id and persists it", () => {
    const { client } = setup();
    const store = new MemoryIdentityStore();
    const user = client.user({ store });
    expect(user.isIdentified).toBe(false);
    expect(user.distinctId).toBe("id-1");
    expect(user.anonymousId).toBe("id-1");
    expect(store.load()).toEqual({ distinctId: "id-1", anonymousId: "id-1", isIdentified: false });
  });

  it("resumes a stored identity", () => {
    const { client } = setup();
    const store = new MemoryIdentityStore({
      distinctId: "user-42",
      anonymousId: "anon",
      isIdentified: true,
    });
    const user = client.user({ store });
    expect(user.distinctId).toBe("user-42");
    expect(user.isIdentified).toBe(true);
  });

  it("merges the anonymous history exactly once on identify", async () => {
    const { client, sent } = setup();
    const user = client.user();
    user.track("page_view", { path: "/" });
    user.identify("user-42", { plan: "pro" });
    user.track("signup");
    user.identify("user-42", { plan: "team" });
    expect(await sent()).toEqual([
      { event: "page_view", distinct_id: "id-1", properties: { path: "/" } },
      {
        event: "$identify",
        distinct_id: "user-42",
        properties: { $anon_distinct_id: "id-1", $set: { plan: "pro" } },
      },
      { event: "signup", distinct_id: "user-42", properties: {} },
      { event: "$identify", distinct_id: "user-42", properties: { $set: { plan: "team" } } },
    ]);
  });

  it("switches users without merging when a different user identifies", async () => {
    const { client, sent } = setup();
    const user = client.user();
    user.identify("user-1");
    user.identify("user-2");
    expect(user.distinctId).toBe("user-2");
    expect(await sent()).toEqual([
      { event: "$identify", distinct_id: "user-1", properties: { $anon_distinct_id: "id-1" } },
      { event: "$identify", distinct_id: "user-2", properties: {} },
    ]);
  });

  it("reset forgets the user and issues a new anonymous id", async () => {
    const { client, sent } = setup();
    const store = new MemoryIdentityStore();
    const user = client.user({ store });
    user.identify("user-1");
    user.reset();
    expect(user.isIdentified).toBe(false);
    expect(user.distinctId).not.toBe("id-1");
    expect(user.anonymousId).toBe(user.distinctId);
    expect(store.load()?.distinctId).toBe(user.distinctId);
    const fresh = user.distinctId;
    user.track("page_view");
    user.alias("legacy-7");
    expect((await sent()).slice(1)).toEqual([
      { event: "page_view", distinct_id: fresh, properties: {} },
      { event: "$create_alias", distinct_id: fresh, properties: { $alias: "legacy-7" } },
    ]);
  });

  it("passes explicit timestamps through", async () => {
    const { client } = setup();
    const user = client.user();
    user.track("late", {}, { timestamp: new Date("2026-01-01T00:00:00.000Z") });
    await client.flush();
    expect(client.queueSize).toBe(0);
  });
});
