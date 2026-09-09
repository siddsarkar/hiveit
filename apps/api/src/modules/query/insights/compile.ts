import type { Interval, PropertyFilter, ResolvedInsightsQuery } from "./spec.ts";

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

/**
 * A user is a person where one is known, else the raw distinct id. The
 * prefixes keep the two namespaces apart. `m` is the mapping join alias;
 * an unmatched LEFT JOIN row has an empty distinct_id.
 */
const PERSON_KEY_SQL =
  "if(empty(m.distinct_id), concat('d:', e.distinct_id), concat('p:', toString(m.person_id)))";

const MAPPING_SUBQUERY_SQL = [
  "  SELECT distinct_id, argMax(person_id, version) AS person_id",
  "  FROM person_distinct_ids",
  "  WHERE project_id = {project_id:UUID}",
  "  GROUP BY distinct_id",
].join("\n");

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
      `  WHERE ${where}`,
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
      `  ${bucketSql} AS bucket_ms,`,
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
  lines.push(
    "SELECT",
    "  bucket_ms,",
    "  event_name,",
    ...(breakdownSql === null ? [] : ["  breakdown_value,"]),
    `  uniqExact(${PERSON_KEY_SQL}) AS value`,
    "FROM (",
    "  SELECT",
    `    ${bucketSql} AS bucket_ms,`,
    "    event_name,",
    ...breakdownColumn.map((line) => `  ${line}`),
    "    distinct_id",
    "  FROM events FINAL",
    `  WHERE ${eventWhere.replaceAll("\n", "\n  ")}`,
    ") AS e",
    "LEFT JOIN (",
    MAPPING_SUBQUERY_SQL,
    ") AS m ON e.distinct_id = m.distinct_id",
    `GROUP BY ${groupBy}`,
    `ORDER BY ${orderBy}`,
    "LIMIT {row_limit:UInt32}",
  );
  return { sql: lines.join("\n"), params };
}
