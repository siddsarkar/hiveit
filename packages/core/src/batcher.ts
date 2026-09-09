import { backoffDelayMs } from "./backoff.ts";
import { HiveitError } from "./errors.ts";
import type { Transport } from "./transport.ts";
import type { SdkInfo, WireEvent } from "./types.ts";

export interface BatcherOptions {
  /** Send as soon as this many events are queued; also the maximum batch size. */
  readonly flushAt: number;
  /** Send at least this often while events are queued. */
  readonly flushIntervalMs: number;
  /** Oldest events are dropped beyond this, so memory stays bounded while offline. */
  readonly maxQueueSize: number;
  /** Attempts per flush cycle before backing off for `retryMaxMs`. */
  readonly maxRetries: number;
  readonly retryBaseMs: number;
  readonly retryMaxMs: number;
}

/** Optional persistence so queued events survive page loads (browser) or restarts. */
export interface QueueStorage {
  load(): readonly WireEvent[] | null;
  save(events: readonly WireEvent[]): void;
}

export interface BatcherHooks {
  readonly onDrop: (events: readonly WireEvent[], error: HiveitError) => void;
  readonly onError: (error: HiveitError) => void;
  readonly random: () => number;
  readonly storage: QueueStorage | null;
}

type AttemptResult = "sent" | "rejected" | "deferred";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Queue in front of a transport. Events are delivered in order, at least
 * once. Retryable failures (network, 5xx, 429) back off exponentially and,
 * once `maxRetries` is exhausted, leave the batch at the head of the queue
 * for the next cycle rather than dropping it: with a bounded queue and the
 * server's dedup this is what makes an offline buffer work. Only batches the
 * server rejects outright (4xx) are dropped, because they can never succeed.
 */
export class Batcher {
  private readonly transport: Transport;
  private readonly sdk: SdkInfo;
  private readonly options: BatcherOptions;
  private readonly hooks: BatcherHooks;
  private queue: WireEvent[];
  private inFlightBatch: readonly WireEvent[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private loop: Promise<void> = Promise.resolve();
  private loopActive = false;
  private closed = false;

  constructor(transport: Transport, sdk: SdkInfo, options: BatcherOptions, hooks: BatcherHooks) {
    this.transport = transport;
    this.sdk = sdk;
    this.options = options;
    this.hooks = hooks;
    this.queue = [...(hooks.storage?.load() ?? [])];
    if (this.queue.length > 0) {
      this.scheduleFlush(this.options.flushIntervalMs);
    }
  }

  get size(): number {
    return this.queue.length + this.inFlightBatch.length;
  }

  enqueue(event: WireEvent): void {
    if (this.closed) {
      this.hooks.onDrop([event], new HiveitError("shutdown", "event captured after shutdown"));
      return;
    }
    if (this.queue.length >= this.options.maxQueueSize) {
      const excess = this.queue.length - this.options.maxQueueSize + 1;
      const dropped = this.queue.splice(0, excess);
      this.hooks.onDrop(
        dropped,
        new HiveitError(
          "events_dropped",
          `queue is full (${this.options.maxQueueSize} events); dropped the oldest ${dropped.length}`,
          { droppedCount: dropped.length },
        ),
      );
    }
    this.queue.push(event);
    this.persist();
    if (this.queue.length >= this.options.flushAt) {
      void this.flush();
    } else {
      this.scheduleFlush(this.options.flushIntervalMs);
    }
  }

  /**
   * Starts delivering (synchronously taking the first batch off the queue)
   * unless a delivery loop is already running, and resolves when the loop
   * ends: queue empty, or a batch deferred after exhausting its retries.
   */
  flush(): Promise<void> {
    if (!this.loopActive) {
      this.loopActive = true;
      this.loop = this.drain();
    }
    return this.loop;
  }

  /**
   * Final delivery attempt, then stop. Without storage, whatever could not be
   * delivered is reported as dropped; with storage it stays persisted for the
   * next start.
   */
  async close(): Promise<void> {
    this.closed = true;
    this.clearTimer();
    await this.flush();
    this.clearTimer();
    if (this.queue.length > 0 && this.hooks.storage === null) {
      const remaining = this.queue.splice(0);
      this.hooks.onDrop(
        remaining,
        new HiveitError("shutdown", `shut down with ${remaining.length} undelivered events`, {
          droppedCount: remaining.length,
        }),
      );
    }
  }

  private async drain(): Promise<void> {
    this.clearTimer();
    try {
      while (this.queue.length > 0) {
        this.inFlightBatch = this.queue.splice(0, this.options.flushAt);
        const result = await this.sendWithRetries(this.inFlightBatch);
        if (result === "deferred") {
          this.queue.unshift(...this.inFlightBatch);
          this.inFlightBatch = [];
          if (!this.closed) {
            this.scheduleFlush(this.options.retryMaxMs);
          }
          return;
        }
        this.inFlightBatch = [];
        this.persist();
      }
    } finally {
      // Runs before the returned promise settles, so a flush() issued right
      // after this loop ends starts a new one instead of joining a dead one.
      this.loopActive = false;
    }
  }

  private async sendWithRetries(batch: readonly WireEvent[]): Promise<AttemptResult> {
    for (let attempt = 0; ; attempt += 1) {
      const outcome = await this.attempt(batch);
      if (outcome.kind === "ok") {
        return "sent";
      }
      if (outcome.kind === "reject") {
        this.hooks.onDrop(batch, outcome.error);
        return "rejected";
      }
      if (this.closed || attempt >= this.options.maxRetries) {
        this.hooks.onError(outcome.error);
        return "deferred";
      }
      const backoff = backoffDelayMs(
        attempt,
        { baseMs: this.options.retryBaseMs, maxMs: this.options.retryMaxMs },
        this.hooks.random,
      );
      await sleep(Math.min(this.options.retryMaxMs, Math.max(backoff, outcome.retryAfterMs ?? 0)));
    }
  }

  /** A transport that throws is treated like a network failure so the loop never dies. */
  private async attempt(
    batch: readonly WireEvent[],
  ): Promise<Awaited<ReturnType<Transport["send"]>>> {
    try {
      return await this.transport.send({ events: batch, sdk: this.sdk });
    } catch (cause) {
      return {
        kind: "retry",
        error: new HiveitError("network_error", "transport threw while sending", { cause }),
        retryAfterMs: null,
      };
    }
  }

  private scheduleFlush(delayMs: number): void {
    if (this.timer !== null || this.closed) {
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, delayMs);
    // Node: a pending flush must not keep the process alive. Browsers have no unref.
    if (typeof this.timer === "object" && "unref" in this.timer) {
      this.timer.unref();
    }
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private persist(): void {
    this.hooks.storage?.save([...this.inFlightBatch, ...this.queue]);
  }
}
