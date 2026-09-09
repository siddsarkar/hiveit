import type { Interval, PropertyFilter } from "./schema.ts";

export type QueryParamValue = string | number | readonly string[];
export type QueryParams = Record<string, QueryParamValue>;

/** SQL with named ClickHouse query parameters (`{name:Type}`); values never enter the SQL text. */
export interface CompiledQuery {
  readonly sql: string;
  readonly params: Readonly<QueryParams>;
}

/** Hard cap on rows returned by one query, independent of spec limits. */
export const MAX_RESULT_ROWS = 100_000;

export const INTERVAL_SQL: Readonly<Record<Interval, string>> = {
  hour: "INTERVAL 1 HOUR",
  day: "INTERVAL 1 DAY",
  week: "INTERVAL 1 WEEK",
  month: "INTERVAL 1 MONTH",
};

/** Start of the interval containing `column`, as a DateTime64 in UTC. */
export function bucketSql(column: string, interval: Interval): string {
  return `toDateTime64(toStartOfInterval(${column}, ${INTERVAL_SQL[interval]}), 3, 'UTC')`;
}

/** Same bucket as epoch milliseconds, which JSON transports without precision loss. */
export function bucketMsSql(column: string, interval: Interval): string {
  return `toUnixTimestamp64Milli(${bucketSql(column, interval)})`;
}

/**
 * A property value as text: strings unquoted, everything else as raw JSON
 * (`42`, `true`) and the empty string when the key is absent. `paramName`
 * must name a String parameter holding the top-level property key.
 */
export function propertyValueSql(paramName: string): string {
  const key = `{${paramName}:String}`;
  return `if(JSONType(properties, ${key}) = 'String', JSONExtractString(properties, ${key}), JSONExtractRaw(properties, ${key}))`;
}

type ComparisonOperator = Extract<PropertyFilter, { value: string }>["operator"];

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

/** One filter as a condition; registers its parameters under `prefix`. */
export function filterSql(filter: PropertyFilter, prefix: string, params: QueryParams): string {
  const propertyParam = `${prefix}_property`;
  params[propertyParam] = filter.property;
  if (!("value" in filter)) {
    const presence = `JSONHas(properties, {${propertyParam}:String})`;
    return filter.operator === "is_set" ? presence : `NOT ${presence}`;
  }
  const valueParam = `${prefix}_value`;
  params[valueParam] = filter.value;
  return comparisonSql(filter.operator, propertyValueSql(propertyParam), valueParam);
}

export function filtersSql(
  filters: readonly PropertyFilter[],
  prefix: string,
  params: QueryParams,
): string[] {
  return filters.map((filter, index) => filterSql(filter, `${prefix}_${index}`, params));
}

export interface ScopeInput {
  readonly projectId: string;
  readonly from: Date;
  readonly to: Date;
}

/**
 * Tenant and time-range conditions. Registers `project_id`, `<prefix>from_ms`
 * and `<prefix>to_ms`; the prefix lets one query scope two event sets.
 */
export function scopeConditions(scope: ScopeInput, params: QueryParams, prefix = ""): string[] {
  params.project_id = scope.projectId;
  params[`${prefix}from_ms`] = scope.from.getTime();
  params[`${prefix}to_ms`] = scope.to.getTime();
  return [
    "project_id = {project_id:UUID}",
    `timestamp >= fromUnixTimestamp64Milli({${prefix}from_ms:Int64}, 'UTC')`,
    `timestamp < fromUnixTimestamp64Milli({${prefix}to_ms:Int64}, 'UTC')`,
  ];
}

export function joinConditions(conditions: readonly string[], indent = ""): string {
  return conditions.join(`\n${indent}  AND `);
}

/**
 * A user is a person where one is known, else the raw distinct id. The
 * prefixes keep the two namespaces apart. Expects the event side aliased `e`
 * and the mapping side `m`; an unmatched LEFT JOIN row has an empty distinct_id.
 */
export const PERSON_KEY_SQL =
  "if(empty(m.distinct_id), concat('d:', e.distinct_id), concat('p:', toString(m.person_id)))";

const MAPPING_SUBQUERY_SQL = [
  "  SELECT distinct_id, argMax(person_id, version) AS person_id",
  "  FROM person_distinct_ids",
  "  WHERE project_id = {project_id:UUID}",
  "  GROUP BY distinct_id",
].join("\n");

/**
 * Wraps a query over `events` that selects `distinct_id` plus `columns`, adding
 * `person_key` resolved through the mirrored person mapping.
 */
export function personResolvedSql(innerSql: string, columns: readonly string[]): string {
  const selected = [...columns.map((column) => `e.${column}`), `${PERSON_KEY_SQL} AS person_key`];
  return [
    `SELECT ${selected.join(", ")}`,
    "FROM (",
    indent(innerSql),
    ") AS e",
    "LEFT JOIN (",
    MAPPING_SUBQUERY_SQL,
    ") AS m ON e.distinct_id = m.distinct_id",
  ].join("\n");
}

export function indent(sql: string, spaces = 2): string {
  const padding = " ".repeat(spaces);
  return sql
    .split("\n")
    .map((line) => (line.length > 0 ? padding + line : line))
    .join("\n");
}
