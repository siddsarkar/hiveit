#!/usr/bin/env node
// Bulk generator for scenario 5: fills one project with --events realistic events
// spread over the last --days days, through POST /e like any SDK would, so the
// stored data is exactly what production writes. Sessions are page views with a
// funnel (signup -> add_to_cart -> checkout -> purchase) and users repeat across
// days, so funnels and retention have something to say. A user's first signup also
// sends $identify, so persons exist and unique_users takes the person join.
//
//   node scripts/load/seed-volume.mjs [http://localhost:3000] [--events 10000000] [--project 0 | --spread]
//                                     [--days 30] [--batch 500] [--concurrency 8] [--users 200000]
//                                     [--identify-share 0.1] [--seed 7]
//
// Needs scripts/load/out/keys.json from setup.mjs. Writes into project --project (default 0)
// or round-robins over every project with --spread. Retries 429 and 503 like the SDKs do.
import { randomUUID } from "node:crypto";
import {
  fail,
  flagNumber,
  hostUrl,
  parseArgs,
  readKeys,
  request,
  sleep,
  waitForReady,
} from "./lib.mjs";

const { flags, positional } = parseArgs(process.argv.slice(2));
const baseUrl = hostUrl(positional);
const totalEvents = flagNumber(flags, "events", 10_000_000);
const days = flagNumber(flags, "days", 30);
const batchSize = Math.min(500, flagNumber(flags, "batch", 500));
const concurrency = flagNumber(flags, "concurrency", 8);
const userPool = flagNumber(flags, "users", 200_000);
const projectIndex = flagNumber(flags, "project", 0);
const spread = flags.has("spread");
// Identity commands serialise on a per-project lock in Postgres (roughly 80-100 per
// second per project on a laptop), so identifying every signup of a 10 M event seed
// takes longer than the events themselves. The share keeps persons real without
// making the seed identity-bound; 1 identifies every signup.
const identifyShare = flagNumber(flags, "identify-share", 0.1);

const keys = readKeys();
const targets = spread ? keys.projects : [keys.projects[projectIndex]];
if (targets[0] === undefined) {
  fail(`keys.json has no project at index ${projectIndex}`);
}
await waitForReady(baseUrl);

let seed = flagNumber(flags, "seed", 7) || 7;
function random() {
  seed = (seed * 48271) % 2147483647;
  return seed / 2147483647;
}
const pick = (values, weights) => {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let roll = random() * total;
  for (let index = 0; index < values.length; index += 1) {
    roll -= weights[index];
    if (roll <= 0) {
      return values[index];
    }
  }
  return values.at(-1);
};

const SOURCES = ["organic", "google_ads", "twitter", "producthunt", "newsletter", "referral"];
const SOURCE_WEIGHTS = [38, 22, 12, 8, 10, 10];
const COUNTRIES = ["US", "GB", "DE", "IN", "BR", "CA", "FR", "AU"];
const COUNTRY_WEIGHTS = [34, 12, 10, 14, 6, 8, 8, 8];
const DEVICES = ["desktop", "mobile", "tablet"];
const DEVICE_WEIGHTS = [58, 36, 6];
const BROWSERS = ["Chrome", "Safari", "Firefox", "Edge"];
const BROWSER_WEIGHTS = [62, 22, 9, 7];
const PLANS = ["starter", "pro", "team"];
const PLAN_WEIGHTS = [55, 35, 10];
const PLAN_PRICES = { starter: 12, pro: 29, team: 79 };
const PAGES = ["/", "/pricing", "/docs", "/blog/launch", "/features", "/changelog"];
const PAGE_WEIGHTS = [40, 18, 15, 10, 12, 5];

const DAY_MS = 86_400_000;
const now = Date.now();
const start = now - days * DAY_MS;
const signedUp = new Set();
let identified = 0;

/** Sessions cluster in working hours with a long evening tail; timestamps stay in the past. */
function sessionStart() {
  const day = Math.floor(random() * days);
  const hour = Math.min(23, Math.max(0, Math.round(13 + (random() + random() - 1) * 6)));
  const at = start + day * DAY_MS + hour * 3_600_000 + random() * 3_540_000;
  return Math.min(at, now - 60_000);
}

