import { z } from "zod";
import { countBuckets } from "../shared/buckets.ts";
import {
  dateRangeSchema,
  eventNameSchema,
  INTERVALS,
  type Interval,
  type PropertyFilter,
  parseDateRange,
  propertyFiltersSchema,
  propertyNameSchema,
  refineDateRange,
} from "../shared/schema.ts";

export { INTERVALS, type Interval, type PropertyFilter };

export const MEASURES = ["total", "unique_users"] as const;
export type Measure = (typeof MEASURES)[number];

export const MAX_SERIES_EVENTS = 10;
/** Caps response size: roughly 83 days hourly; day/week/month never hit it within the range cap. */
export const MAX_BUCKETS = 2000;
export const DEFAULT_BREAKDOWN_LIMIT = 25;
export const MAX_BREAKDOWN_LIMIT = 100;

/** Public request body for POST /api/v1/query/insights. */
export const insightsQuerySchema = z
  .strictObject({
    events: z
      .array(z.strictObject({ name: eventNameSchema }))
      .min(1)
      .max(MAX_SERIES_EVENTS),
    date_range: dateRangeSchema,
    interval: z.enum(INTERVALS).default("day"),
    measure: z.enum(MEASURES).default("total"),
    breakdown: z
      .strictObject({
        property: propertyNameSchema,
        /** Only the most frequent values (by event volume) are returned. */
        limit: z.int().min(1).max(MAX_BREAKDOWN_LIMIT).default(DEFAULT_BREAKDOWN_LIMIT),
      })
      .optional(),
    filters: propertyFiltersSchema,
  })
  .superRefine((spec, ctx) => {
    if (!refineDateRange(spec.date_range, ctx)) {
      return;
    }
    const { from, to } = parseDateRange(spec.date_range);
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
    ...parseDateRange(query.date_range),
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
