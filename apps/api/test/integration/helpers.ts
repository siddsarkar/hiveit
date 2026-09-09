import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { pino } from "pino";
import type { Config } from "../../src/config.ts";
import {
  type ClickHouseClient,
  createClickHouseClient,
  ensureClickHouseDatabase,
} from "../../src/infra/clickhouse/client.ts";
import { runClickHouseMigrations } from "../../src/infra/clickhouse/migrate.ts";
import { type MigrationFile, readMigrationFiles } from "../../src/infra/migrations/files.ts";
import { runPostgresMigrations } from "../../src/infra/postgres/migrate.ts";
import { createPostgresPool, type PostgresPool } from "../../src/infra/postgres/pool.ts";
import { integrationEnv } from "./env.ts";

export const silentLogger = pino({ level: "silent" });

const MIGRATIONS_DIR = fileURLToPath(new URL("../../migrations/", import.meta.url));

export function migrationFiles(store: "postgres" | "clickhouse"): Promise<MigrationFile[]> {
  return readMigrationFiles(join(MIGRATIONS_DIR, store));
}

function temporaryName(): string {
  return `hiveit_test_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
}

export interface TemporaryPostgres {
  readonly pool: PostgresPool;
  readonly migrations: MigrationFile[];
  close(): Promise<void>;
}

/** A fresh, migrated database that is dropped on close. */
export async function createTemporaryPostgres(): Promise<TemporaryPostgres> {
  const { postgresUrl } = integrationEnv();
  const name = temporaryName();
  const admin = new pg.Client({ connectionString: postgresUrl });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE ${pg.escapeIdentifier(name)}`);
  } finally {
    await admin.end();
  }

  const url = new URL(postgresUrl);
  url.pathname = `/${name}`;
  const pool = createPostgresPool(url.toString());
  const migrations = await migrationFiles("postgres");
  await runPostgresMigrations(pool, migrations, silentLogger);

  return {
    pool,
    migrations,
    async close() {
      await pool.end();
      const cleanup = new pg.Client({ connectionString: postgresUrl });
      await cleanup.connect();
      try {
        await cleanup.query(`DROP DATABASE ${pg.escapeIdentifier(name)} WITH (FORCE)`);
      } finally {
        await cleanup.end();
      }
    },
  };
}

export interface TemporaryClickHouse {
  readonly client: ClickHouseClient;
  readonly config: Config["clickhouse"];
  readonly migrations: MigrationFile[];
  close(): Promise<void>;
}

/** A fresh, migrated ClickHouse database that is dropped on close. */
export async function createTemporaryClickHouse(): Promise<TemporaryClickHouse> {
  const { clickhouseUrl } = integrationEnv();
  const url = new URL(clickhouseUrl);
  const config: Config["clickhouse"] = {
    url: url.origin,
    username: decodeURIComponent(url.username) || "default",
    password: decodeURIComponent(url.password),
    database: temporaryName(),
  };
  await ensureClickHouseDatabase(config);
  const client = createClickHouseClient(config);
  const migrations = await migrationFiles("clickhouse");
  await runClickHouseMigrations(client, migrations, silentLogger);

  return {
    client,
    config,
    migrations,
    async close() {
      await client.close();
      const cleanup = createClickHouseClient(config, { database: null });
      try {
        await cleanup.command({
          query: "DROP DATABASE IF EXISTS {database:Identifier}",
          query_params: { database: config.database },
        });
      } finally {
        await cleanup.close();
      }
    },
  };
}
