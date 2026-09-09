import { z } from "zod";
import type { Logger } from "../../observability/logger.ts";
import { type MigrationFile, planMigrations } from "../migrations/files.ts";
import type { PostgresPool } from "./pool.ts";

// Arbitrary but fixed: serialises migration runs across replicas booting together.
const MIGRATION_LOCK_KEY = 7_143_210_001;

const appliedRowSchema = z.object({ name: z.string(), checksum: z.string() });

export async function runPostgresMigrations(
  pool: PostgresPool,
  migrations: readonly MigrationFile[],
  logger: Logger,
): Promise<string[]> {
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [MIGRATION_LOCK_KEY]);
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          name text PRIMARY KEY,
          checksum text NOT NULL,
          applied_at timestamptz NOT NULL DEFAULT now()
        )
      `);
      const result = await client.query("SELECT name, checksum FROM schema_migrations");
      const applied = new Map(
        z
          .array(appliedRowSchema)
          .parse(result.rows)
          .map((row) => [row.name, row.checksum]),
      );
      const pending = planMigrations(migrations, applied);
      for (const migration of pending) {
        await client.query("BEGIN");
        try {
          await client.query(migration.sql);
          await client.query("INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)", [
            migration.name,
            migration.checksum,
          ]);
          await client.query("COMMIT");
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        }
        logger.info({ migration: migration.name }, "applied postgres migration");
      }
      return pending.map((migration) => migration.name);
    } finally {
      await client.query("SELECT pg_advisory_unlock($1)", [MIGRATION_LOCK_KEY]);
    }
  } finally {
    client.release();
  }
}
