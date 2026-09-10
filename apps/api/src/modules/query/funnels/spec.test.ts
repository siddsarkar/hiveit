import { describe, expect, it } from "vitest";
import { funnelQuerySchema, resolveFunnelQuery } from "./spec.ts";

const base = {
  steps: [{ name: "page_view" }, { name: "signup" }],
  date_range: { from: "2026-09-01T00:00:00Z", to: "2026-09-08T00:00:00Z" },
};

function issuePaths(input: unknown): string[] {
  const result = funnelQuerySchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));
}

describe("funnelQuerySchema", () => {
  it("defaults the conversion window to seven days and step filters to none", () => {
    const parsed = funnelQuerySchema.parse(base);
    expect(parsed.conversion_window).toEqual({ value: 7, unit: "day" });
    expect(parsed.steps.map((step) => step.filters)).toEqual([[], []]);
  });

  it("requires between two and ten steps", () => {
    expect(issuePaths({ ...base, steps: [{ name: "a" }] })).toEqual(["steps"]);
    expect(
      issuePaths({ ...base, steps: Array.from({ length: 11 }, () => ({ name: "a" })) }),
    ).toEqual(["steps"]);
  });

  it("caps the conversion window at 90 days", () => {
    expect(issuePaths({ ...base, conversion_window: { value: 13, unit: "week" } })).toEqual([
      "conversion_window",
    ]);
    expect(issuePaths({ ...base, conversion_window: { value: 90, unit: "day" } })).toEqual([]);
    expect(issuePaths({ ...base, conversion_window: { value: 0, unit: "day" } })).toEqual([
      "conversion_window.value",
    ]);
  });

  it("validates per-step filters and rejects unknown fields", () => {
    expect(
      issuePaths({
        ...base,
        steps: [{ name: "a", filters: [{ property: "plan", operator: "eq" }] }, { name: "b" }],
      }),
    ).toEqual(["steps.0.filters.0.value"]);
    expect(issuePaths({ ...base, order: "strict" })).not.toEqual([]);
  });

  it("applies the shared date range rules", () => {
    expect(
      issuePaths({ ...base, date_range: { from: base.date_range.to, to: base.date_range.from } }),
    ).toEqual(["date_range.to"]);
  });
});

describe("resolveFunnelQuery", () => {
  it("turns the window into milliseconds", () => {
    const resolved = resolveFunnelQuery(
      funnelQuerySchema.parse({ ...base, conversion_window: { value: 90, unit: "minute" } }),
    );
    expect(resolved.conversionWindowMs).toBe(90 * 60 * 1000);
    expect(resolved.steps.map((step) => step.name)).toEqual(["page_view", "signup"]);
    expect(resolved.from.toISOString()).toBe("2026-09-01T00:00:00.000Z");
  });
});
