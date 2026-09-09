import type pg from "pg";
import { z } from "zod";
import type { PostgresPool } from "../../infra/postgres/pool.ts";
import type { CreatedProjectRecord, ProjectRepository } from "./repository.ts";
import {
  API_KEY_KINDS,
  type ApiKey,
  type NewApiKey,
  type NewProject,
  type Project,
} from "./types.ts";

const projectRowSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  created_at: z.date(),
});

const apiKeyRowSchema = z.object({
  id: z.uuid(),
  project_id: z.uuid(),
  kind: z.enum(API_KEY_KINDS),
  name: z.string(),
  key_prefix: z.string(),
  created_at: z.date(),
  revoked_at: z.date().nullable(),
});

const keyHashRowSchema = z.object({ key_hash: z.string() });

const PROJECT_COLUMNS = "id, name, created_at";
const API_KEY_COLUMNS = "id, project_id, kind, name, key_prefix, created_at, revoked_at";

function toProject(row: z.output<typeof projectRowSchema>): Project {
  return { id: row.id, name: row.name, createdAt: row.created_at };
}

function toApiKey(row: z.output<typeof apiKeyRowSchema>): ApiKey {
  return {
    id: row.id,
    projectId: row.project_id,
    kind: row.kind,
    name: row.name,
    keyPrefix: row.key_prefix,
    createdAt: row.created_at,
    revokedAt: row.revoked_at,
  };
}

type Queryable = Pick<pg.Pool, "query"> | Pick<pg.PoolClient, "query">;

async function insertApiKey(
  queryable: Queryable,
  projectId: string,
  input: NewApiKey,
): Promise<ApiKey> {
  const result = await queryable.query(
    `INSERT INTO api_keys (id, project_id, kind, name, key_hash, key_prefix)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING ${API_KEY_COLUMNS}`,
    [input.id, projectId, input.kind, input.name, input.keyHash, input.keyPrefix],
  );
  return toApiKey(apiKeyRowSchema.parse(result.rows[0]));
}

export class PostgresProjectRepository implements ProjectRepository {
  private readonly pool: PostgresPool;

  constructor(pool: PostgresPool) {
    this.pool = pool;
  }

  async createProject(input: NewProject): Promise<CreatedProjectRecord> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const projectResult = await client.query(
        `INSERT INTO projects (id, name) VALUES ($1, $2) RETURNING ${PROJECT_COLUMNS}`,
        [input.id, input.name],
      );
      const project = toProject(projectRowSchema.parse(projectResult.rows[0]));
      const apiKeys: ApiKey[] = [];
      for (const key of input.apiKeys) {
        apiKeys.push(await insertApiKey(client, project.id, key));
      }
      await client.query("COMMIT");
      return { project, apiKeys };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async listProjects(): Promise<Project[]> {
    const result = await this.pool.query(
      `SELECT ${PROJECT_COLUMNS} FROM projects ORDER BY created_at ASC, id ASC`,
    );
    return z.array(projectRowSchema).parse(result.rows).map(toProject);
  }

  async findProject(id: string): Promise<Project | null> {
    const result = await this.pool.query(`SELECT ${PROJECT_COLUMNS} FROM projects WHERE id = $1`, [
      id,
    ]);
    const row = result.rows[0];
    return row === undefined ? null : toProject(projectRowSchema.parse(row));
  }

  createApiKey(projectId: string, input: NewApiKey): Promise<ApiKey> {
    return insertApiKey(this.pool, projectId, input);
  }

  async listApiKeys(projectId: string): Promise<ApiKey[]> {
    const result = await this.pool.query(
      `SELECT ${API_KEY_COLUMNS} FROM api_keys WHERE project_id = $1 ORDER BY created_at ASC, id ASC`,
      [projectId],
    );
    return z.array(apiKeyRowSchema).parse(result.rows).map(toApiKey);
  }

  async findActiveApiKeyByHash(keyHash: string): Promise<ApiKey | null> {
    const result = await this.pool.query(
      `SELECT ${API_KEY_COLUMNS} FROM api_keys WHERE key_hash = $1 AND revoked_at IS NULL`,
      [keyHash],
    );
    const row = result.rows[0];
    return row === undefined ? null : toApiKey(apiKeyRowSchema.parse(row));
  }

  async revokeApiKey(id: string): Promise<{ readonly keyHash: string } | null> {
    const result = await this.pool.query(
      "UPDATE api_keys SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL RETURNING key_hash",
      [id],
    );
    const row = result.rows[0];
    return row === undefined ? null : { keyHash: keyHashRowSchema.parse(row).key_hash };
  }
}
