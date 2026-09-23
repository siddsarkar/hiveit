// Scenario 4: hold RATE requests/s (BATCH events each, over KEYS keys, with a small
// share of $identify) for DURATION, and look for drift. Requests are tagged by
// WINDOW-sized slices so the summary shows latency per slice; the metrics poller
// (scripts/load/metrics-poll.mjs) captures memory, buffer depth and flush health.
import exec from "k6/execution";
import {
  checkAccepted,
  makeBatch,
  number,
  projects,
  recordIngest,
  seconds,
  sendBatch,
  stageTag,
} from "./lib.js";

const RATE = number("RATE", 300);
const DURATION = __ENV.DURATION || "45m";
const WINDOW_SECONDS = seconds("WINDOW", "5m");
const BATCH = number("BATCH", 50);
const KEYS = number("KEYS", 20);
const IDENTIFY_RATE = number("IDENTIFY_RATE", 0.02);
const MAX_P99_MS = number("MAX_P99_MS", 250);
const MAX_ERROR_RATE = number("MAX_ERROR_RATE", 0.01);
const MAX_VUS = number("MAX_VUS", 500);

const windows = Math.ceil(seconds("DURATION", "45m") / WINDOW_SECONDS);
const thresholds = {
  checks: ["rate>0.99"],
  dropped_iterations: ["count==0"],
  ingest_other: ["count==0"],
  http_req_failed: [`rate<${MAX_ERROR_RATE}`],
  http_req_duration: [`p(99)<${MAX_P99_MS}`],
};
for (let index = 0; index < windows; index += 1) {
  thresholds[`http_req_duration{window:${index}}`] = [`p(99)<${MAX_P99_MS}`];
  thresholds[`http_reqs{window:${index}}`] = ["count>=0"];
}

export const options = {
  discardResponseBodies: true,
  scenarios: {
    soak: {
      executor: "constant-arrival-rate",
      rate: RATE,
      timeUnit: "1s",
      duration: DURATION,
      preAllocatedVUs: Math.min(MAX_VUS, 50),
      maxVUs: MAX_VUS,
    },
  },
  thresholds,
};

const targets = projects(KEYS);

export default function () {
  const target = targets[Math.floor(Math.random() * targets.length)];
  const batch = makeBatch(BATCH, { identifyRate: IDENTIFY_RATE });
  const window = stageTag(exec.scenario.startTime, WINDOW_SECONDS, 0);
  const response = sendBatch(target, batch, { type: "ingest", window });
  recordIngest(response, batch);
  checkAccepted(response);
}
