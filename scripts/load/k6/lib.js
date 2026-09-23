// Shared pieces for the k6 scenarios. k6 runs these files in its own JavaScript
// runtime (Go + Sobek): no Node APIs, no npm packages, only k6 modules. Every
// scenario is driven by environment variables that scripts/load/run.mjs passes
// through; the defaults here are the ones the README describes.
import { check } from "k6";
import http from "k6/http";
import { Counter } from "k6/metrics";

export const BASE_URL = __ENV.BASE_URL || "http://host.docker.internal:3000";
export const RUN_ID = __ENV.RUN_ID || Date.now().toString(36);
/** Every ingest run writes one event name so verify.mjs can count exactly what it sent. */
export const EVENT_NAME = `load_${RUN_ID}`;
const SDK = { name: "hiveit-load", version: "0" };

// Keys arrive as KEYS_JSON (run.mjs) or a file (a local k6 binary). open() only works in
// the init context; every VU gets its own parsed copy.
const KEYS = __ENV.KEYS_JSON
  ? JSON.parse(__ENV.KEYS_JSON)
  : JSON.parse(open(__ENV.KEYS_FILE || "/load/out/keys.json"));

export const eventsAccepted = new Counter("events_accepted");
export const identifyAccepted = new Counter("identify_accepted");
export const ingest202 = new Counter("ingest_202");
export const ingest429 = new Counter("ingest_429");
export const ingest503 = new Counter("ingest_503");
export const ingestOther = new Counter("ingest_other");

/** A numeric option from the environment, or its default. */
export function number(name, fallback) {
  const raw = __ENV[name];
  if (raw === undefined || raw === "") {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    throw new Error(`${name} must be a number, got "${raw}"`);
  }
  return value;
}

/** A duration option ("90s", "5m", "1h") as seconds. */
export function seconds(name, fallback) {
  const raw = __ENV[name] || fallback;
  const match = /^(\d+(?:\.\d+)?)(ms|s|m|h)?$/.exec(raw);
  if (match === null) {
    throw new Error(`${name} must look like 90s, 5m or 1h, got "${raw}"`);
  }
  const unit = { ms: 0.001, s: 1, m: 60, h: 3600 }[match[2] || "s"];
  return Number(match[1]) * unit;
}

/** The first `count` projects from keys.json (each has its own write and read key). */
export function projects(count) {
  const all = KEYS.projects;
  if (count > all.length) {
    throw new Error(
      `asked for ${count} keys but keys.json holds ${all.length}; rerun setup.mjs --projects ${count}`,
    );
  }
  return all.slice(0, count);
}

export function project(index) {
  const found = KEYS.projects[index];
  if (found === undefined) {
    throw new Error(`keys.json has no project at index ${index}`);
  }
  return found;
}

function uuid() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

const PATHS = ["/", "/pricing", "/docs", "/blog/launch", "/features", "/checkout"];
const COUNTRIES = ["US", "GB", "DE", "IN", "BR", "CA", "FR", "AU"];
const DEVICES = ["desktop", "mobile", "tablet"];
const PLANS = ["starter", "pro", "team"];
const pick = (values) => values[Math.floor(Math.random() * values.length)];

/**
 * A batch shaped like real SDK traffic: ~150 bytes of properties per event, ids
 * drawn from a pool so persons repeat, and (optionally) a share of $identify
 * events that each merge a fresh anonymous id into a known user.
 */
export function makeBatch(size, { identifyRate = 0, userPool = 100000 } = {}) {
  const events = [];
  const timestamp = new Date().toISOString();
  let named = 0;
  let identify = 0;
  for (let index = 0; index < size; index += 1) {
    const user = Math.floor(Math.random() * userPool);
    if (identifyRate > 0 && Math.random() < identifyRate) {
      identify += 1;
      events.push({
        event_id: uuid(),
        event: "$identify",
        distinct_id: `user_${user}`,
        timestamp,
        properties: { $anon_distinct_id: `anon_${uuid()}`, $set: { plan: pick(PLANS) } },
      });
      continue;
    }
    named += 1;
    events.push({
      event_id: uuid(),
      event: EVENT_NAME,
      distinct_id: `user_${user}`,
      timestamp,
      properties: {
        run_id: RUN_ID,
        path: pick(PATHS),
        country: pick(COUNTRIES),
        device: pick(DEVICES),
        plan: pick(PLANS),
        seq: index,
      },
    });
  }
  return { events, named, identify };
}

/** POST /e for one project. Bodies are discarded by the scenarios; status and headers remain. */
export function sendBatch(target, batch, { timeout, ...tags } = {}) {
  const params = {
    headers: {
      authorization: `Bearer ${target.write_key}`,
      "content-type": "application/json",
    },
    tags,
  };
  if (timeout !== undefined) {
    params.timeout = timeout;
  }
  return http.post(`${BASE_URL}/e`, JSON.stringify({ events: batch.events, sdk: SDK }), params);
}

/** Counts what the server acknowledged. Only a 202 counts: that is the correctness contract. */
export function recordIngest(response, batch) {
  if (response.status === 202) {
    ingest202.add(1);
    eventsAccepted.add(batch.named);
    identifyAccepted.add(batch.identify);
  } else if (response.status === 429) {
    ingest429.add(1);
  } else if (response.status === 503) {
    ingest503.add(1);
  } else {
    ingestOther.add(1);
  }
  return response.status === 202;
}

export function checkAccepted(response) {
  return check(response, { "ingest accepted (202)": (r) => r.status === 202 });
}

/** A stage tag for the request so the summary shows per-stage latency and throughput. */
export function stageTag(startedAtMs, stageSeconds, rampSeconds) {
  const elapsed = (Date.now() - startedAtMs) / 1000;
  return String(Math.floor(elapsed / (stageSeconds + rampSeconds)));
}
