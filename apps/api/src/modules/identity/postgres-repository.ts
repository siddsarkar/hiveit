import { randomUUID } from "node:crypto";
import type pg from "pg";
import { z } from "zod";
import type { PostgresPool } from "../../infra/postgres/pool.ts";
import { type IdentityAction, planAlias, planIdentify } from "./plan.ts";
import type { IdentityRepository } from "./repository.ts";
import type {
  AliasCommand,
  DistinctIdMapping,
  IdentifyCommand,
  IdentityResult,
  MappingCursor,
  Person,
} from "./types.ts";

const bigintSchema = z.union([z.number(), z.string().regex(/^\d+$/)]).transform(Number);

const personRowSchema = z.object({
  id: z.uuid(),
  project_id: z.uuid(),
  is_identified: z.boolean(),
  properties: z.record(z.string(), z.unknown()),
  created_at: z.date(),
  updated_at: z.date(),
});

const distinctIdRowSchema = z.object({ distinct_id: z.string() });
const personIdRowSchema = z.object({ person_id: z.uuid() });

const mappingRowSchema = z.object({
  project_id: z.uuid(),
  distinct_id: z.string(),
  person_id: z.uuid(),
  version: bigintSchema,
  updated_at: z.date(),
});

const PERSON_COLUMNS =
  "p.id, p.project_id, p.is_identified, p.properties, p.created_at, p.updated_at";
const MAPPING_COLUMNS = "project_id, distinct_id, person_id, version, updated_at";
/** Mapping timestamps are millisecond precision so JavaScript dates round-trip exactly (keyset cursor). */
const MAPPING_NOW_SQL = "date_trunc('milliseconds', now())";

type Client = Pick<pg.PoolClient, "query">;

async function loadDistinctIds(client: Client, personId: string): Promise<string[]> {
  const result = await client.query(
    "SELECT distinct_id FROM person_distinct_ids WHERE person_id = $1 ORDER BY distinct_id",
    [personId],
  );
  return z
    .array(distinctIdRowSchema)
    .parse(result.rows)
    .map((row) => row.distinct_id);
}

async function loadPerson(
  client: Client,
  projectId: string,
  distinctId: string,
): Promise<Person | null> {
  const result = await client.query(
    `SELECT ${PERSON_COLUMNS}
     FROM person_distinct_ids m
     JOIN persons p ON p.id = m.person_id
     WHERE m.project_id = $1 AND m.distinct_id = $2`,
    [projectId, distinctId],
  );
  const row = result.rows[0];
  if (row === undefined) {
    return null;
  }
  const person = personRowSchema.parse(row);
  return {
    id: person.id,
    projectId: person.project_id,
    isIdentified: person.is_identified,
    properties: person.properties,
    distinctIds: await loadDistinctIds(client, person.id),
    createdAt: person.created_at,
    updatedAt: person.updated_at,
  };
}

async function attachDistinctId(
  client: Client,
  projectId: string,
  personId: string,
  distinctId: string,
): Promise<void> {
  await client.query(
    `INSERT INTO person_distinct_ids (project_id, distinct_id, person_id, updated_at)
     VALUES ($1, $2, $3, ${MAPPING_NOW_SQL})`,
    [projectId, distinctId, personId],
  );
}

