import { z } from "zod";

export const MAX_EVENT_NAME_LENGTH = 200;
export const MAX_DISTINCT_ID_LENGTH = 200;
export const MAX_PROPERTY_KEY_LENGTH = 200;

/**
 * Wire format for one event. Field names are snake_case on the wire (the
 * analytics-industry convention) and camelCase once inside the service.
 */
export const incomingEventSchema = z.strictObject({
  event_id: z.uuid(),
  event: z.string().min(1).max(MAX_EVENT_NAME_LENGTH),
  distinct_id: z.string().min(1).max(MAX_DISTINCT_ID_LENGTH),
  /** Client-side occurrence time. Defaults to the time the server received the batch. */
  timestamp: z.iso.datetime({ offset: true }).optional(),
  properties: z.record(z.string().min(1).max(MAX_PROPERTY_KEY_LENGTH), z.unknown()).default({}),
});

export const sdkInfoSchema = z.strictObject({
  name: z.string().min(1).max(100),
  version: z.string().min(1).max(50),
});

export function createIngestBatchSchema(maxEventsPerRequest: number) {
  return z.strictObject({
    events: z.array(incomingEventSchema).min(1).max(maxEventsPerRequest),
    sdk: sdkInfoSchema.optional(),
  });
}

export const ingestAcceptedSchema = z.object({
  accepted: z.int().nonnegative(),
});

export type IncomingEvent = z.output<typeof incomingEventSchema>;
export type IngestBatch = z.output<ReturnType<typeof createIngestBatchSchema>>;
