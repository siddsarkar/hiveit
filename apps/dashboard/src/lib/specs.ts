import type { DateRange, Interval } from "./dates.ts";

/** Query specs exactly as the API accepts them (snake_case wire shapes). */

export type FilterOperator = "eq" | "neq" | "contains" | "not_contains" | "is_set" | "is_not_set";

export const FILTER_OPERATORS: ReadonlyArray<{ value: FilterOperator; label: string }> = [
  { value: "eq", label: "equals" },
  { value: "neq", label: "does not equal" },
  { value: "contains", label: "contains" },
  { value: "not_contains", label: "does not contain" },
  { value: "is_set", label: "is set" },
  { value: "is_not_set", label: "is not set" },
];

export type PropertyFilter =
  | { property: string; operator: "eq" | "neq" | "contains" | "not_contains"; value: string }
  | { property: string; operator: "is_set" | "is_not_set" };

export function operatorNeedsValue(operator: FilterOperator): boolean {
  return operator !== "is_set" && operator !== "is_not_set";
}

export interface InsightsSpec {
  events: Array<{ name: string }>;
  date_range: DateRange;
  interval: Interval;
  measure: "total" | "unique_users";
  breakdown?: { property: string; limit?: number };
  filters: PropertyFilter[];
}

export interface FunnelSpec {
  steps: Array<{ name: string; filters: PropertyFilter[] }>;
  date_range: DateRange;
  conversion_window: { value: number; unit: "minute" | "hour" | "day" | "week" };
}

export interface RetentionSpec {
  start_event: { name: string; filters: PropertyFilter[] };
  return_event?: { name: string; filters: PropertyFilter[] };
  date_range: DateRange;
  interval: "day" | "week" | "month";
  periods: number;
}

export type ReportKind = "insights" | "funnel" | "retention";

export interface ReportSpecByKind {
  insights: InsightsSpec;
  funnel: FunnelSpec;
  retention: RetentionSpec;
}

export const REPORT_KIND_LABELS: Readonly<Record<ReportKind, string>> = {
  insights: "Trend",
  funnel: "Funnel",
  retention: "Retention",
};

export const REPORT_KIND_PATHS: Readonly<Record<ReportKind, string>> = {
  insights: "/insights/",
  funnel: "/funnels/",
  retention: "/retention/",
};

export function defaultInsightsSpec(range: DateRange, interval: Interval): InsightsSpec {
  return { events: [], date_range: range, interval, measure: "total", filters: [] };
}

export function defaultFunnelSpec(range: DateRange): FunnelSpec {
  return {
    steps: [
      { name: "", filters: [] },
      { name: "", filters: [] },
    ],
    date_range: range,
    conversion_window: { value: 7, unit: "day" },
  };
}

export function defaultRetentionSpec(range: DateRange): RetentionSpec {
  return {
    start_event: { name: "", filters: [] },
    date_range: range,
    interval: "day",
    periods: 7,
  };
}

/** Whether a spec is complete enough to send. */
export function isInsightsSpecReady(spec: InsightsSpec): boolean {
  return spec.events.length > 0 && spec.events.every((event) => event.name.length > 0);
}

export function isFunnelSpecReady(spec: FunnelSpec): boolean {
  return spec.steps.length >= 2 && spec.steps.every((step) => step.name.length > 0);
}

export function isRetentionSpecReady(spec: RetentionSpec): boolean {
  return (
    spec.start_event.name.length > 0 &&
    (spec.return_event === undefined || spec.return_event.name.length > 0)
  );
}

/** Drops empty optional parts so the wire body stays minimal and valid. */
export function normalizeInsightsSpec(spec: InsightsSpec): InsightsSpec {
  const normalized: InsightsSpec = {
    events: spec.events,
    date_range: spec.date_range,
    interval: spec.interval,
    measure: spec.measure,
    filters: spec.filters,
  };
  if (spec.breakdown !== undefined && spec.breakdown.property.length > 0) {
    normalized.breakdown = spec.breakdown;
  }
  return normalized;
}

export function normalizeRetentionSpec(spec: RetentionSpec): RetentionSpec {
  const normalized: RetentionSpec = {
    start_event: spec.start_event,
    date_range: spec.date_range,
    interval: spec.interval,
    periods: spec.periods,
  };
  if (spec.return_event !== undefined && spec.return_event.name.length > 0) {
    normalized.return_event = spec.return_event;
  }
  return normalized;
}
