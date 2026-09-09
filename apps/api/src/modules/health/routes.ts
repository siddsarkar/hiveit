import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";

export interface ReadinessChecks {
  readonly postgres: () => Promise<void>;
  readonly clickhouse: () => Promise<void>;
}

const READINESS_CHECK_TIMEOUT_MS = 2000;

const checkStatusSchema = z.enum(["ok", "failed"]);

const readinessResponseSchema = z.object({
  status: z.enum(["ready", "not_ready"]),
  checks: z.object({
    postgres: checkStatusSchema,
    clickhouse: checkStatusSchema,
  }),
});

type CheckStatus = z.output<typeof checkStatusSchema>;

async function runCheck(
  check: () => Promise<void>,
): Promise<{ status: CheckStatus; error?: unknown }> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error(`readiness check timed out after ${READINESS_CHECK_TIMEOUT_MS}ms`)),
      READINESS_CHECK_TIMEOUT_MS,
    );
  });
  try {
    await Promise.race([check(), timeout]);
    return { status: "ok" };
  } catch (error) {
    return { status: "failed", error };
  } finally {
    clearTimeout(timer);
  }
}

export interface HealthRouteDependencies {
  readonly readiness: ReadinessChecks;
}

export function healthRoutes(deps: HealthRouteDependencies): FastifyPluginAsyncZod {
  return async (app) => {
    /** Liveness: the process is up. Never touches dependencies. */
    app.get(
      "/health",
      { schema: { response: { 200: z.object({ status: z.literal("ok") }) } } },
      async () => ({ status: "ok" as const }),
    );

    /** Readiness: both stores answer. 503 tells the orchestrator to hold traffic. */
    app.get(
      "/ready",
      { schema: { response: { 200: readinessResponseSchema, 503: readinessResponseSchema } } },
      async (request, reply) => {
        const [postgres, clickhouse] = await Promise.all([
          runCheck(deps.readiness.postgres),
          runCheck(deps.readiness.clickhouse),
        ]);
        for (const [name, result] of [
          ["postgres", postgres],
          ["clickhouse", clickhouse],
        ] as const) {
          if (result.status === "failed") {
            request.log.warn({ err: result.error, check: name }, "readiness check failed");
          }
        }
        const ready = postgres.status === "ok" && clickhouse.status === "ok";
        return reply.code(ready ? 200 : 503).send({
          status: ready ? "ready" : "not_ready",
          checks: { postgres: postgres.status, clickhouse: clickhouse.status },
        });
      },
    );
  };
}
