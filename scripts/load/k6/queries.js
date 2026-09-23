// The dashboard's query mix, shared by query.js and mixed.js. Event names match
// what scripts/load/seed-volume.mjs writes.
import { check } from "k6";
import http from "k6/http";
import { BASE_URL } from "./lib.js";

export const QUERY_TYPES = [
  "insights",
  "insights_unique",
  "funnel",
  "retention",
  "explorer",
  "names",
];
const DAY_MS = 24 * 60 * 60 * 1000;

/** One p95 threshold per query type; the tag is what puts each type in the summary. */
export function queryThresholds(maxP95Ms, stageTags = []) {
  const thresholds = {};
  for (const type of QUERY_TYPES) {
    thresholds[`http_req_duration{type:${type}}`] = [`p(95)<${maxP95Ms}`];
    thresholds[`http_reqs{type:${type}}`] = ["count>=0"];
    for (const stage of stageTags) {
      thresholds[`http_req_duration{type:${type},stage:${stage}}`] = [`p(95)<${maxP95Ms}`];
    }
  }
  return thresholds;
}

/** The last `days` whole UTC days up to and including today. */
export function dateRange(days) {
  const now = new Date();
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const from = new Date(to.getTime() - days * DAY_MS);
  return { from: from.toISOString(), to: to.toISOString() };
}

/** One dashboard "screen": a trend with breakdown, a unique-users trend, a funnel, a retention grid, the explorer. */
export function runQueryMix(target, { days = 30, breakdown = "country", extraTags = {} } = {}) {
  const headers = {
    authorization: `Bearer ${target.read_key}`,
    "content-type": "application/json",
  };
  const range = dateRange(days);
  const call = (method, path, body, type) => {
    const tags = { type, ...extraTags };
    const response =
      method === "GET"
        ? http.get(`${BASE_URL}${path}`, { headers, tags })
        : http.post(`${BASE_URL}${path}`, JSON.stringify(body), { headers, tags });
    check(response, { [`${type} answered 200`]: (r) => r.status === 200 });
    return response;
  };

  call(
    "POST",
    "/api/v1/query/insights",
    {
      events: [{ name: "page_view" }, { name: "purchase" }],
      date_range: range,
      interval: "day",
      measure: "total",
      breakdown: { property: breakdown, limit: 10 },
    },
    "insights",
  );
  call(
    "POST",
    "/api/v1/query/insights",
    {
      events: [{ name: "page_view" }],
      date_range: range,
      interval: "day",
      measure: "unique_users",
    },
    "insights_unique",
  );
  call(
    "POST",
    "/api/v1/query/funnels",
    {
      steps: [{ name: "page_view" }, { name: "signup" }, { name: "purchase" }],
      date_range: range,
      conversion_window: { value: 7, unit: "day" },
    },
    "funnel",
  );
  call(
    "POST",
    "/api/v1/query/retention",
    {
      start_event: { name: "signup" },
      return_event: { name: "page_view" },
      date_range: range,
      interval: "day",
      periods: 7,
    },
    "retention",
  );
  call("GET", "/api/v1/events?limit=50&event=page_view", undefined, "explorer");
  call("GET", `/api/v1/events/names?days=${days}`, undefined, "names");
}
