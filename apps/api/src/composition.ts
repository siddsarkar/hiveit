import type { Config } from "./config.ts";
import { type ClickHouseClient, createClickHouseClient } from "./infra/clickhouse/client.ts";
import { createPostgresPool, type PostgresPool, pingPostgres } from "./infra/postgres/pool.ts";
import { ClickHouseEventStore } from "./modules/events/clickhouse-event-store.ts";
import type { EventStore } from "./modules/events/event-store.ts";
import type { ReadinessChecks } from "./modules/health/routes.ts";
import { ClickHouseMappingSink } from "./modules/identity/clickhouse-mirror.ts";
import { IdentityMirrorSync } from "./modules/identity/mirror.ts";
import { PostgresIdentityRepository } from "./modules/identity/postgres-repository.ts";
import { IdentityService } from "./modules/identity/service.ts";
import { EventBuffer } from "./modules/ingest/event-buffer.ts";
import { PostgresProjectRepository } from "./modules/projects/postgres-repository.ts";
import { ProjectService } from "./modules/projects/service.ts";
import { PostgresReportRepository } from "./modules/reports/postgres-repository.ts";
import type { ReportRepository } from "./modules/reports/repository.ts";
import type { Logger } from "./observability/logger.ts";
import { Metrics } from "./observability/metrics.ts";
import { type ApiKeyAuthenticator, createApiKeyAuthenticator } from "./plugins/auth.ts";

/** Everything the HTTP layer needs, behind interfaces where a test double exists. */
export interface AppDependencies {
  readonly metrics: Metrics;
  readonly authenticator: ApiKeyAuthenticator;
  readonly projectService: ProjectService;
  readonly identityService: IdentityService;
  readonly reports: ReportRepository;
  readonly eventStore: EventStore;
  readonly eventBuffer: EventBuffer;
  readonly readiness: ReadinessChecks;
  readonly now: () => Date;
}

export interface Infrastructure {
  readonly postgresPool: PostgresPool;
  readonly clickhouseClient: ClickHouseClient;
}

/** Long-running work that starts after migrations and stops before connections close. */
export interface BackgroundJobs {
  start(): void;
  stop(): Promise<void>;
}

export interface Composition {
  readonly deps: AppDependencies;
  readonly infra: Infrastructure;
  readonly jobs: BackgroundJobs;
  /** Stops jobs, flushes buffered events, then closes connections. Safe to call once. */
  close(): Promise<void>;
}

const MIRROR_BATCH_SIZE = 1000;

/**
 * The production composition root. Wires real Postgres and ClickHouse
 * adapters by hand; `src/testing/in-memory.ts` builds the same graph from
 * fakes. There is no DI container: a new dependency is added in both places.
 */
export function createDependencies(config: Config, logger: Logger): Composition {
  const postgresPool = createPostgresPool(config.postgres.url);
  const clickhouseClient = createClickHouseClient(config.clickhouse);

  const metrics = new Metrics({ collectDefaultMetrics: config.env !== "test" });
  const projectRepository = new PostgresProjectRepository(postgresPool);
  const authenticator = createApiKeyAuthenticator(projectRepository, {
    ttlMs: config.auth.apiKeyCacheTtlMs,
  });
  const projectService = new ProjectService(projectRepository, authenticator);
  const identityRepository = new PostgresIdentityRepository(postgresPool);
  const identityService = new IdentityService(
    identityRepository,
    logger.child({ component: "identity" }),
  );
  const identityMirror = new IdentityMirrorSync(
    identityRepository,
    new ClickHouseMappingSink(clickhouseClient),
    {
      pollIntervalMs: config.identity.mirrorPollIntervalMs,
      overlapMs: config.identity.mirrorOverlapMs,
      batchSize: MIRROR_BATCH_SIZE,
    },
    logger.child({ component: "identity-mirror" }),
    metrics,
  );
  const reports = new PostgresReportRepository(postgresPool);
  const eventStore = new ClickHouseEventStore(clickhouseClient);
  const eventBuffer = new EventBuffer(
    eventStore,
    {
      flushIntervalMs: config.ingest.flushIntervalMs,
      flushBatchSize: config.ingest.flushBatchSize,
      maxBufferedEvents: config.ingest.maxBufferedEvents,
    },
    metrics,
    logger.child({ component: "event-buffer" }),
  );
  metrics.registerBufferSizeSource(() => eventBuffer.size());

  return {
    deps: {
      metrics,
      authenticator,
      projectService,
      identityService,
      reports,
      eventStore,
      eventBuffer,
      readiness: {
        postgres: () => pingPostgres(postgresPool),
        clickhouse: () => eventStore.ping(),
      },
      now: () => new Date(),
    },
    infra: { postgresPool, clickhouseClient },
    jobs: {
      start: () => identityMirror.start(),
      stop: () => identityMirror.stop(),
    },
    async close() {
      await identityMirror.stop();
      await eventBuffer.close();
      await clickhouseClient.close();
      await postgresPool.end();
    },
  };
}
