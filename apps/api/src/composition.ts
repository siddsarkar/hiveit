import type { Config } from "./config.ts";
import { type ClickHouseClient, createClickHouseClient } from "./infra/clickhouse/client.ts";
import { createPostgresPool, type PostgresPool, pingPostgres } from "./infra/postgres/pool.ts";
import { ClickHouseEventStore } from "./modules/events/clickhouse-event-store.ts";
import type { EventStore } from "./modules/events/event-store.ts";
import type { ReadinessChecks } from "./modules/health/routes.ts";
import { EventBuffer } from "./modules/ingest/event-buffer.ts";
import { PostgresProjectRepository } from "./modules/projects/postgres-repository.ts";
import { ProjectService } from "./modules/projects/service.ts";
import type { Logger } from "./observability/logger.ts";
import { Metrics } from "./observability/metrics.ts";
import { type ApiKeyAuthenticator, createApiKeyAuthenticator } from "./plugins/auth.ts";

/** Everything the HTTP layer needs, behind interfaces where a test double exists. */
export interface AppDependencies {
  readonly metrics: Metrics;
  readonly authenticator: ApiKeyAuthenticator;
  readonly projectService: ProjectService;
  readonly eventStore: EventStore;
  readonly eventBuffer: EventBuffer;
  readonly readiness: ReadinessChecks;
  readonly now: () => Date;
}

export interface Infrastructure {
  readonly postgresPool: PostgresPool;
  readonly clickhouseClient: ClickHouseClient;
}

export interface Composition {
  readonly deps: AppDependencies;
  readonly infra: Infrastructure;
  /** Flushes buffered events, then closes connections. Safe to call once. */
  close(): Promise<void>;
}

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
      eventStore,
      eventBuffer,
      readiness: {
        postgres: () => pingPostgres(postgresPool),
        clickhouse: () => eventStore.ping(),
      },
      now: () => new Date(),
    },
    infra: { postgresPool, clickhouseClient },
    async close() {
      await eventBuffer.close();
      await clickhouseClient.close();
      await postgresPool.end();
    },
  };
}
