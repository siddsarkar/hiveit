import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Batcher, type BatcherOptions, type QueueStorage } from "./batcher.ts";
import { HiveitError } from "./errors.ts";
import type { SendOutcome, Transport } from "./transport.ts";
import type { WireBatch, WireEvent } from "./types.ts";

const SDK = { name: "test", version: "0" };

const OPTIONS: BatcherOptions = {
  flushAt: 3,
  flushIntervalMs: 100,
  maxQueueSize: 5,
  maxRetries: 2,
  retryBaseMs: 100,
  retryMaxMs: 1000,
};

class FakeTransport implements Transport {
  readonly batches: WireBatch[] = [];
  /** Outcomes to return before succeeding; empty means always ok. */
  outcomes: SendOutcome[] = [];
  gate: Promise<void> | null = null;

  async send(batch: WireBatch): Promise<SendOutcome> {
    if (this.gate !== null) {
      await this.gate;
    }
    const outcome = this.outcomes.shift() ?? { kind: "ok" };
    if (outcome.kind === "ok") {
      this.batches.push(batch);
    }
    return outcome;
  }
}

class MemoryStorage implements QueueStorage {
  saved: readonly WireEvent[] | null = null;

  constructor(initial: readonly WireEvent[] | null = null) {
    this.saved = initial;
  }

  load(): readonly WireEvent[] | null {
    return this.saved;
  }

  save(events: readonly WireEvent[]): void {
    this.saved = [...events];
  }
}

const retry = (retryAfterMs: number | null = null): SendOutcome => ({
  kind: "retry",
  error: new HiveitError("http_error", "503", { status: 503 }),
  retryAfterMs,
});

const reject: SendOutcome = {
  kind: "reject",
  error: new HiveitError("http_error", "400", { status: 400 }),
};

function event(n: number): WireEvent {
  return {
    event_id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    event: "e",
    distinct_id: "u",
    timestamp: "2026-09-10T12:00:00.000Z",
    properties: { n },
  };
}

function setup(overrides: Partial<BatcherOptions> = {}, storage: QueueStorage | null = null) {
  const transport = new FakeTransport();
  const dropped: Array<{ events: readonly WireEvent[]; error: HiveitError }> = [];
  const errors: HiveitError[] = [];
  const batcher = new Batcher(
    transport,
    SDK,
    { ...OPTIONS, ...overrides },
    {
      onDrop: (events, error) => dropped.push({ events, error }),
      onError: (error) => errors.push(error),
      random: () => 0,
      storage,
    },
  );
  return { transport, batcher, dropped, errors };
}

