import { describe, expect, it } from "vitest";
import { Metrics } from "./metrics.ts";

describe("Metrics", () => {
  it("exposes ingestion counters under the hiveit prefix", async () => {
    const metrics = new Metrics({ collectDefaultMetrics: false });
    metrics.eventsReceived(5);
    metrics.flushSucceeded(3, 0.02);
    metrics.flushFailed();
    metrics.eventsDropped(2);

    const rendered = await metrics.render();
    expect(rendered).toContain("hiveit_ingest_events_received_total 5");
    expect(rendered).toContain("hiveit_ingest_events_flushed_total 3");
    expect(rendered).toContain("hiveit_ingest_flush_failures_total 1");
    expect(rendered).toContain("hiveit_ingest_events_dropped_total 2");
    expect(rendered).toContain("hiveit_ingest_flush_duration_seconds_count 1");
    expect(metrics.contentType).toContain("text/plain");
  });

  it("counts identity mirror rows and failures", async () => {
    const metrics = new Metrics({ collectDefaultMetrics: false });
    metrics.mirrorCopied(4);
    metrics.mirrorFailed();
    const rendered = await metrics.render();
    expect(rendered).toContain("hiveit_identity_mirror_rows_total 4");
    expect(rendered).toContain("hiveit_identity_mirror_failures_total 1");
  });

  it("labels http request durations by method, route and status", async () => {
    const metrics = new Metrics({ collectDefaultMetrics: false });
    metrics.observeHttpRequest({ method: "POST", route: "/e", statusCode: 202 }, 0.004);

    const rendered = await metrics.render();
    expect(rendered).toContain(
      'hiveit_http_request_duration_seconds_count{method="POST",route="/e",status_code="202"} 1',
    );
  });

  it("samples the buffer size on scrape", async () => {
    const metrics = new Metrics({ collectDefaultMetrics: false });
    let size = 7;
    metrics.registerBufferSizeSource(() => size);
    expect(await metrics.render()).toContain("hiveit_ingest_buffer_events 7");
    size = 0;
    expect(await metrics.render()).toContain("hiveit_ingest_buffer_events 0");
  });

  it("includes process metrics only when asked", async () => {
    expect(await new Metrics({ collectDefaultMetrics: false }).render()).not.toContain(
      "process_cpu",
    );
    expect(await new Metrics().render()).toContain("hiveit_process_cpu_seconds_total");
  });
});
