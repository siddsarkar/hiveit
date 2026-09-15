#!/usr/bin/env node
// Seeds a running hiveit instance with a realistic month of product analytics:
//   HIVEIT_ADMIN_TOKEN=... node scripts/seed-demo.mjs [http://localhost:3000] [--name "Acme Store"] [--days 30] [--reports-only]
// Creates the project if it does not exist (otherwise issues it a fresh write key)
// and ingests a deterministic stream of events: landing, browsing, signup, trial,
// checkout, purchase, invites, upgrades and churn-shaped return visits, with
// $identify events so persons are real, plus a set of saved reports. Safe to
// re-run: every run adds a new month (and another set of reports), so run it
// once per project.

import { randomUUID } from "node:crypto";

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const index = args.indexOf(name);
  return index === -1 ? fallback : args[index + 1];
};
const baseUrl =
  args.find((arg) => arg.startsWith("http")) ?? process.env.HIVEIT_URL ?? "http://localhost:3000";
const projectName = flag("--name", "Acme Store");
const days = Number(flag("--days", "30"));
const reportsOnly = args.includes("--reports-only");
const adminToken = process.env.HIVEIT_ADMIN_TOKEN;
if (!adminToken) {
  console.error("HIVEIT_ADMIN_TOKEN is not set");
  process.exit(1);
}

async function request(path, { method = "GET", token, body } = {}) {
  const headers = { accept: "application/json" };
  if (token) {
    headers.authorization = `Bearer ${token}`;
  }
  if (body !== undefined) {
    headers["content-type"] = "application/json";
  }
  const response = await fetch(new URL(path, baseUrl), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text.length > 0 ? JSON.parse(text) : null };
}

// Deterministic pseudo-randomness, so two runs shape the same story.
let seed = 20240917;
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
const chance = (probability) => random() < probability;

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
const FEATURES = ["dashboard", "funnels", "retention", "explorer", "reports", "api"];
const FEATURE_WEIGHTS = [30, 18, 14, 20, 10, 8];

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

/** Traffic has a weekly rhythm, grows over the month, and spikes on a "launch" day. */
function dailyVisitors(dayIndex, totalDays) {
  const weekday = new Date(Date.now() - (totalDays - 1 - dayIndex) * DAY_MS).getUTCDay();
  const weekend = weekday === 0 || weekday === 6 ? 0.55 : 1;
  const growth = 1 + (dayIndex / totalDays) * 0.9;
  const launch = dayIndex === Math.floor(totalDays * 0.6) ? 2.6 : 1;
  return Math.round(70 * weekend * growth * launch * (0.85 + random() * 0.3));
}

const events = [];
const persons = new Map();
const now = Date.now();
const start = now - (days - 1) * DAY_MS;
let nextAnon = 1;
let nextUser = 1;

function push(event, distinctId, at, properties = {}) {
  events.push({
    event_id: randomUUID(),
    event,
    distinct_id: distinctId,
    timestamp: new Date(at).toISOString(),
    properties,
  });
}

function newVisitor(day) {
  const anonymousId = `anon_${String(nextAnon++).padStart(5, "0")}`;
  const context = {
    source: pick(SOURCES, SOURCE_WEIGHTS),
    country: pick(COUNTRIES, COUNTRY_WEIGHTS),
    device: pick(DEVICES, DEVICE_WEIGHTS),
    browser: pick(BROWSERS, BROWSER_WEIGHTS),
  };
  const person = { anonymousId, userId: null, plan: null, context, firstDay: day, lastSeen: 0 };
  persons.set(anonymousId, person);
  return person;
}

