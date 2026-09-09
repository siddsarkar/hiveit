import { describe, expect, it } from "vitest";
import { formatCompact, formatDuration, formatNumber, formatPercent, truncate } from "./format.ts";

describe("format", () => {
  it("compacts large numbers and keeps small ones exact", () => {
    expect(formatCompact(0)).toBe("0");
    expect(formatCompact(999)).toBe("999");
    expect(formatCompact(1284)).toBe("1.3K");
    expect(formatCompact(4_200_000)).toBe("4.2M");
    expect(formatNumber(1284)).toBe("1,284");
  });

  it("formats ratios as percentages without noise", () => {
    expect(formatPercent(1)).toBe("100%");
    expect(formatPercent(0.3333)).toBe("33.3%");
    expect(formatPercent(0)).toBe("0%");
    expect(formatPercent(0.5)).toBe("50%");
    expect(formatPercent(0.12345, 2)).toBe("12.35%");
  });

  it("formats durations in the largest whole unit", () => {
    expect(formatDuration(0)).toBe("0s");
    expect(formatDuration(45)).toBe("45s");
    expect(formatDuration(90)).toBe("1.5m");
    expect(formatDuration(3600)).toBe("1h");
    expect(formatDuration(7 * 86_400)).toBe("7d");
  });

  it("truncates with an ellipsis", () => {
    expect(truncate("short")).toBe("short");
    expect(truncate("x".repeat(60), 10)).toBe(`${"x".repeat(9)}…`);
  });
});
