import { describe, expect, it } from "vitest";
import { enumerateBuckets, floorToInterval, nextBucket } from "./buckets.ts";

const iso = (date: Date) => date.toISOString();

describe("floorToInterval", () => {
  const thursday = new Date("2026-09-10T15:42:17.123Z");

  it("floors to the hour", () => {
    expect(iso(floorToInterval(thursday, "hour"))).toBe("2026-09-10T15:00:00.000Z");
  });

  it("floors to the UTC day", () => {
    expect(iso(floorToInterval(thursday, "day"))).toBe("2026-09-10T00:00:00.000Z");
  });

  it("floors weeks to Monday, like ClickHouse", () => {
    expect(iso(floorToInterval(thursday, "week"))).toBe("2026-09-07T00:00:00.000Z");
    const sunday = new Date("2026-09-13T23:59:59.999Z");
    expect(iso(floorToInterval(sunday, "week"))).toBe("2026-09-07T00:00:00.000Z");
    const monday = new Date("2026-09-14T00:00:00.000Z");
    expect(iso(floorToInterval(monday, "week"))).toBe("2026-09-14T00:00:00.000Z");
  });

  it("floors to the first of the month", () => {
    expect(iso(floorToInterval(thursday, "month"))).toBe("2026-09-01T00:00:00.000Z");
  });

  it("does not mutate its input", () => {
    const input = new Date(thursday.getTime());
    floorToInterval(input, "month");
    expect(input.getTime()).toBe(thursday.getTime());
  });
});

describe("nextBucket", () => {
  it("steps months across year boundaries and short months", () => {
    expect(iso(nextBucket(new Date("2026-12-01T00:00:00.000Z"), "month"))).toBe(
      "2027-01-01T00:00:00.000Z",
    );
    expect(iso(nextBucket(new Date("2026-01-01T00:00:00.000Z"), "month"))).toBe(
      "2026-02-01T00:00:00.000Z",
    );
    expect(iso(nextBucket(new Date("2026-02-01T00:00:00.000Z"), "month"))).toBe(
      "2026-03-01T00:00:00.000Z",
    );
  });

  it("steps fixed-width intervals exactly", () => {
    const start = new Date("2026-09-07T00:00:00.000Z");
    expect(iso(nextBucket(start, "hour"))).toBe("2026-09-07T01:00:00.000Z");
    expect(iso(nextBucket(start, "day"))).toBe("2026-09-08T00:00:00.000Z");
    expect(iso(nextBucket(start, "week"))).toBe("2026-09-14T00:00:00.000Z");
  });
});

describe("enumerateBuckets", () => {
  it("starts at the floored `from` and excludes `to`", () => {
    const buckets = enumerateBuckets(
      new Date("2026-09-10T05:00:00.000Z"),
      new Date("2026-09-13T00:00:00.000Z"),
      "day",
    ).map(iso);
    expect(buckets).toEqual([
      "2026-09-10T00:00:00.000Z",
      "2026-09-11T00:00:00.000Z",
      "2026-09-12T00:00:00.000Z",
    ]);
  });

  it("includes a final partial bucket when `to` is mid-bucket", () => {
    const buckets = enumerateBuckets(
      new Date("2026-09-10T00:00:00.000Z"),
      new Date("2026-09-11T00:00:01.000Z"),
      "day",
    );
    expect(buckets).toHaveLength(2);
  });

  it("produces one bucket per hour across a day", () => {
    expect(
      enumerateBuckets(
        new Date("2026-09-10T00:00:00.000Z"),
        new Date("2026-09-11T00:00:00.000Z"),
        "hour",
      ),
    ).toHaveLength(24);
  });
});
