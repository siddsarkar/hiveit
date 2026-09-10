import { enumerateBuckets } from "../shared/buckets.ts";
import type { ResolvedRetentionQuery, RetentionResult, RetentionRow } from "./spec.ts";

const SIZE_PERIOD_INDEX = -1;

interface Cell {
  readonly cohort: Date;
  size: number;
  readonly values: number[];
}

/**
 * Turns sparse (cohort, period, users) cells into a dense grid: one row per
 * cohort period in the range (zero-filled), each with its size and `periods`
 * values. Cohorts are ordered oldest first.
 */
export function assembleRetentionResult(
  query: ResolvedRetentionQuery,
  rows: readonly RetentionRow[],
): RetentionResult {
  const cells = enumerateBuckets(query.from, query.to, query.interval).map(
    (cohort): Cell => ({ cohort, size: 0, values: new Array<number>(query.periods).fill(0) }),
  );
  const byCohort = new Map(cells.map((cell) => [cell.cohort.getTime(), cell]));

  for (const row of rows) {
    const cell = byCohort.get(row.cohortMs);
    if (cell === undefined) {
      throw new Error(
        `Retention row cohort ${row.cohortMs} does not align with the requested ${query.interval} cohorts`,
      );
    }
    if (row.periodIndex === SIZE_PERIOD_INDEX) {
      cell.size = row.users;
    } else if (
      !Number.isInteger(row.periodIndex) ||
      row.periodIndex < 0 ||
      row.periodIndex >= query.periods
    ) {
      throw new Error(`Retention row period ${row.periodIndex} is outside 0..${query.periods - 1}`);
    } else {
      cell.values[row.periodIndex] = row.users;
    }
  }

  return {
    interval: query.interval,
    periods: query.periods,
    from: query.from.toISOString(),
    to: query.to.toISOString(),
    cohorts: cells.map((cell) => ({
      cohort: cell.cohort.toISOString(),
      size: cell.size,
      values: cell.values,
    })),
  };
}
