import { describe, expect, it } from "vitest";
import { insightsQuerySchema, resolveInsightsQuery } from "./spec.ts";

const base = {
  events: [{ name: "signup" }],
  date_range: { from: "2026-09-01T00:00:00Z", to: "2026-09-08T00:00:00Z" },
};

function issuePaths(input: unknown): string[] {
  const result = insightsQuerySchema.safeParse(input);
  if (result.success) {
    return [];
  }
  return result.error.issues.map((issue) => issue.path.join("."));
}

describe("insightsQuerySchema", () => {
  it("applies defaults", () => {
    const parsed = insightsQuerySchema.parse(base);
    expect(parsed.interval).toBe("day");
    expect(parsed.measure).toBe("total");
    expect(parsed.filters).toEqual([]);
    expect(parsed.breakdown).toBeUndefined();
  });

  it("defaults the breakdown limit", () => {
    const parsed = insightsQuerySchema.parse({ ...base, breakdown: { property: "plan" } });
    expect(parsed.breakdown).toEqual({ property: "plan", limit: 25 });
  });

  it("requires a value for comparison operators only", () => {
    expect(issuePaths({ ...base, filters: [{ property: "plan", operator: "eq" }] })).toContain(
      "filters.0.value",
    );
    expect(
      issuePaths({ ...base, filters: [{ property: "plan", operator: "is_set", value: "x" }] }),
    ).not.toEqual([]);
    expect(issuePaths({ ...base, filters: [{ property: "plan", operator: "is_set" }] })).toEqual(
      [],
    );
  });

  it("rejects an empty or inverted date range", () => {
    expect(
      issuePaths({ ...base, date_range: { from: base.date_range.to, to: base.date_range.from } }),
    ).toEqual(["date_range.to"]);
    expect(
      issuePaths({ ...base, date_range: { from: base.date_range.from, to: base.date_range.from } }),
    ).toEqual(["date_range.to"]);
  });

  it("rejects ranges longer than a year", () => {
    expect(
      issuePaths({
        ...base,
        date_range: { from: "2025-01-01T00:00:00Z", to: "2026-02-01T00:00:00Z" },
      }),
    ).toEqual(["date_range"]);
  });

  it("rejects ranges that would produce too many buckets", () => {
    expect(
      issuePaths({
        ...base,
        interval: "hour",
        date_range: { from: "2026-01-01T00:00:00Z", to: "2026-05-01T00:00:00Z" },
      }),
    ).toEqual(["interval"]);
  });

  it("rejects unknown fields", () => {
    expect(issuePaths({ ...base, limit: 10 })).not.toEqual([]);
    expect(issuePaths({ ...base, events: [{ name: "signup", id: 1 }] })).not.toEqual([]);
  });
});

describe("resolveInsightsQuery", () => {
  it("parses dates and flattens event names", () => {
    const resolved = resolveInsightsQuery(
      insightsQuerySchema.parse({ ...base, events: [{ name: "a" }, { name: "b" }] }),
    );
    expect(resolved.eventNames).toEqual(["a", "b"]);
    expect(resolved.from.toISOString()).toBe("2026-09-01T00:00:00.000Z");
    expect(resolved.to.toISOString()).toBe("2026-09-08T00:00:00.000Z");
    expect(resolved.breakdown).toBeNull();
  });
});
