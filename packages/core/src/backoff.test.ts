import { describe, expect, it } from "vitest";
import { backoffDelayMs } from "./backoff.ts";

const options = { baseMs: 100, maxMs: 1000 };

describe("backoffDelayMs", () => {
  it("waits exactly the base on the first attempt", () => {
    expect(backoffDelayMs(0, options, () => 0)).toBe(100);
    expect(backoffDelayMs(0, options, () => 0.999)).toBe(100);
  });

  it("doubles the ceiling per attempt, never below the base", () => {
    expect(backoffDelayMs(1, options, () => 0)).toBe(100);
    expect(backoffDelayMs(1, options, () => 1)).toBe(200);
    expect(backoffDelayMs(2, options, () => 0.5)).toBe(250);
  });

  it("caps at the maximum", () => {
    expect(backoffDelayMs(10, options, () => 1)).toBe(1000);
    expect(backoffDelayMs(10, options, () => 0)).toBe(100);
  });

  it("treats negative attempts as the first", () => {
    expect(backoffDelayMs(-3, options, () => 1)).toBe(100);
  });

  it("stays within bounds for real randomness", () => {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const delay = backoffDelayMs(attempt, options);
      expect(delay).toBeGreaterThanOrEqual(100);
      expect(delay).toBeLessThanOrEqual(1000);
    }
  });
});
