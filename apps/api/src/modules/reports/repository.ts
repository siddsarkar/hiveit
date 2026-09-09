import type { NewReport, Report, ReportUpdate } from "./types.ts";

/** Reports are always addressed within a project; an id from another project is "not found". */
export interface ReportRepository {
  create(input: NewReport): Promise<Report>;
  list(projectId: string): Promise<Report[]>;
  find(projectId: string, id: string): Promise<Report | null>;
  /** Returns null when no report matched. */
  update(projectId: string, id: string, update: ReportUpdate): Promise<Report | null>;
  /** Returns false when no report matched. */
  delete(projectId: string, id: string): Promise<boolean>;
}
