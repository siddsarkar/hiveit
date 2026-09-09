import { describe, expect, it } from "vitest";
import { assembleFunnelResult } from "./assemble.ts";
import type { ResolvedFunnelQuery } from "./spec.ts";

const query: ResolvedFunnelQuery = {
  steps: [
    { name: "page_view", filters: [] },
    { name: "signup", filters: [] },
    { name: "purchase", filters: [] },
  ],
  from: new Date("2026-09-01T00:00:00.000Z"),
  to: new Date("2026-09-08T00:00:00.000Z"),
  conversionWindowMs: 3_600_000,
};

describe("assembleFunnelResult", () => {
  it("accumulates users who stopped at each level into users who reached each step", () => {
    const result = assembleFunnelResult(query, [
      { level: 1, users: 50 },
      { level: 2, users: 30 },
      { level: 3, users: 20 },
    ]);
    expect(result).toEqual({
      from: "2026-09-01T00:00:00.000Z",
      to: "2026-09-08T00:00:00.000Z",
      conversion_window_seconds: 3600,
      steps: [
        { name: "page_view", count: 100, conversion_rate: 1, step_conversion_rate: 1, drop_off: 0 },
        {
          name: "signup",
          count: 50,
          conversion_rate: 0.5,
          step_conversion_rate: 0.5,
          drop_off: 50,
        },
        {
          name: "purchase",
          count: 20,
          conversion_rate: 0.2,
          step_conversion_rate: 0.4,
          drop_off: 30,
        },
      ],
    });
  });

  it("handles missing levels and empty results", () => {
    expect(assembleFunnelResult(query, [{ level: 3, users: 4 }]).steps.map((s) => s.count)).toEqual(
      [4, 4, 4],
    );
    const empty = assembleFunnelResult(query, []);
    expect(empty.steps.map((step) => [step.count, step.conversion_rate, step.drop_off])).toEqual([
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ]);
  });

  it("sums rows that report the same level twice", () => {
    const result = assembleFunnelResult(query, [
      { level: 1, users: 2 },
      { level: 1, users: 3 },
    ]);
    expect(result.steps[0]?.count).toBe(5);
  });

  it("rejects levels outside the funnel", () => {
    expect(() => assembleFunnelResult(query, [{ level: 4, users: 1 }])).toThrow(/outside/);
    expect(() => assembleFunnelResult(query, [{ level: 0, users: 1 }])).toThrow(/outside/);
  });
});
