import { z } from "zod";
import { eventNameSchema } from "../shared/schema.ts";

export const DEFAULT_EVENT_LIST_LIMIT = 50;
export const MAX_EVENT_LIST_LIMIT = 200;
export const DEFAULT_EVENT_NAMES_DAYS = 30;
export const MAX_EVENT_NAMES_DAYS = 366;
export const MAX_EVENT_NAMES = 500;

/** Query string for GET /api/v1/events: newest first, cursor by timestamp. */
export const listEventsQuerySchema = z.object({
  event: eventNameSchema.optional(),
  distinct_id: z.string().min(1).max(200).optional(),
  /** Exclusive upper bound; pass the previous page's `next_before` to continue. */
  before: z.iso.datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_EVENT_LIST_LIMIT).default(DEFAULT_EVENT_LIST_LIMIT),
});

export type ListEventsQuery = z.output<typeof listEventsQuerySchema>;

export interface ResolvedListEventsQuery {
  readonly eventName: string | null;
  readonly distinctId: string | null;
  readonly before: Date | null;
  readonly limit: number;
}

export function resolveListEventsQuery(query: ListEventsQuery): ResolvedListEventsQuery {
  return {
    eventName: query.event ?? null,
    distinctId: query.distinct_id ?? null,
    before: query.before === undefined ? null : new Date(query.before),
    limit: query.limit,
  };
}

/** One stored event as read back for the explorer. */
export interface StoredEventRow {
  readonly eventId: string;
  readonly eventName: string;
  readonly distinctId: string;
  readonly timestampMs: number;
  readonly properties: Record<string, unknown>;
}

export const eventListItemSchema = z.object({
  event_id: z.uuid(),
  event: z.string(),
  distinct_id: z.string(),
  timestamp: z.iso.datetime(),
  properties: z.record(z.string(), z.unknown()),
});

export const eventListResultSchema = z.object({
  events: z.array(eventListItemSchema),
  /** Pass as `before` to fetch the next page; null when this page was the last. */
  next_before: z.iso.datetime().nullable(),
});

export type EventListResult = z.output<typeof eventListResultSchema>;

export function assembleEventList(
  query: ResolvedListEventsQuery,
  rows: readonly StoredEventRow[],
): EventListResult {
  const events = rows.map((row) => ({
    event_id: row.eventId,
    event: row.eventName,
    distinct_id: row.distinctId,
    timestamp: new Date(row.timestampMs).toISOString(),
    properties: row.properties,
  }));
  const last = events[events.length - 1];
  return {
    events,
    next_before: events.length === query.limit && last !== undefined ? last.timestamp : null,
  };
}

/** Query string for GET /api/v1/events/names. */
export const eventNamesQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(MAX_EVENT_NAMES_DAYS).default(DEFAULT_EVENT_NAMES_DAYS),
});

export interface EventNameRow {
  readonly name: string;
  readonly count: number;
  readonly lastSeenMs: number;
}

export const eventNamesResultSchema = z.object({
  since: z.iso.datetime(),
  events: z.array(
    z.object({
      name: z.string(),
      count: z.number(),
      last_seen: z.iso.datetime(),
    }),
  ),
});

export type EventNamesResult = z.output<typeof eventNamesResultSchema>;
