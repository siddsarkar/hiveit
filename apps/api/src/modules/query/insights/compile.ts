import {
  bucketMsSql,
  type CompiledQuery,
  filtersSql,
  indent,
  joinConditions,
  MAX_RESULT_ROWS,
  personResolvedSql,
  propertyValueSql,
  type QueryParams,
  scopeConditions,
} from "../shared/sql.ts";
import type { ResolvedInsightsQuery } from "./spec.ts";

export { type CompiledQuery, MAX_RESULT_ROWS };

export function compileInsightsQuery(
  projectId: string,
  query: ResolvedInsightsQuery,
): CompiledQuery {
  const params: QueryParams = { row_limit: MAX_RESULT_ROWS };
  params.event_names = query.eventNames;
  const conditions = [
    ...scopeConditions({ projectId, from: query.from, to: query.to }, params),
    "event_name IN {event_names:Array(String)}",
    ...filtersSql(query.filters, "filter", params),
  ];
  const where = joinConditions(conditions);
  const bucket = bucketMsSql("timestamp", query.interval);

  const lines: string[] = [];
  let breakdownSql: string | null = null;
  if (query.breakdown !== null) {
    params.breakdown_property = query.breakdown.property;
    params.breakdown_limit = query.breakdown.limit;
    breakdownSql = propertyValueSql("breakdown_property");
    lines.push(
      "WITH top_breakdown_values AS (",
      `  SELECT ${breakdownSql} AS breakdown_value`,
      "  FROM events FINAL",
      `  WHERE ${joinConditions(conditions, "  ")}`,
      "  GROUP BY breakdown_value",
      "  ORDER BY count() DESC, breakdown_value ASC",
      "  LIMIT {breakdown_limit:UInt32}",
      ")",
    );
  }
  const groupBy =
    breakdownSql === null ? "bucket_ms, event_name" : "bucket_ms, event_name, breakdown_value";
  const orderBy =
    breakdownSql === null
      ? "bucket_ms ASC, event_name ASC"
      : "bucket_ms ASC, event_name ASC, breakdown_value ASC";
  const eventWhere =
    breakdownSql === null
      ? where
      : `${where}\n  AND ${breakdownSql} IN (SELECT breakdown_value FROM top_breakdown_values)`;
  const breakdownColumn = breakdownSql === null ? [] : [`  ${breakdownSql} AS breakdown_value,`];

  if (query.measure === "total") {
    lines.push(
      "SELECT",
      `  ${bucket} AS bucket_ms,`,
      "  event_name,",
      ...breakdownColumn,
      "  count() AS value",
      "FROM events FINAL",
      `WHERE ${eventWhere}`,
      `GROUP BY ${groupBy}`,
      `ORDER BY ${orderBy}`,
      "LIMIT {row_limit:UInt32}",
    );
    return { sql: lines.join("\n"), params };
  }

  // unique_users: resolve each event's distinct id to a person before counting.
  const innerSql = [
    "SELECT",
    `  ${bucket} AS bucket_ms,`,
    "  event_name,",
    ...breakdownColumn,
    "  distinct_id",
    "FROM events FINAL",
    `WHERE ${eventWhere}`,
  ].join("\n");
  const resolvedColumns = [
    "bucket_ms",
    "event_name",
    ...(breakdownSql === null ? [] : ["breakdown_value"]),
  ];
  lines.push(
    "SELECT",
    ...resolvedColumns.map((column) => `  ${column},`),
    "  uniqExact(person_key) AS value",
    "FROM (",
    indent(personResolvedSql(innerSql, resolvedColumns)),
    ")",
    `GROUP BY ${groupBy}`,
    `ORDER BY ${orderBy}`,
    "LIMIT {row_limit:UInt32}",
  );
  return { sql: lines.join("\n"), params };
}
