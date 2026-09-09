import type { onRequestAsyncHookHandler } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { getAuth } from "../../../plugins/auth.ts";
import type { RateLimitRouteConfig } from "../../../plugins/rate-limit.ts";
import type { EventStore } from "../../events/event-store.ts";
import { assembleFunnelResult } from "./assemble.ts";
import { funnelQuerySchema, funnelResultSchema, resolveFunnelQuery } from "./spec.ts";

export interface FunnelRouteDependencies {
  readonly eventStore: EventStore;
  readonly requireReadKey: onRequestAsyncHookHandler;
  readonly rateLimit: RateLimitRouteConfig;
}

export function funnelRoutes(deps: FunnelRouteDependencies): FastifyPluginAsyncZod {
  return async (app) => {
    app.post(
      "/api/v1/query/funnels",
      {
        schema: {
          body: funnelQuerySchema,
          response: { 200: funnelResultSchema },
        },
        config: { rateLimit: deps.rateLimit },
        onRequest: [deps.requireReadKey],
      },
      async (request) => {
        const auth = getAuth(request);
        const query = resolveFunnelQuery(request.body);
        const rows = await deps.eventStore.queryFunnel(auth.projectId, query);
        return assembleFunnelResult(query, rows);
      },
    );
  };
}