/** A visit: a few page views, then the funnel with realistic drop-off at each step. */
function visit(person, day, dayStart) {
  const id = person.userId ?? person.anonymousId;
  const context = person.context;
  // Sessions cluster in working hours, with a long tail into the evening.
  const hour = Math.min(23, Math.max(0, Math.round(13 + (random() + random() - 1) * 6)));
  let at = dayStart + hour * 60 * MINUTE_MS + random() * 55 * MINUTE_MS;
  person.lastSeen = day;

  push("session_start", id, at, context);
  const views = 1 + Math.floor(random() * 4);
  for (let index = 0; index < views; index += 1) {
    at += (20 + random() * 90) * 1000;
    push("page_view", id, at, { ...context, path: index === 0 ? "/" : pick(PAGES, PAGE_WEIGHTS) });
  }

  if (person.userId === null) {
    if (!chance(0.32)) {
      return;
    }
    at += (30 + random() * 120) * 1000;
    push("signup_started", id, at, context);
    if (!chance(0.62)) {
      return;
    }
    at += (40 + random() * 200) * 1000;
    const userId = `user_${String(nextUser++).padStart(5, "0")}`;
    person.userId = userId;
    person.plan = "trial";
    persons.set(userId, person);
    push("$identify", userId, at, {
      $anon_distinct_id: person.anonymousId,
      $set: { country: context.country, source: context.source, plan: "trial" },
    });
    push("signup", userId, at + 500, { ...context, plan: "trial" });
    at += (60 + random() * 600) * 1000;
    push("feature_used", userId, at, { ...context, feature: "dashboard" });
    return;
  }

  // A returning, signed-up user.
  const userId = person.userId;
  const uses = 1 + Math.floor(random() * 3);
  for (let index = 0; index < uses; index += 1) {
    at += (30 + random() * 400) * 1000;
    push("feature_used", userId, at, { ...context, feature: pick(FEATURES, FEATURE_WEIGHTS) });
  }
  if (chance(0.12)) {
    at += 30_000;
    push("invite_sent", userId, at, { ...context, seats: 1 + Math.floor(random() * 3) });
  }
  if (person.plan === "trial" && chance(0.18)) {
    at += (30 + random() * 300) * 1000;
    push("checkout_started", userId, at, context);
    if (chance(0.7)) {
      const plan = pick(PLANS, PLAN_WEIGHTS);
      at += (60 + random() * 240) * 1000;
      person.plan = plan;
      push("purchase", userId, at, {
        ...context,
        plan,
        amount: PLAN_PRICES[plan],
        currency: "USD",
        billing: chance(0.3) ? "annual" : "monthly",
      });
    }
  } else if (
    person.plan !== null &&
    person.plan !== "trial" &&
    person.plan !== "team" &&
    chance(0.02)
  ) {
    at += 60_000;
    const plan = person.plan === "starter" ? "pro" : "team";
    push("plan_upgraded", userId, at, { ...context, from: person.plan, to: plan });
    person.plan = plan;
  }
}

/** How likely a known visitor is to come back on a given day: decays, then settles for paying users. */
function returnProbability(person, day) {
  const age = day - person.firstDay;
  const base = person.userId === null ? 0.08 : person.plan === "trial" ? 0.35 : 0.55;
  return base * (age <= 1 ? 1 : age <= 7 ? 0.7 : age <= 14 ? 0.5 : 0.4);
}

const visitors = [];
for (let day = 0; day < days; day += 1) {
  const dayStart = start + day * DAY_MS;
  for (const person of visitors) {
    if (chance(returnProbability(person, day))) {
      visit(person, day, dayStart);
    }
  }
  const fresh = dailyVisitors(day, days);
  for (let index = 0; index < fresh; index += 1) {
    const person = newVisitor(day);
    visitors.push(person);
    visit(person, day, dayStart);
  }
}
events.sort((a, b) => (a.timestamp < b.timestamp ? -1 : 1));
// Nothing in the future: the last day is only as old as "now".
const batch = events.filter((event) => Date.parse(event.timestamp) <= now);

console.log(`seed: waiting for ${baseUrl}/ready`);
const deadline = Date.now() + 60_000;
while ((await request("/ready")).status !== 200) {
  if (Date.now() > deadline) {
    console.error("seed: the API never became ready");
    process.exit(1);
  }
  await new Promise((resolve) => setTimeout(resolve, 1000));
}

const listed = await request("/api/v1/admin/projects", { token: adminToken });
let project = listed.body?.projects?.find((candidate) => candidate.name === projectName);
let writeKey;
if (project === undefined) {
  const created = await request("/api/v1/admin/projects", {
    method: "POST",
    token: adminToken,
    body: { name: projectName },
  });
  if (created.status !== 201) {
    console.error(
      `seed: create project returned ${created.status}: ${JSON.stringify(created.body)}`,
    );
    process.exit(1);
  }
  project = created.body.project;
  writeKey = created.body.api_keys.find((key) => key.kind === "write").secret;
  console.log(`seed: created project "${projectName}" (${project.id})`);
} else {
  const issued = await request(`/api/v1/admin/projects/${project.id}/keys`, {
    method: "POST",
    token: adminToken,
    body: { kind: "write", name: `seed ${new Date().toISOString().slice(0, 10)}` },
  });
  if (issued.status !== 201) {
    console.error(`seed: issue key returned ${issued.status}: ${JSON.stringify(issued.body)}`);
    process.exit(1);
  }
  writeKey = issued.body.secret;
  console.log(`seed: reusing project "${projectName}" (${project.id}) with a fresh write key`);
}

