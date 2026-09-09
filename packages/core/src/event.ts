import { HiveitError } from "./errors.ts";
import type { Properties, WireEvent } from "./types.ts";

/** Mirrors the limits the service enforces, so bad input fails locally with a clear message. */
const MAX_EVENT_NAME_LENGTH = 200;
const MAX_DISTINCT_ID_LENGTH = 200;
const MAX_PROPERTY_KEY_LENGTH = 200;

export interface CaptureInput {
  readonly event: string;
  readonly distinctId: string;
  readonly properties?: Properties | undefined;
  /** When the event happened. Defaults to now. */
  readonly timestamp?: Date | undefined;
  /** Supply your own UUID to make a capture idempotent across process restarts. */
  readonly eventId?: string | undefined;
}

export interface EventContext {
  readonly now: () => Date;
  readonly generateId: () => string;
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function requireBoundedString(value: unknown, name: string, maxLength: number): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new HiveitError("invalid_argument", `${name} must be a non-empty string`);
  }
  if (value.length > maxLength) {
    throw new HiveitError("invalid_argument", `${name} must be at most ${maxLength} characters`);
  }
  return value;
}

function requireProperties(value: unknown): Properties {
  if (value === undefined) {
    return {};
  }
  if (!isPlainObject(value)) {
    throw new HiveitError("invalid_argument", "properties must be a plain object");
  }
  for (const key of Object.keys(value)) {
    if (key.length === 0 || key.length > MAX_PROPERTY_KEY_LENGTH) {
      throw new HiveitError(
        "invalid_argument",
        `property keys must be 1 to ${MAX_PROPERTY_KEY_LENGTH} characters`,
      );
    }
  }
  return value;
}

function requireTimestamp(value: Date | undefined, now: () => Date): Date {
  if (value === undefined) {
    return now();
  }
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new HiveitError("invalid_argument", "timestamp must be a valid Date");
  }
  return value;
}

/** Validates input and produces the wire representation. Throws HiveitError on programmer error. */
export function buildWireEvent(input: CaptureInput, context: EventContext): WireEvent {
  return {
    event_id: input.eventId ?? context.generateId(),
    event: requireBoundedString(input.event, "event", MAX_EVENT_NAME_LENGTH),
    distinct_id: requireBoundedString(input.distinctId, "distinctId", MAX_DISTINCT_ID_LENGTH),
    timestamp: requireTimestamp(input.timestamp, context.now).toISOString(),
    properties: requireProperties(input.properties),
  };
}
