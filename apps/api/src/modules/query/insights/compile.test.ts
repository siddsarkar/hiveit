import { describe, expect, it } from "vitest";
import { TEST_PROJECT_ID } from "../../../testing/fixtures.ts";
import { compileInsightsQuery, MAX_RESULT_ROWS } from "./compile.ts";
import type { ResolvedInsightsQuery } from "./spec.ts";

const query: ResolvedInsightsQuery = {
  eventNames: ["signup", "purchase"],
  from: new Date("2026-09-01T00:00:00.000Z"),
  to: new Date("2026-09-08T00:00:00.000Z"),
  interval: "day",
  measure: "total",
  breakdown: null,
  filters: [],
};

describe("compileInsightsQuery", () => {
  it("parameterises every user-controlled value", () => {
    const compiled = compileInsightsQuery(TEST_PROJECT_ID, {
      ...query,
      breakdown: { property: "plan'; DROP TABLE events; --", limit: 5 },
      filters: [{ property: "country", operator: "eq", value: "DE') OR 1=1 --" }],
    });
    expect(compiled.sql).not.toContain("DROP TABLE");
    expect(compiled.sql).not.toContain("OR 1=1");
    expect(compiled.sql).not.toContain(TEST_PROJECT_ID);
    expect(compiled.sql).not.toContain("signup");
    expect(compiled.params).toEqual({
      project_id: TEST_PROJECT_ID,
      event_names: ["signup", "purchase"],
      from_ms: Date.UTC(2026, 8, 1),
      to_ms: Date.UTC(2026, 8, 8),
      row_limit: MAX_RESULT_ROWS,
      filter_0_property: "country",
      filter_0_value: "DE') OR 1=1 --",
      breakdown_property: "plan'; DROP TABLE events; --",
      breakdown_limit: 5,
    });
  });

  it("builds a plain time series without breakdown", () => {
    const { sql } = compileInsightsQuery(TEST_PROJECT_ID, query);
    expect(sql).toContain("toStartOfInterval(timestamp, INTERVAL 1 DAY)");
    expect(sql).toContain("count() AS value");
    expect(sql).toContain("FROM events FINAL");
    expect(sql).toContain("project_id = {project_id:UUID}");
    expect(sql).toContain("event_name IN {event_names:Array(String)}");
    expect(sql).toContain("timestamp >= fromUnixTimestamp64Milli({from_ms:Int64}, 'UTC')");
    expect(sql).toContain("timestamp < fromUnixTimestamp64Milli({to_ms:Int64}, 'UTC')");
    expect(sql).toContain("GROUP BY bucket_ms, event_name\n");
    expect(sql).not.toContain("breakdown");
    expect(sql).not.toContain("person_distinct_ids");
    expect(sql).toContain("LIMIT {row_limit:UInt32}");
  });

  it("counts unique users as persons, falling back to the distinct id", () => {
    const { sql } = compileInsightsQuery(TEST_PROJECT_ID, { ...query, measure: "unique_users" });
    expect(sql).toContain("uniqExact(person_key) AS value");
    expect(sql).toContain(
      "if(empty(m.distinct_id), concat('d:', e.distinct_id), concat('p:', toString(m.person_id))) AS person_key",
    );
    expect(sql).toContain("LEFT JOIN (");
    expect(sql).toContain("SELECT distinct_id, argMax(person_id, version) AS person_id");
    expect(sql).toContain("FROM person_distinct_ids");
    expect(sql).toContain("WHERE project_id = {project_id:UUID}");
    expect(sql).toContain(") AS m ON e.distinct_id = m.distinct_id");
    expect(sql).toContain("  FROM events FINAL");
    expect(sql).toContain("GROUP BY bucket_ms, event_name\n");
  });

  it("combines unique users with a breakdown", () => {
    const { sql } = compileInsightsQuery(TEST_PROJECT_ID, {
      ...query,
      measure: "unique_users",
      breakdown: { property: "plan", limit: 25 },
    });
    expect(sql).toMatch(/^WITH top_breakdown_values AS \(/);
    expect(sql).toContain("  breakdown_value,\n  uniqExact(");
    expect(sql).toContain("IN (SELECT breakdown_value FROM top_breakdown_values)");
    expect(sql).toContain("GROUP BY bucket_ms, event_name, breakdown_value");
  });

  it.each([
    ["hour", "INTERVAL 1 HOUR"],
    ["week", "INTERVAL 1 WEEK"],
    ["month", "INTERVAL 1 MONTH"],
  ] as const)("maps the %s interval", (interval, expected) => {
    const { sql } = compileInsightsQuery(TEST_PROJECT_ID, { ...query, interval });
    expect(sql).toContain(expected);
  });

  it("restricts breakdowns to the top values and groups by them", () => {
    const { sql } = compileInsightsQuery(TEST_PROJECT_ID, {
      ...query,
      breakdown: { property: "plan", limit: 25 },
    });
    expect(sql).toMatch(/^WITH top_breakdown_values AS \(/);
    expect(sql).toContain("LIMIT {breakdown_limit:UInt32}");
    expect(sql).toContain("IN (SELECT breakdown_value FROM top_breakdown_values)");
    expect(sql).toContain("GROUP BY bucket_ms, event_name, breakdown_value");
    expect(sql).toContain("JSONExtractString(properties, {breakdown_property:String})");
  });

  it("compiles every filter operator with indexed parameters", () => {
    const { sql, params } = compileInsightsQuery(TEST_PROJECT_ID, {
      ...query,
      filters: [
        { property: "plan", operator: "eq", value: "pro" },
        { property: "plan", operator: "neq", value: "free" },
        { property: "email", operator: "contains", value: "@example.com" },
        { property: "email", operator: "not_contains", value: "+test" },
        { property: "referrer", operator: "is_set" },
        { property: "coupon", operator: "is_not_set" },
      ],
    });
    expect(sql).toContain("= {filter_0_value:String}");
    expect(sql).toContain("!= {filter_1_value:String}");
    expect(sql).toContain("positionCaseInsensitive(");
    expect(sql).toContain("{filter_2_value:String}) > 0");
    expect(sql).toContain("{filter_3_value:String}) = 0");
    expect(sql).toContain("JSONHas(properties, {filter_4_property:String})");
    expect(sql).toContain("NOT JSONHas(properties, {filter_5_property:String})");
    expect(params).toMatchObject({
      filter_0_property: "plan",
      filter_0_value: "pro",
      filter_4_property: "referrer",
      filter_5_property: "coupon",
    });
    expect(params).not.toHaveProperty("filter_4_value");
  });
});
