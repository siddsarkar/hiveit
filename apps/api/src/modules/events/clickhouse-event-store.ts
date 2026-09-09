import type { ClickHouseClient } from "@clickhouse/client";
import { z } from "zod";
import { compileInsightsQuery } from "../query/insights/compile.ts";
import type { InsightsRow, ResolvedInsightsQuery } from "../query/insights/spec.ts";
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
    const compiled = compileInsightsQuery(projectId, query);
    const result = await this.client.query({
      query: compiled.sql,
      query_params: compiled.params,
      format: "JSONEachRow",
    });
    const rows = z.array(insightsRowSchema).parse(await result.json());
    return rows.map((row) => ({
      bucketMs: row.bucket_ms,
      eventName: row.event_name,
      breakdownValue: row.breakdown_value ?? null,
      value: row.value,
    }));
  }

  async ping(): Promise<void> {
    const result = await this.client.ping();
    if (!result.success) {
      throw result.error;
    }
  }
}
