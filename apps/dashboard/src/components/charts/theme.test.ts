import { describe, expect, it } from "vitest";
import { rampInk, SEQUENTIAL_RAMP, SERIES_SLOTS, seriesColor } from "./theme.ts";

describe("seriesColor", () => {
  it("assigns hues by slot in a fixed order and never generates a new one", () => {
    expect(seriesColor(0)).toBe("var(--series-1)");
    expect(seriesColor(7)).toBe("var(--series-8)");
    // A ninth series folds onto the last slot rather than inventing a hue.
    expect(seriesColor(8)).toBe(`var(--series-${SERIES_SLOTS})`);
    expect(seriesColor(99)).toBe(`var(--series-${SERIES_SLOTS})`);
  });
});

describe("rampInk", () => {
  it("never uses a theme token, so text stays legible on the theme-invariant ramp", () => {
    for (let step = 0; step < SEQUENTIAL_RAMP.length; step += 1) {
      expect(rampInk(step)).toMatch(/^#[0-9a-f]{6}$/);
    }
    // The ramp runs dim to bright: white ink on the dim end, near-black on the bright end.
    expect(rampInk(0)).toBe("#ffffff");
    expect(rampInk(SEQUENTIAL_RAMP.length - 1)).toBe("#0b0d17");
  });
});
