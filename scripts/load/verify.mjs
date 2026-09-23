#!/usr/bin/env node
// The correctness check that follows every ingest run: the number of events the
// service acknowledged with 202 must equal the number ClickHouse holds for the
// run's event name, once the buffer has drained. At-least-once delivery plus dedup
// by event_id means anything else is a bug: fewer is loss, more is a duplicate.
//
//   node scripts/load/verify.mjs scripts/load/out/<scenario>-<run>.summary.json [--timeout 180]
//
// run.mjs writes the summary file and calls this automatically unless --no-verify.
import { readFileSync } from "node:fs";
import {
  fail,
  fetchMetrics,
  flagNumber,
  INGEST_METRICS,
  metricSum,
  parseArgs,
  readKeys,
  request,
  sleep,
} from "./lib.mjs";

const { flags, positional } = parseArgs(process.argv.slice(2));
const summaryFile = positional.find((arg) => arg.endsWith(".json"));
if (summaryFile === undefined) {
  fail("usage: verify.mjs <summary.json> [--timeout seconds]");
}
const timeoutMs = flagNumber(flags, "timeout", 180) * 1000;
const summary = JSON.parse(readFileSync(summaryFile, "utf8"));
const baseUrl = summary.base_url;
const keys = readKeys();
const projectIds = new Set(summary.projects?.map((project) => project.id) ?? []);
const projects =
  projectIds.size === 0 ? keys.projects : keys.projects.filter((p) => projectIds.has(p.id));

// Event timestamps are the generator's clock at send time, so the run window plus a
// little clock skew is enough; a wide window would pull in the previous run's events.
const WINDOW_SLACK_MS = 30 * 1000;
const from = new Date(new Date(summary.started_at).getTime() - WINDOW_SLACK_MS);
const deadline = Date.now() + timeoutMs;
const format = (value) => value.toLocaleString("en-US");

console.log(
  `verify: run ${summary.run_id} (${summary.scenario}), event ${summary.event_name}, ${projects.length} project(s)`,
);

// 1. The buffer must drain: anything still queued is not visible to queries yet.
let samples = null;
let drainedPolls = 0;
while (Date.now() < deadline) {
  try {
    samples = await fetchMetrics(baseUrl);
  } catch (error) {
    console.log(`verify: /metrics unavailable (${error instanceof Error ? error.message : error})`);
    await sleep(2000);
    continue;
  }
  const buffered = metricSum(samples, INGEST_METRICS.buffer) ?? 0;
  if (buffered === 0) {
    drainedPolls += 1;
    if (drainedPolls >= 2) {
      break;
    }
  } else {
    drainedPolls = 0;
    console.log(`verify: waiting for the buffer to drain, ${format(buffered)} events queued`);
  }
  await sleep(2000);
}
if (samples === null || drainedPolls < 2) {
  fail("the ingest buffer did not drain in time; nothing was compared");
}

// 2. Count what ClickHouse holds for this run, per project, with FINAL (dedup applied).
async function storedTotal(eventName) {
  const to = new Date(Math.max(Date.now(), new Date(summary.ended_at).getTime()) + WINDOW_SLACK_MS);
  let total = 0;
  for (const project of projects) {
    const response = await request(baseUrl, "/api/v1/query/insights", {
      method: "POST",
      token: project.read_key,
      body: {
        events: [{ name: eventName }],
        date_range: { from: from.toISOString(), to: to.toISOString() },
        interval: "day",
      },
      timeoutMs: 60_000,
    });
    if (response.status !== 200) {
      fail(
        `insights for ${project.name} returned ${response.status}: ${JSON.stringify(response.body)}`,
      );
    }
    total += response.body.series[0]?.total ?? 0;
  }
  return total;
}

const accepted = summary.accepted ?? { named: 0, identify: 0 };
let stored = { named: 0, identify: 0 };
for (;;) {
  stored = {
    named: await storedTotal(summary.event_name),
    identify: await storedTotal("$identify"),
  };
  const short = stored.named < accepted.named || stored.identify < accepted.identify;
  const over = stored.named > accepted.named || stored.identify > accepted.identify;
  if (!short || over || Date.now() >= deadline) {
    break;
  }
  console.log(
    `verify: ${format(stored.named)} of ${format(accepted.named)} stored so far, waiting for the flush`,
  );
  await sleep(3000);
}

// 3. Report.
const dropped = metricSum(samples, INGEST_METRICS.dropped) ?? 0;
const flushFailures = metricSum(samples, INGEST_METRICS.flushFailures) ?? 0;
// Requests k6 aborted mid-flight (a threshold abort, Ctrl-C) may have been accepted by
// the server without k6 seeing the 202; that many events of over-count is not a duplicate.
const interrupted = summary.interrupted_iterations ?? 0;
const inFlightAllowance = interrupted * (summary.batch_size ?? 0);
const totalOver =
  Math.max(0, stored.named - accepted.named) + Math.max(0, stored.identify - accepted.identify);
const line = (label, sent, held) => {
  let verdict = "OK";
  let ok = sent === held;
  if (held < sent) {
    verdict = `MISSING ${format(sent - held)}`;
  } else if (held > sent && totalOver <= inFlightAllowance) {
    verdict = `OK (+${format(held - sent)} from ${interrupted} request(s) k6 aborted mid-flight)`;
    ok = true;
  } else if (held > sent) {
    verdict = `DUPLICATES ${format(held - sent)}`;
  }
  console.log(
    `  ${label.padEnd(14)} accepted ${format(sent).padStart(12)}   stored ${format(held).padStart(12)}   ${verdict}`,
  );
  return ok;
};
const namedOk = line("named events", accepted.named, stored.named);
let identifyOk = true;
if (accepted.identify > 0) {
  identifyOk = line("$identify", accepted.identify, stored.identify);
} else if (stored.identify > 0) {
  console.log(
    `  ${"$identify".padEnd(14)} not sent by this run; ${format(stored.identify)} in the window came from another writer`,
  );
}
console.log(
  `  buffer 0, dropped ${format(dropped)}, flush failures ${format(flushFailures)} (process totals since boot)`,
);

const pass = namedOk && identifyOk && dropped === 0;
console.log(pass ? "verify: PASS" : "verify: FAIL");
process.exit(pass ? 0 : 1);
