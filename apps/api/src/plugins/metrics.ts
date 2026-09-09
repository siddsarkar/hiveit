import type { FastifyInstance } from "fastify";
import type { Metrics } from "../observability/metrics.ts";

const MILLISECONDS_PER_SECOND = 1000;

export function registerMetrics(app: FastifyInstance, metrics: Metrics): void {
  app.addHook("onResponse", async (request, reply) => {
    metrics.observeHttpRequest(
      {
        method: request.method,
        // Unmatched URLs share one label so scanners cannot explode cardinality.
        route: request.routeOptions.url ?? "unmatched",
        statusCode: reply.statusCode,
      },
      reply.elapsedTime / MILLISECONDS_PER_SECOND,
    );
  });

  app.get("/metrics", async (_request, reply) => {
    reply.header("content-type", metrics.contentType);
    return metrics.render();
  });
}
