// Scenarios 2 and 3: find the ingest breaking point. Arrival rate steps from
// RATE_START to RATE_END in STEPS levels, each held for STAGE after a short RAMP,
// spread over KEYS write keys with BATCH events per request. Every request is
// tagged with its stage, so the summary shows throughput and latency per level and
// a level aborts the run 15 s in once its p99 passes MAX_P99_MS or its error rate
// passes MAX_ERROR_RATE. The last level that held is the breaking point.
// IDENTIFY_RATE=0.05 turns this into scenario 3 (identity through Postgres).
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

const RATE_START = number("RATE_START", 100);
const RATE_END = number("RATE_END", 2000);
const STEPS = number("STEPS", 6);
const STAGE_SECONDS = seconds("STAGE", "60s");
const RAMP_SECONDS = seconds("RAMP", "5s");
const BATCH = number("BATCH", 50);
const KEYS = number("KEYS", 20);
const IDENTIFY_RATE = number("IDENTIFY_RATE", 0);
const MAX_P99_MS = number("MAX_P99_MS", 500);
const MAX_ERROR_RATE = number("MAX_ERROR_RATE", 0.01);
const MAX_VUS = number("MAX_VUS", 1000);
const ABORT_GRACE_SECONDS = 15;

const rates = [];
for (let index = 0; index < STEPS; index += 1) {
  const fraction = STEPS === 1 ? 1 : index / (STEPS - 1);
  rates.push(Math.round(RATE_START + (RATE_END - RATE_START) * fraction));
}

const stages = [];
const thresholds = {
  checks: ["rate>0.99"],
  dropped_iterations: ["count==0"],
  ingest_other: ["count==0"],
};
rates.forEach((rate, index) => {
  stages.push({ duration: `${RAMP_SECONDS}s`, target: rate });
  stages.push({ duration: `${STAGE_SECONDS}s`, target: rate });
  const stageStart = index * (RAMP_SECONDS + STAGE_SECONDS);
  const delayAbortEval = `${stageStart + ABORT_GRACE_SECONDS}s`;
  thresholds[`http_req_duration{stage:${index}}`] = [
    { threshold: `p(99)<${MAX_P99_MS}`, abortOnFail: true, delayAbortEval },
  ];
  thresholds[`http_req_failed{stage:${index}}`] = [
    { threshold: `rate<${MAX_ERROR_RATE}`, abortOnFail: true, delayAbortEval },
  ];
  // Declaring a threshold is what makes the per-stage request count appear in the summary.
  thresholds[`http_reqs{stage:${index}}`] = ["count>=0"];
});

export const options = {
  discardResponseBodies: true,
  scenarios: {
    ramp: {
      executor: "ramping-arrival-rate",
      startRate: RATE_START,
      timeUnit: "1s",
      preAllocatedVUs: Math.min(MAX_VUS, 100),
      maxVUs: MAX_VUS,
      stages,
    },
  },
  thresholds,
};

const targets = projects(KEYS);

export default function () {
  const target = targets[Math.floor(Math.random() * targets.length)];
  const batch = makeBatch(BATCH, { identifyRate: IDENTIFY_RATE });
  const stage = stageTag(exec.scenario.startTime, STAGE_SECONDS, RAMP_SECONDS);
  const rate = String(rates[Number(stage)] ?? "");
  const response = sendBatch(target, batch, { type: "ingest", stage, rate });
  recordIngest(response, batch);
  checkAccepted(response);
}
