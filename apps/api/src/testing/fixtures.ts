import { randomUUID } from "node:crypto";
import type { AnalyticsEvent } from "../modules/events/event.ts";

export const TEST_PROJECT_ID = "11111111-1111-4111-8111-111111111111";
export const FIXED_NOW = new Date("2026-09-10T12:00:00.000Z");

export function makeEvent(overrides: Partial<AnalyticsEvent> = {}): AnalyticsEvent {
  return {
    projectId: TEST_PROJECT_ID,
    eventId: randomUUID(),
    name: "signup",
    distinctId: "user-1",
    timestamp: FIXED_NOW,
    receivedAt: FIXED_NOW,
    properties: {},
    sdk: null,
    ...overrides,
  };
}
