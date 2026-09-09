import { z } from "zod";
import {
  dateRangeSchema,
  eventNameSchema,
  type PropertyFilter,
  parseDateRange,
  propertyFiltersSchema,
  refineDateRange,
} from "../shared/schema.ts";

export const RETENTION_INTERVALS = ["day", "week", "month"] as const;
export type RetentionInterval = (typeof RETENTION_INTERVALS)[number];

export const MAX_RETENTION_PERIODS = 30;
export const DEFAULT_RETENTION_PERIODS = 7;

const retentionEventSchema = z.strictObject({
  name: eventNameSchema,
  filters: propertyFiltersSchema,
});

/** Public request body for POST /api/v1/query/retention. */
export const retentionQuerySchema = z
  .strictObject({
    /** Doing this in a period puts a user in that period's cohort. */
    start_event: retentionEventSchema,
    /** Doing this in a later period counts as returning. Defaults to the start event. */
    return_event: retentionEventSchema.optional(),
    date_range: dateRangeSchema,
    interval: z.enum(RETENTION_INTERVALS).default("day"),
    /** How many periods after the cohort period to report, including period 0. */
    periods: z.int().min(1).max(MAX_RETENTION_PERIODS).default(DEFAULT_RETENTION_PERIODS),
  })
  .superRefine((spec, ctx) => {
    refineDateRange(spec.date_range, ctx);
  });

export type RetentionQueryInput = z.input<typeof retentionQuerySchema>;
export type RetentionQuery = z.output<typeof retentionQuerySchema>;

export interface RetentionEvent {
  readonly name: string;
  readonly filters: readonly PropertyFilter[];
}

export interface ResolvedRetentionQuery {
  readonly startEvent: RetentionEvent;
  readonly returnEvent: RetentionEvent;
  readonly from: Date;
  readonly to: Date;
  readonly interval: RetentionInterval;
  readonly periods: number;
}

export function resolveRetentionQuery(query: RetentionQuery): ResolvedRetentionQuery {
  return {
    startEvent: query.start_event,
    returnEvent: query.return_event ?? query.start_event,
    ...parseDateRange(query.date_range),
    interval: query.interval,
    periods: query.periods,
  };
}

/** One cell from the store. `periodIndex` -1 carries the cohort size. */
export interface RetentionRow {
  readonly cohortMs: number;
  readonly periodIndex: number;
  readonly users: number;
}

export const retentionCohortSchema = z.object({
  cohort: z.iso.datetime(),
  /** Users in the cohort. */
  size: z.number(),
  /** Users returning in period 0, 1, ... `periods - 1` after the cohort period. */
  values: z.array(z.number()),
});

export const retentionResultSchema = z.object({
  interval: z.enum(RETENTION_INTERVALS),
  periods: z.number(),
  from: z.iso.datetime(),
  to: z.iso.datetime(),
  cohorts: z.array(retentionCohortSchema),
});

export type RetentionCohort = z.output<typeof retentionCohortSchema>;
export type RetentionResult = z.output<typeof retentionResultSchema>;
