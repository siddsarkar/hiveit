import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyServerOptions } from "fastify";

const MAX_INCOMING_REQUEST_ID_LENGTH = 128;

/** Honour an upstream request id (the customer's proxy) or mint one. */
export const generateRequestId: NonNullable<FastifyServerOptions["genReqId"]> = (request) => {
  const incoming = request.headers["x-request-id"];
  return typeof incoming === "string" &&
    incoming.length > 0 &&
    incoming.length <= MAX_INCOMING_REQUEST_ID_LENGTH
    ? incoming
    : randomUUID();
};

export function registerRequestContext(app: FastifyInstance): void {
  app.addHook("onSend", async (request, reply, payload) => {
    reply.header("x-request-id", request.id);
    return payload;
  });

  // Fastify's default per-request logging is disabled because /e is high
  // volume. Successful requests log at debug; anything 4xx+ at info.
  app.addHook("onResponse", async (request, reply) => {
    const entry = {
      method: request.method,
      route: request.routeOptions.url ?? request.url,
      statusCode: reply.statusCode,
      durationMs: Math.round(reply.elapsedTime),
    };
    if (reply.statusCode >= 400) {
      request.log.info(entry, "request completed");
    } else {
      request.log.debug(entry, "request completed");
    }
  });
}
