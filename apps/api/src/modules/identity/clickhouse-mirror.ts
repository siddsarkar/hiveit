import type { ClickHouseClient } from "@clickhouse/client";
import { formatClickHouseDateTime64 } from "../events/clickhouse-event-store.ts";
import type { MappingSink } from "./mirror.ts";
import type { DistinctIdMapping } from "./types.ts";

export const PERSON_DISTINCT_IDS_TABLE = "person_distinct_ids";

export class ClickHouseMappingSink implements MappingSink {
  private readonly client: ClickHouseClient;

  constructor(client: ClickHouseClient) {
    this.client = client;
  }

  async upsertMappings(rows: readonly DistinctIdMapping[]): Promise<void> {
    if (rows.length === 0) {
      return;
    }
    await this.client.insert({
      table: PERSON_DISTINCT_IDS_TABLE,
      values: rows.map((row) => ({
        project_id: row.projectId,
        distinct_id: row.distinctId,
        person_id: row.personId,
        version: row.version,
        updated_at: formatClickHouseDateTime64(row.updatedAt),
      })),
      format: "JSONEachRow",
    });
  }
}
