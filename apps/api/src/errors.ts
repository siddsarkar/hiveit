/**
 * Error codes are part of the public API contract: clients switch on `code`,
 * never on the human-readable message.
 */
export type ErrorCode =
  | "bad_request"
  | "validation_error"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "payload_too_large"
  | "unsupported_media_type"
  | "rate_limited"
  | "service_unavailable"
  | "internal_error";

interface AppErrorOptions {
  readonly details?: unknown;
  readonly cause?: unknown;
}

/** An error that maps directly to an HTTP response. Subclass per failure category. */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly statusCode: number;
  readonly details: unknown;

  constructor(code: ErrorCode, statusCode: number, message: string, options: AppErrorOptions = {}) {
    super(message, { cause: options.cause });
    this.name = "AppError";
    this.code = code;
    this.statusCode = statusCode;
    this.details = options.details;
  }
}

/** The request is malformed in a way schema validation does not cover (e.g. a header). */
export class BadRequestError extends AppError {
  constructor(message: string) {
    super("bad_request", 400, message);
    this.name = "BadRequestError";
  }
}

export class AuthenticationError extends AppError {
  constructor(message = "Authentication required") {
    super("unauthorized", 401, message);
    this.name = "AuthenticationError";
  }
}

export class AuthorizationError extends AppError {
  constructor(message = "Forbidden") {
    super("forbidden", 403, message);
    this.name = "AuthorizationError";
  }
}

export class NotFoundError extends AppError {
  constructor(message: string) {
    super("not_found", 404, message);
    this.name = "NotFoundError";
  }
}

export class ServiceUnavailableError extends AppError {
  readonly retryAfterSeconds: number;

  constructor(message: string, retryAfterSeconds = 1) {
    super("service_unavailable", 503, message);
    this.name = "ServiceUnavailableError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}
