import { describe, expect, it } from "vitest";
import { resolveRetentionQuery, retentionQuerySchema } from "./spec.ts";

const base = {
  start_event: { name: "signup" },
  date_range: { from: "2026-09-01T00:00:00Z", to: "2026-09-08T00:00:00Z" },
};

function issuePaths(input: unknown): string[] {
  const result = retentionQuerySchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));
}

describe("retentionQuerySchema", () => {
  it("defaults to daily cohorts over seven periods returning on the start event", () => {
    const resolved = resolveRetentionQuery(retentionQuerySchema.parse(base));
    expect(resolved.interval).toBe("day");
    expect(resolved.periods).toBe(7);
    expect(resolved.returnEvent).toEqual({ name: "signup", filters: [] });
    expect(resolved.from.toISOString()).toBe("2026-09-01T00:00:00.000Z");
  });

  it("accepts a distinct return event with filters", () => {
    const resolved = resolveRetentionQuery(
      retentionQuerySchema.parse({
        ...base,
        return_event: { name: "page_view", filters: [{ property: "path", operator: "is_set" }] },
        interval: "week",
        periods: 4,
      }),
    );
    expect(resolved.returnEvent.name).toBe("page_view");
    expect(resolved.returnEvent.filters).toHaveLength(1);
    expect(resolved.interval).toBe("week");
    expect(resolved.periods).toBe(4);
  });

  it("bounds periods and rejects hourly cohorts and unknown fields", () => {
    expect(issuePaths({ ...base, periods: 0 })).toEqual(["periods"]);
    expect(issuePaths({ ...base, periods: 31 })).toEqual(["periods"]);
    expect(issuePaths({ ...base, interval: "hour" })).toEqual(["interval"]);
    expect(issuePaths({ ...base, cohort: "first_time" })).not.toEqual([]);
  });

  it("applies the shared date range rules", () => {
    expect(
      issuePaths({
        ...base,
        date_range: { from: "2025-01-01T00:00:00Z", to: "2026-02-01T00:00:00Z" },
      }),
    ).toEqual(["date_range"]);
  });
});
