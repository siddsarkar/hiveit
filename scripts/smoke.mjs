#!/usr/bin/env node
// End-to-end smoke test against a running hiveit instance:
//   HIVEIT_ADMIN_TOKEN=... node scripts/smoke.mjs [http://localhost:3000]
// Creates a project, ingests events, and checks that insights report them
// exactly once even when the batch is re-sent (the SDK retry case).

import { randomUUID } from "node:crypto";

const baseUrl = process.argv[2] ?? process.env.HIVEIT_URL ?? "http://localhost:3000";
const adminToken = process.env.HIVEIT_ADMIN_TOKEN;
const READY_TIMEOUT_MS = 90_000;
const QUERY_TIMEOUT_MS = 30_000;
const POLL_INTERVAL_MS = 1000;

function fail(message) {
  console.error(`SMOKE FAILED: ${message}`);
  process.exit(1);
}

if (!adminToken) {
  fail("HIVEIT_ADMIN_TOKEN is not set");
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

async function waitFor(description, probe, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastError = "no attempts";
  while (Date.now() < deadline) {
    try {
      const value = await probe();
      if (value !== undefined) {
        return value;
      }
      lastError = "condition not met";
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
  fail(`timed out waiting for ${description} (${lastError})`);
}

function expectEqual(actual, expected, description) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    fail(`${description}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

console.log(`smoke: waiting for ${baseUrl}/ready`);
await waitFor(
  "service readiness",
  async () => ((await request("/ready")).status === 200 ? true : undefined),
  READY_TIMEOUT_MS,
);

const created = await request("/api/v1/admin/projects", {
  method: "POST",
  token: adminToken,
  body: { name: `smoke-${new Date().toISOString()}` },
});
if (created.status !== 201) {
  fail(`create project returned ${created.status}: ${JSON.stringify(created.body)}`);
}
const writeKey = created.body.api_keys.find((key) => key.kind === "write")?.secret;
const readKey = created.body.api_keys.find((key) => key.kind === "read")?.secret;
if (!writeKey || !readKey) {
  fail("project was created without both keys");
}
console.log(`smoke: project ${created.body.project.id} created`);

const now = new Date();
const batch = {
  events: [
    {
      event_id: randomUUID(),
      event: "signup",
      distinct_id: "u1",
      timestamp: now.toISOString(),
      properties: { plan: "pro" },
    },
    {
      event_id: randomUUID(),
      event: "signup",
      distinct_id: "u1",
      timestamp: now.toISOString(),
      properties: { plan: "pro" },
    },
    {
      event_id: randomUUID(),
      event: "signup",
      distinct_id: "u2",
      timestamp: now.toISOString(),
      properties: { plan: "pro" },
    },
    {
      event_id: randomUUID(),
      event: "signup",
      distinct_id: "u2",
      timestamp: now.toISOString(),
      properties: { plan: "free" },
    },
    {
      event_id: randomUUID(),
      event: "signup",
      distinct_id: "u3",
      timestamp: now.toISOString(),
      properties: { plan: "free" },
    },
  ],
  sdk: { name: "smoke", version: "0" },
};

const ingest = await request("/e", { method: "POST", token: writeKey, body: batch });
expectEqual(ingest.status, 202, "ingest status");
expectEqual(ingest.body, { accepted: 5 }, "ingest body");

const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
const query = (extra = {}) =>
  request("/api/v1/query/insights", {
    method: "POST",
    token: readKey,
    body: {
      events: [{ name: "signup" }],
      date_range: {
        from: dayStart.toISOString(),
        to: new Date(dayStart.getTime() + 86_400_000).toISOString(),
      },
      ...extra,
    },
  });

await waitFor(
  "events to become queryable",
  async () => {
    const result = await query();
    if (result.status !== 200) {
      throw new Error(`insights returned ${result.status}: ${JSON.stringify(result.body)}`);
    }
    return result.body.series[0].total === 5 ? true : undefined;
  },
  QUERY_TIMEOUT_MS,
);
console.log("smoke: 5 events visible in insights");

// Re-send the same batch: dedup by event_id must keep the total at 5.
const retry = await request("/e", { method: "POST", token: writeKey, body: batch });
expectEqual(retry.status, 202, "retry status");
await new Promise((resolve) => setTimeout(resolve, 3000));

const afterRetry = await query();
expectEqual(afterRetry.body.series[0].total, 5, "total after duplicate batch");

const unique = await query({ measure: "unique_users" });
expectEqual(unique.body.series[0].total, 3, "unique users");

const breakdown = await query({ breakdown: { property: "plan" } });
expectEqual(
  breakdown.body.series.map((series) => [series.breakdown_value, series.total]),
  [
    ["pro", 3],
    ["free", 2],
  ],
  "breakdown by plan",
);

const forbidden = await request("/api/v1/query/insights", {
  method: "POST",
  token: writeKey,
  body: {
    events: [{ name: "signup" }],
    date_range: { from: dayStart.toISOString(), to: now.toISOString() },
  },
});
expectEqual(forbidden.status, 403, "write key must not query");

// Identity: an anonymous history is merged into the user on $identify, and
// once the mirror has copied the mapping, unique_users counts persons.
const anonymousId = `anon-${randomUUID()}`;
const userId = `user-${randomUUID()}`;
const identityEvent = "smoke_identity_view";
const identityBatch = {
  events: [
    {
      event_id: randomUUID(),
      event: identityEvent,
      distinct_id: anonymousId,
      timestamp: now.toISOString(),
      properties: {},
    },
    {
      event_id: randomUUID(),
      event: identityEvent,
      distinct_id: anonymousId,
      timestamp: now.toISOString(),
      properties: {},
    },
    {
      event_id: randomUUID(),
      event: "$identify",
      distinct_id: userId,
      timestamp: now.toISOString(),
      properties: { $anon_distinct_id: anonymousId, $set: { plan: "pro" } },
    },
    {
      event_id: randomUUID(),
      event: identityEvent,
      distinct_id: userId,
      timestamp: now.toISOString(),
      properties: {},
    },
  ],
};
expectEqual(
  (await request("/e", { method: "POST", token: writeKey, body: identityBatch })).status,
  202,
  "identity ingest",
);

const person = await request(`/api/v1/persons?distinct_id=${encodeURIComponent(anonymousId)}`, {
  token: readKey,
});
expectEqual(person.status, 200, "person lookup status");
expectEqual(person.body.person.is_identified, true, "person identified");
expectEqual(
  [...person.body.person.distinct_ids].sort(),
  [anonymousId, userId].sort(),
  "person distinct ids",
);
expectEqual(person.body.person.properties, { plan: "pro" }, "person properties");

await waitFor(
  "unique_users to count the merged person once (mirror sync)",
  async () => {
    const result = await query({ events: [{ name: identityEvent }], measure: "unique_users" });
    if (result.status !== 200) {
      throw new Error(`insights returned ${result.status}`);
    }
    return result.body.series[0].total === 1 ? true : undefined;
  },
  QUERY_TIMEOUT_MS,
);
console.log("smoke: identity merge visible in unique_users");

console.log("smoke: OK");
