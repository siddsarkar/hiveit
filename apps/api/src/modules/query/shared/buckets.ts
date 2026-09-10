import type { Interval } from "./schema.ts";

const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;
const DAYS_PER_WEEK = 7;

/** Days since Monday (ISO weeks), from JavaScript's Sunday-based getUTCDay(). */
function daysSinceMonday(date: Date): number {
  return (date.getUTCDay() + 6) % DAYS_PER_WEEK;
}

/**
 * Start of the interval containing `date`, in UTC. Must agree with ClickHouse's
 * `toStartOfInterval` (weeks start on Monday) or filled buckets will not line
 * up with returned rows.
 */
export function floorToInterval(date: Date, interval: Interval): Date {
  const floored = new Date(date.getTime());
  switch (interval) {
    case "hour":
      floored.setUTCMinutes(0, 0, 0);
      return floored;
    case "day":
      floored.setUTCHours(0, 0, 0, 0);
      return floored;
    case "week":
      floored.setUTCHours(0, 0, 0, 0);
      floored.setUTCDate(floored.getUTCDate() - daysSinceMonday(floored));
      return floored;
    case "month":
      floored.setUTCHours(0, 0, 0, 0);
      floored.setUTCDate(1);
      return floored;
  }
}

export function nextBucket(bucket: Date, interval: Interval): Date {
  switch (interval) {
    case "hour":
      return new Date(bucket.getTime() + MS_PER_HOUR);
    case "day":
      return new Date(bucket.getTime() + MS_PER_DAY);
    case "week":
      return new Date(bucket.getTime() + DAYS_PER_WEEK * MS_PER_DAY);
    case "month": {
      const next = new Date(bucket.getTime());
      next.setUTCMonth(next.getUTCMonth() + 1);
      return next;
    }
  }
}

/** `bucket` advanced by `count` intervals. */
export function addIntervals(bucket: Date, interval: Interval, count: number): Date {
  let cursor = bucket;
  for (let step = 0; step < count; step += 1) {
    cursor = nextBucket(cursor, interval);
  }
  return cursor;
}

/** Every bucket start from floor(from) up to (excluding) `to`. */
export function enumerateBuckets(from: Date, to: Date, interval: Interval): Date[] {
  const buckets: Date[] = [];
  for (
    let cursor = floorToInterval(from, interval);
    cursor < to;
    cursor = nextBucket(cursor, interval)
  ) {
    buckets.push(cursor);
  }
  return buckets;
}

export function countBuckets(from: Date, to: Date, interval: Interval): number {
  return enumerateBuckets(from, to, interval).length;
}
