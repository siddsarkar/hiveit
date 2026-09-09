import { enumerateBuckets } from "../shared/buckets.ts";
import type { InsightsResult, InsightsRow, InsightsSeries, ResolvedInsightsQuery } from "./spec.ts";

interface SeriesAccumulator {
  readonly event: string;
  readonly breakdownValue: string | null;
  readonly values: number[];
  total: number;
}

/** Unambiguous even when names contain any separator character. */
function seriesKey(event: string, breakdownValue: string | null): string {
  return JSON.stringify([event, breakdownValue]);
}

/**
 * Turns sparse aggregated rows into dense series: every bucket in the range is
 * present (zero-filled), ordered by the query's event order and then by volume.
 * Without a breakdown every requested event yields a series even when it has
 * no rows; with a breakdown only observed values do.
 */
export function assembleInsightsResult(
  query: ResolvedInsightsQuery,
  rows: readonly InsightsRow[],
): InsightsResult {
  const buckets = enumerateBuckets(query.from, query.to, query.interval);
  const bucketIndex = new Map(buckets.map((bucket, index) => [bucket.getTime(), index]));
  const series = new Map<string, SeriesAccumulator>();

  if (query.breakdown === null) {
    for (const event of query.eventNames) {
      series.set(seriesKey(event, null), {
        event,
        breakdownValue: null,
        values: new Array<number>(buckets.length).fill(0),
        total: 0,
      });
    }
  }

  for (const row of rows) {
    const index = bucketIndex.get(row.bucketMs);
    if (index === undefined) {
      throw new Error(
        `Insights row bucket ${row.bucketMs} does not align with the requested ${query.interval} buckets`,
      );
    }
    const key = seriesKey(row.eventName, row.breakdownValue);
    let accumulator = series.get(key);
    if (accumulator === undefined) {
      accumulator = {
        event: row.eventName,
        breakdownValue: row.breakdownValue,
        values: new Array<number>(buckets.length).fill(0),
        total: 0,
      };
      series.set(key, accumulator);
    }
    accumulator.values[index] = row.value;
    accumulator.total += row.value;
  }

  const eventOrder = new Map(query.eventNames.map((name, index) => [name, index]));
  const ordered = [...series.values()].sort((a, b) => {
    const byEvent = (eventOrder.get(a.event) ?? 0) - (eventOrder.get(b.event) ?? 0);
    if (byEvent !== 0) {
      return byEvent;
    }
    if (a.total !== b.total) {
      return b.total - a.total;
    }
    return (a.breakdownValue ?? "").localeCompare(b.breakdownValue ?? "");
  });

  const bucketIso = buckets.map((bucket) => bucket.toISOString());
  const toSeries = (accumulator: SeriesAccumulator): InsightsSeries => ({
    event: accumulator.event,
    breakdown_value: accumulator.breakdownValue,
    total: accumulator.total,
    data: bucketIso.map((bucket, index) => ({ bucket, value: accumulator.values[index] ?? 0 })),
  });

  return {
    interval: query.interval,
    measure: query.measure,
    from: query.from.toISOString(),
    to: query.to.toISOString(),
    buckets: bucketIso,
    series: ordered.map(toSeries),
  };
}
