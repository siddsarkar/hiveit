import type { Interval, Measure, PropertyFilter, ResolvedInsightsQuery } from "./spec.ts";

export type QueryParamValue = string | number | readonly string[];

/** SQL with named ClickHouse query parameters (`{name:Type}`); values never enter the SQL text. */
export interface CompiledQuery {
  readonly sql: string;
  readonly params: Readonly<Record<string, QueryParamValue>>;
}

/** Hard cap on rows returned by one insights query, independent of spec limits. */
export const MAX_RESULT_ROWS = 100_000;

const INTERVAL_SQL: Readonly<Record<Interval, string>> = {
  hour: "INTERVAL 1 HOUR",
  day: "INTERVAL 1 DAY",
  week: "INTERVAL 1 WEEK",
  month: "INTERVAL 1 MONTH",
};

const MEASURE_SQL: Readonly<Record<Measure, string>> = {
  total: "count()",
  unique_users: "uniqExact(distinct_id)",
};

type ComparisonOperator = Extract<PropertyFilter, { value: string }>["operator"];

/**
 * A property value as text: strings unquoted, everything else as raw JSON
 * (`42`, `true`) and the empty string when the key is absent. `paramName`
 * must name a String parameter holding the top-level property key.
 */
function propertyValueSql(paramName: string): string {
  const key = `{${paramName}:String}`;
  return `if(JSONType(properties, ${key}) = 'String', JSONExtractString(properties, ${key}), JSONExtractRaw(properties, ${key}))`;
}

function comparisonSql(operator: ComparisonOperator, valueSql: string, valueParam: string): string {
  const param = `{${valueParam}:String}`;
  switch (operator) {
    case "eq":
      return `${valueSql} = ${param}`;
    case "neq":
      return `${valueSql} != ${param}`;
    case "contains":
      return `positionCaseInsensitive(${valueSql}, ${param}) > 0`;
    case "not_contains":
      return `positionCaseInsensitive(${valueSql}, ${param}) = 0`;
  }
}

function filterSql(
  filter: PropertyFilter,
  index: number,
  params: Record<string, QueryParamValue>,
): string {
  const propertyParam = `filter_${index}_property`;
  params[propertyParam] = filter.property;
  if (!("value" in filter)) {
    const presence = `JSONHas(properties, {${propertyParam}:String})`;
    return filter.operator === "is_set" ? presence : `NOT ${presence}`;
  }
  const valueParam = `filter_${index}_value`;
  params[valueParam] = filter.value;
  return comparisonSql(filter.operator, propertyValueSql(propertyParam), valueParam);
}

export function compileInsightsQuery(
  projectId: string,
  query: ResolvedInsightsQuery,
): CompiledQuery {
  const params: Record<string, QueryParamValue> = {
    project_id: projectId,
    event_names: query.eventNames,
    from_ms: query.from.getTime(),
    to_ms: query.to.getTime(),
    row_limit: MAX_RESULT_ROWS,
  };
  const conditions = [
    "project_id = {project_id:UUID}",
    "event_name IN {event_names:Array(String)}",
    "timestamp >= fromUnixTimestamp64Milli({from_ms:Int64}, 'UTC')",
    "timestamp < fromUnixTimestamp64Milli({to_ms:Int64}, 'UTC')",
    ...query.filters.map((filter, index) => filterSql(filter, index, params)),
  ];
  const where = conditions.join("\n  AND ");
  const bucketSql = `toUnixTimestamp64Milli(toDateTime64(toStartOfInterval(timestamp, ${INTERVAL_SQL[query.interval]}), 3, 'UTC'))`;
  const measureSql = MEASURE_SQL[query.measure];

  if (query.breakdown === null) {
    const sql = [
      "SELECT",
      `  ${bucketSql} AS bucket_ms,`,
      "  event_name,",
      `  ${measureSql} AS value`,
      "FROM events FINAL",
      `WHERE ${where}`,
      "GROUP BY bucket_ms, event_name",
      "ORDER BY bucket_ms ASC, event_name ASC",
      "LIMIT {row_limit:UInt32}",
    ].join("\n");
    return { sql, params };
  }

  params.breakdown_property = query.breakdown.property;
  params.breakdown_limit = query.breakdown.limit;
  const breakdownSql = propertyValueSql("breakdown_property");
  const sql = [
    "WITH top_breakdown_values AS (",
    `  SELECT ${breakdownSql} AS breakdown_value`,
    "  FROM events FINAL",
    `  WHERE ${where}`,
    "  GROUP BY breakdown_value",
    "  ORDER BY count() DESC, breakdown_value ASC",
    "  LIMIT {breakdown_limit:UInt32}",
    ")",
    "SELECT",
    `  ${bucketSql} AS bucket_ms,`,
    "  event_name,",
    `  ${breakdownSql} AS breakdown_value,`,
    `  ${measureSql} AS value`,
    "FROM events FINAL",
    `WHERE ${where}`,
    `  AND ${breakdownSql} IN (SELECT breakdown_value FROM top_breakdown_values)`,
    "GROUP BY bucket_ms, event_name, breakdown_value",
    "ORDER BY bucket_ms ASC, event_name ASC, breakdown_value ASC",
    "LIMIT {row_limit:UInt32}",
  ].join("\n");
  return { sql, params };
}
