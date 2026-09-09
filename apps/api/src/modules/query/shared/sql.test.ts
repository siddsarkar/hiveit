import { describe, expect, it } from "vitest";
import {
  bucketMsSql,
  bucketSql,
  filtersSql,
  indent,
  joinConditions,
  personResolvedSql,
  type QueryParams,
  scopeConditions,
} from "./sql.ts";

describe("shared SQL building blocks", () => {
  it("buckets timestamps per interval as UTC DateTime64 and epoch milliseconds", () => {
    expect(bucketSql("timestamp", "week")).toBe(
      "toDateTime64(toStartOfInterval(timestamp, INTERVAL 1 WEEK), 3, 'UTC')",
    );
    expect(bucketMsSql("ts", "hour")).toBe(
      "toUnixTimestamp64Milli(toDateTime64(toStartOfInterval(ts, INTERVAL 1 HOUR), 3, 'UTC'))",
    );
  });

  it("scopes by project and half-open time range, with an optional parameter prefix", () => {
    const params: QueryParams = {};
    const conditions = scopeConditions(
      { projectId: "p", from: new Date(1000), to: new Date(2000) },
      params,
      "start_",
    );
    expect(conditions).toEqual([
      "project_id = {project_id:UUID}",
      "timestamp >= fromUnixTimestamp64Milli({start_from_ms:Int64}, 'UTC')",
      "timestamp < fromUnixTimestamp64Milli({start_to_ms:Int64}, 'UTC')",
    ]);
    expect(params).toEqual({ project_id: "p", start_from_ms: 1000, start_to_ms: 2000 });
  });

  it("numbers filter parameters under the given prefix", () => {
    const params: QueryParams = {};
    const conditions = filtersSql(
      [
        { property: "plan", operator: "eq", value: "pro" },
        { property: "beta", operator: "is_not_set" },
      ],
      "step_2_filter",
      params,
    );
    expect(conditions[0]).toContain("= {step_2_filter_0_value:String}");
    expect(conditions[1]).toBe("NOT JSONHas(properties, {step_2_filter_1_property:String})");
    expect(params).toEqual({
      step_2_filter_0_property: "plan",
      step_2_filter_0_value: "pro",
      step_2_filter_1_property: "beta",
    });
  });

  it("joins conditions with AND and indents nested SQL without padding blank lines", () => {
    expect(joinConditions(["a", "b"], "  ")).toBe("a\n    AND b");
    expect(indent("SELECT 1\n\nFROM t")).toBe("  SELECT 1\n\n  FROM t");
  });

  it("wraps an inner query with the person mapping join", () => {
    const sql = personResolvedSql("SELECT timestamp, distinct_id FROM events FINAL", ["timestamp"]);
    expect(sql).toContain("SELECT e.timestamp, if(empty(m.distinct_id)");
    expect(sql).toContain("FROM (\n  SELECT timestamp, distinct_id FROM events FINAL\n) AS e");
    expect(sql).toContain("LEFT JOIN (");
    expect(sql).toContain(") AS m ON e.distinct_id = m.distinct_id");
  });
});
