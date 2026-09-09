import { describe, expect, it } from "vitest";
import { assembleInsightsResult } from "./assemble.ts";
import type { InsightsRow, ResolvedInsightsQuery } from "./spec.ts";

const query: ResolvedInsightsQuery = {
  eventNames: ["signup", "purchase"],
  from: new Date("2026-09-01T12:00:00.000Z"),
  to: new Date("2026-09-04T00:00:00.000Z"),
  interval: "day",
  measure: "total",
  breakdown: null,
  filters: [],
};

const day = (dayOfMonth: number) => Date.UTC(2026, 8, dayOfMonth);

describe("assembleInsightsResult", () => {
  it("zero-fills every bucket for every requested event, in request order", () => {
    const rows: InsightsRow[] = [
      { bucketMs: day(3), eventName: "purchase", breakdownValue: null, value: 2 },
      { bucketMs: day(1), eventName: "signup", breakdownValue: null, value: 5 },
    ];
    const result = assembleInsightsResult(query, rows);

    expect(result.buckets).toEqual([
      "2026-09-01T00:00:00.000Z",
      "2026-09-02T00:00:00.000Z",
      "2026-09-03T00:00:00.000Z",
    ]);
    expect(result.from).toBe("2026-09-01T12:00:00.000Z");
    expect(result.series).toEqual([
      {
        event: "signup",
        breakdown_value: null,
        total: 5,
        data: [
          { bucket: "2026-09-01T00:00:00.000Z", value: 5 },
          { bucket: "2026-09-02T00:00:00.000Z", value: 0 },
          { bucket: "2026-09-03T00:00:00.000Z", value: 0 },
        ],
      },
      {
        event: "purchase",
        breakdown_value: null,
        total: 2,
        data: [
          { bucket: "2026-09-01T00:00:00.000Z", value: 0 },
          { bucket: "2026-09-02T00:00:00.000Z", value: 0 },
          { bucket: "2026-09-03T00:00:00.000Z", value: 2 },
        ],
      },
    ]);
  });

  it("returns an all-zero series for events with no rows", () => {
    const result = assembleInsightsResult(query, []);
    expect(result.series.map((series) => series.event)).toEqual(["signup", "purchase"]);
    expect(result.series.every((series) => series.total === 0)).toBe(true);
  });

  it("orders breakdown series by volume, then value, within each event", () => {
    const breakdownQuery = { ...query, breakdown: { property: "plan", limit: 25 } };
    const rows: InsightsRow[] = [
      { bucketMs: day(1), eventName: "signup", breakdownValue: "free", value: 1 },
      { bucketMs: day(2), eventName: "signup", breakdownValue: "free", value: 1 },
      { bucketMs: day(1), eventName: "signup", breakdownValue: "pro", value: 7 },
      { bucketMs: day(1), eventName: "signup", breakdownValue: "", value: 2 },
      { bucketMs: day(1), eventName: "purchase", breakdownValue: "pro", value: 1 },
    ];
    const result = assembleInsightsResult(breakdownQuery, rows);
    expect(
      result.series.map((series) => [series.event, series.breakdown_value, series.total]),
    ).toEqual([
      ["signup", "pro", 7],
      ["signup", "", 2],
      ["signup", "free", 2],
      ["purchase", "pro", 1],
    ]);
  });

  it("omits events without rows when a breakdown is requested", () => {
    const result = assembleInsightsResult(
      { ...query, breakdown: { property: "plan", limit: 25 } },
      [{ bucketMs: day(1), eventName: "signup", breakdownValue: "pro", value: 1 }],
    );
    expect(result.series).toHaveLength(1);
  });

  it("does not confuse events and breakdown values that share separators", () => {
    const rows: InsightsRow[] = [
      { bucketMs: day(1), eventName: "a", breakdownValue: "b c", value: 1 },
      { bucketMs: day(1), eventName: "a b", breakdownValue: "c", value: 1 },
    ];
    const result = assembleInsightsResult(
      { ...query, eventNames: ["a", "a b"], breakdown: { property: "x", limit: 25 } },
      rows,
    );
    expect(result.series).toHaveLength(2);
  });

  it("fails loudly when a row does not align with the computed buckets", () => {
    const misaligned: InsightsRow[] = [
      { bucketMs: day(1) + 3_600_000, eventName: "signup", breakdownValue: null, value: 1 },
    ];
    expect(() => assembleInsightsResult(query, misaligned)).toThrow(/does not align/);
  });
});
