import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createIngestBatchSchema } from "./schema.ts";

const schema = createIngestBatchSchema(3);

function event(overrides: Record<string, unknown> = {}) {
  return { event_id: randomUUID(), event: "signup", distinct_id: "u1", ...overrides };
}

describe("ingest batch schema", () => {
  it("accepts a minimal batch and defaults properties", () => {
    const result = schema.safeParse({ events: [event()] });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.events[0]?.properties).toEqual({});
      expect(result.data.sdk).toBeUndefined();
    }
  });

  it("accepts sdk info and arbitrary property values", () => {
    const result = schema.safeParse({
      events: [event({ properties: { nested: { a: [1, 2] }, flag: true, none: null } })],
      sdk: { name: "@hiveit/core", version: "1.2.3" },
    });
    expect(result.success).toBe(true);
  });

  it("rejects unknown fields at every level", () => {
    expect(schema.safeParse({ events: [event()], extra: 1 }).success).toBe(false);
    expect(schema.safeParse({ events: [event({ user_id: "x" })] }).success).toBe(false);
    expect(
      schema.safeParse({ events: [event()], sdk: { name: "a", version: "b", build: "c" } }).success,
    ).toBe(false);
  });

  it("rejects empty and oversized batches", () => {
    expect(schema.safeParse({ events: [] }).success).toBe(false);
    expect(schema.safeParse({ events: [event(), event(), event(), event()] }).success).toBe(false);
  });

  it("rejects malformed identifiers and timestamps", () => {
    expect(schema.safeParse({ events: [event({ event_id: "not-a-uuid" })] }).success).toBe(false);
    expect(schema.safeParse({ events: [event({ event: "" })] }).success).toBe(false);
    expect(schema.safeParse({ events: [event({ distinct_id: "" })] }).success).toBe(false);
    expect(schema.safeParse({ events: [event({ timestamp: "yesterday" })] }).success).toBe(false);
    expect(
      schema.safeParse({ events: [event({ timestamp: "2026-09-10 12:00:00" })] }).success,
    ).toBe(false);
  });

  it("accepts ISO timestamps with and without offsets", () => {
    expect(
      schema.safeParse({ events: [event({ timestamp: "2026-09-10T12:00:00Z" })] }).success,
    ).toBe(true);
    expect(
      schema.safeParse({ events: [event({ timestamp: "2026-09-10T12:00:00.250+05:30" })] }).success,
    ).toBe(true);
  });
});
