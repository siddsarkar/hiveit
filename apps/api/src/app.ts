import fastifyCors from "@fastify/cors";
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
import {
  PROJECT_HEADER,
  requireAdminToken,
  requireApiKey,
  requireProjectRead,
} from "./plugins/auth.ts";
import {
  DASHBOARD_CSP_DIRECTIVES,
  registerDashboard,
  resolveDashboardDir,
} from "./plugins/dashboard.ts";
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
  // Resolved before anything is registered so a bad path fails at boot.
  const dashboardDir =
    config.dashboard.dir === null ? null : resolveDashboardDir(config.dashboard.dir);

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

  registerErrorHandling(base, { dashboardEnabled: dashboardDir !== null });
  registerRequestContext(base);
  registerMetrics(base, deps.metrics);
  await base.register(fastifyHelmet, {
    // A CSP only means something for HTML; the JSON API alone runs without one.
    contentSecurityPolicy: dashboardDir === null ? false : { directives: DASHBOARD_CSP_DIRECTIVES },
  });
  if (config.cors.origins.length > 0) {
    // Only for a dashboard hosted on another origin; keys travel as bearer
    // headers, never cookies, so no credentials are involved.
    await base.register(fastifyCors, {
      origin: [...config.cors.origins],
      methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
      allowedHeaders: ["authorization", "content-type", PROJECT_HEADER],
      maxAge: 600,
    });
  }
  await registerRateLimit(base);

  const app = base.withTypeProvider<ZodTypeProvider>();
  const rateLimit = { max: config.rateLimit.max, timeWindow: config.rateLimit.windowMs };
  // Query routes take a read key, or the admin token naming a project (the dashboard).
  const requireReadKey = requireProjectRead({
    authenticator: deps.authenticator,
    adminToken: config.admin.token,
    projects: deps.projectService,
  });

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
  if (dashboardDir !== null) {
    // Last, so API routes always win and only unmatched GETs fall through to files.
    await registerDashboard(base, dashboardDir);
  }

  return app;
}

export type App = Awaited<ReturnType<typeof buildApp>>;
