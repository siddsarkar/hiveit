import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IngestMetrics } from "../../observability/metrics.ts";
import { makeEvent } from "../../testing/fixtures.ts";
import { silentBufferLogger } from "../../testing/in-memory.ts";
import type { AnalyticsEvent } from "../events/event.ts";
import { EventBuffer, type EventBufferOptions, type EventSink } from "./event-buffer.ts";

class FakeSink implements EventSink {
  readonly batches: AnalyticsEvent[][] = [];
  /** Number of upcoming inserts that should fail. */
  failuresRemaining = 0;
  /** When set, inserts wait on this before completing. */
  gate: Promise<void> | null = null;

  async insertEvents(events: readonly AnalyticsEvent[]): Promise<void> {
    if (this.gate !== null) {
      await this.gate;
    }
    if (this.failuresRemaining > 0) {
      this.failuresRemaining -= 1;
      throw new Error("clickhouse unavailable");
    }
    this.batches.push([...events]);
  }
}

class RecordingMetrics implements IngestMetrics {
  received = 0;
  flushed = 0;
  failures = 0;
  dropped = 0;

  eventsReceived(count: number): void {
    this.received += count;
  }

  flushSucceeded(count: number): void {
    this.flushed += count;
  }

  flushFailed(): void {
    this.failures += 1;
  }

  eventsDropped(count: number): void {
    this.dropped += count;
  }
}

const DEFAULT_OPTIONS: EventBufferOptions = {
  flushIntervalMs: 100,
  flushBatchSize: 3,
  maxBufferedEvents: 5,
};

function setup(options: Partial<EventBufferOptions> = {}) {
  const sink = new FakeSink();
  const metrics = new RecordingMetrics();
  const buffer = new EventBuffer(
    sink,
    { ...DEFAULT_OPTIONS, ...options },
    metrics,
    silentBufferLogger,
  );
  return { sink, metrics, buffer };
}

function events(count: number): AnalyticsEvent[] {
  return Array.from({ length: count }, (_, index) => makeEvent({ distinctId: `user-${index}` }));
}

describe("EventBuffer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("flushes buffered events once the interval elapses", async () => {
    const { sink, buffer, metrics } = setup();
    const batch = events(2);
    expect(buffer.push(batch)).toEqual({ accepted: true });
    expect(sink.batches).toEqual([]);

    await vi.advanceTimersByTimeAsync(99);
    expect(sink.batches).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);

    expect(sink.batches).toEqual([batch]);
    expect(buffer.size()).toBe(0);
    expect(metrics.flushed).toBe(2);
  });

  it("flushes immediately once the batch size is reached", async () => {
    const { sink, buffer } = setup();
    buffer.push(events(3));
    await vi.advanceTimersByTimeAsync(0);
    expect(sink.batches).toHaveLength(1);
    expect(buffer.size()).toBe(0);
  });

  it("rejects pushes that would exceed capacity", () => {
    const { buffer } = setup({ flushBatchSize: 100 });
    expect(buffer.push(events(5))).toEqual({ accepted: true });
    expect(buffer.push(events(1))).toEqual({ accepted: false, reason: "buffer_full" });
    expect(buffer.size()).toBe(5);
  });

  it("writes large queues as ordered batch-sized inserts", async () => {
    const { sink, buffer } = setup({ flushBatchSize: 2, maxBufferedEvents: 10 });
    const batch = events(5);
    buffer.push(batch);
    await buffer.flush();
    expect(sink.batches).toEqual([batch.slice(0, 2), batch.slice(2, 4), batch.slice(4)]);
  });

  it("keeps a failed batch and retries it in order", async () => {
    const { sink, buffer, metrics } = setup();
    sink.failuresRemaining = 1;
    const first = events(1);
    buffer.push(first);

    await vi.advanceTimersByTimeAsync(100);
    expect(sink.batches).toEqual([]);
    expect(buffer.size()).toBe(1);
    expect(metrics.failures).toBe(1);

    const second = events(1);
    buffer.push(second);
    await vi.advanceTimersByTimeAsync(100);
    expect(sink.batches).toEqual([[...first, ...second]]);
    expect(buffer.size()).toBe(0);
  });

  it("backs off exponentially between failures, up to the cap", async () => {
    const { sink, buffer } = setup({ maxRetryDelayMs: 250 });
    sink.failuresRemaining = 3;
    buffer.push(events(1));

    // t=100 first attempt fails -> retry after 100.
    await vi.advanceTimersByTimeAsync(100);
    // t=200 second attempt fails -> retry after 200.
    await vi.advanceTimersByTimeAsync(100);
    // t=400 third attempt fails -> retry after min(400, 250) = 250.
    await vi.advanceTimersByTimeAsync(200);
    expect(sink.batches).toEqual([]);

    await vi.advanceTimersByTimeAsync(249);
    expect(sink.batches).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(sink.batches).toHaveLength(1);
  });

  it("writes events pushed during an in-flight insert afterwards, in order", async () => {
    const { sink, buffer } = setup({ maxBufferedEvents: 10 });
    let open = () => {};
    sink.gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const first = events(3);
    buffer.push(first);
    await vi.advanceTimersByTimeAsync(0);

    const second = events(2);
    buffer.push(second);
    expect(sink.batches).toEqual([]);

    open();
    sink.gate = null;
    await buffer.flush();
    expect(sink.batches).toEqual([first, second]);
  });

  it("close writes what is left and refuses further pushes", async () => {
    const { sink, buffer } = setup();
    const batch = events(2);
    buffer.push(batch);
    await buffer.close();
    expect(sink.batches).toEqual([batch]);
    expect(buffer.push(events(1))).toEqual({ accepted: false, reason: "closed" });
  });

  it("close drops events only after repeated failures, and counts them", async () => {
    const { sink, buffer, metrics } = setup();
    sink.failuresRemaining = 100;
    buffer.push(events(2));

    const closing = buffer.close();
    await vi.advanceTimersByTimeAsync(10_000);
    await closing;

    expect(buffer.size()).toBe(0);
    expect(metrics.dropped).toBe(2);
    expect(metrics.failures).toBe(3);
    expect(sink.batches).toEqual([]);
  });

  it("close succeeds when a retry finally goes through", async () => {
    const { sink, buffer, metrics } = setup();
    sink.failuresRemaining = 1;
    buffer.push(events(1));

    const closing = buffer.close();
    await vi.advanceTimersByTimeAsync(10_000);
    await closing;

    expect(sink.batches).toHaveLength(1);
    expect(metrics.dropped).toBe(0);
  });
});
