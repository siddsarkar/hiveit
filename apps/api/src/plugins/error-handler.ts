import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  hasZodFastifySchemaValidationErrors,
  isResponseSerializationError,
} from "fastify-type-provider-zod";
import { type ErrorCode, isAppError, ServiceUnavailableError } from "../errors.ts";
import { wantsDashboardPage } from "./dashboard.ts";

export interface ErrorResponseBody {
  readonly error: {
    readonly code: ErrorCode;
    readonly message: string;
    readonly details?: unknown;
  };
  readonly request_id: string;
}

const STATUS_CODE_TO_ERROR_CODE: Readonly<Record<number, ErrorCode>> = {
  400: "bad_request",
  401: "unauthorized",
  403: "forbidden",
  404: "not_found",
  409: "conflict",
  413: "payload_too_large",
  415: "unsupported_media_type",
  429: "rate_limited",
  503: "service_unavailable",
};

export function errorBody(
  request: FastifyRequest,
  code: ErrorCode,
  message: string,
  details?: unknown,
): ErrorResponseBody {
  return {
    error: details === undefined ? { code, message } : { code, message, details },
    request_id: request.id,
  };
}

function send(
  reply: FastifyReply,
  request: FastifyRequest,
  statusCode: number,
  code: ErrorCode,
  message: string,
  details?: unknown,
): FastifyReply {
  return reply.code(statusCode).send(errorBody(request, code, message, details));
}

export interface ErrorHandlingOptions {
  /** When the dashboard is served, unknown pages get its 404 page instead of JSON. */
  readonly dashboardEnabled: boolean;
}

/**
 * Single place where errors become HTTP responses. Everything the client sees
 * has the same shape; 5xx responses never carry internal messages.
 */
export function registerErrorHandling(
  app: FastifyInstance,
  options: ErrorHandlingOptions = { dashboardEnabled: false },
): void {
  app.setNotFoundHandler((request, reply) => {
    if (options.dashboardEnabled && wantsDashboardPage(request)) {
      return reply.code(404).sendFile("404.html");
    }
    return send(
      reply,
      request,
      404,
      "not_found",
      `Route ${request.method} ${request.url} not found`,
    );
  });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (isAppError(error)) {
      if (error instanceof ServiceUnavailableError) {
        reply.header("retry-after", String(error.retryAfterSeconds));
      }
      return send(reply, request, error.statusCode, error.code, error.message, error.details);
    }

    if (hasZodFastifySchemaValidationErrors(error)) {
      const details = error.validation.map((issue) => ({
        path: issue.instancePath,
        message: issue.message,
      }));
      return send(reply, request, 400, "validation_error", "Request validation failed", details);
    }

    if (isResponseSerializationError(error)) {
      request.log.error({ err: error }, "response failed schema serialization");
      return send(reply, request, 500, "internal_error", "Internal server error");
    }

    const statusCode = error.statusCode ?? 500;
    if (statusCode >= 400 && statusCode < 500) {
      // Fastify's own client errors (malformed JSON, oversized body, wrong
      // content type, rate limits) carry messages that are safe to expose.
      const code = STATUS_CODE_TO_ERROR_CODE[statusCode] ?? "bad_request";
      return send(reply, request, statusCode, code, error.message);
    }

    request.log.error({ err: error }, "unhandled error");
    return send(reply, request, 500, "internal_error", "Internal server error");
  });
}
