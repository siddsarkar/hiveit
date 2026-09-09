import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

export interface MigrationFile {
  /** File name without directory, e.g. `0001_create_events.sql`. Applied in lexical order. */
  readonly name: string;
  readonly sql: string;
  /** SHA-256 of the file contents. Applied migrations are immutable; a changed checksum fails startup. */
  readonly checksum: string;
}

const MIGRATION_FILE_NAME = /^\d{4}_[a-z0-9_]+\.sql$/;

export class MigrationError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "MigrationError";
  }
}

export function checksumOf(sql: string): string {
  return createHash("sha256").update(sql).digest("hex");
}

export async function readMigrationFiles(directory: string): Promise<MigrationFile[]> {
  const entries = await readdir(directory);
  const sqlFiles = entries.filter((entry) => entry.endsWith(".sql")).sort();
  const migrations: MigrationFile[] = [];
  for (const name of sqlFiles) {
    if (!MIGRATION_FILE_NAME.test(name)) {
      throw new MigrationError(
        `Migration file "${name}" must match NNNN_snake_case_description.sql`,
      );
    }
    const sql = await readFile(join(directory, name), "utf8");
    migrations.push({ name, sql, checksum: checksumOf(sql) });
  }
  return migrations;
}

/**
 * Splits migrations into those still to apply and verifies that already
 * applied ones have not been edited since.
 */
export function planMigrations(
  available: readonly MigrationFile[],
  applied: ReadonlyMap<string, string>,
): MigrationFile[] {
  const pending: MigrationFile[] = [];
  for (const migration of available) {
    const appliedChecksum = applied.get(migration.name);
    if (appliedChecksum === undefined) {
      pending.push(migration);
    } else if (appliedChecksum !== migration.checksum) {
      throw new MigrationError(
        `Migration "${migration.name}" was modified after being applied; create a new migration instead`,
      );
    }
  }
  return pending;
}
