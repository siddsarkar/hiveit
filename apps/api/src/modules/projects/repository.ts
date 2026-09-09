import type { ApiKey, NewApiKey, NewProject, Project } from "./types.ts";

export interface CreatedProjectRecord {
  readonly project: Project;
  readonly apiKeys: readonly ApiKey[];
}

export interface ProjectRepository {
  /** Creates the project and its initial keys atomically. */
  createProject(input: NewProject): Promise<CreatedProjectRecord>;
  listProjects(): Promise<Project[]>;
  findProject(id: string): Promise<Project | null>;
  createApiKey(projectId: string, input: NewApiKey): Promise<ApiKey>;
  listApiKeys(projectId: string): Promise<ApiKey[]>;
  findActiveApiKeyByHash(keyHash: string): Promise<ApiKey | null>;
  /** Revokes an active key. Returns its hash for cache invalidation, or null when no active key matched. */
  revokeApiKey(id: string): Promise<{ readonly keyHash: string } | null>;
}
