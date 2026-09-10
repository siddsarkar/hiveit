import type { ClickHouseClient } from "@clickhouse/client";
import { z } from "zod";
import { compileEventNamesQuery, compileListEventsQuery } from "../query/events/compile.ts";
import type {
  EventNameRow,
  ResolvedListEventsQuery,
  StoredEventRow,
} from "../query/events/spec.ts";
import { compileFunnelQuery } from "../query/funnels/compile.ts";
import type { FunnelRow, ResolvedFunnelQuery } from "../query/funnels/spec.ts";
import { compileInsightsQuery } from "../query/insights/compile.ts";
import type { InsightsRow, ResolvedInsightsQuery } from "../query/insights/spec.ts";
import { compileRetentionQuery } from "../query/retention/compile.ts";
import type { ResolvedRetentionQuery, RetentionRow } from "../query/retention/spec.ts";
import type { CompiledQuery } from "../query/shared/sql.ts";
import type { AnalyticsEvent } from "./event.ts";
import type { EventStore } from "./event-store.ts";

export const EVENTS_TABLE = "events";

// ClickHouse serialises 64-bit integers as strings in JSON output.
const int64Schema = z.union([z.number(), z.string().regex(/^-?\d+$/)]).transform(Number);

const insightsRowSchema = z.object({
  bucket_ms: int64Schema,
  event_name: z.string(),
  breakdown_value: z.string().optional(),
  value: int64Schema,
});

const funnelRowSchema = z.object({
  level: int64Schema,
  users: int64Schema,
});

const storedEventRowSchema = z.object({
  event_id: z.uuid(),
  event_name: z.string(),
  distinct_id: z.string(),
  timestamp_ms: int64Schema,
  // Stored as a JSON string; anything unparseable is surfaced as an empty object.
  properties: z.string().transform((raw): Record<string, unknown> => {
    try {
      const parsed: unknown = JSON.parse(raw);
      return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }),
});

const eventNameRowSchema = z.object({
  event_name: z.string(),
  count: int64Schema,
  last_seen_ms: int64Schema,
});

const retentionRowSchema = z.object({
  cohort_ms: int64Schema,
  period_index: int64Schema,
  users: int64Schema,
});

interface EventRow {
  readonly project_id: string;
  readonly event_id: string;
  readonly event_name: string;
  readonly distinct_id: string;
  readonly timestamp: string;
  readonly received_at: string;
  readonly properties: string;
  readonly sdk_name: string;
  readonly sdk_version: string;
}

/** DateTime64(3) literal ClickHouse parses without best-effort mode: `YYYY-MM-DD hh:mm:ss.SSS` (UTC). */
export function formatClickHouseDateTime64(date: Date): string {
  return date.toISOString().replace("T", " ").replace("Z", "");
}

export function toEventRow(event: AnalyticsEvent): EventRow {
  return {
    project_id: event.projectId,
    event_id: event.eventId,
    event_name: event.name,
    distinct_id: event.distinctId,
    timestamp: formatClickHouseDateTime64(event.timestamp),
    received_at: formatClickHouseDateTime64(event.receivedAt),
    properties: JSON.stringify(event.properties),
    sdk_name: event.sdk?.name ?? "",
    sdk_version: event.sdk?.version ?? "",
  };
}

export class ClickHouseEventStore implements EventStore {
  private readonly client: ClickHouseClient;

  constructor(client: ClickHouseClient) {
    this.client = client;
  }

  async insertEvents(events: readonly AnalyticsEvent[]): Promise<void> {
    if (events.length === 0) {
      return;
    }
    await this.client.insert({
      table: EVENTS_TABLE,
      values: events.map(toEventRow),
      format: "JSONEachRow",
    });
  }

  async queryInsights(projectId: string, query: ResolvedInsightsQuery): Promise<InsightsRow[]> {
    const rows = await this.run(compileInsightsQuery(projectId, query), insightsRowSchema);
    return rows.map((row) => ({
      bucketMs: row.bucket_ms,
      eventName: row.event_name,
      breakdownValue: row.breakdown_value ?? null,
      value: row.value,
    }));
  }

  async queryFunnel(projectId: string, query: ResolvedFunnelQuery): Promise<FunnelRow[]> {
    const rows = await this.run(compileFunnelQuery(projectId, query), funnelRowSchema);
    return rows.map((row) => ({ level: row.level, users: row.users }));
  }

  async queryRetention(projectId: string, query: ResolvedRetentionQuery): Promise<RetentionRow[]> {
    const rows = await this.run(compileRetentionQuery(projectId, query), retentionRowSchema);
    return rows.map((row) => ({
      cohortMs: row.cohort_ms,
      periodIndex: row.period_index,
      users: row.users,
    }));
  }

  async listEvents(projectId: string, query: ResolvedListEventsQuery): Promise<StoredEventRow[]> {
    const rows = await this.run(compileListEventsQuery(projectId, query), storedEventRowSchema);
    return rows.map((row) => ({
      eventId: row.event_id,
      eventName: row.event_name,
      distinctId: row.distinct_id,
      timestampMs: row.timestamp_ms,
      properties: row.properties,
    }));
  }

  async listEventNames(projectId: string, since: Date): Promise<EventNameRow[]> {
    const rows = await this.run(compileEventNamesQuery(projectId, since), eventNameRowSchema);
    return rows.map((row) => ({
      name: row.event_name,
      count: row.count,
      lastSeenMs: row.last_seen_ms,
    }));
  }

  async ping(): Promise<void> {
    const result = await this.client.ping();
    if (!result.success) {
      throw result.error;
    }
  }

  private async run<T>(compiled: CompiledQuery, rowSchema: z.ZodType<T>): Promise<T[]> {
    const result = await this.client.query({
      query: compiled.sql,
      query_params: compiled.params,
      format: "JSONEachRow",
    });
    return z.array(rowSchema).parse(await result.json());
  }
}
