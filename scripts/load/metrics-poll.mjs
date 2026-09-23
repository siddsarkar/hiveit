#!/usr/bin/env node
// Samples /metrics (and docker stats) every --interval seconds into a CSV while a
// scenario runs. Counters become per-interval rates, histograms become per-interval
// averages and a p99 bucket estimate, so the CSV reads as a time series next to the
// k6 summary. run.mjs starts and stops it; it also works on its own:
//
//   node scripts/load/metrics-poll.mjs --out scripts/load/out/x.metrics.csv [--interval 10]
//        [--url http://localhost:3000] [--containers hiveit-api-1,hiveit-clickhouse-1,hiveit-postgres-1]
//        [--no-docker] [--verbose]
import { execFile } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import { promisify } from "node:util";
import {
  fail,
  fetchMetrics,
  flagNumber,
  hostUrl,
  INGEST_METRICS,
  metricSum,
  parseArgs,
} from "./lib.mjs";

const run = promisify(execFile);
const { flags, positional } = parseArgs(process.argv.slice(2));
const out = flags.get("out");
if (typeof out !== "string") {
  fail("--out <file.csv> is required");
}
const baseUrl = typeof flags.get("url") === "string" ? flags.get("url") : hostUrl(positional);
const intervalMs = flagNumber(flags, "interval", 10) * 1000;
const verbose = flags.has("verbose");
const dockerEnabled = !flags.has("no-docker");
const containers =
  typeof flags.get("containers") === "string"
    ? flags.get("containers").split(",")
    : ["hiveit-api-1", "hiveit-clickhouse-1", "hiveit-postgres-1"];
const short = (name) => name.replace(/^hiveit-/, "").replace(/-\d+$/, "");

const HTTP = "hiveit_http_request_duration_seconds";
const QUERY_ROUTES = [
  "/api/v1/query/insights",
  "/api/v1/query/funnels",
  "/api/v1/query/retention",
  "/api/v1/events",
  "/api/v1/events/names",
];

const columns = [
  "ts",
  "elapsed_s",
  "api_cpu_pct",
  "rss_mb",
  "heap_used_mb",
  "eventloop_p99_ms",
  "buffer_events",
  "received_total",
  "flushed_total",
  "flush_failures_total",
  "dropped_total",
  "received_per_s",
  "flushed_per_s",
  "flush_avg_ms",
  "ingest_rps",
  "ingest_avg_ms",
  "ingest_p99_bucket_ms",
  "ingest_429_per_s",
  "ingest_503_per_s",
  "query_rps",
  "query_avg_ms",
  "query_p99_bucket_ms",
  ...containers.flatMap((name) => [`${short(name)}_cpu_pct`, `${short(name)}_mem_mb`]),
];

/** Histogram pieces (cumulative buckets, count, sum) for a set of routes, optionally by status. */
function histogram(samples, routes, statusCodes) {
  const buckets = new Map();
  let count = 0;
  let sum = 0;
  const matches = (labels) =>
    routes.includes(labels.route) &&
    (statusCodes === undefined || statusCodes.includes(labels.status_code));
  for (const row of samples.get(`${HTTP}_bucket`) ?? []) {
    if (matches(row.labels)) {
      buckets.set(row.labels.le, (buckets.get(row.labels.le) ?? 0) + row.value);
    }
  }
  for (const row of samples.get(`${HTTP}_count`) ?? []) {
    if (matches(row.labels)) {
      count += row.value;
    }
  }
  for (const row of samples.get(`${HTTP}_sum`) ?? []) {
    if (matches(row.labels)) {
      sum += row.value;
    }
  }
  return { buckets, count, sum };
}

/** The upper bound (ms) of the bucket holding the 99th percentile of this interval's requests. */
function p99Bucket(previous, current) {
  const total = current.count - previous.count;
  if (total <= 0) {
    return "";
  }
  const entries = [...current.buckets.entries()]
    .map(([le, value]) => [
      le === "+Inf" ? Number.POSITIVE_INFINITY : Number(le),
      value - (previous.buckets.get(le) ?? 0),
    ])
    .sort((a, b) => a[0] - b[0]);
  for (const [le, cumulative] of entries) {
    if (cumulative >= total * 0.99) {
      return Number.isFinite(le) ? String(le * 1000) : ">5000";
    }
  }
  return "";
}

const rate = (previous, current, seconds) =>
  previous === null || current === null ? "" : ((current - previous) / seconds).toFixed(2);
const avgMs = (previous, current) => {
  const count = current.count - previous.count;
  return count > 0 ? (((current.sum - previous.sum) / count) * 1000).toFixed(1) : "";
};
const mb = (bytes) => (bytes === null ? "" : (bytes / 1_048_576).toFixed(1));

async function dockerStats() {
  if (!dockerEnabled) {
    return {};
  }
  try {
    const { stdout } = await run(
      process.platform === "win32" ? "docker.exe" : "docker",
      ["stats", "--no-stream", "--format", "{{json .}}", ...containers],
      { timeout: Math.max(2000, intervalMs - 3000), killSignal: "SIGKILL" },
    );
    const stats = {};
    for (const line of stdout.split("\n").filter((l) => l.trim() !== "")) {
      const row = JSON.parse(line);
      const cpu = Number.parseFloat(row.CPUPerc);
      const [used] = row.MemUsage.split("/");
      const match = /([\d.]+)\s*([KMG]i?B)/.exec(used);
      const factor =
        { KiB: 1 / 1024, KB: 1 / 1024, MiB: 1, MB: 1, GiB: 1024, GB: 1024 }[match?.[2]] ?? 1;
      stats[row.Name] = {
        cpu: Number.isFinite(cpu) ? cpu.toFixed(1) : "",
        mem: match ? (Number(match[1]) * factor).toFixed(1) : "",
      };
    }
    return stats;
  } catch (error) {
    if (verbose) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`metrics-poll: docker stats failed: ${message}`);
    }
    return {};
  }
}