function* sessions() {
  for (;;) {
    const user = Math.floor(random() * userPool);
    const distinctId = `u_${user}`;
    const context = {
      source: pick(SOURCES, SOURCE_WEIGHTS),
      country: pick(COUNTRIES, COUNTRY_WEIGHTS),
      device: pick(DEVICES, DEVICE_WEIGHTS),
      browser: pick(BROWSERS, BROWSER_WEIGHTS),
    };
    let at = sessionStart();
    const events = [];
    const push = (event, properties) => {
      events.push({
        event_id: randomUUID(),
        event,
        distinct_id: distinctId,
        timestamp: new Date(at).toISOString(),
        properties,
      });
    };
    const views = 1 + Math.floor(random() * 4);
    for (let index = 0; index < views; index += 1) {
      push("page_view", { ...context, path: index === 0 ? "/" : pick(PAGES, PAGE_WEIGHTS) });
      at += (15 + random() * 90) * 1000;
    }
    if (!signedUp.has(user) && random() < 0.12) {
      signedUp.add(user);
      const plan = pick(PLANS, PLAN_WEIGHTS);
      push("signup", { ...context, plan });
      if (random() < identifyShare) {
        identified += 1;
        push("$identify", {
          $anon_distinct_id: `anon_${user}`,
          $set: { plan, country: context.country },
        });
      }
      at += 5000;
    }
    if (random() < 0.25) {
      const plan = pick(PLANS, PLAN_WEIGHTS);
      push("add_to_cart", { ...context, plan });
      at += (10 + random() * 60) * 1000;
      if (random() < 0.6) {
        push("checkout", { ...context, plan });
        at += (20 + random() * 120) * 1000;
        if (random() < 0.7) {
          push("purchase", { ...context, plan, amount: PLAN_PRICES[plan] });
        }
      }
    }
    yield events;
  }
}

function* batches() {
  let pending = [];
  let produced = 0;
  for (const session of sessions()) {
    for (const event of session) {
      if (produced >= totalEvents) {
        break;
      }
      pending.push(event);
      produced += 1;
      if (pending.length === batchSize) {
        yield pending;
        pending = [];
      }
    }
    if (produced >= totalEvents) {
      break;
    }
  }
  if (pending.length > 0) {
    yield pending;
  }
}

let accepted = 0;
let requests = 0;
let retries = 0;
let nextTarget = 0;
const startedAt = Date.now();
const source = batches();

async function send(batch) {
  const target = targets[nextTarget % targets.length];
  nextTarget += 1;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    let response;
    try {
      response = await request(baseUrl, "/e", {
        method: "POST",
        token: target.write_key,
        body: { events: batch, sdk: { name: "hiveit-load-seed", version: "0" } },
        timeoutMs: 30_000,
      });
    } catch (error) {
      retries += 1;
      if (attempt === 59) {
        throw error;
      }
      await sleep(1000);
      continue;
    }
    requests += 1;
    if (response.status === 202) {
      accepted += response.body.accepted;
      return;
    }
    if (response.status === 429 || response.status === 503) {
      retries += 1;
      const retryAfter = Number(response.headers.get("retry-after"));
      await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1000);
      continue;
    }
    fail(`POST /e returned ${response.status}: ${JSON.stringify(response.body)}`);
  }
  fail("a batch was rejected 60 times in a row; the service is not keeping up");
}

async function worker() {
  for (;;) {
    const next = source.next();
    if (next.done) {
      return;
    }
    await send(next.value);
  }
}

const progress = setInterval(() => {
  const elapsed = (Date.now() - startedAt) / 1000;
  const rate = Math.round(accepted / Math.max(elapsed, 1));
  const eta = rate > 0 ? Math.round((totalEvents - accepted) / rate) : 0;
  console.log(
    `seed: ${accepted.toLocaleString()} / ${totalEvents.toLocaleString()} events, ${rate.toLocaleString()}/s, ${retries} retries, ~${eta}s left`,
  );
}, 5000);

console.log(
  `seed: ${totalEvents.toLocaleString()} events over ${days} days into ${targets.length} project(s) at ${baseUrl}, ${concurrency} workers, batches of ${batchSize}`,
);
await Promise.all(Array.from({ length: concurrency }, () => worker()));
clearInterval(progress);
const seconds = (Date.now() - startedAt) / 1000;
const perSecond = Math.round(accepted / seconds).toLocaleString();
console.log(
  `seed: done, ${accepted.toLocaleString()} events accepted in ${requests} requests over ${seconds.toFixed(0)}s (${perSecond} events/s, ${retries} retries)`,
);
console.log(
  `seed: ${signedUp.size.toLocaleString()} users signed up, ${identified.toLocaleString()} of them identified; event names: page_view, signup, add_to_cart, checkout, purchase, $identify`,
);