const CHUNK = 400;
let accepted = 0;
for (let index = 0; index < (reportsOnly ? 0 : batch.length); index += CHUNK) {
  const response = await request("/e", {
    method: "POST",
    token: writeKey,
    body: { events: batch.slice(index, index + CHUNK), sdk: { name: "seed-demo", version: "1" } },
  });
  if (response.status !== 202) {
    console.error(`seed: ingest returned ${response.status}: ${JSON.stringify(response.body)}`);
    process.exit(1);
  }
  accepted += response.body.accepted;
}

const people = new Set(batch.map((event) => event.distinct_id)).size;
const signups = batch.filter((event) => event.event === "signup").length;
const purchases = batch.filter((event) => event.event === "purchase").length;
if (reportsOnly) {
  console.log("seed: --reports-only, no events ingested");
} else {
  console.log(
    `seed: ${accepted} events over ${days} days, ${people} distinct ids, ${signups} signups, ${purchases} purchases`,
  );
}
// Saved reports: the questions a team running this product would actually keep.
const rangeDays = (n) => ({
  from: new Date(now - n * DAY_MS).toISOString(),
  to: new Date(now).toISOString(),
});
const REPORTS = [
  {
    kind: "insights",
    name: "Signups by source",
    spec: {
      events: [{ name: "signup" }],
      date_range: rangeDays(30),
      interval: "day",
      measure: "total",
      breakdown: { property: "source", limit: 8 },
      filters: [],
    },
  },
  {
    kind: "insights",
    name: "Weekly active users",
    spec: {
      events: [{ name: "feature_used" }],
      date_range: rangeDays(90),
      interval: "week",
      measure: "unique_users",
      filters: [],
    },
  },
  {
    kind: "insights",
    name: "Pricing page traffic",
    spec: {
      events: [{ name: "page_view" }],
      date_range: rangeDays(30),
      interval: "day",
      measure: "total",
      filters: [{ property: "path", operator: "eq", value: "/pricing" }],
    },
  },
  {
    kind: "insights",
    name: "Mobile vs desktop signups",
    spec: {
      events: [{ name: "signup" }],
      date_range: rangeDays(30),
      interval: "day",
      measure: "total",
      breakdown: { property: "device", limit: 3 },
      filters: [],
    },
  },
  {
    kind: "insights",
    name: "Revenue events by plan",
    spec: {
      events: [{ name: "purchase" }],
      date_range: rangeDays(30),
      interval: "week",
      measure: "total",
      breakdown: { property: "plan", limit: 3 },
      filters: [],
    },
  },
  {
    kind: "funnel",
    name: "Visit → signup → purchase (7d)",
    spec: {
      steps: [
        { name: "page_view", filters: [] },
        { name: "signup", filters: [] },
        { name: "purchase", filters: [] },
      ],
      date_range: rangeDays(30),
      conversion_window: { value: 7, unit: "day" },
    },
  },
  {
    kind: "funnel",
    name: "Checkout drop-off (24h)",
    spec: {
      steps: [
        { name: "checkout_started", filters: [] },
        { name: "purchase", filters: [] },
      ],
      date_range: rangeDays(30),
      conversion_window: { value: 24, unit: "hour" },
    },
  },
  {
    kind: "funnel",
    name: "Paid signups from Google Ads",
    spec: {
      steps: [
        { name: "signup", filters: [{ property: "source", operator: "eq", value: "google_ads" }] },
        { name: "purchase", filters: [] },
      ],
      date_range: rangeDays(30),
      conversion_window: { value: 14, unit: "day" },
    },
  },
  {
    kind: "retention",
    name: "Signup cohorts, weekly return",
    spec: {
      start_event: { name: "signup", filters: [] },
      return_event: { name: "feature_used", filters: [] },
      date_range: rangeDays(60),
      interval: "week",
      periods: 6,
    },
  },
  {
    kind: "retention",
    name: "Daily stickiness after first visit",
    spec: {
      start_event: { name: "session_start", filters: [] },
      date_range: rangeDays(21),
      interval: "day",
      periods: 7,
    },
  },
];
let savedReports = 0;
for (const report of REPORTS) {
  const response = await fetch(new URL("/api/v1/reports", baseUrl), {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      authorization: `Bearer ${adminToken}`,
      "x-hiveit-project": project.id,
    },
    body: JSON.stringify(report),
  });
  if (response.status !== 201) {
    console.error(
      `seed: report "${report.name}" returned ${response.status}: ${await response.text()}`,
    );
    process.exit(1);
  }
  savedReports += 1;
}
console.log(`seed: ${savedReports} saved reports`);
console.log("seed: OK (events become queryable within a few seconds)");
