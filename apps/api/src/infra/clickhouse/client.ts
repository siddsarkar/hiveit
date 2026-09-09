import { type ClickHouseClient, createClient } from "@clickhouse/client";
import type { Config } from "../../config.ts";

export type { ClickHouseClient };

interface ClickHouseClientOptions {
  /** `null` connects without selecting a database (needed to create it). */
  readonly database?: string | null;
}

export function createClickHouseClient(
  config: Config["clickhouse"],
  options: ClickHouseClientOptions = {},
): ClickHouseClient {
  const database = options.database === undefined ? config.database : options.database;
  return createClient({
    url: config.url,
    username: config.username,
    password: config.password,
    ...(database === null ? {} : { database }),
    application: "hiveit",
    request_timeout: 30_000,
  });
}

/** Creates the configured database if it is missing, using a database-less connection. */
export async function ensureClickHouseDatabase(config: Config["clickhouse"]): Promise<void> {
  const client = createClickHouseClient(config, { database: null });
  try {
    await client.command({
      query: "CREATE DATABASE IF NOT EXISTS {database:Identifier}",
      query_params: { database: config.database },
    });
  } finally {
    await client.close();
  }
}
