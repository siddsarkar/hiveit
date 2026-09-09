import { join } from "node:path";
import type { Config } from "../../config.ts";
import type { Logger } from "../../observability/logger.ts";
import { type ClickHouseClient, ensureClickHouseDatabase } from "../clickhouse/client.ts";
import { runClickHouseMigrations } from "../clickhouse/migrate.ts";
import { runPostgresMigrations } from "../postgres/migrate.ts";
import type { PostgresPool } from "../postgres/pool.ts";
import { readMigrationFiles } from "./files.ts";

export interface MigrationTargets {
  readonly config: Config;
  readonly postgresPool: PostgresPool;
  readonly clickhouseClient: ClickHouseClient;
  readonly logger: Logger;
  /** Directory containing `postgres/` and `clickhouse/` subdirectories of `.sql` files. */
  readonly migrationsDir: string;
}

/** Brings both stores up to date. Runs on every boot; a no-op when nothing is pending. */
export async function runAllMigrations(targets: MigrationTargets): Promise<void> {
  const postgresMigrations = await readMigrationFiles(join(targets.migrationsDir, "postgres"));
  const clickhouseMigrations = await readMigrationFiles(join(targets.migrationsDir, "clickhouse"));

  await runPostgresMigrations(targets.postgresPool, postgresMigrations, targets.logger);
  await ensureClickHouseDatabase(targets.config.clickhouse);
  await runClickHouseMigrations(targets.clickhouseClient, clickhouseMigrations, targets.logger);
}
