import fastifyHelmet from "@fastify/helmet";
import Fastify, { type FastifyServerOptions, LogController } from "fastify";
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import type { AppDependencies } from "./composition.ts";
import type { Config } from "./config.ts";
import { healthRoutes } from "./modules/health/routes.ts";
import { personRoutes } from "./modules/identity/routes.ts";
import { ingestRoutes } from "./modules/ingest/routes.ts";
import { adminRoutes } from "./modules/projects/routes.ts";
import { eventExplorerRoutes } from "./modules/query/events/routes.ts";
import { funnelRoutes } from "./modules/query/funnels/routes.ts";
import { insightsRoutes } from "./modules/query/insights/routes.ts";
import { retentionRoutes } from "./modules/query/retention/routes.ts";
import { reportRoutes } from "./modules/reports/routes.ts";
import type { Logger } from "./observability/logger.ts";
import { requireAdminToken, requireApiKey } from "./plugins/auth.ts";
import { registerErrorHandling } from "./plugins/error-handler.ts";
import { registerMetrics } from "./plugins/metrics.ts";
import { registerRateLimit } from "./plugins/rate-limit.ts";
import { generateRequestId, registerRequestContext } from "./plugins/request-context.ts";

export interface AppOptions {
  readonly config: Config;
  readonly deps: AppDependencies;
  /** Omit to run silently (tests). */
  readonly logger?: Logger;
}

export async function buildApp({ config, deps, logger }: AppOptions) {
  const serverOptions: FastifyServerOptions = {
    genReqId: generateRequestId,
    trustProxy: config.server.trustProxy,
    // Per-request logging is done by registerRequestContext at debug level.
    logController: new LogController({ disableRequestLogging: true }),
  };
  if (logger === undefined) {
    serverOptions.logger = false;
  } else {
    serverOptions.loggerInstance = logger;
  }

  const base = Fastify(serverOptions);
  base.setValidatorCompiler(validatorCompiler);
  base.setSerializerCompiler(serializerCompiler);
  base.decorateRequest("auth", null);

  registerErrorHandling(base);
  registerRequestContext(base);
  registerMetrics(base, deps.metrics);
  await base.register(fastifyHelmet, {
    // JSON API on its own origin; CSP only applies to HTML.
    contentSecurityPolicy: false,
  });
  await registerRateLimit(base);

  const app = base.withTypeProvider<ZodTypeProvider>();
  const rateLimit = { max: config.rateLimit.max, timeWindow: config.rateLimit.windowMs };
  const requireReadKey = requireApiKey(deps.authenticator, "read");

  await app.register(healthRoutes({ readiness: deps.readiness }));
  await app.register(
    ingestRoutes({
      eventBuffer: deps.eventBuffer,
      identityService: deps.identityService,
      metrics: deps.metrics,
      maxEventsPerRequest: config.ingest.maxEventsPerRequest,
      requireWriteKey: requireApiKey(deps.authenticator, "write"),
      rateLimit,
      now: deps.now,
    }),
  );
  await app.register(insightsRoutes({ eventStore: deps.eventStore, requireReadKey, rateLimit }));
  await app.register(funnelRoutes({ eventStore: deps.eventStore, requireReadKey, rateLimit }));
  await app.register(retentionRoutes({ eventStore: deps.eventStore, requireReadKey, rateLimit }));
  await app.register(
    eventExplorerRoutes({ eventStore: deps.eventStore, requireReadKey, rateLimit, now: deps.now }),
  );
  await app.register(reportRoutes({ reports: deps.reports, requireReadKey, rateLimit }));
  await app.register(
    personRoutes({ identityService: deps.identityService, requireReadKey, rateLimit }),
  );
  await app.register(
    adminRoutes({
      projectService: deps.projectService,
      requireAdmin: requireAdminToken(config.admin.token),
    }),
  );

  return app;
}

export type App = Awaited<ReturnType<typeof buildApp>>;
