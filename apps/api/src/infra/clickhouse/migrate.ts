import { z } from "zod";
import type { Logger } from "../../observability/logger.ts";
import { type MigrationFile, planMigrations } from "../migrations/files.ts";
import type { ClickHouseClient } from "./client.ts";

const appliedRowSchema = z.object({ name: z.string(), checksum: z.string() });

/**
 * ClickHouse DDL is not transactional and there is no advisory lock, so this
 * assumes a single migrating process. Every migration must be idempotent
 * (`IF NOT EXISTS`) so a crash mid-run is recoverable by rerunning.
 */
export async function runClickHouseMigrations(
  client: ClickHouseClient,
  migrations: readonly MigrationFile[],
  logger: Logger,
): Promise<string[]> {
  await client.command({
    query: `
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name String,
        checksum String,
        applied_at DateTime DEFAULT now()
      )
      ENGINE = MergeTree
      ORDER BY name
    `,
  });
  const result = await client.query({
    query: "SELECT name, checksum FROM schema_migrations",
    format: "JSONEachRow",
  });
  const applied = new Map(
    z
      .array(appliedRowSchema)
      .parse(await result.json())
      .map((row) => [row.name, row.checksum]),
  );
  const pending = planMigrations(migrations, applied);
  for (const migration of pending) {
    await client.command({ query: migration.sql });
    await client.insert({
      table: "schema_migrations",
      values: [{ name: migration.name, checksum: migration.checksum }],
      format: "JSONEachRow",
    });
    logger.info({ migration: migration.name }, "applied clickhouse migration");
  }
  return pending.map((migration) => migration.name);
}
