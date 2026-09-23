// Shared pieces for the Node scripts in scripts/load (not for the k6 files in k6/).
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const LOAD_DIR = path.dirname(fileURLToPath(import.meta.url));
export const REPO_DIR = path.resolve(LOAD_DIR, "..", "..");
export const OUT_DIR = path.join(LOAD_DIR, "out");
export const KEYS_FILE = path.join(OUT_DIR, "keys.json");

export function fail(message) {
  console.error(`load: ${message}`);
  process.exit(1);
}

export function ensureOutDir() {
  mkdirSync(OUT_DIR, { recursive: true });
}

/**
 * `--name value` and `--flag` pairs plus bare positionals. `KEY=VALUE` tokens are
 * returned separately so run.mjs can forward them to k6 untouched.
 */
export function parseArgs(argv) {
  const flags = new Map();
  const positional = [];
  const env = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg.startsWith("--")) {
      const name = arg.slice(2);
      const next = argv[index + 1];
      if (next === undefined || next.startsWith("--") || /^[A-Z][A-Z0-9_]*=/.test(next)) {
        flags.set(name, true);
      } else {
        flags.set(name, next);
        index += 1;
      }
    } else if (/^[A-Z][A-Z0-9_]*=/.test(arg)) {
      env.push(arg);
    } else {
      positional.push(arg);
    }
  }
  return { flags, positional, env };
}

export function flagNumber(flags, name, fallback) {
  const raw = flags.get(name);
  if (raw === undefined || raw === true) {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    fail(`--${name} must be a number, got "${raw}"`);
  }
  return value;
}

/** Fills process.env from the repo's .env for anything not already set. Values are never printed. */
export function loadDotEnv() {
  const file = path.join(REPO_DIR, ".env");
  if (!existsSync(file)) {
    return;
  }
  for (const rawLine of readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) {
      continue;
    }
    const separator = line.indexOf("=");
    if (separator === -1) {
      continue;
    }
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    const quoted =
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"));
    if (quoted) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

export function adminToken() {
  loadDotEnv();
  const token = process.env.HIVEIT_ADMIN_TOKEN;
  if (!token) {
    fail("HIVEIT_ADMIN_TOKEN is not set (export it or put it in .env)");
  }
  return token;
}

/** The API as seen from this machine: a positional URL, HIVEIT_URL, or localhost:3000. */
export function hostUrl(positional = []) {
  return (
    positional.find((arg) => arg.startsWith("http")) ??
    process.env.HIVEIT_URL ??
    "http://localhost:3000"
  );
}

/** The same API as seen from inside the k6 container. */
export function containerUrl(url) {
  if (process.env.HIVEIT_LOAD_K6_URL) {
    return process.env.HIVEIT_LOAD_K6_URL;
  }
  return url.replace(/\/\/(localhost|127\.0\.0\.1)(?=[:/]|$)/, "//host.docker.internal");
}

export async function request(baseUrl, route, { method = "GET", token, body, timeoutMs } = {}) {
  const headers = { accept: "application/json" };
  if (token) {
    headers.authorization = `Bearer ${token}`;
  }
  if (body !== undefined) {
    headers["content-type"] = "application/json";
  }
  const response = await fetch(new URL(route, baseUrl), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: timeoutMs === undefined ? undefined : AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  let parsed = null;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }
  return { status: response.status, body: parsed, headers: response.headers };
}

export async function waitForReady(baseUrl, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  let last = "no attempts";
  while (Date.now() < deadline) {
    try {
      const response = await request(baseUrl, "/ready", { timeoutMs: 5000 });
      if (response.status === 200) {
        return;
      }
      last = `status ${response.status}`;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    await sleep(1000);
  }
  fail(`${baseUrl}/ready did not answer 200 within ${timeoutMs / 1000}s (${last})`);
}

export function readKeys() {
  if (!existsSync(KEYS_FILE)) {
    fail(`${KEYS_FILE} not found: run "node scripts/load/setup.mjs" first`);
  }
  const keys = JSON.parse(readFileSync(KEYS_FILE, "utf8"));
  if (!Array.isArray(keys.projects) || keys.projects.length === 0) {
    fail(`${KEYS_FILE} holds no projects: rerun setup.mjs --fresh`);
  }
  return keys;
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 20260918t143205: sortable, filesystem-safe, and short enough for an event name. */
export function runStamp(date = new Date()) {
  return date.toISOString().replace(/[-:]/g, "").replace("T", "t").slice(0, 15);
}

/** Prometheus text format -> Map(name -> [{ labels, value }]). Enough for what /metrics exposes. */
export function parsePrometheus(text) {
  const samples = new Map();
  for (const line of text.split("\n")) {
    if (line === "" || line.startsWith("#")) {
      continue;
    }
    const match = /^([A-Za-z_:][A-Za-z0-9_:]*)(\{[^}]*\})?\s+(\S+)/.exec(line);
    if (match === null) {
      continue;
    }
    const labels = {};
    if (match[2]) {
      const pairs = match[2].slice(1, -1).matchAll(/([A-Za-z_][A-Za-z0-9_]*)="((?:[^"\\]|\\.)*)"/g);
      for (const pair of pairs) {
        labels[pair[1]] = pair[2].replace(/\\"/g, '"').replace(/\\\\/g, "\\");
      }
    }
    const value = match[3] === "+Inf" ? Number.POSITIVE_INFINITY : Number(match[3]);
    if (!samples.has(match[1])) {
      samples.set(match[1], []);
    }
    samples.get(match[1]).push({ labels, value });
  }
  return samples;
}

/** Sum of a metric over samples whose labels include `where`. */
export function metricSum(samples, name, where = {}) {
  const rows = samples.get(name);
  if (rows === undefined) {
    return null;
  }
  let total = 0;
  let matched = false;
  for (const row of rows) {
    if (Object.entries(where).every(([key, value]) => row.labels[key] === value)) {
      total += row.value;
      matched = true;
    }
  }
  return matched ? total : null;
}

export async function fetchMetrics(baseUrl) {
  const response = await fetch(new URL("/metrics", baseUrl), { signal: AbortSignal.timeout(5000) });
  if (!response.ok) {
    throw new Error(`/metrics answered ${response.status}`);
  }
  return parsePrometheus(await response.text());
}

export const INGEST_METRICS = {
  received: "hiveit_ingest_events_received_total",
  flushed: "hiveit_ingest_events_flushed_total",
  flushFailures: "hiveit_ingest_flush_failures_total",
  dropped: "hiveit_ingest_events_dropped_total",
  buffer: "hiveit_ingest_buffer_events",
};
