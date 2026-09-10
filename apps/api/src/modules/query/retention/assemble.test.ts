import { describe, expect, it } from "vitest";
import { assembleRetentionResult } from "./assemble.ts";
import type { ResolvedRetentionQuery } from "./spec.ts";

const query: ResolvedRetentionQuery = {
  startEvent: { name: "visit", filters: [] },
  returnEvent: { name: "visit", filters: [] },
  from: new Date("2026-09-01T00:00:00.000Z"),
  to: new Date("2026-09-04T00:00:00.000Z"),
  interval: "day",
  periods: 3,
};

const day = (dayOfMonth: number) => Date.UTC(2026, 8, dayOfMonth);

describe("assembleRetentionResult", () => {
  it("fills a dense grid with sizes and per-period counts", () => {
    const result = assembleRetentionResult(query, [
      { cohortMs: day(1), periodIndex: -1, users: 10 },
      { cohortMs: day(1), periodIndex: 0, users: 10 },
      { cohortMs: day(1), periodIndex: 2, users: 3 },
      { cohortMs: day(3), periodIndex: -1, users: 4 },
      { cohortMs: day(3), periodIndex: 1, users: 1 },
    ]);
    expect(result).toEqual({
      interval: "day",
      periods: 3,
      from: "2026-09-01T00:00:00.000Z",
      to: "2026-09-04T00:00:00.000Z",
      cohorts: [
        { cohort: "2026-09-01T00:00:00.000Z", size: 10, values: [10, 0, 3] },
        { cohort: "2026-09-02T00:00:00.000Z", size: 0, values: [0, 0, 0] },
        { cohort: "2026-09-03T00:00:00.000Z", size: 4, values: [0, 1, 0] },
      ],
    });
  });

  it("rejects cells that do not fit the grid", () => {
    expect(() =>
      assembleRetentionResult(query, [{ cohortMs: day(1) + 1, periodIndex: 0, users: 1 }]),
    ).toThrow(/does not align/);
    expect(() =>
      assembleRetentionResult(query, [{ cohortMs: day(1), periodIndex: 3, users: 1 }]),
    ).toThrow(/outside/);
  });
});
