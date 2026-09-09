import type { onRequestAsyncHookHandler } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { getAuth } from "../../../plugins/auth.ts";
import type { RateLimitRouteConfig } from "../../../plugins/rate-limit.ts";
import type { EventStore } from "../../events/event-store.ts";
import { assembleInsightsResult } from "./assemble.ts";
import { insightsQuerySchema, insightsResultSchema, resolveInsightsQuery } from "./spec.ts";

export interface InsightsRouteDependencies {
  readonly eventStore: EventStore;
  readonly requireReadKey: onRequestAsyncHookHandler;
  readonly rateLimit: RateLimitRouteConfig;
}

export function insightsRoutes(deps: InsightsRouteDependencies): FastifyPluginAsyncZod {
  return async (app) => {
    app.post(
      "/api/v1/query/insights",
      {
        schema: {
          body: insightsQuerySchema,
          response: { 200: insightsResultSchema },
        },
        config: { rateLimit: deps.rateLimit },
        onRequest: [deps.requireReadKey],
      },
      async (request) => {
        const auth = getAuth(request);
        const query = resolveInsightsQuery(request.body);
        const rows = await deps.eventStore.queryInsights(auth.projectId, query);
        return assembleInsightsResult(query, rows);
      },
    );
  };
}
