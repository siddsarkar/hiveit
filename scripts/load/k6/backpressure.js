// Scenario 7: ClickHouse goes away mid-run. run.mjs pauses the clickhouse container
// at --pause-at and resumes it at --resume-at while this script keeps ingesting at
// RATE requests/s. Expected: the buffer fills (100 000 events by default), POST /e
// answers 503 with retry-after, the SDK-style retry loop below keeps re-sending the
// same batch with the @hiveit/core back-off, nothing is dropped, and the buffer drains
// after the resume. Only a 202 counts as accepted, so verify.mjs proves exactly-once
// delivery through the outage. VUs parked in back-off cannot start new batches, so
// dropped_iterations is expected here: an SDK would be queueing those too.
import { check, sleep } from "k6";
import http from "k6/http";
import { Counter } from "k6/metrics";
import { makeBatch, number, projects, recordIngest, sendBatch } from "./lib.js";

const RATE = number("RATE", 200);
const DURATION = __ENV.DURATION || "4m";
const BATCH = number("BATCH", 50);
const KEYS = number("KEYS", 20);
const MAX_RETRIES = number("MAX_RETRIES", 30);
const RETRY_BASE_MS = number("RETRY_BASE_MS", 500);
const RETRY_MAX_MS = number("RETRY_MAX_MS", 30_000);
const MAX_VUS = number("MAX_VUS", 3000);
const REQUEST_TIMEOUT_S = number("REQUEST_TIMEOUT_S", 15);

const ingestRetries = new Counter("ingest_retries");

export const options = {
  discardResponseBodies: true,
  scenarios: {
    outage: {
      executor: "constant-arrival-rate",
      rate: RATE,
      timeUnit: "1s",
      duration: DURATION,
      preAllocatedVUs: Math.min(MAX_VUS, 200),
      maxVUs: MAX_VUS,
    },
  },
  thresholds: {
    ingest_other: ["count==0"],
    // Every batch that got a VU must be accepted eventually; dropped iterations are
    // batches the generator never sent (VUs stuck in the retry loop), not lost events.
    checks: ["rate>0.99"],
    ingest_503: ["count>0"],
  },
};

// 503 is the point of the exercise; only other statuses count as failed requests.
http.setResponseCallback(http.expectedStatuses(202, 503));

const targets = projects(KEYS);

export default function () {
  const target = targets[Math.floor(Math.random() * targets.length)];
  const batch = makeBatch(BATCH);
  let response = null;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    response = sendBatch(target, batch, { type: "ingest", timeout: `${REQUEST_TIMEOUT_S}s` });
    if (recordIngest(response, batch)) {
      break;
    }
    // Status 0 is a timeout or a dropped connection: the server may have accepted the
    // batch without the 202 arriving, so it is re-sent like an SDK would; dedup by
    // event_id is what keeps the stored count exact, and verify.mjs checks that.
    if (response.status !== 503 && response.status !== 429 && response.status !== 0) {
      break;
    }
    ingestRetries.add(1);
    // The @hiveit/core batcher's policy: exponential back-off with jitter in
    // [base, min(max, base * 2^attempt)], never shorter than the server's retry-after.
    // Retrying every retry-after second instead turns 3000 parked VUs into a 3000 rps
    // storm of full bodies to validate, which is what took the API down in the first run.
    const ceiling = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** attempt);
    const jittered = RETRY_BASE_MS + Math.random() * (ceiling - RETRY_BASE_MS);
    const retryAfterMs = Number(response.headers["Retry-After"]) * 1000;
    sleep(Math.min(RETRY_MAX_MS, Math.max(jittered, retryAfterMs || 0)) / 1000);
  }
  check(response, { "accepted within the retry budget": (r) => r.status === 202 });
}
