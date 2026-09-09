import { z } from "zod";

export const INTERVALS = ["hour", "day", "week", "month"] as const;
export type Interval = (typeof INTERVALS)[number];

export const MAX_FILTERS = 20;
export const MAX_DATE_RANGE_DAYS = 366;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const eventNameSchema = z.string().min(1).max(200);
export const propertyNameSchema = z.string().min(1).max(200);

export const propertyFilterSchema = z.discriminatedUnion("operator", [
  z.strictObject({
    property: propertyNameSchema,
    operator: z.enum(["eq", "neq", "contains", "not_contains"]),
    value: z.string().max(1000),
  }),
  z.strictObject({
    property: propertyNameSchema,
    operator: z.enum(["is_set", "is_not_set"]),
  }),
]);

export type PropertyFilter = z.output<typeof propertyFilterSchema>;

export const propertyFiltersSchema = z.array(propertyFilterSchema).max(MAX_FILTERS).default([]);

/** `to` is exclusive. */
export const dateRangeSchema = z.strictObject({
  from: z.iso.datetime({ offset: true }),
  to: z.iso.datetime({ offset: true }),
});

export type DateRangeInput = z.output<typeof dateRangeSchema>;

export interface DateRange {
  readonly from: Date;
  readonly to: Date;
}

export function parseDateRange(range: DateRangeInput): DateRange {
  return { from: new Date(range.from), to: new Date(range.to) };
}

/**
 * Shared refinement for every query: a non-empty range of at most a year.
 * Returns false (after reporting) so callers can skip dependent checks.
 */
export function refineDateRange(range: DateRangeInput, ctx: z.RefinementCtx): boolean {
  const { from, to } = parseDateRange(range);
  if (to.getTime() <= from.getTime()) {
    ctx.addIssue({
      code: "custom",
      path: ["date_range", "to"],
      message: "date_range.to must be after date_range.from",
    });
    return false;
  }
  if (to.getTime() - from.getTime() > MAX_DATE_RANGE_DAYS * MS_PER_DAY) {
    ctx.addIssue({
      code: "custom",
      path: ["date_range"],
      message: `date_range may span at most ${MAX_DATE_RANGE_DAYS} days`,
    });
    return false;
  }
  return true;
}
