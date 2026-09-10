import { describe, expect, it } from "vitest";
import { HiveitError } from "./errors.ts";
import { buildWireEvent, isPlainObject } from "./event.ts";

const context = {
  now: () => new Date("2026-09-10T12:00:00.000Z"),
  generateId: () => "00000000-0000-4000-8000-000000000001",
};

describe("buildWireEvent", () => {
  it("fills in id, timestamp and properties", () => {
    expect(buildWireEvent({ event: "signup", distinctId: "u1" }, context)).toEqual({
      event_id: "00000000-0000-4000-8000-000000000001",
      event: "signup",
      distinct_id: "u1",
      timestamp: "2026-09-10T12:00:00.000Z",
      properties: {},
    });
  });

  it("keeps caller-provided id, timestamp and properties", () => {
    const event = buildWireEvent(
      {
        event: "signup",
        distinctId: "u1",
        eventId: "custom-id",
        timestamp: new Date("2026-01-01T00:00:00.000Z"),
        properties: { plan: "pro", nested: { a: [1] } },
      },
      context,
    );
    expect(event.event_id).toBe("custom-id");
    expect(event.timestamp).toBe("2026-01-01T00:00:00.000Z");
    expect(event.properties).toEqual({ plan: "pro", nested: { a: [1] } });
  });

  it.each([
    [{ event: "", distinctId: "u1" }, /event must be a non-empty string/],
    [{ event: "x".repeat(201), distinctId: "u1" }, /event must be at most 200/],
    [{ event: "e", distinctId: "" }, /distinctId must be a non-empty string/],
    [{ event: "e", distinctId: 42 as unknown as string }, /distinctId/],
    [
      { event: "e", distinctId: "u", properties: [] as unknown as Record<string, unknown> },
      /plain object/,
    ],
    [{ event: "e", distinctId: "u", properties: { "": 1 } }, /property keys/],
    [{ event: "e", distinctId: "u", timestamp: new Date("nope") }, /timestamp/],
    [{ event: "e", distinctId: "u", timestamp: "2026" as unknown as Date }, /timestamp/],
  ])("rejects invalid input %#", (input, message) => {
    expect(() => buildWireEvent(input, context)).toThrow(HiveitError);
    expect(() => buildWireEvent(input, context)).toThrow(message);
  });
});

describe("isPlainObject", () => {
  it("accepts object literals and null-prototype objects only", () => {
    expect(isPlainObject({})).toBe(true);
    expect(isPlainObject(Object.create(null))).toBe(true);
    expect(isPlainObject([])).toBe(false);
    expect(isPlainObject(null)).toBe(false);
    expect(isPlainObject(new Date())).toBe(false);
    expect(isPlainObject("x")).toBe(false);
  });
});
