import { describe, expect, it } from "vitest";
import {
  areaPath,
  bands,
  barPath,
  clampToWidth,
  linePath,
  nearestIndex,
  niceTicks,
  plotArea,
  pointPositions,
  rampIndex,
  verticalScale,
} from "./scale.ts";

const plot = plotArea({ width: 400, height: 200, top: 10, right: 10, bottom: 30, left: 40 });

describe("plotArea", () => {
  it("subtracts the margins and never goes negative", () => {
    expect(plot).toEqual({ x: 40, y: 10, width: 350, height: 160 });
    expect(plotArea({ width: 10, height: 10, top: 20, right: 20, bottom: 20, left: 20 })).toEqual({
      x: 20,
      y: 20,
      width: 0,
      height: 0,
    });
  });
});

describe("niceTicks", () => {
  it("uses 1/2/5 steps and always spans zero to at least the max", () => {
    expect(niceTicks(10)).toEqual([0, 2, 4, 6, 8, 10]);
    expect(niceTicks(97)).toEqual([0, 20, 40, 60, 80, 100]);
    expect(niceTicks(4)).toEqual([0, 1, 2, 3, 4]);
    expect(niceTicks(1200)).toEqual([0, 500, 1000, 1500]);
    // Every step is 1, 2 or 5 times a power of ten.
    for (const max of [7, 13, 260, 3400, 88_000]) {
      const ticks = niceTicks(max);
      const step = (ticks[1] ?? 1) / 10 ** Math.floor(Math.log10(ticks[1] ?? 1));
      expect([1, 2, 5]).toContain(Math.round(step));
    }
    for (const max of [3, 17, 44, 501, 6789, 123_456]) {
      const ticks = niceTicks(max);
      expect(ticks[0]).toBe(0);
      expect(ticks.at(-1)).toBeGreaterThanOrEqual(max);
      expect(ticks.every((tick) => Number.isFinite(tick))).toBe(true);
    }
  });

  it("degrades gracefully for empty data", () => {
    expect(niceTicks(0)).toEqual([0, 1]);
    expect(niceTicks(Number.NaN)).toEqual([0, 1]);
    expect(niceTicks(-5)).toEqual([0, 1]);
  });
});

describe("verticalScale", () => {
  it("maps zero to the baseline and the max to the top", () => {
    const scale = verticalScale(100, plot);
    expect(scale(0)).toBe(170);
    expect(scale(100)).toBe(10);
    expect(scale(50)).toBe(90);
    expect(verticalScale(0, plot)(0)).toBe(170);
  });
});

describe("pointPositions", () => {
  it("spans the plot edge to edge, centring a lone point", () => {
    expect(pointPositions(3, plot)).toEqual([40, 215, 390]);
    expect(pointPositions(1, plot)).toEqual([215]);
    expect(pointPositions(0, plot)).toEqual([]);
  });
});

describe("bands", () => {
  it("splits an extent into equal bands separated by the surface gap", () => {
    const result = bands(4, 400, 2, 0);
    expect(result).toHaveLength(4);
    expect(result[0]).toEqual({ start: 1, center: 50, size: 98 });
    expect(result[3]?.start).toBe(301);
    expect(bands(0, 100)).toEqual([]);
    expect(bands(200, 100)[0]?.size).toBe(1);
  });
});

describe("nearestIndex", () => {
  it("finds the closest position, preferring the earlier one on a tie", () => {
    const positions = [0, 10, 20, 30];
    expect(nearestIndex(positions, -5)).toBe(0);
    expect(nearestIndex(positions, 14)).toBe(1);
    expect(nearestIndex(positions, 15)).toBe(1);
    expect(nearestIndex(positions, 16)).toBe(2);
    expect(nearestIndex(positions, 999)).toBe(3);
  });
});

describe("paths", () => {
  it("draws a line through every point", () => {
    expect(linePath([0, 10, 20], [5, 6, 7])).toBe("M0 5 L10 6 L20 7");
    expect(linePath([], [])).toBe("");
  });

  it("closes an area down to the baseline", () => {
    expect(areaPath([0, 10], [5, 6], 100)).toBe("M0 5 L10 6 L10 100 L0 100 Z");
    expect(areaPath([], [], 100)).toBe("");
  });

  it("rounds only the data end of a bar", () => {
    const vertical = barPath(0, 0, 20, 100, "vertical");
    expect(vertical.startsWith("M0 100")).toBe(true);
    expect(vertical).toContain("Q0 0 4 0");
    expect(vertical.endsWith("V100 Z")).toBe(true);

    const horizontal = barPath(0, 0, 100, 20, "horizontal");
    expect(horizontal.startsWith("M0 0")).toBe(true);
    expect(horizontal).toContain("Q100 0 100 4");

    // A bar shorter than the radius stays a plain rectangle rather than a lozenge.
    expect(barPath(0, 0, 20, 0, "vertical")).toBe("M0 0 h20 v0 h-20 Z");
  });
});

describe("layout helpers", () => {
  it("keeps a floating element inside its container", () => {
    expect(clampToWidth(-10, 100, 500)).toBe(0);
    expect(clampToWidth(450, 100, 500)).toBe(400);
    expect(clampToWidth(200, 100, 500)).toBe(200);
  });

  it("maps values onto a sequential ramp, reserving the lightest step for zero", () => {
    expect(rampIndex(0, 100, 7)).toBe(0);
    expect(rampIndex(1, 100, 7)).toBe(1);
    expect(rampIndex(100, 100, 7)).toBe(6);
    expect(rampIndex(50, 100, 7)).toBe(3);
    expect(rampIndex(5, 0, 7)).toBe(0);
    expect(rampIndex(200, 100, 7)).toBe(6);
  });
});
