import {
  type CompiledQuery,
  filtersSql,
  indent,
  joinConditions,
  personResolvedSql,
  type QueryParams,
  scopeConditions,
} from "../shared/sql.ts";
import type { ResolvedFunnelQuery } from "./spec.ts";

/**
 * Ordered funnel via ClickHouse's `windowFunnel`: per person, the deepest
 * step reached with the steps in order (other events in between are allowed)
 * and the whole chain inside the conversion window after the first step.
 * Returns one row per level: how many users stopped exactly there.
 */
export function compileFunnelQuery(projectId: string, query: ResolvedFunnelQuery): CompiledQuery {
  const params: QueryParams = {
    window_ms: query.conversionWindowMs,
    step_names: query.steps.map((step) => step.name),
  };
  const scope = scopeConditions({ projectId, from: query.from, to: query.to }, params);
  const stepConditions = query.steps.map((step, index) => {
    const nameParam = `step_${index}_name`;
    params[nameParam] = step.name;
    const conditions = [
      `event_name = {${nameParam}:String}`,
      ...filtersSql(step.filters, `step_${index}_filter`, params),
    ];
    return `(${conditions.join(" AND ")})`;
  });

  const innerSql = [
    "SELECT timestamp, event_name, properties, distinct_id",
    "FROM events FINAL",
    `WHERE ${joinConditions([...scope, "event_name IN {step_names:Array(String)}"])}`,
  ].join("\n");

  const sql = [
    "SELECT level, count() AS users",
    "FROM (",
    "  SELECT",
    "    person_key,",
    `    windowFunnel({window_ms:UInt64})(toUInt64(toUnixTimestamp64Milli(timestamp)), ${stepConditions.join(", ")}) AS level`,
    "  FROM (",
    indent(personResolvedSql(innerSql, ["timestamp", "event_name", "properties"]), 4),
    "  )",
    "  GROUP BY person_key",
    ")",
    "WHERE level > 0",
    "GROUP BY level",
    "ORDER BY level ASC",
  ].join("\n");
  return { sql, params };
}
