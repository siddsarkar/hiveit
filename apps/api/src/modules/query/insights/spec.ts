import { z } from "zod";
import { countBuckets } from "./buckets.ts";

export const INTERVALS = ["hour", "day", "week", "month"] as const;
export type Interval = (typeof INTERVALS)[number];

export const MEASURES = ["total", "unique_users"] as const;
export type Measure = (typeof MEASURES)[number];

export const MAX_SERIES_EVENTS = 10;
export const MAX_FILTERS = 20;
export const MAX_DATE_RANGE_DAYS = 366;
/** Caps response size: roughly 83 days hourly; day/week/month never hit it within the range cap. */
export const MAX_BUCKETS = 2000;
export const DEFAULT_BREAKDOWN_LIMIT = 25;
export const MAX_BREAKDOWN_LIMIT = 100;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

const propertyName = z.string().min(1).max(200);

const propertyFilterSchema = z.discriminatedUnion("operator", [
  z.strictObject({
    property: propertyName,
    operator: z.enum(["eq", "neq", "contains", "not_contains"]),
    value: z.string().max(1000),
  }),
  z.strictObject({
    property: propertyName,
    operator: z.enum(["is_set", "is_not_set"]),
  }),
]);

export type PropertyFilter = z.output<typeof propertyFilterSchema>;

/** Public request body for POST /api/v1/query/insights. */
export const insightsQuerySchema = z
  .strictObject({
    events: z
      .array(z.strictObject({ name: z.string().min(1).max(200) }))
      .min(1)
      .max(MAX_SERIES_EVENTS),
    date_range: z.strictObject({
      from: z.iso.datetime({ offset: true }),
      /** Exclusive upper bound. */
      to: z.iso.datetime({ offset: true }),
    }),
    interval: z.enum(INTERVALS).default("day"),
    measure: z.enum(MEASURES).default("total"),
    breakdown: z
      .strictObject({
        property: propertyName,
        /** Only the most frequent values (by event volume) are returned. */
        limit: z.int().min(1).max(MAX_BREAKDOWN_LIMIT).default(DEFAULT_BREAKDOWN_LIMIT),
      })
      .optional(),
    filters: z.array(propertyFilterSchema).max(MAX_FILTERS).default([]),
  })
  .superRefine((spec, ctx) => {
    const from = new Date(spec.date_range.from);
    const to = new Date(spec.date_range.to);
    if (to.getTime() <= from.getTime()) {
      ctx.addIssue({
        code: "custom",
        path: ["date_range", "to"],
        message: "date_range.to must be after date_range.from",
      });
      return;
    }
    if (to.getTime() - from.getTime() > MAX_DATE_RANGE_DAYS * MS_PER_DAY) {
      ctx.addIssue({
        code: "custom",
        path: ["date_range"],
        message: `date_range may span at most ${MAX_DATE_RANGE_DAYS} days`,
      });
      return;
    }
    if (countBuckets(from, to, spec.interval) > MAX_BUCKETS) {
      ctx.addIssue({
        code: "custom",
        path: ["interval"],
        message: `date_range at this interval exceeds ${MAX_BUCKETS} buckets; use a coarser interval`,
      });
    }
  });

export type InsightsQueryInput = z.input<typeof insightsQuerySchema>;
export type InsightsQuery = z.output<typeof insightsQuerySchema>;

/** The validated query with dates parsed; what the compiler and assembler consume. */
export interface ResolvedInsightsQuery {
  readonly eventNames: readonly string[];
  readonly from: Date;
  readonly to: Date;
  readonly interval: Interval;
  readonly measure: Measure;
  readonly breakdown: { readonly property: string; readonly limit: number } | null;
  readonly filters: readonly PropertyFilter[];
}

export function resolveInsightsQuery(query: InsightsQuery): ResolvedInsightsQuery {
  return {
    eventNames: query.events.map((event) => event.name),
    from: new Date(query.date_range.from),
    to: new Date(query.date_range.to),
    interval: query.interval,
    measure: query.measure,
    breakdown: query.breakdown ?? null,
    filters: query.filters,
  };
}

/** One aggregated row from the store: a (bucket, event, breakdown) cell. */
export interface InsightsRow {
  readonly bucketMs: number;
  readonly eventName: string;
  readonly breakdownValue: string | null;
  readonly value: number;
}

export const insightsPointSchema = z.object({
  bucket: z.iso.datetime(),
  value: z.number(),
});

export const insightsSeriesSchema = z.object({
  event: z.string(),
  breakdown_value: z.string().nullable(),
  total: z.number(),
  data: z.array(insightsPointSchema),
});

export const insightsResultSchema = z.object({
  interval: z.enum(INTERVALS),
  measure: z.enum(MEASURES),
  from: z.iso.datetime(),
  to: z.iso.datetime(),
  buckets: z.array(z.iso.datetime()),
  series: z.array(insightsSeriesSchema),
});

export type InsightsPoint = z.output<typeof insightsPointSchema>;
export type InsightsSeries = z.output<typeof insightsSeriesSchema>;
export type InsightsResult = z.output<typeof insightsResultSchema>;
