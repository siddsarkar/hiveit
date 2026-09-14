import { randomUUID } from "node:crypto";
import { NotFoundError } from "../../errors.ts";
import { generateApiKey } from "./api-keys.ts";
import type { ProjectRepository } from "./repository.ts";
import { API_KEY_KINDS, type ApiKey, type ApiKeyKind, type Project } from "./types.ts";

/** A key together with its plaintext secret; only ever produced at creation time. */
export interface IssuedApiKey extends ApiKey {
  readonly secret: string;
}

export interface CreatedProject {
  readonly project: Project;
  readonly apiKeys: readonly IssuedApiKey[];
}

export interface ApiKeyCache {
  invalidate(keyHash: string): void;
}

export class ProjectService {
  private readonly repository: ProjectRepository;
  private readonly keyCache: ApiKeyCache;

  constructor(repository: ProjectRepository, keyCache: ApiKeyCache) {
    this.repository = repository;
    this.keyCache = keyCache;
  }

  /** Creates a project with one default key of each kind. */
  async createProject(input: { readonly name: string }): Promise<CreatedProject> {
    const generated = API_KEY_KINDS.map((kind) => ({
      id: randomUUID(),
      kind,
      name: `Default ${kind} key`,
      key: generateApiKey(kind),
    }));
    const record = await this.repository.createProject({
      id: randomUUID(),
      name: input.name,
      apiKeys: generated.map((entry) => ({
        id: entry.id,
        kind: entry.kind,
        name: entry.name,
        keyHash: entry.key.hash,
        keyPrefix: entry.key.prefix,
      })),
    });
    const secrets = new Map<string, string>(generated.map((entry) => [entry.id, entry.key.secret]));
    return {
      project: record.project,
      apiKeys: record.apiKeys.map((key) => ({ ...key, secret: secrets.get(key.id) ?? "" })),
    };
  }

  listProjects(): Promise<Project[]> {
    return this.repository.listProjects();
  }

  async issueApiKey(input: {
    readonly projectId: string;
    readonly kind: ApiKeyKind;
    readonly name: string;
  }): Promise<IssuedApiKey> {
    await this.requireProject(input.projectId);
    const key = generateApiKey(input.kind);
    const created = await this.repository.createApiKey(input.projectId, {
      id: randomUUID(),
      kind: input.kind,
      name: input.name,
      keyHash: key.hash,
      keyPrefix: key.prefix,
    });
    return { ...created, secret: key.secret };
  }

  async listApiKeys(projectId: string): Promise<ApiKey[]> {
    await this.requireProject(projectId);
    return this.repository.listApiKeys(projectId);
  }

  async revokeApiKey(id: string): Promise<void> {
    const revoked = await this.repository.revokeApiKey(id);
    if (revoked === null) {
      throw new NotFoundError("API key not found or already revoked");
    }
    this.keyCache.invalidate(revoked.keyHash);
  }

  /** The project, or NotFoundError; also used by the auth layer to scope admin reads. */
  async requireProject(id: string): Promise<Project> {
    const project = await this.repository.findProject(id);
    if (project === null) {
      throw new NotFoundError("Project not found");
    }
    return project;
  }
}
