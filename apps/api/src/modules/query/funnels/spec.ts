import { z } from "zod";
import {
  dateRangeSchema,
  eventNameSchema,
  type PropertyFilter,
  parseDateRange,
  propertyFiltersSchema,
  refineDateRange,
} from "../shared/schema.ts";

export const MIN_FUNNEL_STEPS = 2;
export const MAX_FUNNEL_STEPS = 10;
export const CONVERSION_WINDOW_UNITS = ["minute", "hour", "day", "week"] as const;
export type ConversionWindowUnit = (typeof CONVERSION_WINDOW_UNITS)[number];
export const MAX_CONVERSION_WINDOW_DAYS = 90;

const MS_PER_UNIT: Readonly<Record<ConversionWindowUnit, number>> = {
  minute: 60 * 1000,
  hour: 60 * 60 * 1000,
  day: 24 * 60 * 60 * 1000,
  week: 7 * 24 * 60 * 60 * 1000,
};

export const funnelStepSchema = z.strictObject({
  name: eventNameSchema,
  filters: propertyFiltersSchema,
});

/** Public request body for POST /api/v1/query/funnels. */
export const funnelQuerySchema = z
  .strictObject({
    /** In order: a user converts by doing these events in sequence (other events in between are fine). */
    steps: z.array(funnelStepSchema).min(MIN_FUNNEL_STEPS).max(MAX_FUNNEL_STEPS),
    date_range: dateRangeSchema,
    /** How long after the first step the last step must happen. */
    conversion_window: z
      .strictObject({
        value: z.int().min(1),
        unit: z.enum(CONVERSION_WINDOW_UNITS),
      })
      .default({ value: 7, unit: "day" }),
  })
  .superRefine((spec, ctx) => {
    refineDateRange(spec.date_range, ctx);
    const windowMs = spec.conversion_window.value * MS_PER_UNIT[spec.conversion_window.unit];
    if (windowMs > MAX_CONVERSION_WINDOW_DAYS * MS_PER_UNIT.day) {
      ctx.addIssue({
        code: "custom",
        path: ["conversion_window"],
        message: `conversion_window may be at most ${MAX_CONVERSION_WINDOW_DAYS} days`,
      });
    }
  });

export type FunnelQueryInput = z.input<typeof funnelQuerySchema>;
export type FunnelQuery = z.output<typeof funnelQuerySchema>;

export interface FunnelStep {
  readonly name: string;
  readonly filters: readonly PropertyFilter[];
}

export interface ResolvedFunnelQuery {
  readonly steps: readonly FunnelStep[];
  readonly from: Date;
  readonly to: Date;
  readonly conversionWindowMs: number;
}

export function resolveFunnelQuery(query: FunnelQuery): ResolvedFunnelQuery {
  return {
    steps: query.steps,
    ...parseDateRange(query.date_range),
    conversionWindowMs: query.conversion_window.value * MS_PER_UNIT[query.conversion_window.unit],
  };
}

/** One row from the store: how many users got exactly this far (1-based step index). */
export interface FunnelRow {
  readonly level: number;
  readonly users: number;
}

export const funnelStepResultSchema = z.object({
  name: z.string(),
  /** Users who reached this step (in order, within the window). */
  count: z.number(),
  /** Relative to the first step, 0..1. */
  conversion_rate: z.number(),
  /** Relative to the previous step, 0..1. */
  step_conversion_rate: z.number(),
  /** Users lost between the previous step and this one. */
  drop_off: z.number(),
});

export const funnelResultSchema = z.object({
  from: z.iso.datetime(),
  to: z.iso.datetime(),
  conversion_window_seconds: z.number(),
  steps: z.array(funnelStepResultSchema),
});

export type FunnelStepResult = z.output<typeof funnelStepResultSchema>;
export type FunnelResult = z.output<typeof funnelResultSchema>;
