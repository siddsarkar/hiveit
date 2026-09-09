export interface DateRange {
  /** ISO instants; `to` is exclusive. Always whole UTC days. */
  readonly from: string;
  readonly to: string;
}

export type Interval = "hour" | "day" | "week" | "month";

/** Adjective for an interval; `${interval}ly` would read "dayly". */
export const INTERVAL_LABELS: Readonly<Record<Interval, string>> = {
  hour: "Hourly",
  day: "Daily",
  week: "Weekly",
  month: "Monthly",
};

export const DATE_PRESETS = ["today", "7d", "30d", "90d", "mtd"] as const;
export type DatePreset = (typeof DATE_PRESETS)[number];

export const PRESET_LABELS: Readonly<Record<DatePreset, string>> = {
  today: "Today",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "90d": "Last 90 days",
  mtd: "Month to date",
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

/** Presets end at the start of tomorrow so today's events are included. */
export function presetRange(preset: DatePreset, now: Date = new Date()): DateRange {
  const today = startOfUtcDay(now);
  const tomorrow = new Date(today.getTime() + MS_PER_DAY);
  const daysBack = (days: number) => new Date(tomorrow.getTime() - days * MS_PER_DAY);
  switch (preset) {
    case "today":
      return { from: today.toISOString(), to: tomorrow.toISOString() };
    case "7d":
      return { from: daysBack(7).toISOString(), to: tomorrow.toISOString() };
    case "30d":
      return { from: daysBack(30).toISOString(), to: tomorrow.toISOString() };
    case "90d":
      return { from: daysBack(90).toISOString(), to: tomorrow.toISOString() };
    case "mtd":
      return {
        from: new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)).toISOString(),
        to: tomorrow.toISOString(),
      };
  }
}

/** The preset a range corresponds to, if any, so the picker can show it as selected. */
export function matchPreset(range: DateRange, now: Date = new Date()): DatePreset | null {
  for (const preset of DATE_PRESETS) {
    const candidate = presetRange(preset, now);
    if (candidate.from === range.from && candidate.to === range.to) {
      return preset;
    }
  }
  return null;
}

/** `YYYY-MM-DD` for date inputs. */
export function toDateInput(iso: string): string {
  return iso.slice(0, 10);
}

/** Inclusive date inputs -> half-open ISO range. Returns null for invalid or inverted input. */
export function rangeFromDateInputs(from: string, to: string): DateRange | null {
  const start = Date.parse(`${from}T00:00:00.000Z`);
  const endInclusive = Date.parse(`${to}T00:00:00.000Z`);
  if (Number.isNaN(start) || Number.isNaN(endInclusive) || endInclusive < start) {
    return null;
  }
  return {
    from: new Date(start).toISOString(),
    to: new Date(endInclusive + MS_PER_DAY).toISOString(),
  };
}

export function rangeDays(range: DateRange): number {
  return Math.round((Date.parse(range.to) - Date.parse(range.from)) / MS_PER_DAY);
}

/** A sensible default interval for the span: hourly for a day, monthly past a year. */
export function defaultInterval(range: DateRange): Interval {
  const days = rangeDays(range);
  if (days <= 2) {
    return "hour";
  }
  if (days <= 92) {
    return "day";
  }
  return "week";
}

const bucketFormatters: Readonly<Record<Interval, Intl.DateTimeFormat>> = {
  hour: new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    timeZone: "UTC",
  }),
  day: new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }),
  week: new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }),
  month: new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" }),
};

/** Axis and tooltip label for a bucket start, always in UTC to match the API. */
export function formatBucket(iso: string, interval: Interval): string {
  return bucketFormatters[interval].format(new Date(iso));
}

const timestampFormatter = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
  timeZone: "UTC",
});

export function formatTimestamp(iso: string): string {
  return `${timestampFormatter.format(new Date(iso))} UTC`;
}

const relativeFormatter = new Intl.RelativeTimeFormat("en-US", { numeric: "auto" });

export function formatRelative(iso: string, now: Date = new Date()): string {
  const diffMs = Date.parse(iso) - now.getTime();
  const minutes = Math.round(diffMs / 60_000);
  if (Math.abs(minutes) < 60) {
    return relativeFormatter.format(minutes, "minute");
  }
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) {
    return relativeFormatter.format(hours, "hour");
  }
  return relativeFormatter.format(Math.round(hours / 24), "day");
}
