import { describe, expect, it } from "vitest";
import { FIXED_NOW, TEST_PROJECT_ID } from "../../testing/fixtures.ts";
import { MAX_FUTURE_SKEW_MS, normalizeIncomingEvent, resolveEventTimestamp } from "./normalize.ts";

const context = { projectId: TEST_PROJECT_ID, receivedAt: FIXED_NOW, sdk: null };

describe("resolveEventTimestamp", () => {
  it("defaults to the server receive time", () => {
    expect(resolveEventTimestamp(undefined, FIXED_NOW)).toBe(FIXED_NOW);
  });

  it("keeps past timestamps (backfills) as given", () => {
    const past = new Date(FIXED_NOW.getTime() - 86_400_000).toISOString();
    expect(resolveEventTimestamp(past, FIXED_NOW).toISOString()).toBe(past);
  });

  it("keeps timestamps within the allowed clock skew", () => {
    const slightlyAhead = new Date(FIXED_NOW.getTime() + MAX_FUTURE_SKEW_MS).toISOString();
    expect(resolveEventTimestamp(slightlyAhead, FIXED_NOW).toISOString()).toBe(slightlyAhead);
  });

  it("replaces timestamps too far in the future with the receive time", () => {
    const farAhead = new Date(FIXED_NOW.getTime() + MAX_FUTURE_SKEW_MS + 1).toISOString();
    expect(resolveEventTimestamp(farAhead, FIXED_NOW)).toBe(FIXED_NOW);
  });

  it("normalises offsets to UTC instants", () => {
    const resolved = resolveEventTimestamp("2026-09-10T14:00:00.000+02:00", FIXED_NOW);
    expect(resolved.toISOString()).toBe("2026-09-10T12:00:00.000Z");
  });
});

describe("normalizeIncomingEvent", () => {
  it("maps wire fields to the stored shape", () => {
    const event = normalizeIncomingEvent(
      {
        event_id: "8F1F0B8C-2C6C-4E2A-9E3B-1B2C3D4E5F60",
        event: "signup",
        distinct_id: "user-7",
        timestamp: "2026-09-10T11:00:00.000Z",
        properties: { plan: "pro", seats: 3 },
      },
      { ...context, sdk: { name: "@hiveit/core", version: "0.0.0" } },
    );
    expect(event).toEqual({
      projectId: TEST_PROJECT_ID,
      eventId: "8f1f0b8c-2c6c-4e2a-9e3b-1b2c3d4e5f60",
      name: "signup",
      distinctId: "user-7",
      timestamp: new Date("2026-09-10T11:00:00.000Z"),
      receivedAt: FIXED_NOW,
      properties: { plan: "pro", seats: 3 },
      sdk: { name: "@hiveit/core", version: "0.0.0" },
    });
  });
});