function snapshot(samples) {
  return {
    at: Date.now(),
    cpuSeconds: metricSum(samples, "hiveit_process_cpu_seconds_total"),
    rss: metricSum(samples, "hiveit_process_resident_memory_bytes"),
    heap: metricSum(samples, "hiveit_nodejs_heap_size_used_bytes"),
    loopP99: metricSum(samples, "hiveit_nodejs_eventloop_lag_p99_seconds"),
    buffer: metricSum(samples, INGEST_METRICS.buffer),
    received: metricSum(samples, INGEST_METRICS.received),
    flushed: metricSum(samples, INGEST_METRICS.flushed),
    flushFailures: metricSum(samples, INGEST_METRICS.flushFailures),
    dropped: metricSum(samples, INGEST_METRICS.dropped),
    flushCount: metricSum(samples, "hiveit_ingest_flush_duration_seconds_count"),
    flushSum: metricSum(samples, "hiveit_ingest_flush_duration_seconds_sum"),
    ingest: histogram(samples, ["/e"]),
    ingest429: histogram(samples, ["/e"], ["429"]).count,
    ingest503: histogram(samples, ["/e"], ["503"]).count,
    query: histogram(samples, QUERY_ROUTES),
  };
}

writeFileSync(out, `${columns.join(",")}\n`);
const startedAt = Date.now();
let previous = null;
let stopping = false;

async function tick() {
  let samples;
  try {
    samples = await fetchMetrics(baseUrl);
  } catch (error) {
    if (verbose) {
      console.error(`metrics-poll: ${error instanceof Error ? error.message : String(error)}`);
    }
    return;
  }
  const current = snapshot(samples);
  const docker = await dockerStats();
  const row = {
    ts: new Date(current.at).toISOString(),
    elapsed_s: Math.round((current.at - startedAt) / 1000),
    rss_mb: mb(current.rss),
    heap_used_mb: mb(current.heap),
    eventloop_p99_ms: current.loopP99 === null ? "" : (current.loopP99 * 1000).toFixed(1),
    buffer_events: current.buffer ?? "",
    received_total: current.received ?? "",
    flushed_total: current.flushed ?? "",
    flush_failures_total: current.flushFailures ?? "",
    dropped_total: current.dropped ?? "",
  };
  if (previous !== null) {
    const seconds = (current.at - previous.at) / 1000;
    row.api_cpu_pct =
      current.cpuSeconds === null
        ? ""
        : (((current.cpuSeconds - previous.cpuSeconds) / seconds) * 100).toFixed(1);
    row.received_per_s = rate(previous.received, current.received, seconds);
    row.flushed_per_s = rate(previous.flushed, current.flushed, seconds);
    const flushes = (current.flushCount ?? 0) - (previous.flushCount ?? 0);
    const flushSeconds = (current.flushSum ?? 0) - (previous.flushSum ?? 0);
    row.flush_avg_ms = flushes > 0 ? ((flushSeconds / flushes) * 1000).toFixed(1) : "";
    row.ingest_rps = rate(previous.ingest.count, current.ingest.count, seconds);
    row.ingest_avg_ms = avgMs(previous.ingest, current.ingest);
    row.ingest_p99_bucket_ms = p99Bucket(previous.ingest, current.ingest);
    row.ingest_429_per_s = rate(previous.ingest429, current.ingest429, seconds);
    row.ingest_503_per_s = rate(previous.ingest503, current.ingest503, seconds);
    row.query_rps = rate(previous.query.count, current.query.count, seconds);
    row.query_avg_ms = avgMs(previous.query, current.query);
    row.query_p99_bucket_ms = p99Bucket(previous.query, current.query);
  }
  for (const name of containers) {
    row[`${short(name)}_cpu_pct`] = docker[name]?.cpu ?? "";
    row[`${short(name)}_mem_mb`] = docker[name]?.mem ?? "";
  }
  previous = current;
  const line = columns.map((column) => row[column] ?? "").join(",");
  appendFileSync(out, `${line}\n`);
  if (verbose) {
    console.log(line);
  }
}

// Ticks are independent and each one is capped at the interval, so a stalled
// docker stats or a slow /metrics (a paused container makes both likely) costs
// one sample, never the rest of the run.
let ticking = false;
const guardedTick = async () => {
  if (ticking) {
    return;
  }
  ticking = true;
  try {
    await Promise.race([tick(), new Promise((resolve) => setTimeout(resolve, intervalMs - 200))]);
  } finally {
    ticking = false;
  }
};
const timer = setInterval(() => {
  if (!stopping) {
    void guardedTick();
  }
}, intervalMs);

const stop = () => {
  stopping = true;
  clearInterval(timer);
  // A last sample so the CSV ends where the run ended.
  void guardedTick().then(() => process.exit(0));
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
// stdin closing is how run.mjs shuts the poller down (signals are unreliable on Windows).
process.stdin.on("end", stop);
process.stdin.on("error", stop);
process.stdin.resume();

await guardedTick();
