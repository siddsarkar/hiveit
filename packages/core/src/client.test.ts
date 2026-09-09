import { describe, expect, it, vi } from "vitest";
import { defaultGenerateId, HiveitClient } from "./client.ts";
import { HiveitError } from "./errors.ts";
import type { SendOutcome, Transport } from "./transport.ts";
import type { WireBatch } from "./types.ts";
import { VERSION } from "./version.ts";

class RecordingTransport implements Transport {
  readonly batches: WireBatch[] = [];
  outcomes: SendOutcome[] = [];

  async send(batch: WireBatch): Promise<SendOutcome> {
    const outcome = this.outcomes.shift() ?? { kind: "ok" };
    if (outcome.kind === "ok") {
      this.batches.push(batch);
    }
    return outcome;
  }
}

function sequentialIds(): () => string {
  let n = 0;
  return () => {
    n += 1;
    return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  };
}

function setup() {
  const transport = new RecordingTransport();
  const errors: HiveitError[] = [];
  const client = new HiveitClient({
    endpoint: "https://a.example/e",
    transport,
    now: () => new Date("2026-09-10T12:00:00.000Z"),
    generateId: sequentialIds(),
    onError: (error) => errors.push(error),
    flushAt: 100,
    flushIntervalMs: 60_000,
  });
  return { transport, errors, client };
}

describe("HiveitClient", () => {
  it("validates construction options", () => {
    expect(() => new HiveitClient({ endpoint: "" })).toThrow(HiveitError);
    expect(() => new HiveitClient({ endpoint: "/e", flushAt: 0 })).toThrow(/flushAt/);
    expect(() => new HiveitClient({ endpoint: "/e", flushAt: 10, maxQueueSize: 5 })).toThrow(
      /maxQueueSize/,
    );
    expect(() => new HiveitClient({ endpoint: "/e", retryMaxMs: 1.5 })).toThrow(/retryMaxMs/);
  });

  it("captures events with the default sdk info", async () => {
    const { transport, client } = setup();
    client.capture({ event: "signup", distinctId: "u1", properties: { plan: "pro" } });
    await client.flush();
    expect(transport.batches).toEqual([
      {
        events: [
          {
            event_id: "00000000-0000-4000-8000-000000000001",
            event: "signup",
            distinct_id: "u1",
            timestamp: "2026-09-10T12:00:00.000Z",
            properties: { plan: "pro" },
          },
        ],
        sdk: { name: "@hiveit/core", version: VERSION },
      },
    ]);
  });

  it("encodes identify and alias as reserved events", async () => {
    const { transport, client } = setup();
    client.identify({ distinctId: "u1", anonymousId: "anon", properties: { plan: "pro" } });
    client.identify({ distinctId: "u1", anonymousId: "u1" });
    client.identify({ distinctId: "u1" });
    client.alias({ distinctId: "u1", alias: "legacy" });
    await client.flush();
    const events = transport.batches[0]?.events.map((event) => [event.event, event.properties]);
    expect(events).toEqual([
      ["$identify", { $anon_distinct_id: "anon", $set: { plan: "pro" } }],
      ["$identify", {}],
      ["$identify", {}],
      ["$create_alias", { $alias: "legacy" }],
    ]);
  });

  it("reports invalid captures instead of throwing", async () => {
    const { transport, errors, client } = setup();
    expect(() => client.capture({ event: "", distinctId: "u1" })).not.toThrow();
    await client.flush();
    expect(transport.batches).toEqual([]);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.code).toBe("invalid_argument");
  });

  it("reports dropped batches with the count and the cause", async () => {
    const { transport, errors, client } = setup();
    transport.outcomes = [
      { kind: "reject", error: new HiveitError("http_error", "400", { status: 400 }) },
    ];
    client.capture({ event: "a", distinctId: "u1" });
    client.capture({ event: "b", distinctId: "u1" });
    await client.flush();
    expect(errors).toHaveLength(1);
    expect(errors[0]?.code).toBe("events_dropped");
    expect(errors[0]?.droppedCount).toBe(2);
    expect(errors[0]?.status).toBe(400);
  });

  it("survives a throwing onError handler", () => {
    const client = new HiveitClient({
      endpoint: "/e",
      transport: new RecordingTransport(),
      onError: () => {
        throw new Error("handler bug");
      },
    });
    expect(() => client.capture({ event: "", distinctId: "u" })).not.toThrow();
  });

  it("uses a custom sdk descriptor when given", async () => {
    const transport = new RecordingTransport();
    const client = new HiveitClient({
      endpoint: "/e",
      transport,
      sdk: { name: "@hiveit/express", version: "9.9.9" },
    });
    client.capture({ event: "e", distinctId: "u" });
    await client.flush();
    expect(transport.batches[0]?.sdk).toEqual({ name: "@hiveit/express", version: "9.9.9" });
  });

  it("refuses events after shutdown and reports the queue size", async () => {
    const { errors, client } = setup();
    client.capture({ event: "e", distinctId: "u" });
    expect(client.queueSize).toBe(1);
    await client.shutdown();
    expect(client.queueSize).toBe(0);
    client.capture({ event: "e", distinctId: "u" });
    expect(errors.at(-1)?.code).toBe("events_dropped");
  });

  it("logs to console.error by default", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const client = new HiveitClient({ endpoint: "/e", transport: new RecordingTransport() });
      client.capture({ event: "", distinctId: "u" });
      expect(spy).toHaveBeenCalledWith(expect.stringContaining("invalid_argument"));
    } finally {
      spy.mockRestore();
    }
  });
});

describe("defaultGenerateId", () => {
  it("produces v4 UUIDs, with or without Web Crypto", () => {
    const pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    expect(defaultGenerateId()).toMatch(pattern);
    const original = globalThis.crypto;
    Object.defineProperty(globalThis, "crypto", { value: undefined, configurable: true });
    try {
      expect(defaultGenerateId()).toMatch(pattern);
      expect(defaultGenerateId()).not.toBe(defaultGenerateId());
    } finally {
      Object.defineProperty(globalThis, "crypto", { value: original, configurable: true });
    }
  });
});
