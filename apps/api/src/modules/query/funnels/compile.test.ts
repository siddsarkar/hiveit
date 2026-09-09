import { describe, expect, it } from "vitest";
import { TEST_PROJECT_ID } from "../../../testing/fixtures.ts";
import { compileFunnelQuery } from "./compile.ts";
import type { ResolvedFunnelQuery } from "./spec.ts";

const query: ResolvedFunnelQuery = {
  steps: [
    { name: "page_view", filters: [] },
    { name: "signup", filters: [{ property: "plan", operator: "eq", value: "pro" }] },
    { name: "purchase", filters: [] },
  ],
  from: new Date("2026-09-01T00:00:00.000Z"),
  to: new Date("2026-09-08T00:00:00.000Z"),
  conversionWindowMs: 7 * 24 * 60 * 60 * 1000,
};

describe("compileFunnelQuery", () => {
  it("uses windowFunnel over person-resolved events with one condition per step", () => {
    const { sql, params } = compileFunnelQuery(TEST_PROJECT_ID, query);
    expect(sql).toContain(
      "windowFunnel({window_ms:UInt64})(toUInt64(toUnixTimestamp64Milli(timestamp)), (event_name = {step_0_name:String}), (event_name = {step_1_name:String} AND ",
    );
    expect(sql).toContain(
      "= {step_1_filter_0_value:String}), (event_name = {step_2_name:String})) AS level",
    );
    expect(sql).toContain("event_name IN {step_names:Array(String)}");
    expect(sql).toContain("FROM events FINAL");
    expect(sql).toContain("LEFT JOIN (");
    expect(sql).toContain("GROUP BY person_key");
    expect(sql).toContain("WHERE level > 0");
    expect(sql).toContain("GROUP BY level");
    expect(params).toEqual({
      project_id: TEST_PROJECT_ID,
      from_ms: Date.UTC(2026, 8, 1),
      to_ms: Date.UTC(2026, 8, 8),
      window_ms: 604_800_000,
      step_names: ["page_view", "signup", "purchase"],
      step_0_name: "page_view",
      step_1_name: "signup",
      step_1_filter_0_property: "plan",
      step_1_filter_0_value: "pro",
      step_2_name: "purchase",
    });
  });

  it("never interpolates user-controlled values", () => {
    const { sql } = compileFunnelQuery(TEST_PROJECT_ID, {
      ...query,
      steps: [
        { name: "a'); DROP TABLE events; --", filters: [] },
        { name: "b", filters: [{ property: "x') OR 1=1 --", operator: "is_set" }] },
      ],
    });
    expect(sql).not.toContain("DROP TABLE");
    expect(sql).not.toContain("OR 1=1");
    expect(sql).not.toContain(TEST_PROJECT_ID);
  });
});
