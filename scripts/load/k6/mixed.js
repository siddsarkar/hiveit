// Scenario 6: what a real deployment looks like. Ingest at RATE requests/s over
// KEYS keys while VUS dashboard users run the query mix against project PROJECT,
// both for DURATION.
import { sleep } from "k6";
import {
  checkAccepted,
  makeBatch,
  number,
  project,
  projects,
  recordIngest,
  sendBatch,
} from "./lib.js";
import { queryThresholds, runQueryMix } from "./queries.js";

const RATE = number("RATE", 300);
const DURATION = __ENV.DURATION || "5m";
const BATCH = number("BATCH", 50);
const KEYS = number("KEYS", 20);
const IDENTIFY_RATE = number("IDENTIFY_RATE", 0.02);
const VUS = number("VUS", 10);
const THINK_MS = number("THINK_MS", 1000);
const PROJECT = number("PROJECT", 0);
const DAYS = number("DAYS", 30);
const MAX_P99_MS = number("MAX_P99_MS", 250);
const MAX_P95_MS = number("MAX_P95_MS", 2000);
const MAX_ERROR_RATE = number("MAX_ERROR_RATE", 0.01);
const MAX_VUS = number("MAX_VUS", 500);

export const options = {
  scenarios: {
    ingest: {
      executor: "constant-arrival-rate",
      exec: "ingest",
      rate: RATE,
      timeUnit: "1s",
      duration: DURATION,
      preAllocatedVUs: Math.min(MAX_VUS, 50),
      maxVUs: MAX_VUS,
    },
    dashboards: {
      executor: "constant-vus",
      exec: "queries",
      vus: VUS,
      duration: DURATION,
    },
  },
  thresholds: {
    checks: ["rate>0.99"],
    dropped_iterations: ["count==0"],
    ingest_other: ["count==0"],
    "http_req_failed{type:ingest}": [`rate<${MAX_ERROR_RATE}`],
    "http_req_duration{type:ingest}": [`p(99)<${MAX_P99_MS}`],
    ...queryThresholds(MAX_P95_MS),
  },
};

const writers = projects(KEYS);
const reader = project(PROJECT);

export function ingest() {
  const target = writers[Math.floor(Math.random() * writers.length)];
  const batch = makeBatch(BATCH, { identifyRate: IDENTIFY_RATE });
  const response = sendBatch(target, batch, { type: "ingest" });
  recordIngest(response, batch);
  checkAccepted(response);
}

export function queries() {
  runQueryMix(reader, { days: DAYS });
  sleep(THINK_MS / 1000);
}
