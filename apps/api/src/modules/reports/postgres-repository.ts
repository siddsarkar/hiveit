import { z } from "zod";
import type { PostgresPool } from "../../infra/postgres/pool.ts";
import type { ReportRepository } from "./repository.ts";
import { type NewReport, REPORT_KINDS, type Report, type ReportUpdate } from "./types.ts";

const reportRowSchema = z.object({
  id: z.uuid(),
  project_id: z.uuid(),
  name: z.string(),
  kind: z.enum(REPORT_KINDS),
  spec: z.record(z.string(), z.unknown()),
  created_at: z.date(),
  updated_at: z.date(),
});

const COLUMNS = "id, project_id, name, kind, spec, created_at, updated_at";

function toReport(row: z.output<typeof reportRowSchema>): Report {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    kind: row.kind,
    spec: row.spec,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class PostgresReportRepository implements ReportRepository {
  private readonly pool: PostgresPool;

  constructor(pool: PostgresPool) {
    this.pool = pool;
  }

  async create(input: NewReport): Promise<Report> {
    const result = await this.pool.query(
      `INSERT INTO reports (id, project_id, name, kind, spec)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING ${COLUMNS}`,
      [input.id, input.projectId, input.name, input.kind, JSON.stringify(input.spec)],
    );
    return toReport(reportRowSchema.parse(result.rows[0]));
  }

  async list(projectId: string): Promise<Report[]> {
    const result = await this.pool.query(
      `SELECT ${COLUMNS} FROM reports WHERE project_id = $1 ORDER BY updated_at DESC, id ASC`,
      [projectId],
    );
    return z.array(reportRowSchema).parse(result.rows).map(toReport);
  }

  async find(projectId: string, id: string): Promise<Report | null> {
    const result = await this.pool.query(
      `SELECT ${COLUMNS} FROM reports WHERE project_id = $1 AND id = $2`,
      [projectId, id],
    );
    const row = result.rows[0];
    return row === undefined ? null : toReport(reportRowSchema.parse(row));
  }

  async update(projectId: string, id: string, update: ReportUpdate): Promise<Report | null> {
    const result = await this.pool.query(
      `UPDATE reports SET name = $3, spec = $4, updated_at = now()
       WHERE project_id = $1 AND id = $2
       RETURNING ${COLUMNS}`,
      [projectId, id, update.name, JSON.stringify(update.spec)],
    );
    const row = result.rows[0];
    return row === undefined ? null : toReport(reportRowSchema.parse(row));
  }

  async delete(projectId: string, id: string): Promise<boolean> {
    const result = await this.pool.query("DELETE FROM reports WHERE project_id = $1 AND id = $2", [
      projectId,
      id,
    ]);
    return (result.rowCount ?? 0) > 0;
  }
}
