#!/usr/bin/env node
// Runs one load scenario end to end: starts the metrics poller, runs the k6 script
// in the official Docker image, (for backpressure) pauses and resumes ClickHouse,
// writes a summary next to k6's own export, and hands the summary to verify.mjs.
//
//   node scripts/load/run.mjs <scenario> [KEY=VALUE ...] [http://localhost:3000]
//        [--no-verify] [--no-poll] [--interval 10] [--image grafana/k6:latest]
//        [--pause-at 60] [--resume-at 150] [--service clickhouse]
//
// Scenarios: rate-limit, ingest-ramp, identity-ramp, soak, query, mixed, backpressure.
// KEY=VALUE pairs are passed to the k6 script as environment (RATE=500, DURATION=10m ...);
// each script's header lists its knobs. Set HIVEIT_LOAD_K6_BIN to a local k6 binary to skip Docker.
// Output lands in scripts/load/out/<scenario>-<run>.{k6.log,k6-summary.json,summary.json,metrics.csv}.
import { execFile, spawn } from "node:child_process";
import { createWriteStream, existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import {
  containerUrl,
  ensureOutDir,
  fail,
  flagNumber,
  hostUrl,
  LOAD_DIR,
  OUT_DIR,
  parseArgs,
  REPO_DIR,
  readKeys,
  runStamp,
  waitForReady,
} from "./lib.mjs";

const SCENARIOS = {
  "rate-limit": {
    script: "rate-limit.js",
    verify: true,
    batch: 1,
    note: "needs the shipped limit: plain stack, or the overlay with HIVEIT_LOAD_RATE_LIMIT_MAX=3000",
  },
  "ingest-ramp": { script: "ingest-ramp.js", verify: true },
  "identity-ramp": { script: "ingest-ramp.js", verify: true, env: { IDENTIFY_RATE: "0.05" } },
  soak: { script: "soak.js", verify: true },
  query: { script: "query.js", verify: false, note: "seed the project first (seed-volume.mjs)" },
  mixed: { script: "mixed.js", verify: true },
  backpressure: {
    script: "backpressure.js",
    verify: true,
    pause: { at: 60, resume: 150, service: "clickhouse" },
  },
};

const run = promisify(execFile);
const docker = process.platform === "win32" ? "docker.exe" : "docker";
const { flags, positional, env } = parseArgs(process.argv.slice(2));
const name = positional.find((arg) => !arg.startsWith("http"));
const scenario = name === undefined ? undefined : SCENARIOS[name];
if (scenario === undefined) {
  fail(`usage: run.mjs <${Object.keys(SCENARIOS).join("|")}> [KEY=VALUE ...] [--no-verify]`);
}

const baseUrl = hostUrl(positional);
const keys = readKeys();
await waitForReady(baseUrl);
ensureOutDir();

const runId = runStamp();
const stem = path.join(OUT_DIR, `${name}-${runId}`);
const files = {
  log: `${stem}.k6.log`,
  export: `${stem}.k6-summary.json`,
  summary: `${stem}.summary.json`,
  metrics: `${stem}.metrics.csv`,
  env: `${stem}.env`,
};
const localK6 = process.env.HIVEIT_LOAD_K6_BIN;
const k6Env = {
  BASE_URL: localK6 ? baseUrl : containerUrl(baseUrl),
  KEYS_FILE: localK6 ? path.join(OUT_DIR, "keys.json") : "/load/out/keys.json",
  RUN_ID: runId,
  ...(scenario.env ?? {}),
  ...Object.fromEntries(
    env.map((pair) => {
      const separator = pair.indexOf("=");
      return [pair.slice(0, separator), pair.slice(separator + 1)];
    }),
  ),
};
const pause =
  scenario.pause === undefined
    ? null
    : {
        at: flagNumber(flags, "pause-at", scenario.pause.at),
        resume: flagNumber(flags, "resume-at", scenario.pause.resume),
        service:
          typeof flags.get("service") === "string" ? flags.get("service") : scenario.pause.service,
      };

console.log(`load: scenario ${name} (${scenario.script}), run ${runId}, api ${baseUrl}`);
if (scenario.note) {
  console.log(`load: note: ${scenario.note}`);
}
console.log(`load: k6 env ${JSON.stringify(k6Env)}`);
if (pause !== null) {
  console.log(`load: will pause ${pause.service} at +${pause.at}s and resume at +${pause.resume}s`);
}

// --- the metrics poller ------------------------------------------------------------
let poller = null;
if (!flags.has("no-poll")) {
  const interval = String(flagNumber(flags, "interval", 10));
  poller = spawn(
    process.execPath,
    [
      path.join(LOAD_DIR, "metrics-poll.mjs"),
      "--out",
      files.metrics,
      "--url",
      baseUrl,
      "--interval",
      interval,
    ],
    { stdio: ["pipe", "inherit", "inherit"] },
  );
}

function heartbeat() {
  if (!existsSync(files.metrics)) {
    return;
  }
  const lines = readFileSync(files.metrics, "utf8").trim().split("\n");
  if (lines.length < 3) {
    return;
  }
  const header = lines[0].split(",");
  const last = lines[lines.length - 1].split(",");
  const get = (column) => last[header.indexOf(column)] ?? "";
  const cpu = [get("api_cpu_pct"), get("api_cpu_pct") === "" ? "" : "%"].join("");
  console.log(
    `load: +${get("elapsed_s")}s ingest ${get("ingest_rps")} rps avg ${get("ingest_avg_ms")} ms p99<=${get("ingest_p99_bucket_ms")} ms` +
      ` | 429 ${get("ingest_429_per_s")}/s 503 ${get("ingest_503_per_s")}/s | queries ${get("query_rps")} rps avg ${get("query_avg_ms")} ms` +
      ` | buffer ${get("buffer_events")} dropped ${get("dropped_total")} | api cpu ${cpu} rss ${get("rss_mb")} MB`,
  );
}

// --- k6 ----------------------------------------------------------------------------
// The scripts are baked into a throwaway image and the keys travel in an env file,
// so nothing is bind-mounted: Docker Desktop's file sharing and rootless daemons
// stay out of the picture, and the same command works in CI.
const containerName = `hiveit-load-${runId}`;
const k6Flags = ["--summary-mode=full", "--summary-trend-stats=avg,med,p(90),p(95),p(99),max"];
const containerExport = "/tmp/k6-summary.json";
let command;
let args;
if (localK6) {
  command = localK6;
  args = [
    "run",
    ...k6Flags,
    `--summary-export=${files.export}`,
    path.join(LOAD_DIR, "k6", scenario.script),
  ];
} else {
  const base = typeof flags.get("image") === "string" ? flags.get("image") : "grafana/k6:latest";
  const image = "hiveit-load-k6:local";
  if (!flags.has("no-build")) {
    console.log(`load: building ${image} from ${base}`);
    await run(
      docker,
      [
        "build",
        "--quiet",
        "--build-arg",
        `K6_IMAGE=${base}`,
        "-t",
        image,
        path.join(LOAD_DIR, "k6"),
      ],
      { cwd: REPO_DIR },
    ).catch((error) => fail(`docker build failed: ${error.stderr || error.message}`));
  }
  const envLines = [
    "K6_NO_USAGE_REPORT=true",
    ...Object.entries(k6Env).map(([key, value]) => `${key}=${value}`),
    `KEYS_JSON=${JSON.stringify(keys)}`,
  ];
  writeFileSync(files.env, `${envLines.join("\n")}\n`, { mode: 0o600 });
  args = [
    "run",
    "--name",
    containerName,
    "--add-host",
    "host.docker.internal:host-gateway",
    "--env-file",
    files.env,
    image,
    "run",
    ...k6Flags,
    `--summary-export=${containerExport}`,
    `/load/k6/${scenario.script}`,
  ];
  command = docker;
}

const startedAt = new Date();
const logStream = createWriteStream(files.log);
const k6 = spawn(command, args, {
  cwd: REPO_DIR,
  env: localK6 ? { ...process.env, ...k6Env } : process.env,
  stdio: ["ignore", "pipe", "pipe"],
});
for (const stream of [k6.stdout, k6.stderr]) {
  stream.on("data", (chunk) => {
    process.stdout.write(chunk);
    logStream.write(chunk);
  });
}

const compose = (...composeArgs) => run(docker, ["compose", ...composeArgs], { cwd: REPO_DIR });
const timers = [];
let paused = false;
if (pause !== null) {
  timers.push(
    setTimeout(async () => {
      console.log(`load: +${pause.at}s pausing ${pause.service}`);
      try {
        await compose("pause", pause.service);
        paused = true;
      } catch (error) {
        console.error(`load: pause failed: ${error instanceof Error ? error.message : error}`);
      }
    }, pause.at * 1000),
  );
  timers.push(
    setTimeout(async () => {
      console.log(`load: +${pause.resume}s resuming ${pause.service}`);
      try {
        await compose("unpause", pause.service);
        paused = false;
      } catch (error) {
        console.error(`load: unpause failed: ${error instanceof Error ? error.message : error}`);
      }
    }, pause.resume * 1000),
  );
}
const heartbeatTimer = setInterval(heartbeat, 30_000);

let interrupts = 0;
process.on("SIGINT", () => {
  interrupts += 1;
  if (localK6) {
    k6.kill("SIGINT");
    return;
  }
  const signal =
    interrupts === 1 ? ["kill", "--signal", "INT", containerName] : ["rm", "-f", containerName];
  console.log(
    `\nload: ${interrupts === 1 ? "asking k6 to stop (summary follows)" : "removing the k6 container"}`,
  );
  run(docker, signal).catch(() => {});
});

const exitCode = await new Promise((resolve) => {
  k6.on("error", (error) => {
    console.error(`load: could not start ${command}: ${error.message}`);
    resolve(1);
  });
  k6.on("close", (code) => resolve(code ?? 1));
});
const endedAt = new Date();
clearInterval(heartbeatTimer);
for (const timer of timers) {
  clearTimeout(timer);
}
if (!localK6) {
  await run(docker, ["cp", `${containerName}:${containerExport}`, files.export]).catch(() => {});
  await run(docker, ["rm", "-f", containerName]).catch(() => {});
  if (existsSync(files.env)) {
    unlinkSync(files.env);
  }
}
if (paused) {
  console.log(`load: run ended while ${pause.service} was paused; resuming it`);
  await compose("unpause", pause.service).catch(() => {});
}
await new Promise((resolve) => logStream.end(resolve));
if (poller !== null) {
  poller.stdin.end();
  await new Promise((resolve) => {
    const force = setTimeout(() => {
      poller.kill();
      resolve();
    }, 15_000);
    poller.on("close", () => {
      clearTimeout(force);
      resolve();
    });
  });
}

// --- the summary -------------------------------------------------------------------
/** k6's export shapes differ between the legacy and the new machine-readable summary. */
function findMetric(node, metric, depth = 0) {
  if (node === null || typeof node !== "object" || depth > 6) {
    return undefined;
  }
  if (node.metrics && typeof node.metrics === "object" && node.metrics[metric]) {
    return node.metrics[metric];
  }
  for (const value of Object.values(node)) {
    const found = findMetric(value, metric, depth + 1);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}
const counter = (exported, metric) => {
  const found = findMetric(exported, metric);
  if (found === undefined) {
    return 0;
  }
  return Number(found.values?.count ?? found.count ?? 0);
};

let exported = null;
if (existsSync(files.export)) {
  exported = JSON.parse(readFileSync(files.export, "utf8"));
} else {
  console.error(`load: k6 wrote no summary export (${files.export}); accepted counts are unknown`);
}
// A threshold abort cuts iterations off mid-request: the server may have accepted a
// batch whose 202 never reached k6. verify.mjs allows that many events of over-count.
const progressLines = readFileSync(files.log, "utf8").matchAll(
  /\d+ complete and (\d+) interrupted/g,
);
const interrupted = Number([...progressLines].at(-1)?.[1] ?? 0);
const summary = {
  run_id: runId,
  scenario: name,
  script: scenario.script,
  event_name: `load_${runId}`,
  base_url: baseUrl,
  k6_base_url: k6Env.BASE_URL,
  started_at: startedAt.toISOString(),
  ended_at: endedAt.toISOString(),
  duration_s: Math.round((endedAt - startedAt) / 1000),
  k6_exit_code: exitCode,
  thresholds_failed: exitCode === 99,
  interrupted_iterations: interrupted,
  batch_size: Number(k6Env.BATCH ?? scenario.batch ?? 50),
  env: k6Env,
  pause,
  projects: keys.projects.map(({ index, id, name: projectName }) => ({
    index,
    id,
    name: projectName,
  })),
  accepted:
    exported === null
      ? null
      : {
          named: counter(exported, "events_accepted"),
          identify: counter(exported, "identify_accepted"),
        },
  responses:
    exported === null
      ? null
      : {
          202: counter(exported, "ingest_202"),
          429: counter(exported, "ingest_429"),
          503: counter(exported, "ingest_503"),
          other: counter(exported, "ingest_other"),
          retries: counter(exported, "ingest_retries"),
          dropped_iterations: counter(exported, "dropped_iterations"),
        },
  files,
};
writeFileSync(files.summary, `${JSON.stringify(summary, null, 2)}\n`);

console.log(
  `load: k6 exited ${exitCode}${exitCode === 99 ? " (a threshold failed; for a ramp that is the breaking point)" : ""} after ${summary.duration_s}s`,
);
if (summary.accepted !== null) {
  console.log(
    `load: accepted ${summary.accepted.named.toLocaleString("en-US")} named events and ${summary.accepted.identify.toLocaleString("en-US")} $identify; responses ${JSON.stringify(summary.responses)}`,
  );
}
console.log(
  `load: summary ${files.summary}\nload: metrics ${files.metrics}\nload: k6 log ${files.log}`,
);

// --- verify ------------------------------------------------------------------------
let verifyCode = 0;
if (scenario.verify && !flags.has("no-verify") && summary.accepted !== null) {
  verifyCode = await new Promise((resolve) => {
    const verify = spawn(process.execPath, [path.join(LOAD_DIR, "verify.mjs"), files.summary], {
      stdio: "inherit",
    });
    verify.on("close", (code) => resolve(code ?? 1));
  });
}
process.exit(verifyCode !== 0 ? 2 : exitCode);
