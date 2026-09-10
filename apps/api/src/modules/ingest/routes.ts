import type { onRequestAsyncHookHandler } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { ServiceUnavailableError } from "../../errors.ts";
import type { IngestMetrics } from "../../observability/metrics.ts";
import { getAuth } from "../../plugins/auth.ts";
import type { RateLimitRouteConfig } from "../../plugins/rate-limit.ts";
import type { IdentityService } from "../identity/service.ts";
import type { EventBuffer } from "./event-buffer.ts";
import { normalizeIncomingEvent } from "./normalize.ts";
import { createIngestBatchSchema, ingestAcceptedSchema } from "./schema.ts";

/** Generous enough for a full batch of rich events; bounds memory per request. */
export const INGEST_BODY_LIMIT_BYTES = 2 * 1024 * 1024;

export interface IngestRouteDependencies {
  readonly eventBuffer: EventBuffer;
  readonly identityService: IdentityService;
  readonly metrics: IngestMetrics;
  readonly maxEventsPerRequest: number;
  readonly requireWriteKey: onRequestAsyncHookHandler;
  readonly rateLimit: RateLimitRouteConfig;
  readonly now: () => Date;
}

export function ingestRoutes(deps: IngestRouteDependencies): FastifyPluginAsyncZod {
  const batchSchema = createIngestBatchSchema(deps.maxEventsPerRequest);

  return async (app) => {
    app.post(
      "/e",
      {
        schema: {
          body: batchSchema,
          response: { 202: ingestAcceptedSchema },
        },
        bodyLimit: INGEST_BODY_LIMIT_BYTES,
        config: { rateLimit: deps.rateLimit },
        onRequest: [deps.requireWriteKey],
      },
      async (request, reply) => {
        const auth = getAuth(request);
        const context = {
          projectId: auth.projectId,
          receivedAt: deps.now(),
          sdk: request.body.sdk ?? null,
        };
        const events = request.body.events.map((event) => normalizeIncomingEvent(event, context));
        // Identity first: if Postgres is down the whole batch fails and is retried,
        // which is safe because identity commands are idempotent and dedup covers events.
        await deps.identityService.applyEvents(events);
        const result = deps.eventBuffer.push(events);
        if (!result.accepted) {
          throw new ServiceUnavailableError("Ingestion is backlogged; retry shortly");
        }
        deps.metrics.eventsReceived(events.length);
        return reply.code(202).send({ accepted: events.length });
      },
    );
  };
}
