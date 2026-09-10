import type { onRequestAsyncHookHandler } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { getAuth } from "../../../plugins/auth.ts";
import type { RateLimitRouteConfig } from "../../../plugins/rate-limit.ts";
import type { EventStore } from "../../events/event-store.ts";
import { assembleRetentionResult } from "./assemble.ts";
import { resolveRetentionQuery, retentionQuerySchema, retentionResultSchema } from "./spec.ts";

export interface RetentionRouteDependencies {
  readonly eventStore: EventStore;
  readonly requireReadKey: onRequestAsyncHookHandler;
  readonly rateLimit: RateLimitRouteConfig;
}

export function retentionRoutes(deps: RetentionRouteDependencies): FastifyPluginAsyncZod {
  return async (app) => {
    app.post(
      "/api/v1/query/retention",
      {
        schema: {
          body: retentionQuerySchema,
          response: { 200: retentionResultSchema },
        },
        config: { rateLimit: deps.rateLimit },
        onRequest: [deps.requireReadKey],
      },
      async (request) => {
        const auth = getAuth(request);
        const query = resolveRetentionQuery(request.body);
        const rows = await deps.eventStore.queryRetention(auth.projectId, query);
        return assembleRetentionResult(query, rows);
      },
    );
  };
}
