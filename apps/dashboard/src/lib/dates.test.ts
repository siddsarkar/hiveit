import { describe, expect, it } from "vitest";
import {
  defaultInterval,
  formatBucket,
  formatRelative,
  matchPreset,
  presetRange,
  rangeDays,
  rangeFromDateInputs,
  toDateInput,
} from "./dates.ts";

const now = new Date("2026-09-10T15:30:00.000Z");

describe("presetRange", () => {
  it("ends at the start of tomorrow so today is included", () => {
    expect(presetRange("today", now)).toEqual({
      from: "2026-09-10T00:00:00.000Z",
      to: "2026-09-11T00:00:00.000Z",
    });
    expect(presetRange("7d", now)).toEqual({
      from: "2026-09-04T00:00:00.000Z",
      to: "2026-09-11T00:00:00.000Z",
    });
    expect(presetRange("mtd", now)).toEqual({
      from: "2026-09-01T00:00:00.000Z",
      to: "2026-09-11T00:00:00.000Z",
    });
    expect(rangeDays(presetRange("30d", now))).toBe(30);
    expect(rangeDays(presetRange("90d", now))).toBe(90);
  });

  it("recognises a range that equals a preset", () => {
    expect(matchPreset(presetRange("30d", now), now)).toBe("30d");
    expect(
      matchPreset({ from: "2026-01-01T00:00:00.000Z", to: "2026-02-01T00:00:00.000Z" }, now),
    ).toBeNull();
  });
});

describe("custom ranges", () => {
  it("turns inclusive date inputs into a half-open range", () => {
    expect(rangeFromDateInputs("2026-09-01", "2026-09-01")).toEqual({
      from: "2026-09-01T00:00:00.000Z",
      to: "2026-09-02T00:00:00.000Z",
    });
    expect(rangeFromDateInputs("2026-09-05", "2026-09-01")).toBeNull();
    expect(rangeFromDateInputs("nope", "2026-09-01")).toBeNull();
    expect(toDateInput("2026-09-01T00:00:00.000Z")).toBe("2026-09-01");
  });

  it("picks an interval that fits the span", () => {
    expect(defaultInterval(presetRange("today", now))).toBe("hour");
    expect(defaultInterval(presetRange("30d", now))).toBe("day");
    expect(defaultInterval(presetRange("90d", now))).toBe("day");
    expect(
      defaultInterval({ from: "2026-01-01T00:00:00.000Z", to: "2026-07-01T00:00:00.000Z" }),
    ).toBe("week");
  });
});

describe("labels", () => {
  it("formats buckets per interval in UTC", () => {
    expect(formatBucket("2026-09-10T13:00:00.000Z", "hour")).toBe("Sep 10, 1 PM");
    expect(formatBucket("2026-09-10T00:00:00.000Z", "day")).toBe("Sep 10");
    expect(formatBucket("2026-09-01T00:00:00.000Z", "month")).toBe("Sep 2026");
  });

  it("formats relative times", () => {
    expect(formatRelative("2026-09-10T15:29:00.000Z", now)).toBe("1 minute ago");
    expect(formatRelative("2026-09-10T12:30:00.000Z", now)).toBe("3 hours ago");
    expect(formatRelative("2026-09-08T15:30:00.000Z", now)).toBe("2 days ago");
  });
});
