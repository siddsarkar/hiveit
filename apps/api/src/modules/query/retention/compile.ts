import { addIntervals } from "../shared/buckets.ts";
import {
  bucketSql,
  type CompiledQuery,
  filtersSql,
  indent,
  joinConditions,
  personResolvedSql,
  type QueryParams,
  scopeConditions,
} from "../shared/sql.ts";
import type { ResolvedRetentionQuery, RetentionEvent, RetentionInterval } from "./spec.ts";

/** Periods between two bucket starts. Buckets are aligned, so day arithmetic is exact for weeks. */
function periodIndexSql(interval: RetentionInterval, cohort: string, period: string): string {
  switch (interval) {
    case "day":
      return `dateDiff('day', ${cohort}, ${period})`;
    case "week":
      return `intDiv(dateDiff('day', ${cohort}, ${period}), 7)`;
    case "month":
      return `dateDiff('month', ${cohort}, ${period})`;
  }
}

interface PersonPeriodsInput {
  readonly projectId: string;
  readonly event: RetentionEvent;
  readonly prefix: string;
  readonly alias: string;
  readonly interval: RetentionInterval;
  readonly from: Date;
  readonly to: Date;
}

/** Distinct (person, period) pairs in which the event happened. */
function personPeriodsSql(input: PersonPeriodsInput, params: QueryParams): string {
  const nameParam = `${input.prefix}_name`;
  params[nameParam] = input.event.name;
  const inner = [
    "SELECT timestamp, distinct_id",
    "FROM events FINAL",
    `WHERE ${joinConditions([
      ...scopeConditions(
        { projectId: input.projectId, from: input.from, to: input.to },
        params,
        `${input.prefix}_`,
      ),
      `event_name = {${nameParam}:String}`,
      ...filtersSql(input.event.filters, `${input.prefix}_filter`, params),
    ])}`,
  ].join("\n");
  return [
    `SELECT person_key, ${bucketSql("timestamp", input.interval)} AS ${input.alias}`,
    "FROM (",
    indent(personResolvedSql(inner, ["timestamp"])),
    ")",
    `GROUP BY person_key, ${input.alias}`,
  ].join("\n");
}

/**
 * Cohort grid: users are grouped by the period they did the start event in,
 * and counted again for each later period they did the return event in.
 * Rows carry (cohort, period index, users); period index -1 is the cohort
 * size. Return events are scanned `periods` intervals past the range end so
 * the last cohort's later periods are complete.
 */
export function compileRetentionQuery(
  projectId: string,
  query: ResolvedRetentionQuery,
): CompiledQuery {
  const params: QueryParams = { periods: query.periods };
  const cohorts = personPeriodsSql(
    {
      projectId,
      event: query.startEvent,
      prefix: "start",
      alias: "cohort",
      interval: query.interval,
      from: query.from,
      to: query.to,
    },
    params,
  );
  const revisits = personPeriodsSql(
    {
      projectId,
      event: query.returnEvent,
      prefix: "return",
      alias: "period",
      interval: query.interval,
      from: query.from,
      to: addIntervals(query.to, query.interval, query.periods),
    },
    params,
  );
  const periodIndex = periodIndexSql(query.interval, "c.cohort", "r.period");

  const sql = [
    "WITH",
    "  cohorts AS (",
    indent(cohorts, 4),
    "  ),",
    "  revisits AS (",
    indent(revisits, 4),
    "  )",
    "SELECT cohort_ms, period_index, count() AS users",
    "FROM (",
    "  SELECT",
    "    toUnixTimestamp64Milli(c.cohort) AS cohort_ms,",
    `    ${periodIndex} AS period_index,`,
    "    c.person_key",
    "  FROM cohorts AS c",
    "  INNER JOIN revisits AS r ON c.person_key = r.person_key",
    "  WHERE r.period >= c.cohort",
    `    AND ${periodIndex} < {periods:UInt32}`,
    "  GROUP BY cohort_ms, period_index, c.person_key",
    ")",
    "GROUP BY cohort_ms, period_index",
    "UNION ALL",
    "SELECT toUnixTimestamp64Milli(cohort) AS cohort_ms, -1 AS period_index, count() AS users",
    "FROM cohorts",
    "GROUP BY cohort_ms",
  ].join("\n");
  return { sql, params };
}
