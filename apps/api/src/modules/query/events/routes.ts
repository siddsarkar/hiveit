import type { onRequestAsyncHookHandler } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { getAuth } from "../../../plugins/auth.ts";
import type { RateLimitRouteConfig } from "../../../plugins/rate-limit.ts";
import type { EventStore } from "../../events/event-store.ts";
import {
  assembleEventList,
  eventListResultSchema,
  eventNamesQuerySchema,
  eventNamesResultSchema,
  listEventsQuerySchema,
  resolveListEventsQuery,
} from "./spec.ts";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface EventExplorerRouteDependencies {
  readonly eventStore: EventStore;
  readonly requireReadKey: onRequestAsyncHookHandler;
  readonly rateLimit: RateLimitRouteConfig;
  readonly now: () => Date;
}

/** The event explorer: raw recent events, and the names to build queries from. */
export function eventExplorerRoutes(deps: EventExplorerRouteDependencies): FastifyPluginAsyncZod {
  return async (app) => {
    app.get(
      "/api/v1/events",
      {
        schema: {
          querystring: listEventsQuerySchema,
          response: { 200: eventListResultSchema },
        },
        config: { rateLimit: deps.rateLimit },
        onRequest: [deps.requireReadKey],
      },
      async (request) => {
        const auth = getAuth(request);
        const query = resolveListEventsQuery(request.query);
        const rows = await deps.eventStore.listEvents(auth.projectId, query);
        return assembleEventList(query, rows);
      },
    );

    app.get(
      "/api/v1/events/names",
      {
        schema: {
          querystring: eventNamesQuerySchema,
          response: { 200: eventNamesResultSchema },
        },
        config: { rateLimit: deps.rateLimit },
        onRequest: [deps.requireReadKey],
      },
      async (request) => {
        const auth = getAuth(request);
        const since = new Date(deps.now().getTime() - request.query.days * MS_PER_DAY);
        const rows = await deps.eventStore.listEventNames(auth.projectId, since);
        return {
          since: since.toISOString(),
          events: rows.map((row) => ({
            name: row.name,
            count: row.count,
            last_seen: new Date(row.lastSeenMs).toISOString(),
          })),
        };
      },
    );
  };
}
