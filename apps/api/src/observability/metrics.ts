import { Counter, collectDefaultMetrics, Gauge, Histogram, Registry } from "prom-client";

/**
 * The subset of metrics the ingestion buffer reports, kept as an interface so
 * the buffer is testable without prom-client.
 */
export interface IngestMetrics {
  eventsReceived(count: number): void;
  flushSucceeded(count: number, durationSeconds: number): void;
  flushFailed(): void;
  eventsDropped(count: number): void;
}

export const noopIngestMetrics: IngestMetrics = {
  eventsReceived() {},
  flushSucceeded() {},
  flushFailed() {},
  eventsDropped() {},
};

export interface HttpRequestLabels {
  readonly method: string;
  readonly route: string;
  readonly statusCode: number;
}

interface MetricsOptions {
  /** Process-level metrics (CPU, memory, event loop). Off in tests. */
  readonly collectDefaultMetrics?: boolean;
}

const PREFIX = "hiveit_";

export class Metrics implements IngestMetrics {
  readonly registry: Registry;
  private readonly httpRequestDuration: Histogram<"method" | "route" | "status_code">;
  private readonly ingestEventsReceived: Counter;
  private readonly ingestEventsFlushed: Counter;
  private readonly ingestFlushFailures: Counter;
  private readonly ingestEventsDropped: Counter;
  private readonly ingestFlushDuration: Histogram;

  constructor(options: MetricsOptions = {}) {
    this.registry = new Registry();
    if (options.collectDefaultMetrics ?? true) {
      collectDefaultMetrics({ register: this.registry, prefix: PREFIX });
    }
    this.httpRequestDuration = new Histogram({
      name: `${PREFIX}http_request_duration_seconds`,
      help: "HTTP request duration in seconds",
      labelNames: ["method", "route", "status_code"],
      buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
      registers: [this.registry],
    });
    this.ingestEventsReceived = new Counter({
      name: `${PREFIX}ingest_events_received_total`,
      help: "Events accepted by POST /e",
      registers: [this.registry],
    });
    this.ingestEventsFlushed = new Counter({
      name: `${PREFIX}ingest_events_flushed_total`,
      help: "Events written to the event store",
      registers: [this.registry],
    });
    this.ingestFlushFailures = new Counter({
      name: `${PREFIX}ingest_flush_failures_total`,
      help: "Failed event store writes (the batch is retried)",
      registers: [this.registry],
    });
    this.ingestEventsDropped = new Counter({
      name: `${PREFIX}ingest_events_dropped_total`,
      help: "Events lost because they could not be written before shutdown",
      registers: [this.registry],
    });
    this.ingestFlushDuration = new Histogram({
      name: `${PREFIX}ingest_flush_duration_seconds`,
      help: "Event store write duration in seconds",
      buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
      registers: [this.registry],
    });
  }

  observeHttpRequest(labels: HttpRequestLabels, durationSeconds: number): void {
    this.httpRequestDuration.observe(
      { method: labels.method, route: labels.route, status_code: String(labels.statusCode) },
      durationSeconds,
    );
  }

  registerBufferSizeSource(source: () => number): void {
    new Gauge({
      name: `${PREFIX}ingest_buffer_events`,
      help: "Events currently buffered in memory awaiting a flush",
      registers: [this.registry],
      collect() {
        this.set(source());
      },
    });
  }

  eventsReceived(count: number): void {
    this.ingestEventsReceived.inc(count);
  }

  flushSucceeded(count: number, durationSeconds: number): void {
    this.ingestEventsFlushed.inc(count);
    this.ingestFlushDuration.observe(durationSeconds);
  }

  flushFailed(): void {
    this.ingestFlushFailures.inc();
  }

  eventsDropped(count: number): void {
    this.ingestEventsDropped.inc(count);
  }

  get contentType(): string {
    return this.registry.contentType;
  }

  render(): Promise<string> {
    return this.registry.metrics();
  }
}
