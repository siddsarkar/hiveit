// Scenario 1: the per-key limiter. One write key at RATE requests/s for DURATION.
// The shipped limit is 3000 requests per 60 s window, so at 100 rps every window
// is 30 s of 202 followed by 30 s of 429. Proves the limiter, not capacity: run it
// against the stack WITHOUT the load overlay (or with HIVEIT_LOAD_RATE_LIMIT_MAX=3000).
import { check } from "k6";
import http from "k6/http";
import { makeBatch, number, projects, recordIngest, seconds, sendBatch } from "./lib.js";

const RATE = number("RATE", 100);
const DURATION = __ENV.DURATION || "2m";
const LIMIT = number("RATE_LIMIT_MAX", 3000);
const WINDOW_SECONDS = number("RATE_LIMIT_WINDOW_SECONDS", 60);

const totalRequests = RATE * seconds("DURATION", "2m");
const windows = Math.ceil(seconds("DURATION", "2m") / WINDOW_SECONDS);
const expected202 = Math.min(totalRequests, windows * LIMIT);
const expected429 = totalRequests - expected202;
// The window starts at the first request, so the split is exact up to arrival jitter.
const slack = Math.max(100, Math.round(totalRequests * 0.03));

export const options = {
  discardResponseBodies: true,
  scenarios: {
    one_key: {
      executor: "constant-arrival-rate",
      rate: RATE,
      timeUnit: "1s",
      duration: DURATION,
      preAllocatedVUs: 20,
      maxVUs: 200,
    },
  },
  thresholds: {
    ingest_202: [`count>=${expected202 - slack}`, `count<=${expected202 + slack}`],
    ingest_429: [`count>=${expected429 - slack}`, `count<=${expected429 + slack}`],
    ingest_503: ["count==0"],
    ingest_other: ["count==0"],
    checks: ["rate>0.999"],
    "http_req_duration{status:202}": ["p(99)<250"],
    "http_req_duration{status:429}": ["p(99)<100"],
  },
};

// 429 is the expected answer for half the run; only other statuses count as failed.
http.setResponseCallback(http.expectedStatuses(202, 429));

const target = projects(1)[0];

export default function () {
  const batch = makeBatch(1);
  const response = sendBatch(target, batch, { type: "ingest" });
  recordIngest(response, batch);
  check(response, {
    "202 or 429": (r) => r.status === 202 || r.status === 429,
    "429 carries retry-after within the window": (r) => {
      if (r.status !== 429) {
        return true;
      }
      const retryAfter = Number(r.headers["Retry-After"]);
      return retryAfter >= 1 && retryAfter <= WINDOW_SECONDS;
    },
  });
}
