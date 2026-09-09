import type { IngestMetrics } from "../../observability/metrics.ts";
import type { AnalyticsEvent } from "../events/event.ts";

export interface EventSink {
  insertEvents(events: readonly AnalyticsEvent[]): Promise<void>;
}

export interface EventBufferOptions {
  /** Flush at least this often while events are buffered. */
  readonly flushIntervalMs: number;
  /** Flush immediately once this many events are buffered; also the max insert batch size. */
  readonly flushBatchSize: number;
  /** Pushes that would exceed this are rejected so memory stays bounded. */
  readonly maxBufferedEvents: number;
  /** Cap on the exponential back-off between failed flushes. */
  readonly maxRetryDelayMs?: number;
}

/** pino-compatible subset so the buffer does not depend on a logger implementation. */
export interface EventBufferLogger {
  warn(context: object, message: string): void;
  error(context: object, message: string): void;
}

export type PushResult =
  | { readonly accepted: true }
  | { readonly accepted: false; readonly reason: "buffer_full" | "closed" };

const DEFAULT_MAX_RETRY_DELAY_MS = 30_000;
const CLOSE_FLUSH_ATTEMPTS = 3;
const MILLISECONDS_PER_SECOND = 1000;

/**
 * In-memory write buffer between POST /e and the event store.
 *
 * Guarantees: events are written in arrival order, at least once. A failed
 * write keeps its batch at the head of the queue and retries with back-off;
 * while the buffer is full new pushes are rejected (the SDK retries), which
 * together with UUID-based dedup in the store yields effectively-once
 * delivery. Events are only ever dropped at shutdown after repeated write
 * failures, and that is counted and logged.
 */
export class EventBuffer {
  private readonly sink: EventSink;
  private readonly options: EventBufferOptions;
  private readonly metrics: IngestMetrics;
  private readonly logger: EventBufferLogger;
  private queue: AnalyticsEvent[] = [];
  private timer: NodeJS.Timeout | null = null;
  private inFlight: Promise<void> = Promise.resolve();
  private drainQueued = false;
  private consecutiveFailures = 0;
  private closed = false;

  constructor(
    sink: EventSink,
    options: EventBufferOptions,
    metrics: IngestMetrics,
    logger: EventBufferLogger,
  ) {
    this.sink = sink;
    this.options = options;
    this.metrics = metrics;
    this.logger = logger;
  }

  size(): number {
    return this.queue.length;
  }

  push(events: readonly AnalyticsEvent[]): PushResult {
    if (this.closed) {
      return { accepted: false, reason: "closed" };
    }
    if (this.queue.length + events.length > this.options.maxBufferedEvents) {
      return { accepted: false, reason: "buffer_full" };
    }
    for (const event of events) {
      this.queue.push(event);
    }
    if (this.queue.length >= this.options.flushBatchSize) {
      void this.flush();
    } else {
      this.scheduleFlush(this.options.flushIntervalMs);
    }
    return { accepted: true };
  }

  /** Resolves once everything buffered at call time has been written, or a write has failed. */
  flush(): Promise<void> {
    if (!this.drainQueued) {
      this.drainQueued = true;
      this.inFlight = this.inFlight.then(() => {
        this.drainQueued = false;
        return this.drain();
      });
    }
    return this.inFlight;
  }

  /** Stops the timer and makes a bounded effort to write what is left. */
  async close(): Promise<void> {
    this.closed = true;
    this.clearTimer();
    for (let attempt = 1; attempt <= CLOSE_FLUSH_ATTEMPTS; attempt += 1) {
      await this.flush();
      if (this.queue.length === 0) {
        return;
      }
      this.clearTimer();
      if (attempt < CLOSE_FLUSH_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, this.options.flushIntervalMs));
      }
    }
    const dropped = this.queue.length;
    this.queue = [];
    this.metrics.eventsDropped(dropped);
    this.logger.error(
      { dropped },
      "dropped buffered events at shutdown after repeated write failures",
    );
  }

  private async drain(): Promise<void> {
    this.clearTimer();
    while (this.queue.length > 0) {
      // Only drain() removes from the head and drains are serialised, so the
      // slice stays valid while the write is in flight even as pushes append.
      const batch = this.queue.slice(0, this.options.flushBatchSize);
      const startedAt = performance.now();
      try {
        await this.sink.insertEvents(batch);
      } catch (error) {
        this.consecutiveFailures += 1;
        this.metrics.flushFailed();
        const retryDelayMs = this.retryDelayMs();
        this.logger.warn(
          { err: error, batchSize: batch.length, failures: this.consecutiveFailures, retryDelayMs },
          "event flush failed; batch retained for retry",
        );
        this.scheduleFlush(retryDelayMs);
        return;
      }
      this.queue.splice(0, batch.length);
      this.consecutiveFailures = 0;
      this.metrics.flushSucceeded(
        batch.length,
        (performance.now() - startedAt) / MILLISECONDS_PER_SECOND,
      );
    }
  }

  private retryDelayMs(): number {
    const maxDelay = this.options.maxRetryDelayMs ?? DEFAULT_MAX_RETRY_DELAY_MS;
    const exponent = Math.max(0, this.consecutiveFailures - 1);
    return Math.min(this.options.flushIntervalMs * 2 ** exponent, maxDelay);
  }

  private scheduleFlush(delayMs: number): void {
    if (this.timer !== null || this.closed) {
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, delayMs);
    // A pending flush must not keep the process alive on its own.
    this.timer.unref();
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
