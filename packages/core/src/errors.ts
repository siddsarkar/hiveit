export type HiveitErrorCode =
  | "invalid_argument"
  | "missing_distinct_id"
  | "network_error"
  | "http_error"
  | "events_dropped"
  | "shutdown";

interface HiveitErrorOptions {
  readonly cause?: unknown;
  readonly status?: number;
  readonly droppedCount?: number;
}

/**
 * Every problem the client reports goes through `onError` as one of these.
 * The client never throws after construction: analytics must not break the
 * product it is measuring.
 */
export class HiveitError extends Error {
  readonly code: HiveitErrorCode;
  readonly status: number | undefined;
  readonly droppedCount: number | undefined;

  constructor(code: HiveitErrorCode, message: string, options: HiveitErrorOptions = {}) {
    super(message, { cause: options.cause });
    this.name = "HiveitError";
    this.code = code;
    this.status = options.status;
    this.droppedCount = options.droppedCount;
  }
}
