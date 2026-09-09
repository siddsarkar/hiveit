import type { AppDependencies } from "../composition.ts";
import { type Config, loadConfig } from "../config.ts";
import type { AnalyticsEvent } from "../modules/events/event.ts";
import type { EventStore } from "../modules/events/event-store.ts";
import { InMemoryIdentityStore } from "../modules/identity/model.ts";
import { IdentityService } from "../modules/identity/service.ts";
import { EventBuffer, type EventBufferLogger } from "../modules/ingest/event-buffer.ts";
import type { CreatedProjectRecord, ProjectRepository } from "../modules/projects/repository.ts";
import { ProjectService } from "../modules/projects/service.ts";
import type { ApiKey, NewApiKey, NewProject, Project } from "../modules/projects/types.ts";
import type {
  EventNameRow,
  ResolvedListEventsQuery,
  StoredEventRow,
} from "../modules/query/events/spec.ts";
import type { FunnelRow, ResolvedFunnelQuery } from "../modules/query/funnels/spec.ts";
import type { InsightsRow, ResolvedInsightsQuery } from "../modules/query/insights/spec.ts";
import type { ResolvedRetentionQuery, RetentionRow } from "../modules/query/retention/spec.ts";
import type { ReportRepository } from "../modules/reports/repository.ts";
import type { NewReport, Report, ReportUpdate } from "../modules/reports/types.ts";
import { Metrics } from "../observability/metrics.ts";
import { createApiKeyAuthenticator } from "../plugins/auth.ts";

/** Config for tests: required values filled with placeholders, overridable per test. */
export function createTestConfig(overrides: Readonly<Record<string, string>> = {}): Config {
  return loadConfig({
    NODE_ENV: "test",
    HIVEIT_POSTGRES_URL: "postgres://hiveit:hiveit@localhost:5433/hiveit_test",
    HIVEIT_CLICKHOUSE_URL: "http://localhost:8123",
    HIVEIT_ADMIN_TOKEN: "test-admin-token-test-admin-token-1234567890",
    HIVEIT_INGEST_FLUSH_INTERVAL_MS: "50",
    ...overrides,
  });
}

interface StoredApiKey extends ApiKey {
  readonly keyHash: string;
}

export class InMemoryProjectRepository implements ProjectRepository {
  private readonly projects = new Map<string, Project>();
  private readonly apiKeys = new Map<string, StoredApiKey>();
  private readonly now: () => Date;

  constructor(now: () => Date = () => new Date()) {
    this.now = now;
  }

  async createProject(input: NewProject): Promise<CreatedProjectRecord> {
    const project: Project = { id: input.id, name: input.name, createdAt: this.now() };
    this.projects.set(project.id, project);
    const apiKeys = await Promise.all(
      input.apiKeys.map((key) => this.createApiKey(project.id, key)),
    );
    return { project, apiKeys };
  }

  async listProjects(): Promise<Project[]> {
    return [...this.projects.values()];
  }

  async findProject(id: string): Promise<Project | null> {
    return this.projects.get(id) ?? null;
  }

  async createApiKey(projectId: string, input: NewApiKey): Promise<ApiKey> {
    const stored: StoredApiKey = {
      id: input.id,
      projectId,
      kind: input.kind,
      name: input.name,
      keyPrefix: input.keyPrefix,
      keyHash: input.keyHash,
      createdAt: this.now(),
      revokedAt: null,
    };
    this.apiKeys.set(stored.id, stored);
    return withoutHash(stored);
  }

  async listApiKeys(projectId: string): Promise<ApiKey[]> {
    return [...this.apiKeys.values()].filter((key) => key.projectId === projectId).map(withoutHash);
  }

  async findActiveApiKeyByHash(keyHash: string): Promise<ApiKey | null> {
    for (const key of this.apiKeys.values()) {
      if (key.keyHash === keyHash && key.revokedAt === null) {
        return withoutHash(key);
      }
    }
    return null;
  }

  async revokeApiKey(id: string): Promise<{ readonly keyHash: string } | null> {
    const key = this.apiKeys.get(id);
    if (key === undefined || key.revokedAt !== null) {
      return null;
    }
    this.apiKeys.set(id, { ...key, revokedAt: this.now() });
    return { keyHash: key.keyHash };
  }
}

function withoutHash(key: StoredApiKey): ApiKey {
  const { keyHash: _keyHash, ...rest } = key;
  return rest;
}

/** Records inserts and answers insights queries with whatever rows a test configures. */
export class InMemoryEventStore implements EventStore {
  readonly inserted: AnalyticsEvent[] = [];
  readonly insightsQueries: Array<{ projectId: string; query: ResolvedInsightsQuery }> = [];
  readonly funnelQueries: Array<{ projectId: string; query: ResolvedFunnelQuery }> = [];
  readonly retentionQueries: Array<{ projectId: string; query: ResolvedRetentionQuery }> = [];
  readonly listQueries: Array<{ projectId: string; query: ResolvedListEventsQuery }> = [];
  readonly nameQueries: Array<{ projectId: string; since: Date }> = [];
  insightsRows: InsightsRow[] = [];
  funnelRows: FunnelRow[] = [];
  retentionRows: RetentionRow[] = [];
  eventRows: StoredEventRow[] = [];
  eventNameRows: EventNameRow[] = [];
  /** When set, inserts reject with this error. */
  insertError: Error | null = null;
  /** When set, ping rejects with this error. */
  pingError: Error | null = null;

