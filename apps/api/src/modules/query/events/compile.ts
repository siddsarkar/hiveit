import { type CompiledQuery, joinConditions, type QueryParams } from "../shared/sql.ts";
import { MAX_EVENT_NAMES, type ResolvedListEventsQuery } from "./spec.ts";

/** Newest events first, optionally narrowed to one event name and/or distinct id. */
export function compileListEventsQuery(
  projectId: string,
  query: ResolvedListEventsQuery,
): CompiledQuery {
  const params: QueryParams = { project_id: projectId, limit: query.limit };
  const conditions = ["project_id = {project_id:UUID}"];
  if (query.eventName !== null) {
    params.event_name = query.eventName;
    conditions.push("event_name = {event_name:String}");
  }
  if (query.distinctId !== null) {
    params.distinct_id = query.distinctId;
    conditions.push("distinct_id = {distinct_id:String}");
  }
  if (query.before !== null) {
    params.before_ms = query.before.getTime();
    conditions.push("timestamp < fromUnixTimestamp64Milli({before_ms:Int64}, 'UTC')");
  }
  const sql = [
    "SELECT",
    "  toString(event_id) AS event_id,",
    "  event_name,",
    "  distinct_id,",
    "  toUnixTimestamp64Milli(timestamp) AS timestamp_ms,",
    "  properties",
    "FROM events FINAL",
    `WHERE ${joinConditions(conditions)}`,
    "ORDER BY timestamp DESC, event_id ASC",
    "LIMIT {limit:UInt32}",
  ].join("\n");
  return { sql, params };
}

/** Distinct event names seen since `since`, most frequent first. */
export function compileEventNamesQuery(projectId: string, since: Date): CompiledQuery {
  const params: QueryParams = {
    project_id: projectId,
    since_ms: since.getTime(),
    limit: MAX_EVENT_NAMES,
  };
  const sql = [
    "SELECT",
    "  event_name,",
    "  count() AS count,",
    "  toUnixTimestamp64Milli(max(timestamp)) AS last_seen_ms",
    "FROM events FINAL",
    "WHERE project_id = {project_id:UUID}",
    "  AND timestamp >= fromUnixTimestamp64Milli({since_ms:Int64}, 'UTC')",
    "GROUP BY event_name",
    "ORDER BY count DESC, event_name ASC",
    "LIMIT {limit:UInt32}",
  ].join("\n");
  return { sql, params };
}
