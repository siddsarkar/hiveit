import type { AnalyticsEvent, SdkInfo } from "../events/event.ts";
import type { IncomingEvent } from "./schema.ts";

/** Client clocks drift; anything further ahead than this is treated as wrong and replaced by server time. */
export const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;

export interface IngestContext {
  readonly projectId: string;
  readonly receivedAt: Date;
  readonly sdk: SdkInfo | null;
}

export function resolveEventTimestamp(raw: string | undefined, receivedAt: Date): Date {
  if (raw === undefined) {
    return receivedAt;
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    return receivedAt;
  }
  if (parsed.getTime() > receivedAt.getTime() + MAX_FUTURE_SKEW_MS) {
    return receivedAt;
  }
  return parsed;
}

export function normalizeIncomingEvent(
  input: IncomingEvent,
  context: IngestContext,
): AnalyticsEvent {
  return {
    projectId: context.projectId,
    // UUIDs are case-insensitive; store one canonical form so dedup works.
    eventId: input.event_id.toLowerCase(),
    name: input.event,
    distinctId: input.distinct_id,
    timestamp: resolveEventTimestamp(input.timestamp, context.receivedAt),
    receivedAt: context.receivedAt,
    properties: input.properties,
    sdk: context.sdk,
  };
}