describe("Batcher", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("sends after the interval elapses", async () => {
    const { transport, batcher } = setup();
    batcher.enqueue(event(1));
    await vi.advanceTimersByTimeAsync(99);
    expect(transport.batches).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(transport.batches).toEqual([{ events: [event(1)], sdk: SDK }]);
    expect(batcher.size).toBe(0);
  });

  it("sends immediately at flushAt and splits larger queues", async () => {
    const { transport, batcher } = setup({ maxQueueSize: 10 });
    for (let n = 1; n <= 7; n += 1) {
      batcher.enqueue(event(n));
    }
    await batcher.flush();
    expect(transport.batches.map((batch) => batch.events.map((e) => e.properties.n))).toEqual([
      [1, 2, 3],
      [4, 5, 6],
      [7],
    ]);
  });

  it("drops the oldest events when the queue is full", async () => {
    const { batcher, dropped } = setup({ flushAt: 100, maxQueueSize: 3 });
    for (let n = 1; n <= 5; n += 1) {
      batcher.enqueue(event(n));
    }
    expect(batcher.size).toBe(3);
    expect(dropped.map((entry) => entry.events.map((e) => e.properties.n))).toEqual([[1], [2]]);
    expect(dropped[0]?.error.code).toBe("events_dropped");
    await batcher.flush();
  });

  it("retries retryable failures with back-off, honouring Retry-After", async () => {
    const { transport, batcher } = setup();
    transport.outcomes = [retry(), retry(500)];
    batcher.enqueue(event(1));
    await vi.advanceTimersByTimeAsync(100); // first attempt fails -> wait 100 (base)
    expect(transport.batches).toEqual([]);
    await vi.advanceTimersByTimeAsync(100); // second attempt fails -> Retry-After 500 wins over back-off
    expect(transport.batches).toEqual([]);
    await vi.advanceTimersByTimeAsync(499);
    expect(transport.batches).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(transport.batches).toHaveLength(1);
  });

  it("defers the batch after maxRetries and tries again later, preserving order", async () => {
    const { transport, batcher, errors, dropped } = setup({ maxQueueSize: 10 });
    transport.outcomes = [retry(), retry(), retry()]; // attempt 0, 1, 2 fail; maxRetries = 2
    batcher.enqueue(event(1));
    const flushed = batcher.flush();
    await vi.advanceTimersByTimeAsync(100 + 200);
    await flushed;

    expect(errors).toHaveLength(1);
    expect(dropped).toEqual([]);
    expect(batcher.size).toBe(1);

    batcher.enqueue(event(2));
    await vi.advanceTimersByTimeAsync(1000); // retryMaxMs later the cycle restarts
    expect(transport.batches.map((batch) => batch.events.map((e) => e.properties.n))).toEqual([
      [1, 2],
    ]);
  });

  it("drops batches the server rejects and moves on", async () => {
    const { transport, batcher, dropped } = setup({ maxQueueSize: 10 });
    transport.outcomes = [reject];
    batcher.enqueue(event(1));
    batcher.enqueue(event(2));
    batcher.enqueue(event(3));
    batcher.enqueue(event(4));
    await batcher.flush();
    expect(dropped.map((entry) => entry.events.map((e) => e.properties.n))).toEqual([[1, 2, 3]]);
    expect(dropped[0]?.error.status).toBe(400);
    expect(transport.batches.map((batch) => batch.events.map((e) => e.properties.n))).toEqual([
      [4],
    ]);
  });

  it("keeps in-flight events out of the drop-oldest accounting", async () => {
    const { transport, batcher, dropped } = setup({ flushAt: 2, maxQueueSize: 2 });
    let open = () => {};
    transport.gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    batcher.enqueue(event(1));
    batcher.enqueue(event(2)); // in flight now
    batcher.enqueue(event(3));
    batcher.enqueue(event(4));
    batcher.enqueue(event(5)); // queue full: drops 3, not the in-flight 1
    open();
    transport.gate = null;
    await batcher.flush();
    expect(dropped.map((entry) => entry.events.map((e) => e.properties.n))).toEqual([[3]]);
    expect(transport.batches.map((batch) => batch.events.map((e) => e.properties.n))).toEqual([
      [1, 2],
      [4, 5],
    ]);
  });

  it("close makes one attempt and reports what could not be delivered", async () => {
    const { transport, batcher, dropped, errors } = setup();
    transport.outcomes = [retry()];
    batcher.enqueue(event(1));
    await batcher.close();
    expect(errors).toHaveLength(1);
    expect(dropped).toHaveLength(1);
    expect(dropped[0]?.error.code).toBe("shutdown");
    expect(batcher.size).toBe(0);
    batcher.enqueue(event(2));
    expect(dropped).toHaveLength(2);
  });

  it("close delivers what it can", async () => {
    const { transport, batcher, dropped } = setup();
    batcher.enqueue(event(1));
    await batcher.close();
    expect(transport.batches).toHaveLength(1);
    expect(dropped).toEqual([]);
  });

  it("persists the queue, including in-flight events, and reloads it on start", async () => {
    const storage = new MemoryStorage();
    const { transport, batcher } = setup({ flushAt: 100 }, storage);
    batcher.enqueue(event(1));
    batcher.enqueue(event(2));
    expect(storage.saved).toEqual([event(1), event(2)]);

    let open = () => {};
    transport.gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const flushed = batcher.flush();
    batcher.enqueue(event(3));
    expect(storage.saved).toEqual([event(1), event(2), event(3)]);
    open();
    transport.gate = null;
    await flushed;
    expect(storage.saved).toEqual([]);

    const reloaded = setup({}, new MemoryStorage([event(9)]));
    expect(reloaded.batcher.size).toBe(1);
    await vi.advanceTimersByTimeAsync(100);
    expect(reloaded.transport.batches).toEqual([{ events: [event(9)], sdk: SDK }]);
  });

  it("with storage, close leaves undelivered events persisted instead of dropping them", async () => {
    const storage = new MemoryStorage();
    const { transport, batcher, dropped } = setup({}, storage);
    transport.outcomes = [retry()];
    batcher.enqueue(event(1));
    await batcher.close();
    expect(dropped).toEqual([]);
    expect(storage.saved).toEqual([event(1)]);
  });
});