async function applyAction(
  client: Client,
  projectId: string,
  action: IdentityAction,
): Promise<void> {
  switch (action.type) {
    case "create_person":
      await client.query(
        "INSERT INTO persons (id, project_id, is_identified, properties) VALUES ($1, $2, $3, $4)",
        [action.personId, projectId, action.isIdentified, JSON.stringify(action.properties)],
      );
      for (const distinctId of action.distinctIds) {
        await attachDistinctId(client, projectId, action.personId, distinctId);
      }
      return;
    case "attach_distinct_id":
      await attachDistinctId(client, projectId, action.personId, action.distinctId);
      return;
    case "mark_identified":
      await client.query(
        "UPDATE persons SET is_identified = true, updated_at = now() WHERE id = $1",
        [action.personId],
      );
      return;
    case "set_properties":
      // jsonb || is a shallow merge in which the right-hand side wins.
      await client.query(
        "UPDATE persons SET properties = properties || $2::jsonb, updated_at = now() WHERE id = $1",
        [action.personId, JSON.stringify(action.properties)],
      );
      return;
    case "merge_persons":
      // Target properties win; source only fills in keys the target lacks.
      await client.query(
        `UPDATE persons AS target
         SET properties = source.properties || target.properties, updated_at = now()
         FROM persons AS source
         WHERE target.id = $1 AND source.id = $2`,
        [action.targetPersonId, action.sourcePersonId],
      );
      await client.query(
        `UPDATE person_distinct_ids
         SET person_id = $1,
             version = nextval('person_distinct_ids_version_seq'),
             updated_at = ${MAPPING_NOW_SQL}
         WHERE person_id = $2`,
        [action.targetPersonId, action.sourcePersonId],
      );
      await client.query("DELETE FROM persons WHERE id = $1", [action.sourcePersonId]);
      return;
  }
}

async function resolvePersonId(
  client: Client,
  projectId: string,
  distinctId: string,
): Promise<string | null> {
  const result = await client.query(
    "SELECT person_id FROM person_distinct_ids WHERE project_id = $1 AND distinct_id = $2",
    [projectId, distinctId],
  );
  const row = result.rows[0];
  return row === undefined ? null : personIdRowSchema.parse(row).person_id;
}

/**
 * Executes identity plans inside one transaction per command, serialised per
 * project with a transaction-scoped advisory lock. Identify traffic is low
 * volume, and one lock per project rules out lost updates and deadlocks
 * without row-level lock ordering.
 */
export class PostgresIdentityRepository implements IdentityRepository {
  private readonly pool: PostgresPool;
  private readonly generateId: () => string;

  constructor(pool: PostgresPool, generateId: () => string = randomUUID) {
    this.pool = pool;
    this.generateId = generateId;
  }

  identify(command: IdentifyCommand): Promise<IdentityResult> {
    return this.transaction(command.projectId, async (client) => {
      const target = await loadPerson(client, command.projectId, command.distinctId);
      const anonymous =
        command.anonymousDistinctId === null
          ? null
          : await loadPerson(client, command.projectId, command.anonymousDistinctId);
      const plan = planIdentify(
        { target, anonymous },
        { ...command, newPersonId: this.generateId() },
      );
      for (const action of plan.actions) {
        await applyAction(client, command.projectId, action);
      }
      return {
        outcome: plan.outcome,
        personId: await resolvePersonId(client, command.projectId, command.distinctId),
      };
    });
  }

  alias(command: AliasCommand): Promise<IdentityResult> {
    return this.transaction(command.projectId, async (client) => {
      const primary = await loadPerson(client, command.projectId, command.distinctId);
      const secondary = await loadPerson(client, command.projectId, command.alias);
      const plan = planAlias(
        { primary, secondary },
        { ...command, newPersonId: this.generateId() },
      );
      for (const action of plan.actions) {
        await applyAction(client, command.projectId, action);
      }
      return {
        outcome: plan.outcome,
        personId: await resolvePersonId(client, command.projectId, command.distinctId),
      };
    });
  }

  findPersonByDistinctId(projectId: string, distinctId: string): Promise<Person | null> {
    return loadPerson(this.pool, projectId, distinctId);
  }

  async listDistinctIdMappings(after: MappingCursor, limit: number): Promise<DistinctIdMapping[]> {
    const result = await this.pool.query(
      `SELECT ${MAPPING_COLUMNS}
       FROM person_distinct_ids
       WHERE (updated_at, version) > ($1, $2)
       ORDER BY updated_at ASC, version ASC
       LIMIT $3`,
      [after.updatedAt, after.version, limit],
    );
    return z
      .array(mappingRowSchema)
      .parse(result.rows)
      .map((row) => ({
        projectId: row.project_id,
        distinctId: row.distinct_id,
        personId: row.person_id,
        version: row.version,
        updatedAt: row.updated_at,
      }));
  }

  private async transaction<T>(
    projectId: string,
    work: (client: Client) => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      try {
        await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`identity:${projectId}`]);
        const result = await work(client);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    } finally {
      client.release();
    }
  }
}
