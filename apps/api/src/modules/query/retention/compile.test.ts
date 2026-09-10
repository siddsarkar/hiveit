import { describe, expect, it } from "vitest";
import { TEST_PROJECT_ID } from "../../../testing/fixtures.ts";
import { compileRetentionQuery } from "./compile.ts";
import type { ResolvedRetentionQuery } from "./spec.ts";

const query: ResolvedRetentionQuery = {
  startEvent: { name: "signup", filters: [] },
  returnEvent: {
    name: "page_view",
    filters: [{ property: "path", operator: "eq", value: "/app" }],
  },
  from: new Date("2026-09-01T00:00:00.000Z"),
  to: new Date("2026-09-08T00:00:00.000Z"),
  interval: "day",
  periods: 7,
};

describe("compileRetentionQuery", () => {
  it("builds cohort and revisit sets per person and joins them by period distance", () => {
    const { sql, params } = compileRetentionQuery(TEST_PROJECT_ID, query);
    expect(sql).toMatch(/^WITH\n {2}cohorts AS \(/);
    expect(sql).toContain("revisits AS (");
    expect(sql).toContain("event_name = {start_name:String}");
    expect(sql).toContain("event_name = {return_name:String}");
    expect(sql).toContain("= {return_filter_0_value:String}");
    expect(sql).toContain("INNER JOIN revisits AS r ON c.person_key = r.person_key");
    expect(sql).toContain("dateDiff('day', c.cohort, r.period) < {periods:UInt32}");
    expect(sql).toContain("UNION ALL");
    expect(sql).toContain("-1 AS period_index");
    expect(sql).toContain("GROUP BY cohort_ms, period_index, c.person_key");
    expect(params).toEqual({
      project_id: TEST_PROJECT_ID,
      periods: 7,
      start_name: "signup",
      start_from_ms: Date.UTC(2026, 8, 1),
      start_to_ms: Date.UTC(2026, 8, 8),
      return_name: "page_view",
      return_filter_0_property: "path",
      return_filter_0_value: "/app",
      return_from_ms: Date.UTC(2026, 8, 1),
      // Revisits are scanned `periods` days past the range end.
      return_to_ms: Date.UTC(2026, 8, 15),
    });
  });

  it.each([
    ["week", "intDiv(dateDiff('day', c.cohort, r.period), 7)", Date.UTC(2026, 8, 8 + 7 * 7)],
    ["month", "dateDiff('month', c.cohort, r.period)", Date.UTC(2027, 3, 8)],
  ] as const)("measures %s periods in aligned bucket units", (interval, expected, returnTo) => {
    const { sql, params } = compileRetentionQuery(TEST_PROJECT_ID, { ...query, interval });
    expect(sql).toContain(expected);
    expect(sql).toContain(`INTERVAL 1 ${interval.toUpperCase()}`);
    expect(params.return_to_ms).toBe(returnTo);
  });

  it("never interpolates user-controlled values", () => {
    const { sql } = compileRetentionQuery(TEST_PROJECT_ID, {
      ...query,
      startEvent: { name: "x'); DROP TABLE events; --", filters: [] },
    });
    expect(sql).not.toContain("DROP TABLE");
    expect(sql).not.toContain(TEST_PROJECT_ID);
  });
});
