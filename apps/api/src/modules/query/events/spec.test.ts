import { describe, expect, it } from "vitest";
import {
  assembleEventList,
  eventNamesQuerySchema,
  listEventsQuerySchema,
  resolveListEventsQuery,
} from "./spec.ts";

describe("listEventsQuerySchema", () => {
  it("defaults the limit and coerces it from the query string", () => {
    expect(resolveListEventsQuery(listEventsQuerySchema.parse({}))).toEqual({
      eventName: null,
      distinctId: null,
      before: null,
      limit: 50,
    });
    expect(listEventsQuerySchema.parse({ limit: "10" }).limit).toBe(10);
  });

  it("bounds the limit and validates the cursor", () => {
    expect(listEventsQuerySchema.safeParse({ limit: 201 }).success).toBe(false);
    expect(listEventsQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(listEventsQuerySchema.safeParse({ before: "yesterday" }).success).toBe(false);
    const resolved = resolveListEventsQuery(
      listEventsQuerySchema.parse({
        event: "signup",
        distinct_id: "u1",
        before: "2026-09-10T12:00:00Z",
      }),
    );
    expect(resolved.before?.toISOString()).toBe("2026-09-10T12:00:00.000Z");
    expect(resolved.eventName).toBe("signup");
    expect(resolved.distinctId).toBe("u1");
  });
});

describe("assembleEventList", () => {
  const query = { eventName: null, distinctId: null, before: null, limit: 2 };
  const row = (n: number) => ({
    eventId: `00000000-0000-4000-8000-00000000000${n}`,
    eventName: "e",
    distinctId: "u",
    timestampMs: Date.UTC(2026, 8, 10, 12, 0, n),
    properties: { n },
  });

  it("maps rows to the wire shape and offers a cursor only when the page is full", () => {
    const full = assembleEventList(query, [row(2), row(1)]);
    expect(full.events[0]).toEqual({
      event_id: "00000000-0000-4000-8000-000000000002",
      event: "e",
      distinct_id: "u",
      timestamp: "2026-09-10T12:00:02.000Z",
      properties: { n: 2 },
    });
    expect(full.next_before).toBe("2026-09-10T12:00:01.000Z");
    expect(assembleEventList(query, [row(1)]).next_before).toBeNull();
    expect(assembleEventList(query, []).next_before).toBeNull();
  });
});

describe("eventNamesQuerySchema", () => {
  it("defaults to 30 days and caps at a year", () => {
    expect(eventNamesQuerySchema.parse({}).days).toBe(30);
    expect(eventNamesQuerySchema.parse({ days: "7" }).days).toBe(7);
    expect(eventNamesQuerySchema.safeParse({ days: 367 }).success).toBe(false);
  });
});
