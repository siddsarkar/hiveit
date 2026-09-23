// Scenario 5: the dashboard against a seeded project. VUS is a list of concurrency
// levels, each held for STAGE after a 10 s ramp; every VU runs the full query mix
// then thinks for THINK_MS. Seed the project first with scripts/load/seed-volume.mjs.
import { sleep } from "k6";
import exec from "k6/execution";
import { number, project, seconds, stageTag } from "./lib.js";
import { queryThresholds, runQueryMix } from "./queries.js";

const LEVELS = (__ENV.VUS || "5,10,20").split(",").map((value) => Number(value.trim()));
const STAGE_SECONDS = seconds("STAGE", "2m");
const RAMP_SECONDS = 10;
const THINK_MS = number("THINK_MS", 1000);
const PROJECT = number("PROJECT", 0);
const DAYS = number("DAYS", 30);
const MAX_P95_MS = number("MAX_P95_MS", 2000);

const stages = [];
for (const vus of LEVELS) {
  stages.push({ duration: `${RAMP_SECONDS}s`, target: vus });
  stages.push({ duration: `${STAGE_SECONDS}s`, target: vus });
}

export const options = {
  scenarios: {
    dashboards: {
      executor: "ramping-vus",
      startVUs: 0,
      stages,
      gracefulRampDown: "5s",
    },
  },
  thresholds: {
    checks: ["rate>0.99"],
    ...queryThresholds(
      MAX_P95_MS,
      LEVELS.map((_, index) => String(index)),
    ),
  },
};

const target = project(PROJECT);

export default function () {
  const stage = stageTag(exec.scenario.startTime, STAGE_SECONDS, RAMP_SECONDS);
  const vus = String(LEVELS[Number(stage)] ?? "");
  runQueryMix(target, { days: DAYS, extraTags: { stage, vus } });
  sleep(THINK_MS / 1000);
}