  async insertEvents(events: readonly AnalyticsEvent[]): Promise<void> {
    if (this.insertError !== null) {
      throw this.insertError;
    }
    this.inserted.push(...events);
  }

  async queryInsights(projectId: string, query: ResolvedInsightsQuery): Promise<InsightsRow[]> {
    this.insightsQueries.push({ projectId, query });
    return this.insightsRows;
  }

  async queryFunnel(projectId: string, query: ResolvedFunnelQuery): Promise<FunnelRow[]> {
    this.funnelQueries.push({ projectId, query });
    return this.funnelRows;
  }

  async queryRetention(projectId: string, query: ResolvedRetentionQuery): Promise<RetentionRow[]> {
    this.retentionQueries.push({ projectId, query });
    return this.retentionRows;
  }

  async listEvents(projectId: string, query: ResolvedListEventsQuery): Promise<StoredEventRow[]> {
    this.listQueries.push({ projectId, query });
    return this.eventRows.slice(0, query.limit);
  }

  async listEventNames(projectId: string, since: Date): Promise<EventNameRow[]> {
    this.nameQueries.push({ projectId, since });
    return this.eventNameRows;
  }

  async ping(): Promise<void> {
    if (this.pingError !== null) {
      throw this.pingError;
    }
  }
}

export class InMemoryReportRepository implements ReportRepository {
  private readonly reports = new Map<string, Report>();
  private readonly now: () => Date;

  constructor(now: () => Date = () => new Date()) {
    this.now = now;
  }

  async create(input: NewReport): Promise<Report> {
    const timestamp = this.now();
    const report: Report = { ...input, createdAt: timestamp, updatedAt: timestamp };
    this.reports.set(report.id, report);
    return report;
  }

  async list(projectId: string): Promise<Report[]> {
    return [...this.reports.values()]
      .filter((report) => report.projectId === projectId)
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  }

  async find(projectId: string, id: string): Promise<Report | null> {
    const report = this.reports.get(id);
    return report !== undefined && report.projectId === projectId ? report : null;
  }

  async update(projectId: string, id: string, update: ReportUpdate): Promise<Report | null> {
    const existing = await this.find(projectId, id);
    if (existing === null) {
      return null;
    }
    const updated: Report = { ...existing, ...update, updatedAt: this.now() };
    this.reports.set(id, updated);
    return updated;
  }

  async delete(projectId: string, id: string): Promise<boolean> {
    const existing = await this.find(projectId, id);
    if (existing === null) {
      return false;
    }
    this.reports.delete(id);
    return true;
  }
}

export const silentBufferLogger: EventBufferLogger = {
  warn() {},
  error() {},
};

const silentIdentityLogger = { info() {}, debug() {} };

export interface InMemoryComposition {
  readonly deps: AppDependencies;
  readonly repository: InMemoryProjectRepository;
  readonly identity: InMemoryIdentityStore;
  readonly reports: InMemoryReportRepository;
  readonly store: InMemoryEventStore;
  /** Toggle to make the Postgres readiness check fail. */
  readonly readiness: { postgresError: Error | null };
  close(): Promise<void>;
}

export function createInMemoryDependencies(
  config: Config,
  options: { readonly now?: () => Date } = {},
): InMemoryComposition {
  const now = options.now ?? (() => new Date());
  const metrics = new Metrics({ collectDefaultMetrics: false });
  const repository = new InMemoryProjectRepository(now);
  const identity = new InMemoryIdentityStore({ now });
  const reports = new InMemoryReportRepository(now);
  const store = new InMemoryEventStore();
  const authenticator = createApiKeyAuthenticator(repository, {
    ttlMs: config.auth.apiKeyCacheTtlMs,
  });
  const projectService = new ProjectService(repository, authenticator);
  const identityService = new IdentityService(identity, silentIdentityLogger);
  const eventBuffer = new EventBuffer(
    store,
    {
      flushIntervalMs: config.ingest.flushIntervalMs,
      flushBatchSize: config.ingest.flushBatchSize,
      maxBufferedEvents: config.ingest.maxBufferedEvents,
    },
    metrics,
    silentBufferLogger,
  );
  metrics.registerBufferSizeSource(() => eventBuffer.size());
  const readiness = { postgresError: null as Error | null };

  return {
    deps: {
      metrics,
      authenticator,
      projectService,
      identityService,
      reports,
      eventStore: store,
      eventBuffer,
      readiness: {
        postgres: async () => {
          if (readiness.postgresError !== null) {
            throw readiness.postgresError;
          }
        },
        clickhouse: () => store.ping(),
      },
      now,
    },
    repository,
    identity,
    reports,
    store,
    readiness,
    close: () => eventBuffer.close(),
  };
}
